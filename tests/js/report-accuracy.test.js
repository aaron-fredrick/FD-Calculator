import test from "node:test";
import assert from "node:assert/strict";
import { Account, FDOption, TransferFeeConfig } from "../../src/core/models.js";
import { SimulationEngine } from "../../src/core/simulation.js";
import { GreedyStrategy } from "../../src/strategies/greedy.js";
import { buildAccountChart } from "../../src/reporting/html.js";
import { xirr } from "../../src/reporting/xirr.js";

const X = { label: "X 1y", period_str: "12m", annual_rate: 10, min_amount: 1000, bank_id: "X" };
const Y = { label: "Y 6m", period_str: "6m", annual_rate: 5, min_amount: 1000, bank_id: "Y" };
const simulate = ({ accounts, options = [X], inflows = {} }) => new SimulationEngine().run(
  new GreedyStrategy({ ait_enabled: true }), {
    options: options.map(option => new FDOption(option)), start: "2027-01-01", end: "2028-01-01",
    accounts: accounts.map(account => new Account(account)), inflow_account_id: "a",
    consolidation_account_id: "a", inflow_schedule: inflows, outflow_schedule: {},
    fee_config: new TransferFeeConfig({ default_inter_bank_fee: 30 })
  });
const near = (actual, expected) => assert.ok(Math.abs(actual - expected) < 0.001, actual + " is not " + expected);

test("annual return is reported when a scenario has no cash flows", () => {
  near(xirr(simulate({ accounts: [{ id: "a", bank_id: "X", balance: 100000 }] })), 9);
});

test("annual return counts opening balances from the start date, not the first cash flow", () => {
  const result = simulate({
    accounts: [{ id: "a", bank_id: "X", balance: 100000 }], inflows: { "2027-11-01": { a: 1000 } }
  });
  near(xirr(result), 8.986);
});

test("annual return separates opening balances from a deposit and withdrawal on the same day", () => {
  const event = (event_type, on_date, amount) => ({ event_type, on_date, amount });
  near(xirr({
    start_date: "2027-01-01", end_date: "2028-01-01", total_principal: 1500, final_value: 1600,
    total_outflows_paid: 500,
    timeline: { 20270101: [event("inflow", "2027-01-01", 500), event("outflow", "2027-01-01", -500)] }
  }), 10);
});

test("account chart subtracts each transfer fee once", () => {
  const result = simulate({
    options: [X, Y],
    accounts: [{ id: "a", bank_id: "X", balance: 100000 }, { id: "b", bank_id: "Y", balance: 100000 }]
  });
  assert.ok(result.total_transfer_fees > 0);
  const chart = buildAccountChart(result, { consolidation_account_id: "a" }, "2027-01-01", "2028-01-01", { a: 100000, b: 100000 });
  for (const series of chart.accounts) {
    near(series.points.at(-1).y, Math.round(result.accounts[series.accountId].balance * 100) / 100);
    assert.ok(series.points.every(point => point.y >= 0));
  }
});
