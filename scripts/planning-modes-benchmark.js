/** Benchmark savings goals and ongoing growth. Usage: node scripts/planning-modes-benchmark.js [goal|growth] */
import { readFileSync, writeFileSync } from "node:fs";
import { parseCSV } from "../src/io/csv.js";
import { Account, FDOption, TransferFeeConfig } from "../src/core/models.js";
import { addPeriod, formatISODate, parseISODate } from "../src/core/dates.js";
import { CONTINUOUS_PATTERNS } from "../src/strategies/continuous-planner.js";
import { runPlannedSimulation } from "../src/strategies/plan-simulation.js";

const START = "2026-11-05";
const PROJECTION = "10y";
// Schedules run past every goal date and the projection, so payments never stop early.
const SCHEDULE_MONTHS = 120;
// The limits the web app starts with.
const SEARCH = { beam_width: 256, max_local_branches: 128, max_decisions: 10000, time_limit_ms: 30000 };
const BANK_IDS = ["LK_DFCC_BANK", "LK_COMMERCIAL_BANK_OF_CEYLON", "LK_NATIONAL_DEVELOPMENT_BANK"];
const FALLBACK_MINIMUM = { dfcc: 10000, commercial: 25000, ndb: 25000 };
const GOAL_STRATEGIES = [["Greedy", "greedy"], ["Absolute R+", "gaml"], ["GSS", "gss"]];

const root = new URL("../", import.meta.url);
const read = path => readFileSync(new URL(path, root), "utf8");
const round = (value, digits = 2) => Number(value.toFixed(digits));
const banks = new Map(parseCSV(read("data/banks/banks.csv")).map(row => [row.id, row]));
const index = new Map(parseCSV(read("data/fd_options/fd_options.csv")).map(row => [row.bank_id, row]));
const options = BANK_IDS.flatMap(bankId => {
  const key = index.get(bankId).bank_key.toLowerCase();
  return parseCSV(read("data/fd_options/" + index.get(bankId).options_file)).map(row => new FDOption({
    label: row.name, period_str: row.period, annual_rate: Number(row.annual_rate),
    min_amount: row.min_amount ? Number(row.min_amount) : FALLBACK_MINIMUM[key] ?? 25000,
    payout_type: row.payout_type || "cumulative", payout_period_str: row.payout_period || "",
    bank_key: key, bank_id: bankId, is_efd: String(row.eFD).toLowerCase() === "true"
  }));
});
const feeConfig = new TransferFeeConfig({
  default_inter_bank_fee: 25, same_bank_fee: 0,
  bank_fees: Object.fromEntries(BANK_IDS.map(id => [id.toUpperCase(), [
    Number(banks.get(id).intra_bank_transfer_fee || 0), Number(banks.get(id).domestic_inter_bank_transfer_fee || 25)
  ]]))
});

function scenario({ capital, inflow = 0, outflow = 0 }) {
  const accounts = BANK_IDS.map((bankId, position) => new Account({
    id: "account_" + (position + 1), bank_id: bankId, bank_key: index.get(bankId).bank_key,
    label: banks.get(bankId).name, balance: round(capital / BANK_IDS.length), supports_efd: true
  }));
  const id = accounts[0].id;
  const monthly = entry => Object.fromEntries(Array.from({ length: SCHEDULE_MONTHS }, (_, month) =>
    [formatISODate(addPeriod(START, (month + 1) + "m")), entry]));
  return {
    options, accounts, start: START, end: formatISODate(addPeriod(START, PROJECTION)),
    inflow_account_id: id, consolidation_account_id: id, fee_config: feeConfig,
    inflow_schedule: inflow ? monthly({ [id]: inflow }) : {},
    outflow_schedule: outflow
      ? monthly([{ name: "Monthly payment", account_id: id, amount: outflow, payment_policy: "strict" }]) : {}
  };
}

const run = (input, strategy, simulation) => {
  const started = performance.now();
  const result = runPlannedSimulation(input, {
    strategy, simulation, compound: false, actual_leap_year: true, ait_enabled: true, ait_rate: 0.1, gaml_settings: SEARCH
  });
  return { result, duration_ms: round(performance.now() - started) };
};

function goalRows() {
  const cases = [
    ...[325000, 350000, 400000, 450000, 500000, 600000].map(target =>
      ({ category: "goal_target_lkr", value: target, target, capital: 300000 })),
    ...[0, 10000, 20000, 30000, 40000, 50000].map(inflow =>
      ({ category: "goal_monthly_inflow_lkr", value: inflow, target: 600000, capital: 300000, inflow })),
    ...[0, 2000, 4000, 6000, 8000].map(outflow =>
      ({ category: "goal_monthly_outflow_lkr", value: outflow, target: 1700000, capital: 1500000, outflow }))
  ];
  return cases.flatMap(item => GOAL_STRATEGIES.map(([name, strategy]) => {
    const { result, duration_ms } = run(scenario(item), strategy,
      { mode: "goal", goal: { metric: "account_balance", target: item.target } });
    const outcome = result.goal_outcome;
    const earliest = Math.round((parseISODate(outcome.earliest_possible_date) - parseISODate(START)) / 86_400_000);
    return {
      category: item.category, value: item.value, strategy: name, capital: item.capital, target: item.target,
      monthly_inflow: item.inflow ?? 0, monthly_outflow: item.outflow ?? 0,
      days_to_goal: outcome.elapsed_days, achievement_date: outcome.achievement_date,
      days_above_limit: outcome.elapsed_days - earliest, earliest_proven: outcome.earliest_proven,
      final_balance: outcome.actual, bookings: result.bookings.length, duration_ms
    };
  }));
}

function growthRows() {
  const cases = [
    ...[25000, 100000, 300000, 1000000, 3000000].map(capital =>
      ({ category: "growth_capital_lkr", value: capital, capital })),
    ...[0, 10000, 20000, 30000, 40000, 50000].map(inflow =>
      ({ category: "growth_monthly_inflow_lkr", value: inflow, capital: 300000, inflow })),
    ...[0, 3000, 6000, 9000, 12000].map(outflow =>
      ({ category: "growth_monthly_outflow_lkr", value: outflow, capital: 1500000, outflow }))
  ];
  return cases.flatMap(item => Object.entries(CONTINUOUS_PATTERNS).map(([pattern, name]) => {
    const { result, duration_ms } = run(scenario(item), "gaml", { mode: "continuous", continuous: { pattern } });
    const outcome = result.continuous_outcome;
    return {
      category: item.category, value: item.value, strategy: name, capital: item.capital,
      monthly_inflow: item.inflow ?? 0, monthly_outflow: item.outflow ?? 0,
      annual_return_pct: round(outcome.annual_return * 100, 3),
      fastest_growth_pct: round(outcome.fastest_growth * 100, 3),
      projected_value: outcome.projected_value, bookings: result.bookings.length, duration_ms
    };
  }));
}

const studies = { goal: goalRows, growth: growthRows };
const selected = process.argv[2] ? [process.argv[2]] : Object.keys(studies);
for (const name of selected) {
  if (!studies[name]) throw new Error("Usage: node scripts/planning-modes-benchmark.js [goal|growth]");
  const results = studies[name]();
  for (const row of results) process.stdout.write("PLANNING_POINT=" + JSON.stringify(row) + "\n");
  writeFileSync(new URL("docs/strategies/benchmarks/" + name + "-results.json", root), JSON.stringify({
    generated_at: new Date().toISOString(), start_date: START, banks: BANK_IDS, accounts: BANK_IDS.length,
    ...(name === "growth" ? { projection: PROJECTION } : {}), search_limits: SEARCH, results
  }, null, 2) + "\n");
}
