import test from "node:test";
import assert from "node:assert/strict";
import { Account, FDOption, TransferFeeConfig } from "../../src/core/models.js";
import { addPeriod, daysBetween, formatISODate, parseISODate } from "../../src/core/dates.js";
import { configurationForReport } from "../../src/core/simulation-modes.js";
import { formatSimulation } from "../../src/reporting/console.js";
import { generateHtmlReport } from "../../src/reporting/html.js";
import { runPlannedSimulation } from "../../src/strategies/plan-simulation.js";

const START = "2027-01-04";
const fd = (bank, period_str, annual_rate, min_amount = 1000, extra = {}) => new FDOption({
  label: bank + " " + period_str + " " + annual_rate, period_str, annual_rate, min_amount, bank_id: bank, bank_key: bank, ...extra
});
const account = (id, bank, balance) => new Account({ id, bank_id: bank, bank_key: bank, label: id, balance });

function plan({ target, options, accounts, strategy = "gaml", inflows = {}, outflows = {}, fee = 30, ait = true, time_limit_ms = 0 }) {
  const input = {
    options, accounts, start: START, inflow_account_id: accounts[0].id, consolidation_account_id: accounts[0].id,
    inflow_schedule: inflows, outflow_schedule: outflows, fee_config: new TransferFeeConfig({ default_inter_bank_fee: fee })
  };
  const config = {
    ...input, start: parseISODate(START), strategy, compound: false, actual_leap_year: true, ait_enabled: ait, ait_rate: 0.1,
    simulation: { mode: "goal", goal: { metric: "account_balance", target } }, inflow_summaries: [], outflow_summaries: [],
    gaml_settings: { beam_width: 64, max_local_branches: 32, max_decisions: 2000, time_limit_ms }, bank_registry: {}
  };
  return { config, result: runPlannedSimulation(input, config) };
}

/** Try every sequence of whole-balance deposits and return the first day the target is held. */
function exhaustiveGoalDay(options, balance, target, limit) {
  const start = parseISODate(START), seen = new Map();
  let best = Infinity;
  const visit = (date, cash) => {
    const day = daysBetween(start, date);
    if (cash + 0.005 >= target) { best = Math.min(best, day); return; }
    if ((seen.get(day) ?? -1) >= cash) return;
    seen.set(day, cash);
    for (const option of options) {
      const maturity = option.maturityDate(date);
      const end = daysBetween(start, maturity);
      if (cash < option.min_amount || end >= best || end > limit) continue;
      const flows = option.generateCashFlowComponentsAfterAIT(cash, date, 0.1, false, true);
      visit(maturity, Math.round((cash + flows[0].interest) * 100) / 100);
    }
  };
  visit(start, balance);
  return best;
}

test("the goal date matches an exhaustive search on small cases", () => {
  const catalogues = [
    [fd("A", "1m", 8), fd("A", "3m", 9.5), fd("A", "6m", 10)],
    [fd("A", "2m", 9), fd("A", "5m", 11), fd("A", "1y", 12)],
    [fd("A", "1m", 7), fd("A", "100d", 11), fd("A", "200d", 11.5, 105000)]
  ];
  for (const options of catalogues) for (const target of [101000, 104500, 108000, 113000]) {
    const { result } = plan({ target, options, accounts: [account("main", "A", 100000)] });
    assert.equal(result.goal_outcome.elapsed_days, exhaustiveGoalDay(options, 100000, target, 900), options[0].label + " → " + target);
  }
});

test("all money finishes in the one goal account, after transfer fees and tax", () => {
  const options = [fd("A", "3m", 8), fd("B", "3m", 12)];
  const { result } = plan({ target: 306000, options, accounts: [account("goal", "A", 100000), account("other", "B", 200000)] });
  const outcome = result.goal_outcome;
  assert.equal(outcome.account_id, "goal");
  assert.ok(outcome.actual >= 306000);
  assert.equal(result.accounts.goal.balance, outcome.actual);
  assert.equal(result.accounts.other.balance, 0);
  assert.ok(result.total_transfer_fees >= 30);
  assert.equal(formatISODate(result.end_date), outcome.achievement_date);
});

test("a goal already covered by today's money is reached on the start date", () => {
  const { result } = plan({ target: 50000, options: [fd("A", "1m", 8)], accounts: [account("main", "A", 100000)] });
  assert.equal(result.goal_outcome.elapsed_days, 0);
  assert.equal(result.bookings.length, 0);
  assert.equal(result.goal_outcome.earliest_proven, true);
});

test("inflows bring the goal forward and later outflows do not affect it", () => {
  const options = [fd("A", "1m", 8), fd("A", "6m", 10)];
  const accounts = () => [account("main", "A", 100000)];
  const alone = plan({ target: 110000, options, accounts: accounts() }).result.goal_outcome;
  const helped = plan({ target: 110000, options, accounts: accounts(), inflows: { "2027-03-04": { main: 8000 } } }).result.goal_outcome;
  assert.ok(helped.elapsed_days < alone.elapsed_days);
  const later = formatISODate(addPeriod(parseISODate(helped.achievement_date), "1d"));
  const spent = plan({
    target: 110000, options, accounts: accounts(), inflows: { "2027-03-04": { main: 8000 } },
    outflows: { [later]: [{ name: "Trip", account_id: "main", amount: 90000, payment_policy: "strict" }] }
  }).result.goal_outcome;
  assert.equal(spent.achievement_date, helped.achievement_date);
});

test("strict outflows before the goal are paid and delay it", () => {
  const options = [fd("A", "1m", 8), fd("A", "3m", 9)];
  const outflows = { "2027-02-10": [{ name: "Fees", account_id: "main", amount: 3000, payment_policy: "strict" }] };
  const { result } = plan({ target: 103000, options, accounts: [account("main", "A", 100000)], outflows });
  assert.equal(result.total_outflows_paid, 3000);
  assert.ok(result.goal_outcome.elapsed_days > 180);
});

test("a goal met only just before a small payment is still found", () => {
  // The payment leaves less than the smallest minimum deposit, so the balance never recovers.
  const options = [fd("A", "20d", 8, 100000), fd("A", "10d", 12, 100500)];
  for (const strategy of ["gaml", "greedy", "gss"]) {
    const { result } = plan({
      target: 101000, options, strategy, accounts: [account("main", "A", 100000)],
      outflows: { "2027-02-24": [{ name: "Phone", account_id: "main", amount: 1990, payment_policy: "strict" }] }
    });
    assert.equal(result.goal_outcome.achievement_date, "2027-02-23", strategy);
  }
});

test("a payment its own account could never make does not hold back the goal", () => {
  const options = [fd("A", "1m", 8), fd("B", "1m", 8)];
  const run = outflows => plan({
    target: 101000, options, accounts: [account("main", "A", 100000), account("empty", "B", 0)], outflows
  }).result.goal_outcome;
  for (const payment_policy of ["best_effort", "defer"]) {
    const outcome = run({ "2027-01-10": [{ name: "Gift", account_id: "empty", amount: 5000, payment_policy }] });
    assert.equal(outcome.achievement_date, run({}).achievement_date, payment_policy);
    assert.ok(outcome.earliest_proven, payment_policy);
  }
});

test("moving money away from an unpaid payment does not reach the goal sooner", () => {
  const options = [fd("A", "1m", 8), fd("B", "1m", 8)];
  const run = outflows => plan({
    target: 145000, options, accounts: [account("main", "A", 100000), account("other", "B", 50000)], outflows
  }).result.goal_outcome;
  assert.equal(run({}).elapsed_days, 0);
  const owed = run({ "2027-01-04": [{ name: "Gift", account_id: "other", amount: 20000, payment_policy: "best_effort" }] });
  assert.ok(owed.elapsed_days > 300);
});

test("each single strategy reaches the goal, never before the full comparison", () => {
  const options = [fd("A", "1m", 8), fd("A", "100d", 10), fd("B", "200d", 11.5), fd("B", "1y", 12)];
  const days = strategy => plan({
    target: 330000, options, strategy, accounts: [account("main", "A", 150000), account("other", "B", 150000)]
  }).result.goal_outcome.elapsed_days;
  const all = days("gaml");
  for (const strategy of ["greedy", "gss"]) assert.ok(all <= days(strategy), strategy);
  assert.throws(() => days("absolute"), /Goal mode supports/);
});

test("unreachable goals are explained instead of returning a plan", () => {
  const options = [fd("A", "1m", 8)];
  assert.throws(() => plan({ target: 1e9, options, accounts: [account("main", "A", 100000)] }), /cannot be reached within 30 years/);
  assert.throws(() => plan({
    target: 200000, options, accounts: [account("main", "A", 100000)], strategy: "greedy",
    outflows: { "2027-01-10": [{ name: "Rent", account_id: "main", amount: 500000, payment_policy: "strict" }] }
  }), /strict outflows cannot be paid/);
});

test("goal reports describe the balance goal and only the cash plans used", () => {
  const { config, result } = plan({ target: 104000, options: [fd("A", "3m", 9)], accounts: [account("main", "A", 100000)] });
  config.inflow_summaries = [{
    name: "Salary", amount: 10, type: "recurring", interval: "1m", account_id: "main", start_date: "2027-02-04",
    end_date: "2056-12-04", dates: ["2027-02-04", "2027-03-04", "2056-12-04"], occurrences: 3, total: 30
  }];
  const reported = configurationForReport(config, result);
  assert.equal(reported.inflow_summaries[0].total, 20);
  assert.equal(reported.inflow_summaries[0].end_date, "2027-03-04");
  const html = generateHtmlReport(result, reported);
  assert.match(html, /Goal reached · balance in main/);
  assert.doesNotMatch(html, /consolidation net interest/i);
  assert.match(formatSimulation(result, reported, "c", "o", { color: false }), /Goal Date\s+: \S*20\d\d-/);
});
