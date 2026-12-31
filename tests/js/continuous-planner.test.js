import test from "node:test";
import assert from "node:assert/strict";
import { Account, FDOption, TransferFeeConfig } from "../../src/core/models.js";
import { parseISODate } from "../../src/core/dates.js";
import { formatSimulation } from "../../src/reporting/console.js";
import { generateHtmlReport } from "../../src/reporting/html.js";
import { effectiveAnnualYield } from "../../src/strategies/cash-value.js";
import { planContinuous } from "../../src/strategies/continuous-planner.js";

const START = "2027-01-04";
const fd = (bank, period_str, annual_rate, min_amount = 1000, extra = {}) => new FDOption({
  label: bank + " " + period_str + " " + annual_rate, period_str, annual_rate, min_amount, bank_id: bank, bank_key: bank, ...extra
});
const account = (id, bank, balance) => new Account({ id, bank_id: bank, bank_key: bank, label: id, balance });
const plan = ({ options, accounts, end = "2037-01-04", inflows = {}, outflows = {}, fee = 30, ...rest }) => planContinuous({
  input: {
    options, accounts, start: START, end, inflow_account_id: accounts[0].id, consolidation_account_id: accounts[0].id,
    inflow_schedule: inflows, outflow_schedule: outflows, fee_config: new TransferFeeConfig({ default_inter_bank_fee: fee })
  }, settings: { ait_enabled: true, ait_rate: 0.1, actual_leap_year: false }, ...rest
});

test("effective yield reflects reinvestment, tax and payout timing", () => {
  const start = parseISODate(START), terms = { ait_rate: 0.1, actual_leap_year: false };
  assert.ok(Math.abs(effectiveAnnualYield(fd("A", "365d", 10), start, terms) - 0.09) < 1e-6);
  assert.ok(Math.abs(effectiveAnnualYield(fd("A", "73d", 10), start, terms) - (1.018 ** 5 - 1)) < 1e-6);
  const fiveYears = effectiveAnnualYield(fd("A", "1825d", 13), start, terms);
  assert.ok(Math.abs(fiveYears - (1.585 ** 0.2 - 1)) < 1e-6);
  const monthly = effectiveAnnualYield(fd("A", "1y", 10, 1000, { payout_type: "periodic_interest", payout_period_str: "1m" }), start, terms);
  assert.ok(monthly > 0.09 && monthly < 0.095);
});

test("a shorter deposit wins when repeating it beats a higher headline rate", () => {
  const { continuous_outcome: outcome } = plan({
    options: [fd("A", "1825d", 13), fd("A", "200d", 11.5), fd("A", "1m", 8)], accounts: [account("main", "A", 100000)]
  });
  assert.equal(outcome.steps[0].option, "A 200d 11.5");
  assert.ok(Math.abs(outcome.annual_return - outcome.steps[0].effective_annual_yield) < 0.0005);
});

test("the chosen pattern is at least as good as repeating any single deposit", () => {
  const options = [fd("A", "1m", 9), fd("A", "3m", 10), fd("A", "6m", 10.4), fd("A", "1y", 11), fd("A", "2y", 11.8), fd("A", "5y", 13)];
  const value = products => plan({ options: products, accounts: [account("main", "A", 250000)] }).continuous_outcome.projected_value;
  const all = value(options);
  for (const option of options) assert.ok(all >= value([option]), option.label);
});

test("accounts only use products from their own bank, and money moves when it pays", () => {
  const options = [fd("A", "6m", 8), fd("B", "6m", 11)];
  const rich = plan({ options, accounts: [account("a", "A", 500000), account("b", "B", 0)] });
  assert.ok(rich.bookings.every(booking => booking.account_id === "b"));
  for (const booking of rich.bookings) assert.equal(booking.option.bank_id, booking.bank_id);
  const costly = plan({ options, accounts: [account("a", "A", 5000), account("b", "B", 0)], fee: 2000 });
  assert.ok(costly.bookings.every(booking => booking.account_id === "a"));
});

test("money waits for a better rate when that earns more", () => {
  const inflows = Object.fromEntries(Array.from({ length: 24 }, (_, index) =>
    [new Date(Date.UTC(2027, 1 + index, 4)).toISOString().slice(0, 10), { main: 30000 }]));
  const options = [fd("A", "2y", 6, 10000), fd("A", "1m", 5, 10000), fd("A", "1y", 14, 60000)];
  const { continuous_outcome: outcome } = plan({ options, accounts: [account("main", "A", 0)], inflows, end: "2032-01-04" });
  const value = key => outcome.compared.find(item => item.pattern === key).value;
  assert.ok(value("build_up") > value("maturity_roll"));
  assert.ok(value("best_value") >= value("build_up"));
});

test("strict outflows are paid and impossible ones are explained", () => {
  const options = [fd("A", "6m", 10), fd("B", "6m", 12)];
  const outflows = { "2029-05-01": [{ name: "Car", account_id: "a", amount: 80000, payment_policy: "strict" }] };
  const result = plan({ options, accounts: [account("a", "A", 100000), account("b", "B", 100000)], outflows });
  assert.equal(result.total_outflows_paid, 80000);
  assert.equal(result.outstanding_liabilities, 0);
  outflows["2029-05-01"][0].amount = 900000;
  assert.throws(() => plan({ options, accounts: [account("a", "A", 100000)], outflows }), /No repeating pattern can pay/);
});

test("the choice does not depend on where deposits stand on the projection date", () => {
  const options = [fd("A", "200d", 11.5), fd("A", "1y", 11.2)];
  for (const end of ["2036-09-01", "2037-01-04", "2037-05-20"]) {
    const { continuous_outcome: outcome } = plan({ options, accounts: [account("main", "A", 100000)], end });
    assert.equal(outcome.steps[0].option, "A 200d 11.5", end);
  }
});

test("growth never passes the fastest possible, and one large account comes close to it", () => {
  const options = [fd("A", "1m", 9), fd("A", "200d", 11.5), fd("A", "1y", 11.6), fd("A", "5y", 12)];
  const { continuous_outcome: outcome } = plan({ options, accounts: [account("main", "A", 1000000)], end: "2057-01-04" });
  assert.ok(outcome.annual_return <= outcome.fastest_growth + 1e-4);
  assert.ok(outcome.annual_return >= outcome.fastest_growth - 2e-4);
});

test("no deposit opens after the projection date and every open one matures in the report", () => {
  const result = plan({ options: [fd("A", "7m", 10)], accounts: [account("main", "A", 100000)], end: "2032-01-04" });
  assert.ok(result.bookings.every(booking => booking.start < new Date("2032-01-04") && booking.end <= result.end_date));
  assert.deepEqual(result.continuous_outcome.checkpoints.map(item => item.years), [1, 3, null]);
  assert.ok(result.final_value >= result.continuous_outcome.projected_value);
});

test("continuous reports show the pattern and its comparison", () => {
  const accounts = [account("main", "A", 100000)];
  const result = plan({ options: [fd("A", "7m", 10)], accounts });
  const config = {
    start: START, end: "2037-01-04", accounts, consolidation_account_id: "main", ait_enabled: true, ait_rate: 0.1,
    fee_config: new TransferFeeConfig(), inflow_summaries: [], outflow_summaries: [], bank_registry: {}
  };
  const html = generateHtmlReport(result, config);
  assert.match(html, /Best repeating pattern · Best value/);
  assert.match(html, /Patterns compared/);
  assert.match(formatSimulation(result, config, "c", "o", { color: false }), /CONTINUOUS PLAN/);
  assert.throws(() => plan({ options: [fd("A", "7m", 10)], accounts, pattern: "other" }), /Unknown continuous pattern/);
});
