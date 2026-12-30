import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { Account, FDOption, TransferFeeConfig } from "../../src/core/models.js";
import { runPlannedSimulation, runRangeSimulation } from "../../src/strategies/plan-simulation.js";
import { dateWithoutDeposits, planSummary } from "../../src/reporting/plan-summary.js";
import { axisLabels, planView } from "../../src/web/plan-view.js";

const option = (bank, fields) => new FDOption({ label: bank + " " + fields.period_str, bank_key: bank, bank_id: bank, is_efd: true, ...fields });
const options = [
  option("A", { period_str: "1m", annual_rate: 8, min_amount: 25000 }),
  option("B", { period_str: "100d", annual_rate: 11.25, min_amount: 10000 }),
  option("B", { period_str: "3m", annual_rate: 9.43, min_amount: 10000, payout_type: "periodic_interest", payout_period_str: "1m" })
];
const settings = { strategy: "gaml", compound: false, actual_leap_year: true, ait_enabled: true, ait_rate: 0.1, gaml_settings: { time_limit_ms: 5000 } };

function scenario({ start = "2027-01-30", end = "2027-08-30", months = 7, outflow_schedule = {}, label = "Savings", simulation = { mode: "scoped" } } = {}) {
  const dates = Array.from({ length: months }, (_, index) => new Date(Date.UTC(2027, index + 1, 15)).toISOString().slice(0, 10));
  const accounts = [
    new Account({ id: "a", bank_id: "A", bank_key: "A", label, balance: 0, supports_efd: true, efd_only: true }),
    new Account({ id: "b", bank_id: "B", bank_key: "B", label: "Other bank", balance: 0, supports_efd: true, efd_only: true })
  ];
  const input = {
    options, accounts, start: new Date(start), end: new Date(end), simulation, inflow_account_id: "a", consolidation_account_id: "a",
    inflow_schedule: Object.fromEntries(dates.map(date => [date, { a: 20000 }])), outflow_schedule,
    fee_config: new TransferFeeConfig({ default_inter_bank_fee: 25 })
  };
  return { input, config: { ...input, ...settings } };
}

test("steps list every deposit and transfer once, with amounts that match the plan", () => {
  const { input, config } = scenario();
  const result = runRangeSimulation(input, config);
  const { headline, deposits, steps } = planSummary(result, config);
  const actions = steps.flatMap(step => step.actions);
  assert.equal(deposits.length, result.bookings.length);
  assert.equal(actions.filter(action => action.text.startsWith("Open ")).length, result.bookings.length);
  const sent = Object.values(result.timeline).flat().filter(event => event.event_type === "transfer" && !/ received from /.test(event.label));
  const moves = actions.filter(action => action.text.startsWith("Move "));
  assert.ok(moves.length > 0 && moves.length === sent.length);
  assert.ok(moves.every(action => / from (Savings to Other bank|Other bank to Savings)$/.test(action.text)), moves.map(move => move.text).join("; "));
  assert.match(moves[0].detail, /costs 25\.00, so [\d,.]+ arrives/);
  const [putIn, earned] = headline.detail.match(/[\d,]+\.\d\d/g).map(text => Number(text.replaceAll(",", "")));
  const total = Number(headline.value.replace(/[^\d.]/g, ""));
  assert.ok(Math.abs(putIn + earned - total) < 0.011, "the headline must match its own sentence");
  assert.ok(Math.abs(total - result.closing_net_worth) < 0.05);
  assert.equal(steps[0].date, "2027-01-30");
  assert.match(steps[0].actions[0].text, /Leave your money/);
  assert.deepEqual(steps.map(step => step.date), steps.map(step => step.date).toSorted());
});

test("a goal is compared with saving the same money without deposits", () => {
  const { input, config } = scenario({ end: "2057-01-30", months: 60, simulation: { mode: "goal", goal: { metric: "account_balance", target: 500000 } } });
  assert.equal(dateWithoutDeposits(500000, config), "2029-02-15");
  assert.equal(dateWithoutDeposits(5_000_000, config), null);
  const result = runPlannedSimulation(input, config);
  const { headline } = planSummary(result, config);
  assert.match(headline.detail, /sooner than saving without FDs, which gets there on 15 February 2029/);
  const outflow = { "2027-05-15": [{ name: "Rent", account_id: "a", amount: 1, payment_policy: "strict" }] };
  assert.equal(dateWithoutDeposits(500000, { ...config, outflow_schedule: outflow }), undefined);
});

test("money in another account counts only after its transfer fee", () => {
  const { config } = scenario({ months: 1 });
  config.accounts[1].balance = 80000;
  assert.equal(dateWithoutDeposits(79975, config), "2027-01-30");
  assert.equal(dateWithoutDeposits(79976, config), "2027-02-15");
});

test("transfer fees are explained even when no deposit fits", () => {
  const { input, config } = scenario({ months: 0 });
  config.accounts[1].balance = 1000;
  const result = runRangeSimulation(input, config);
  const { headline } = planSummary(result, config);
  assert.equal(result.bookings.length, 0);
  assert.equal(headline.value, "LKR 975.00");
  assert.match(headline.detail, /You put in 1,000\.00\. No deposit fits .+ Transfer fees take 25\.00\.$/);
});

test("ongoing plans list no steps after the projection date", () => {
  const { input, config } = scenario({ end: "2028-01-30", months: 11, simulation: { mode: "continuous", continuous: { pattern: "auto" } } });
  const result = runPlannedSimulation(input, config);
  const { headline, steps } = planSummary(result, config);
  assert.ok(result.end_date > new Date("2028-01-30"));
  assert.ok(steps.every(step => step.date <= "2028-01-30"));
  assert.match(headline.lead, /30 January 2028/);
});

test("the plan view escapes account names and keeps amounts and dates out of attributes", () => {
  const { input, config } = scenario({ label: "<img src=x>" });
  const html = planView(runRangeSimulation(input, config), config);
  assert.doesNotMatch(html, /<img/);
  assert.match(html, /&lt;img src=x&gt;/);
  for (const [tag] of html.matchAll(/<[^>]+>/g)) assert.doesNotMatch(tag, /20\d\d|\d,\d{3}/, "session replay records attributes");
});

test("axis labels never crowd each other", () => {
  const texts = (start, end) => axisLabels(start, end).map(label => label.text);
  assert.deepEqual(texts("2027-01-30", "2027-06-30"), ["Feb", "Mar", "Apr", "May", "Jun"]);
  assert.deepEqual(texts("2027-01-30", "2030-06-30"), ["Feb 2027", "Feb 2028", "Feb 2029"]);
});

test("text and controls are readable in both themes", () => {
  const css = readFileSync(new URL("../../src/brand/tokens.css", import.meta.url), "utf8");
  const themes = [css.match(/:root\s*\{[\s\S]*?\}/)[0], css.match(/:root\[data-theme="light"\]\s*\{[\s\S]*?\}/)[0]];
  const channel = value => value <= 0.04045 ? value / 12.92 : ((value + 0.055) / 1.055) ** 2.4;
  const light = hex => [1, 3, 5].map(at => channel(parseInt(hex.slice(at, at + 2), 16) / 255)).reduce((sum, value, index) => sum + value * [0.2126, 0.7152, 0.0722][index], 0);
  const contrast = (a, b) => (Math.max(light(a), light(b)) + 0.05) / (Math.min(light(a), light(b)) + 0.05);
  for (const block of themes) {
    const color = name => block.match(new RegExp("--fd-color-" + name + ":\\s*(#[0-9a-f]{6})"))[1];
    for (const surface of ["bg", "panel", "panel-raised"]) {
      for (const text of ["text", "text-muted", "text-soft", "accent", "positive", "danger", "warning"]) {
        assert.ok(contrast(color(text), color(surface)) >= 4.5, text + " on " + surface + ": " + contrast(color(text), color(surface)).toFixed(2));
      }
    }
    assert.ok(contrast(color("on-action"), color("action")) >= 4.5);
    assert.ok(contrast(color("text"), color("accent-surface")) >= 4.5);
    assert.ok(contrast(color("control-border"), color("panel")) >= 3);
    for (let index = 1; index <= 6; index++) assert.ok(contrast(color("series-" + index), color("panel")) >= 3, "series " + index);
  }
});
