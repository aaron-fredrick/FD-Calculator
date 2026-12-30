import test from "node:test";
import assert from "node:assert/strict";
import { addPeriod, daysBetween, formatISODate, parseISODate } from "../../src/core/dates.js";
import { Account, FDOption, TransferFeeConfig } from "../../src/core/models.js";
import { SimulationEngine } from "../../src/core/simulation.js";
import { BestValueStrategy } from "../../src/strategies/best-value.js";
import { PayoutReader, solveValueLimit } from "../../src/strategies/cash-value.js";
import { planGoal } from "../../src/strategies/goal-planner.js";
import { GreedyStrategy } from "../../src/strategies/greedy.js";
import { GSSStrategy } from "../../src/strategies/gss.js";

const START = "2027-01-04";
const SETTINGS = { ait_enabled: true, ait_rate: 0.1, compound: false, actual_leap_year: true };
const start = parseISODate(START);
const fd = (bank, period, rate, minimum = 1000) => new FDOption({
  label: bank + " " + period + " " + rate, period_str: period, annual_rate: rate, min_amount: minimum,
  max_amount: null, payout_type: "cumulative", payout_period_str: null, bank_id: bank
});
const account = (id, bank, balance) => new Account({ id, label: id, bank_id: bank, bank_name: bank, balance });
const freeTransfers = () => new TransferFeeConfig({ default_inter_bank_fee: 0 });
const cents = value => Math.round(value * 100) / 100;

/** Small repeatable random numbers, so a failure can be reproduced from its seed. */
function randomFrom(seed) {
  let state = seed;
  return () => {
    state = (state * 1664525 + 1013904223) % 4294967296;
    return state / 4294967296;
  };
}
function randomOptions(random, minimums = [1000]) {
  const periods = ["1m", "2m", "3m", "100d", "5m", "6m", "200d", "9m", "1y"];
  return Array.from({ length: 4 }, (_, index) => fd("A", periods[Math.floor(random() * periods.length)],
    cents(6 + random() * 6), index ? minimums[Math.floor(random() * minimums.length)] : minimums[0]));
}

/** The most money one account can hold by the end, found by trying every deposit on every day. */
function exhaustiveValue(options, balance, endDay) {
  const most = new Float64Array(endDay + 1);
  most[0] = balance;
  for (let day = 0; day < endDay; day++) {
    const date = new Date(start.getTime() + day * 86_400_000), cash = most[day];
    most[day + 1] = Math.max(most[day + 1], cash);
    for (const option of options) {
      const end = daysBetween(start, option.maturityDate(date));
      if (cash < option.min_amount || end > endDay) continue;
      const [flow] = option.generateCashFlowComponentsAfterAIT(cash, date, 0.1, false, true);
      most[end] = Math.max(most[end], cents(cash + flow.interest));
    }
  }
  return most;
}

function run(strategy, { options, accounts, end, inflows = {}, fees = new TransferFeeConfig() }) {
  return new SimulationEngine().run(strategy, {
    start, end, options, accounts, consolidation_account_id: accounts[0].id,
    fee_config: fees, inflow_schedule: inflows, outflow_schedule: {}
  });
}

test("the value limit equals an exhaustive search when there are no fees or minimums", () => {
  for (let seed = 1; seed <= 12; seed++) {
    const random = randomFrom(seed), options = randomOptions(random), endDay = 200 + Math.floor(random() * 500);
    const limit = 1_000_000 * solveValueLimit(options, new PayoutReader(start, SETTINGS), endDay)[0];
    assert.ok(Math.abs(limit - exhaustiveValue(options, 1_000_000, endDay)[endDay]) < 0.2, "seed " + seed);
  }
});

test("one account without minimums in the way gets the exact best result", () => {
  for (let seed = 21; seed <= 32; seed++) {
    const random = randomFrom(seed), options = randomOptions(random), endDay = 200 + Math.floor(random() * 500);
    const result = run(new BestValueStrategy(SETTINGS), {
      options, accounts: [account("main", "A", 1_000_000)], end: addPeriod(start, endDay + "d")
    });
    const best = exhaustiveValue(options, 1_000_000, endDay)[endDay];
    assert.ok(Math.abs(result.final_value - best) < 0.2, "seed " + seed + ": " + result.final_value + " vs " + best);
  }
});

test("the goal date is the true earliest one in random single-account cases with minimums", () => {
  for (let seed = 41; seed <= 56; seed++) {
    const random = randomFrom(seed), options = randomOptions(random, [1000, 1000, 105000, 110000]);
    const target = cents(100000 * (1.01 + random() * 0.12));
    const most = exhaustiveValue(options, 100000, 900);
    const earliest = most.findIndex(value => value + 0.005 >= target);
    const { goal_outcome: outcome } = planGoal({
      input: {
        start, options, accounts: [account("main", "A", 100000)], consolidation_account_id: "main",
        fee_config: new TransferFeeConfig(), inflow_schedule: {}, outflow_schedule: {}
      },
      target, exact: true, strategies: [new BestValueStrategy(SETTINGS)]
    });
    const possible = daysBetween(start, parseISODate(outcome.earliest_possible_date));
    assert.ok(possible <= earliest, "seed " + seed + ": the limit ruled out a real plan");
    assert.equal(outcome.elapsed_days, earliest, "seed " + seed);
    assert.equal(outcome.earliest_proven, true, "seed " + seed);
  }
});

test("the exact search moves the pot between banks, pays the fees and finishes in the goal account", () => {
  const options = [fd("A", "1m", 7), fd("A", "6m", 9), fd("B", "100d", 12, 50000)];
  for (const [fee, moved] of [[30, true], [4000, false]]) {
    const accounts = [account("a", "A", 100000), account("b", "B", 0)];
    const result = planGoal({
      input: {
        start, options, accounts, consolidation_account_id: "a", inflow_schedule: {}, outflow_schedule: {},
        fee_config: new TransferFeeConfig({ default_inter_bank_fee: fee })
      },
      target: 106000, exact: true, strategies: [new BestValueStrategy(SETTINGS)]
    });
    assert.equal(result.bookings.some(booking => booking.account_id === "b"), moved);
    assert.ok(result.accounts.a.balance >= 106000);
    assert.equal(result.goal_outcome.earliest_proven, true);
  }
});

test("with money in several banks, no plan from any strategy beats the proven limit", () => {
  for (let seed = 61; seed <= 72; seed++) {
    const random = randomFrom(seed);
    const bank = name => randomOptions(random, [1000, 30000, 90000]).map(option => fd(name, option.period_str, option.annual_rate, option.min_amount));
    const options = [...bank("A"), ...bank("B")];
    const accounts = [account("a", "A", 20000 + Math.floor(random() * 60000)), account("b", "B", 20000 + Math.floor(random() * 60000))];
    const input = {
      start, options, accounts, consolidation_account_id: "a", inflow_schedule: {}, outflow_schedule: {},
      fee_config: new TransferFeeConfig({ default_inter_bank_fee: 200 })
    };
    const target = cents((accounts[0].balance + accounts[1].balance) * (1.02 + random() * 0.08));
    const strategies = [
      ...["future", "current"].map(reach => new BestValueStrategy({ ...SETTINGS, reach })),
      new GreedyStrategy(SETTINGS), new GSSStrategy(SETTINGS)
    ];
    const plain = planGoal({ input, target, strategies }).goal_outcome;
    const exact = planGoal({ input, target, strategies, exact: true }).goal_outcome;
    assert.ok(exact.elapsed_days <= plain.elapsed_days, "seed " + seed);
    assert.ok(exact.earliest_possible_date <= plain.achievement_date, "seed " + seed + ": the limit ruled out a real plan");
  }
});

test("a product with monthly payouts keeps the date unproven only when it could win", () => {
  const monthly = rate => new FDOption({
    label: "monthly", period_str: "1y", annual_rate: rate, min_amount: 1000, max_amount: null,
    payout_type: "periodic_interest", payout_period_str: "1m", bank_id: "A"
  });
  const goal = rate => planGoal({
    input: {
      start, options: [fd("A", "1y", 11), monthly(rate)], accounts: [account("a", "A", 100000)],
      consolidation_account_id: "a", inflow_schedule: {}, outflow_schedule: {}, fee_config: new TransferFeeConfig()
    },
    target: 121000, exact: true, strategies: [new BestValueStrategy(SETTINGS)]
  }).goal_outcome;
  assert.equal(goal(6).earliest_proven, true);
  const close = goal(14);
  assert.ok(close.elapsed_days <= goal(6).elapsed_days);
});

test("no strategy result ever passes the value limit, with several banks and inflows", () => {
  const options = [fd("A", "3m", 9), fd("A", "1y", 10.5, 50000), fd("B", "100d", 11), fd("B", "6m", 11.4, 100000)];
  const inflows = { "2027-04-04": { a: 20000 }, "2027-09-04": { b: 15000 } };
  for (const days of [120, 365, 700]) {
    const accounts = [account("a", "A", 80000), account("b", "B", 40000)];
    const used = Object.fromEntries(Object.entries(inflows).filter(([date]) => daysBetween(START, date) <= days));
    const values = solveValueLimit(options, new PayoutReader(start, SETTINGS), days);
    const limit = 120000 * values[0] + Object.entries(used).reduce((sum, [date, amounts]) =>
      sum + Object.values(amounts)[0] * values[daysBetween(START, date)], 0);
    for (const reach of ["current", "future"]) for (const fees of [new TransferFeeConfig(), freeTransfers()]) {
      const result = run(new BestValueStrategy({ ...SETTINGS, reach }), {
        options, accounts, end: addPeriod(start, days + "d"), inflows: used, fees
      });
      assert.ok(result.valid && result.final_value <= limit + 1, days + " days, " + reach);
    }
  }
});

test("a transfer is made only when it earns back its fee", () => {
  const options = [fd("A", "6m", 8), fd("B", "6m", 11)];
  const banks = fee => run(new BestValueStrategy(SETTINGS), {
    options, accounts: [account("a", "A", 100000), account("b", "B", 0)], end: parseISODate("2028-01-04"),
    fees: new TransferFeeConfig({ default_inter_bank_fee: fee })
  }).bookings.map(booking => booking.account_id);
  assert.ok(banks(25).every(id => id === "b"));
  assert.ok(banks(5000).every(id => id === "a"));
});

test("an unknown reach is refused", () => {
  assert.throws(() => new BestValueStrategy({ reach: "all" }), /Unknown reach/);
});
