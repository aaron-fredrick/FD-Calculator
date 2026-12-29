# Absolute R+ — technical reference

<script setup>
import searchResults from './benchmarks/gaml-search-results.json'
const searchMetrics = [
  { key: 'net_interest', label: 'Net interest (LKR)', format: 'currency' },
  { key: 'expanded_states', label: 'Expanded states', format: 'number' },
  { key: 'duration_ms', label: 'Runtime (ms)', format: 'number' },
  { key: 'beam_pruned', label: 'Beam-pruned states', format: 'number' },
  { key: 'local_combination_pruned', label: 'Local combinations pruned', format: 'number' }
]
const appDefaultMetrics = [
  { key: 'net_interest', label: 'Net interest (LKR)', format: 'currency' },
  { key: 'duration_ms', label: 'Runtime (ms)', format: 'number' }
]
const appDefaultRows = searchResults.app_defaults.results.flatMap(row => [
  { ...row, strategy: 'Absolute R+' },
  { sweep: row.sweep, value: row.value, strategy: 'Greedy', net_interest: row.greedy_net_interest }
])
</script>

## Overview

Absolute R+ is the bounded, layered search strategy for the **scoped date-range objective**. It shares the search transition model with Absolute R but applies explicit limits to frontier breadth, local booking combinations and optionally expanded states.

**Implementation:** `src/strategies/absolute-plus.js` (legacy module path retained for compatibility) and `src/strategies/search-strategy-base.js`.

## Planning model

1. Build a simulation context containing accounts, eligible FD products, cash-flow schedules, transfer fees and the scoped investment horizon.
2. Run Greedy to obtain a feasible incumbent.
3. Expand each retained search state into feasible local booking, consolidation and carry decisions.
4. Advance each candidate to the next relevant event date, including FD cash flows/maturities, inflows and outflows.
5. Score states using the scoped terminal-portfolio objective and retain a bounded frontier.
6. Compare the best retained path with the Greedy and GSS plans, and use GSS only when it is worth more. Absolute R+ therefore never finishes below either one when that plan is valid under its own settings. With a time limit, the GSS check counts towards it and is skipped when Greedy alone takes more than a quarter of it.
7. Emit the chosen plan as revision-bound session decisions. `SimulationRuntime` processes actual events and executes those decisions.

Scoped state identity, memoisation, terminal-value ranking, local ordering and root-strategy diversity remain the strategy's defining behaviour.

## Search controls

| Setting | Default | Meaning |
|---|---:|---|
| `beam_width` | 256 | Maximum candidate states retained at each search layer. |
| `max_local_branches` | 128 | Maximum partial local-booking combinations retained during one state expansion. `null` disables this local limit. |
| `max_decisions` | Unlimited | Optional cap on expanded search states. |
| `time_limit_ms` | 0 (unlimited) | Optional search time limit in milliseconds. When it is reached, the best plan found so far is used. |

The web app starts with 10,000 expanded states and a 30-second limit.

These controls limit different parts of the search. Increasing a limit can improve the best result found, but may increase runtime and memory. A larger setting is not guaranteed to improve the result monotonically because search ordering and pruning effects remain.

## Optimality and limitations

Absolute R+ reports `optimality_proven` only when the search completes without a decision-budget stop, beam pruning or local-combination pruning. Otherwise, the result is the best feasible path found within the configured bounds, not a proof of global optimality.

Diagnostics include expanded states, terminal leaves, bound and memo pruning, beam pruning, local-combination pruning, peak root strategy frontier, alternative leaf returns and effective settings.

## Benchmark and sensitivity

The following controlled experiment varies one Absolute R+ search limit at a time. All runs use the actual `SimulationEngine`, the repository's DFCC, Commercial Bank and NDB catalogues, and an identical scoped scenario:

- Start: 5 November 2026; horizon: 42 months. Shorter plans often tie with Greedy whatever the settings, so they say little about the limits.
- LKR 300,000 starting capital across three accounts at DFCC, Commercial Bank and NDB.
- No inflows or outflows; eFD eligible; AIT enabled at 10%; simple interest.
- Baseline controls: beam width 96, local branch limit 48, decision cap 5,000.

The interactive charts let you switch between net interest after AIT and fees, expanded search states, beam/local pruning counts and measured runtime. Runtime is specific to the CI runner; it is useful for relative cost within this run, not as a hardware-independent benchmark. Full raw results: [Absolute R+ search results](./benchmarks/gaml-search-results.json).

### Beam width

<BenchmarkChart :rows="searchResults.results" group-key="sweep" category="beam_width" x-label="Beam width" series-name="Absolute R+" :metrics="searchMetrics" />

### Local branch limit

<BenchmarkChart :rows="searchResults.results" group-key="sweep" category="local_branch_limit" x-label="Local branch limit" series-name="Absolute R+" :metrics="searchMetrics" />

### Expanded-state decision cap

<BenchmarkChart :rows="searchResults.results" group-key="sweep" category="decision_cap" x-label="Decision cap" series-name="Absolute R+" :metrics="searchMetrics" />

### App defaults

The sweeps above use smaller limits than the web app so they stay repeatable. This chart runs the web app defaults (beam width 256, local branch limit 128, 10,000 states, 30 seconds) on plans of 12 to 60 months, next to Greedy.

<BenchmarkChart :rows="appDefaultRows" group-key="sweep" category="app_defaults" x-label="Horizon (months)" :metrics="appDefaultMetrics" />

These runs can stop at the time limit, so a faster or slower computer may return a different plan.

### Reading the results

- Compare net interest with runtime. A larger limit is only worth its cost when net interest rises.
- Results do not always improve steadily, because pruning can drop a path that would have paid off later.
- A run that stops at its state cap or time limit, or that prunes any candidates, does not prove its plan is the best possible.

The charts are rebuilt from the current bank data each time the docs are published. They cover one scenario and are not a universal tuning prescription. Re-run it with different horizons, inflows and bank/account mixes before choosing production defaults. Measurements were produced by the [Absolute R+ sensitivity runner](../../scripts/gaml-sensitivity.js).

## Diagnostics

The public display name is **Absolute R+**, where R denotes the scoped date range. The JSON strategy identifier remains `gaml`, and `gaml_settings`, `gaml` and the historical source module path remain supported for compatibility. The CLI accepts `absolute-r-plus` and the legacy `absolute-plus` alias.

## Runtime boundary

Absolute R+ emits revision-bound session decisions. Its hypothetical search state is not the authoritative simulation ledger. `SimulationRuntime` processes actual events, validates and executes decisions, and constructs the final result.

## Source map

| Concern | Implementation |
|---|---|
| Bounded search and frontier controls | `src/strategies/absolute-plus.js`, `src/strategies/search-strategy-base.js` |
| Authoritative event processing and decision execution | `src/core/simulation-runtime.js` |
| Sensitivity benchmark runner | `scripts/gaml-sensitivity.js` |
