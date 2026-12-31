import { readFileSync, writeFileSync } from "node:fs";
import { parseCSV } from "../src/io/csv.js";
import { Account, FDOption, TransferFeeConfig } from "../src/core/models.js";
import { addPeriod, formatISODate } from "../src/core/dates.js";
import { SimulationEngine } from "../src/core/simulation.js";
import { GAMLStrategy } from "../src/strategies/gaml.js";
import { GreedyStrategy } from "../src/strategies/greedy.js";
import { runRangeSimulation } from "../src/strategies/plan-simulation.js";

const START = "2026-11-05";
// Long enough for the search limits to change the result. At 24 months every setting tied with Greedy.
const HORIZON_MONTHS = 42;
// The limits the web app starts with, including its time limit.
const APP_DEFAULTS = { beam_width: 256, max_local_branches: 128, max_decisions: 10000, time_limit_ms: 30000 };
const APP_DEFAULT_HORIZONS = [12, 24, 36, 48, 60];
const BANK_IDS = ["LK_DFCC_BANK", "LK_COMMERCIAL_BANK_OF_CEYLON", "LK_NATIONAL_DEVELOPMENT_BANK"];
const root = new URL("../", import.meta.url);
const read = path => readFileSync(new URL(path, root), "utf8");
const banks = new Map(parseCSV(read("data/banks/banks.csv")).map(row => [row.id, row]));
const index = new Map(parseCSV(read("data/fd_options/fd_options.csv")).map(row => [row.bank_id, row]));
const options = [];
for (const bankId of BANK_IDS) {
  const entry = index.get(bankId);
  const bankKey = entry.bank_key.toLowerCase();
  const minimum = ({ dfcc: 10000, commercial: 25000, ndb: 25000 })[bankKey] ?? 25000;
  options.push(...parseCSV(read("data/fd_options/" + entry.options_file)).map(row => new FDOption({
    label: row.name, period_str: row.period, annual_rate: Number(row.annual_rate),
    min_amount: row.min_amount ? Number(row.min_amount) : minimum,
    payout_type: row.payout_type || "cumulative", payout_period_str: row.payout_period || "",
    bank_key: bankKey, bank_id: bankId, is_efd: String(row.eFD).toLowerCase() === "true"
  })));
}
const accounts = BANK_IDS.map((bankId, i) => new Account({
  id: "account_" + (i + 1), bank_id: bankId, bank_key: index.get(bankId).bank_key,
  label: banks.get(bankId).name, balance: 100000, supports_efd: true
}));
const bankFees = Object.fromEntries(BANK_IDS.map(id => {
  const bank = banks.get(id);
  return [id.toUpperCase(), [Number(bank.intra_bank_transfer_fee || 0), Number(bank.domestic_inter_bank_transfer_fee || 25)]];
}));
const feeConfig = new TransferFeeConfig({ default_inter_bank_fee: 25, same_bank_fee: 0, bank_fees: bankFees });
const input = {
  options, start: START, end: formatISODate(addPeriod(START, HORIZON_MONTHS + "m")), accounts,
  inflow_account_id: accounts[0].id, consolidation_account_id: accounts[0].id,
  inflow_schedule: {}, outflow_schedule: {}, fee_config: feeConfig
};
const engine = new SimulationEngine();
const cases = [
  ...[32, 64, 96, 192, 256].map(beam_width => ({ sweep: "beam_width", value: beam_width, beam_width, max_local_branches: 48, max_decisions: 5000 })),
  ...[16, 32, 48, 96, 128].map(max_local_branches => ({ sweep: "local_branch_limit", value: max_local_branches, beam_width: 96, max_local_branches, max_decisions: 5000 })),
  ...[500, 1000, 2500, 5000, 10000].map(max_decisions => ({ sweep: "decision_cap", value: max_decisions, beam_width: 96, max_local_branches: 48, max_decisions }))
];
const results = [];
for (const settings of cases) {
  const strategy = new GAMLStrategy({ ait_enabled: true, ...settings });
  const started = performance.now();
  const result = engine.run(strategy, input);
  const duration_ms = Number((performance.now() - started).toFixed(2));
  if (!result.finalized || !result.valid || !Number.isFinite(result.net_interest_after_ait)) {
    throw new Error("Invalid GAML sensitivity result: " + JSON.stringify(settings));
  }
  const row = {
    sweep: settings.sweep, value: settings.value, beam_width: strategy.beam_width,
    max_local_branches: strategy.max_local_branches, max_decisions: strategy.max_decisions,
    net_interest: Number(result.net_interest_after_ait.toFixed(2)),
    final_value: Number(result.final_value_after_ait.toFixed(2)),
    expanded_states: result.search_diagnostics?.expanded_states ?? 0,
    beam_pruned: result.search_diagnostics?.beam_pruned ?? 0,
    local_combination_pruned: result.search_diagnostics?.local_combination_pruned ?? 0,
    optimality_proven: result.optimality_proven === true,
    duration_ms
  };
  results.push(row);
  process.stdout.write("GAML_SENSITIVITY_POINT=" + JSON.stringify(row) + "\n");
}
// Measure what app users get. The time limit makes these runs depend on the
// runner's speed, so they are kept apart from the deterministic sweeps above.
const appDefaultResults = APP_DEFAULT_HORIZONS.map(horizon_months => {
  const scenario = { ...input, end: formatISODate(addPeriod(START, horizon_months + "m")) };
  const greedy = engine.run(new GreedyStrategy({ ait_enabled: true }), scenario);
  const started = performance.now();
  const result = runRangeSimulation(scenario, {
    compound: false, actual_leap_year: true, ait_enabled: true, ait_rate: 0.1, gaml_settings: APP_DEFAULTS
  });
  const duration_ms = Number((performance.now() - started).toFixed(2));
  if (!result.finalized || !result.valid || !Number.isFinite(result.net_interest_after_ait)) {
    throw new Error("Invalid Absolute R+ result with app defaults at " + horizon_months + " months.");
  }
  const row = {
    sweep: "app_defaults", value: horizon_months,
    net_interest: Number(result.net_interest_after_ait.toFixed(2)),
    greedy_net_interest: Number(greedy.net_interest_after_ait.toFixed(2)),
    expanded_states: result.search_diagnostics?.expanded_states ?? 0,
    stop_reason: result.search_diagnostics?.budget_stop_reason ?? null,
    optimality_proven: result.optimality_proven === true,
    duration_ms
  };
  process.stdout.write("GAML_APP_DEFAULTS=" + JSON.stringify(row) + "\n");
  return row;
});
// Repeat the baseline scenario on the same Node process/runner. A warm-up run
// removes one-time JIT effects; seven measured runs provide a useful median
// and nearest-rank p95 without changing the financial sensitivity matrix.
const repeatSettings = { beam_width: 96, max_local_branches: 48, max_decisions: 5000 };
const runBaseline = () => engine.run(new GAMLStrategy({ ait_enabled: true, ...repeatSettings }), input);
const warmup = runBaseline();
if (!warmup.finalized || !warmup.valid) throw new Error("Absolute R+ timing warm-up was financially invalid.");
const repeatDurations = [];
let repeatResult = null;
for (let index = 0; index < 7; index++) {
  const strategy = new GAMLStrategy({ ait_enabled: true, ...repeatSettings });
  const started = performance.now();
  const result = engine.run(strategy, input);
  const duration_ms = Number((performance.now() - started).toFixed(2));
  if (!result.finalized || !result.valid || !Number.isFinite(result.net_interest_after_ait)) {
    throw new Error("Invalid repeated Absolute R+ timing result at sample " + (index + 1));
  }
  if (repeatResult && (
    Number(result.net_interest_after_ait.toFixed(2)) !== Number(repeatResult.net_interest_after_ait.toFixed(2)) ||
    Number(result.final_value_after_ait.toFixed(2)) !== Number(repeatResult.final_value_after_ait.toFixed(2))
  )) {
    throw new Error("Repeated baseline runs produced different financial results.");
  }
  repeatResult = result;
  repeatDurations.push(duration_ms);
  process.stdout.write("GAML_BASELINE_REPEAT=" + JSON.stringify({
    sample: index + 1, duration_ms,
    net_interest: Number(result.net_interest_after_ait.toFixed(2)),
    final_value: Number(result.final_value_after_ait.toFixed(2)),
    expanded_states: result.search_diagnostics?.expanded_states ?? 0
  }) + "\n");
}
const sortedDurations = [...repeatDurations].sort((a, b) => a - b);
const percentile = (values, p) => values[Math.max(0, Math.ceil(p * values.length) - 1)];
const repeatMeasurements = {
  warmup_runs: 1,
  measured_runs: repeatDurations.length,
  durations_ms: repeatDurations,
  median_ms: percentile(sortedDurations, 0.5),
  p95_ms: percentile(sortedDurations, 0.95),
  min_ms: sortedDurations[0],
  max_ms: sortedDurations.at(-1),
  financial_result_stable: true
};
const output = {
  generated_at: new Date().toISOString(), start_date: START,
  scenario: { horizon_months: HORIZON_MONTHS, capital_lkr: 300000, accounts: 3, banks: BANK_IDS, inflows: "none", efd_eligible: true, ait_enabled: true, compound: false },
  baseline: { beam_width: 96, max_local_branches: 48, max_decisions: 5000 },
  repeat_measurements: repeatMeasurements,
  app_defaults: { settings: APP_DEFAULTS, results: appDefaultResults },
  results
};
writeFileSync(new URL("docs/strategies/benchmarks/gaml-search-results.json", root), JSON.stringify(output, null, 2) + "\n");
process.stdout.write("GAML_SENSITIVITY_JSON=" + JSON.stringify(output) + "\n");
