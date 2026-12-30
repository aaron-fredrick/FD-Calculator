import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

const resultPath = new URL("../docs/strategies/benchmarks/results.json", import.meta.url);
const results = JSON.parse(readFileSync(resultPath, "utf8"));
const rows = results.results;
const strategies = ["Greedy", "Absolute R+", "GSS"];
const groups = new Map();

assert.ok(Array.isArray(rows), "Benchmark results must contain a results array.");
for (const row of rows) {
  assert.equal(typeof row.category, "string", "Every observation must have a category.");
  assert.ok(row.value !== undefined, "Every observation must have a scenario value.");
  assert.ok(strategies.includes(row.strategy), "Unexpected strategy: " + row.strategy);
  const key = row.category + "|" + row.value;
  groups.set(key, [...(groups.get(key) ?? []), row]);
}

assert.equal(rows.length, 324, "Expected 324 strategy observations.");
assert.equal(groups.size, 108, "Expected 108 distinct scenario points.");
for (const [key, group] of groups) {
  assert.deepEqual(
    group.map(row => row.strategy).sort(),
    [...strategies].sort(),
    key + " must include exactly one observation for each strategy."
  );
}

const values = category => [...new Set(
  rows.filter(row => row.category === category).map(row => Number(row.value))
)].sort((a, b) => a - b);
const sequence = (count, step, start = 0) => Array.from({ length: count }, (_, index) => start + index * step);

assert.deepEqual(values("horizon_months"), sequence(21, 3));
assert.deepEqual(values("inflow_monthly_amount_lkr"), sequence(21, 10000));
assert.deepEqual(values("outflow_monthly_amount_lkr"), sequence(21, 3000));
assert.deepEqual(values("inflow_duration_months"), sequence(12, 1, 1));
assert.deepEqual(values("outflow_duration_months"), sequence(12, 1, 1));

const cashFlowCategories = new Set([
  "inflow_monthly_amount_lkr",
  "inflow_duration_months",
  "outflow_monthly_amount_lkr",
  "outflow_duration_months"
]);
for (const row of rows.filter(row => cashFlowCategories.has(row.category))) {
  assert.equal(row.months, 24, "Cash-flow sweeps must run for 2 years.");
}
for (const row of rows.filter(row => row.category === "inflow_duration_months")) {
  assert.equal(row.inflow_amount, 100000, "Inflow duration sweep must hold monthly amount fixed.");
  assert.equal(row.inflow_duration_months, Number(row.value));
}
for (const row of rows.filter(row => row.category === "outflow_duration_months")) {
  assert.equal(row.outflow_amount, 100000, "Outflow duration sweep must hold monthly amount fixed.");
  assert.equal(row.outflow_duration_months, Number(row.value));
}
for (const row of rows.filter(row =>
  row.category.startsWith("outflow_") && row.valid === false && row.outflow_unpaid === null
)) {
  assert.equal(row.outflows_paid, null, "Unexecuted outflow totals must remain unmeasured.");
  assert.ok(Number.isFinite(row.outflow_scheduled_total), "Scheduled outflows must be reported separately.");
}

for (const category of ["outflow_monthly_amount_lkr", "outflow_duration_months"]) {
  const sweep = rows.filter(row => row.category === category);
  assert.ok(sweep.every(row => row.capital === 1500000), category + " must use the larger outflow portfolio.");
  const affordable = new Set(sweep.filter(row => row.valid).map(row => row.value)).size;
  assert.ok(affordable * 2 > new Set(sweep.map(row => row.value)).size, category + " must be affordable at most points.");
}

const searchResultsPath = new URL("../docs/strategies/benchmarks/gaml-search-results.json", import.meta.url);
const searchResults = JSON.parse(readFileSync(searchResultsPath, "utf8"));
assert.ok(searchResults && typeof searchResults === "object", "Absolute R+ search results must be valid JSON.");
assert.ok(Array.isArray(searchResults.results), "Absolute R+ search results must contain a results array.");
assert.equal(searchResults.results.length, 15, "Expected 15 Absolute R+ parameter observations.");
assert.deepEqual(searchResults.baseline, {
  beam_width: 96,
  max_local_branches: 48,
  max_decisions: 5000
});
assert.match(searchResults.start_date, /^\d{4}-\d{2}-\d{2}$/);
assert.equal(searchResults.scenario.horizon_months, 42);
assert.equal(searchResults.scenario.capital_lkr, 300000);
assert.equal(searchResults.scenario.accounts, 3);
assert.ok(Array.isArray(searchResults.scenario.banks));
assert.equal(searchResults.scenario.banks.length, 3);
assert.equal(new Set(searchResults.scenario.banks).size, 3);
assert.ok(searchResults.scenario.banks.every(bank => typeof bank === "string" && bank.length > 0));
const searchSweeps = {
  beam_width: [32, 64, 96, 192, 256],
  local_branch_limit: [16, 32, 48, 96, 128],
  decision_cap: [500, 1000, 2500, 5000, 10000]
};
for (const [sweep, expectedValues] of Object.entries(searchSweeps)) {
  const sweepRows = searchResults.results.filter(row => row.sweep === sweep);
  assert.equal(sweepRows.length, 5, sweep + " must contain five parameter observations.");
  assert.deepEqual(sweepRows.map(row => row.value), expectedValues);
}
for (const row of searchResults.results) {
  for (const field of [
    "beam_width", "max_local_branches", "max_decisions", "net_interest",
    "final_value", "expanded_states", "beam_pruned", "local_combination_pruned",
    "duration_ms"
  ]) {
    assert.ok(Number.isFinite(row[field]), "Absolute R+ result field " + field + " must be finite.");
  }
  assert.equal(typeof row.optimality_proven, "boolean");
  if (row.sweep === "beam_width") {
    assert.equal(row.beam_width, row.value);
    assert.equal(row.max_local_branches, 48);
    assert.equal(row.max_decisions, 5000);
  } else if (row.sweep === "local_branch_limit") {
    assert.equal(row.beam_width, 96);
    assert.equal(row.max_local_branches, row.value);
    assert.equal(row.max_decisions, 5000);
  } else if (row.sweep === "decision_cap") {
    assert.equal(row.beam_width, 96);
    assert.equal(row.max_local_branches, 48);
    assert.equal(row.max_decisions, row.value);
  } else {
    assert.fail("Unexpected Absolute R+ sweep: " + row.sweep);
  }
}

assert.deepEqual(searchResults.app_defaults.settings, {
  beam_width: 256, max_local_branches: 128, max_decisions: 10000, time_limit_ms: 30000
});
assert.deepEqual(searchResults.app_defaults.results.map(row => row.value), [12, 24, 36, 48, 60]);
for (const row of searchResults.app_defaults.results) {
  assert.ok(row.net_interest >= row.greedy_net_interest - 0.01, "Absolute R+ must not finish below Greedy.");
}
for (const sweep of Object.keys(searchSweeps)) {
  const outcomes = new Set(searchResults.results.filter(row => row.sweep === sweep).map(row => row.net_interest));
  if (outcomes.size === 1) console.warn("Note: " + sweep + " did not change net interest; consider another scenario.");
}

const planningStudies = {
  goal: { series: ["Absolute R+", "GSS", "Greedy"], fields: ["days_to_goal", "days_above_limit", "duration_ms"], sweeps: {
    goal_target_lkr: [325000, 350000, 400000, 450000, 500000, 600000],
    goal_monthly_inflow_lkr: sequence(6, 10000),
    goal_monthly_outflow_lkr: sequence(5, 2000)
  } },
  growth: { series: ["Best value", "Build up to better rates", "Reinvest payouts", "Roll at maturity"],
    fields: ["annual_return_pct", "fastest_growth_pct", "projected_value", "duration_ms"], sweeps: {
      growth_capital_lkr: [25000, 100000, 300000, 1000000, 3000000],
      growth_monthly_inflow_lkr: sequence(6, 10000),
      growth_monthly_outflow_lkr: sequence(5, 3000)
    } }
};
for (const [name, study] of Object.entries(planningStudies)) {
  const data = JSON.parse(readFileSync(new URL("../docs/strategies/benchmarks/" + name + "-results.json", import.meta.url), "utf8"));
  const points = Object.values(study.sweeps).flat().length;
  assert.equal(data.results.length, points * study.series.length, name + " benchmark has missing or extra results.");
  for (const [category, expected] of Object.entries(study.sweeps)) for (const value of expected) {
    const group = data.results.filter(row => row.category === category && row.value === value);
    assert.deepEqual(group.map(row => row.strategy).sort(), study.series, category + "|" + value + " must include every series once.");
    for (const row of group) for (const field of study.fields) assert.ok(Number.isFinite(row[field]), field + " must be finite.");
  }
}

console.log("Validated 324 strategy observations, 108 scenarios, 0–60m horizon, four 2-year cash-flow sweeps, 15 Absolute R+ parameter observations, and the savings goal and ongoing growth studies.");
