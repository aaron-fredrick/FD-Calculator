import test from "node:test";
import assert from "node:assert/strict";
import { addPeriod, daysBetween, formatISODate, parseISODate } from "../../src/core/dates.js";
import { Account, FDOption, TransferFeeConfig } from "../../src/core/models.js";
import { SimulationEngine } from "../../src/core/simulation.js";
import { AbsoluteStrategy } from "../../src/strategies/absolute.js";
import { BestValueStrategy } from "../../src/strategies/best-value.js";
import { GreedyStrategy } from "../../src/strategies/greedy.js";
import { GSSStrategy } from "../../src/strategies/gss.js";
import { leastCashFor, matchPayments } from "../../src/strategies/payment-matching.js";
import { runRangeSimulation } from "../../src/strategies/plan-simulation.js";

const START = "2027-01-04";
const start = parseISODate(START);
const SETTINGS = { ait_enabled: true, ait_rate: 0.1, compound: false, actual_leap_year: true };
const fd = (bank, period, rate, minimum = 1000, extra = {}) => new FDOption({
  label: bank + " " + period + " " + rate, period_str: period, annual_rate: rate, min_amount: minimum,
  payout_type: "cumulative", payout_period_str: "", bank_id: bank, bank_key: bank, ...extra
});
const account = (id, bank, balance) => new Account({ id, bank_id: bank, bank_key: bank, balance });
const scenario = ({ options, accounts, days, fee = 30, inflows = {}, outflows = {} }) => ({
  start: START, end: addPeriod(start, days + "d"), simulation: { mode: "scoped" }, options, accounts,
  inflow_account_id: accounts[0].id, consolidation_account_id: accounts[0].id,
  fee_config: new TransferFeeConfig({ default_inter_bank_fee: fee }), inflow_schedule: inflows, outflow_schedule: outflows
});
const plan = (input, gaml_settings = { max_decisions: 200, beam_width: 16, max_local_branches: 16 }) =>
  runRangeSimulation(input, { ...SETTINGS, gaml_settings });
const run = (strategy, input) => {
  try {
    const result = new SimulationEngine().run(strategy, input);
    return result.valid ? result.final_value - result.outstanding_liabilities : -Infinity;
  } catch (error) {
    if (/strict outflow/i.test(error.message)) return -Infinity;
    throw error;
  }
};
const monthly = (amount, months, policy = "strict") => Object.fromEntries(Array.from({ length: months }, (_, index) =>
  [formatISODate(addPeriod(start, index + 1 + "m")), [{ account_id: "a", name: "bill", amount, payment_policy: policy }]]));
/** Small repeatable random numbers, so a failure can be reproduced from its seed. */
function randomFrom(seed) {
  let state = seed;
  return () => (state = (state * 1664525 + 1013904223) % 4294967296) / 4294967296;
}
const pick = (random, list) => list[Math.floor(random() * list.length)];
const randomOptions = (random, bank, count, periods, minimums) => Array.from({ length: count }, (_, index) =>
  fd(bank, pick(random, periods), Math.round(600 + random() * 600) / 100, index ? pick(random, minimums) : 1000));

/** The most one account can hold by the end, found by trying every deposit on every day. */
function exhaustiveValue(options, balance, endDay) {
  const most = new Float64Array(endDay + 1);
  most[0] = balance;
  for (let day = 0; day < endDay; day++) {
    const date = new Date(start.getTime() + day * 86_400_000);
    most[day + 1] = Math.max(most[day + 1], most[day]);
    for (const option of options) {
      const end = daysBetween(start, option.maturityDate(date));
      if (most[day] < option.min_amount || end > endDay) continue;
      const [flow] = option.generateCashFlowComponentsAfterAIT(most[day], date, 0.1, false, true);
      most[end] = Math.max(most[end], Math.round((most[day] + flow.interest) * 100) / 100);
    }
  }
  return most[endDay];
}

test("one account with no payments gets the proven best plan, including minimum deposits", () => {
  for (let seed = 1; seed <= 16; seed++) {
    const random = randomFrom(seed);
    const options = randomOptions(random, "A", 4, ["1m", "2m", "3m", "100d", "5m", "200d", "1y"], [1000, 101000, 104000]);
    const days = 150 + Math.floor(random() * 500);
    const { range_outcome: outcome } = plan(scenario({ options, accounts: [account("a", "A", 100000)], days }));
    const best = exhaustiveValue(options, 100000, days);
    assert.ok(Math.abs(outcome.value - best) < 0.05, "seed " + seed + ": " + outcome.value + " vs " + best);
    assert.ok(outcome.limit >= best - 0.05, "seed " + seed + ": the limit is below a real plan");
    assert.ok(!outcome.searched || !outcome.best_proven);
  }
});

test("the limit is never below the exhaustive search with two banks, inflows and payments", () => {
  for (let seed = 101; seed <= 116; seed++) {
    const random = randomFrom(seed);
    const options = ["A", "B"].flatMap(bank => randomOptions(random, bank, 2, ["1m", "2m", "3m"], [1000, 30000]));
    const accounts = [account("a", "A", 20000 + Math.floor(random() * 40000)), account("b", "B", Math.floor(random() * 40000))];
    const policy = pick(random, ["strict", "best_effort"]);
    const input = scenario({
      options, accounts, days: 125, fee: pick(random, [0, 30, 300]),
      inflows: random() < 0.5 ? { "2027-02-20": { a: 15000 } } : {},
      outflows: random() < 0.5 ? { "2027-03-15": [{ account_id: "a", name: "bill", amount: 12000, payment_policy: policy }] } : {}
    });
    const { range_outcome: outcome } = plan(input);
    const values = [new AbsoluteStrategy(SETTINGS), new GreedyStrategy(SETTINGS), new GSSStrategy(SETTINGS)].map(item => run(item, input));
    assert.ok(Math.max(...values) <= outcome.limit + 0.05, "seed " + seed + ": " + values + " above " + outcome.limit);
    assert.ok(outcome.value >= Math.max(values[1], values[2]) - 0.01, "seed " + seed + ": worse than a simple strategy");
    if (outcome.best_proven) assert.ok(outcome.value >= values[0] - 1, "seed " + seed + ": wrongly proven");
  }
});

test("money for regular payments earns interest until each payment is due", () => {
  const options = [fd("A", "1m", 7), fd("A", "3m", 9), fd("A", "6m", 10, 25000), fd("A", "1y", 11, 100000)];
  const input = () => scenario({ options, accounts: [account("a", "A", 1_000_000)], days: 730, outflows: monthly(30000, 23) });
  const result = plan(input());
  assert.equal(result.total_outflows_paid, 23 * 30000);
  assert.equal(result.outstanding_outflows.length, 0);
  const { value, limit } = result.range_outcome;
  assert.ok(value > Math.max(run(new GreedyStrategy(SETTINGS), input()), run(new GSSStrategy(SETTINGS), input())) + 1000);
  assert.ok(value > run(new BestValueStrategy(SETTINGS), input()) + 1000);
  assert.ok(limit - value < limit * 0.001, "gap " + (limit - value));
});

test("payments that are not strict are still paid and never break the limit", () => {
  const options = [fd("A", "1m", 7), fd("A", "6m", 10), fd("A", "1y", 11)];
  for (const policy of ["defer", "best_effort"]) {
    const result = plan(scenario({ options, accounts: [account("a", "A", 300000)], days: 400, outflows: monthly(20000, 12, policy) }));
    assert.ok(result.valid);
    assert.ok(result.range_outcome.value <= result.range_outcome.limit + 0.01);
  }
});

test("payments nobody can afford are reported as impossible", () => {
  const input = scenario({ options: [fd("A", "1m", 7)], accounts: [account("a", "A", 10000)], days: 100, outflows: monthly(9000, 3) });
  assert.throws(() => plan(input), /strict outflow/i);
});

test("the least cash for a payment respects minimum deposits", () => {
  const product = minimum => [{ minimum, payoutsOn: () => [30, 1.01] }];
  const cheap = leastCashFor(1000, 60, product(100));
  assert.ok(Math.abs(cheap[30] - 990.11) < 0.02 && cheap[0] < cheap[30] && cheap[45] === 1000);
  assert.ok(leastCashFor(1000, 60, product(995)).every(cash => cash >= 995));
  assert.ok(leastCashFor(1000, 60, product(2000)).every(cash => cash === 1000));
});

test("small neighbouring payments share one deposit to meet its minimum", () => {
  const needs = [40, 70].map(day => ({ day, amount: 600, least: new Float64Array(day + 1).fill(600) }));
  const shared = matchPayments(needs, [{ index: 0, minimum: 1100, end: 30, growth: 1.01, value: 0.99 }], 1);
  assert.equal(shared.deposits.length, 1);
  assert.deepEqual(shared.deposits[0].needs.map(need => need.day), [40, 70]);
  assert.ok(shared.used < 1200);
  assert.deepEqual(matchPayments(needs, [], 1), { deposits: [], used: 1200, spare: 0, later: [] });
});
