import test from "node:test";
import assert from "node:assert/strict";
import { Account, FDOption } from "../../src/core/models.js";
import { BalanceProvenance } from "../../src/core/balance-provenance.js";
import { parseISODate } from "../../src/core/dates.js";
import { SimulationEngine } from "../../src/core/simulation.js";
import { AbsoluteStrategy } from "../../src/strategies/absolute.js";
import { AbsolutePlusStrategy } from "../../src/strategies/absolute-plus.js";
import { maximumGrowthRate } from "../../src/strategies/search-strategy-base.js";

const option = (label, period_str, annual_rate, extra = {}) => new FDOption({
  label, period_str, annual_rate, min_amount: 1000, bank_id: "BANK_A", bank_key: "a", ...extra
});
const run = (Strategy, input) => new SimulationEngine().run(new Strategy({ actual_leap_year: false }), {
  start: "2027-01-01", end: "2028-01-01",
  accounts: [new Account({ id: "main", bank_id: "BANK_A", bank_key: "a", balance: 1000000 })],
  inflow_account_id: "main", consolidation_account_id: "main", ...input
});

for (const [name, Strategy] of [["Absolute R", AbsoluteStrategy], ["Absolute R+", AbsolutePlusStrategy]]) {
  test(name + " books a longer FD when an equal-rate shorter one would leave idle time", () => {
    const result = run(Strategy, { options: [option("9m", "9m", 10), option("12m", "12m", 10)] });
    assert.deepEqual(result.bookings.map(booking => booking.option.label), ["12m"]);
    assert.equal(Math.round(result.net_interest), 100000);
    assert.equal(result.optimality_proven, true);
  });

  test(name + " finds reinvestment gains that exceed simple interest at the best rate", () => {
    const result = run(Strategy, { options: [option("6m", "6m", 10), option("1m", "1m", 9.95)] });
    assert.equal(result.bookings.length, 12);
    assert.ok(result.net_interest > 104000, "twelve reinvested months must beat two six-month FDs");
  });
}

test("optimistic growth covers early principal returned by installment FDs", () => {
  const start = parseISODate("2027-01-01"), end = parseISODate("2028-01-01");
  const cumulative = option("cumulative", "12m", 10);
  const installment = option("installment", "12m", 10, { payout_type: "installment", payout_period_str: "1m" });
  assert.equal(maximumGrowthRate([cumulative], start, end, false, false), 0.1);
  const rate = maximumGrowthRate([cumulative, installment], start, end, false, false);
  const presentValue = installment.generateCashFlows(1, start, false, false)
    .reduce((total, flow) => total + flow.amount * Math.exp(-rate * (flow.date - start) / 86_400_000 / 365), 0);
  assert.ok(rate > 0.17);
  assert.ok(presentValue <= 1);
});

test("splitting a payout across its sources never rounds a component below zero", () => {
  const booked = { principal: 50, uncredited_interest: 50, counted_interest: 0 };
  const split = new BalanceProvenance(["main"]).allocateBookedPrincipal(booked, 0.01, 100);
  assert.deepEqual(split, { principal: 0.01, uncredited_interest: 0, counted_interest: 0 });
});

test("Absolute R executes its best plan when installment payouts split unevenly", () => {
  const at = (bank_id, extra) => ({ bank_id, bank_key: bank_id, ...extra });
  const monthly = { payout_type: "installment", payout_period_str: "1m" };
  const result = run(AbsoluteStrategy, {
    end: "2027-08-15",
    options: [
      option("2m installment", "2m", 6.12, at("BANK_A", { ...monthly, min_amount: 30000 })),
      option("7m periodic", "7m", 6.44, at("BANK_A", { payout_type: "periodic_interest", payout_period_str: "1m" })),
      option("4m installment", "4m", 9.73, at("BANK_B", monthly)),
      option("3m", "3m", 7.98, at("BANK_B", { min_amount: 30000 }))
    ],
    accounts: [
      new Account({ id: "main", bank_id: "BANK_A", bank_key: "BANK_A", balance: 50000 }),
      new Account({ id: "second", bank_id: "BANK_B", bank_key: "BANK_B", balance: 40000 })
    ],
    outflow_schedule: { "2027-03-05": [{ account_id: "main", amount: 25000, name: "bill", payment_policy: "best_effort" }] }
  });
  assert.deepEqual(result.search_diagnostics.result_selection.rejected_replays, []);
  assert.equal(result.search_diagnostics.result_selection.selected, "Absolute R");
});
