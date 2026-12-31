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

Absolute R+ finds the most valuable plan for a **fixed start and end date**. It compares several planning methods, keeps the best plan, and checks it against a limit that no plan can beat. A slower beam search runs only when a noticeable gap is left.

**Implementation:** `src/strategies/range-planner.js` compares the methods. `src/strategies/absolute-plus.js` and `src/strategies/search-strategy-base.js` contain the beam search.

## How the plan is chosen

1. **Work out the limit.** This is the most any plan could be worth on the end date.
2. **Solve one pot of money exactly**, when no payments go in or out.
3. **Run the fast strategies:** Best value, GSS and Greedy. With payments out, Best value also runs with payment matching.
4. **Stop if the plan is proven**, meaning it is within LKR 1 of the limit.
5. **Run the beam search** if more than 0.1% could still be gained and time is left. Its plan is used only when it is better.

The report names the method that made the plan and says how much more any other plan could earn at most.

## The methods

These are established methods, adapted to fixed deposits.

| Part | Method | What it guarantees |
|---|---|---|
| Limit | Backward dynamic programming on a [flow over time with gains](https://link.springer.com/doi/10.1007/978-3-642-29116-6_21). Cash management has long been [modelled as a network](https://pubsonline.informs.org/doi/fpi/10.1287/mnsc.20.10.1350) this way | No plan can beat it. It leaves out some fees and minimum deposits, so it can be slightly too high |
| Exact search | Label-setting for [earliest arrival](https://econpapers.repec.org/RePEc:inm:oropre:v:17:y:1969:i:3:p:395-412): keep only the most cash possible for each account and day | The best plan for one funded account with no payments in or out, with minimums, fees and tax counted |
| Best value | Each day, make the choice worth most by the end date. Fixed fees are spread over the amount moved, similar to [slope scaling](https://econbiz.de/Record/a-solution-approach-to-the-fixed-charge-network-flow-problem-using-a-dynamic-slope-scaling-procedure-kim-dukwon/10006844895) | None on its own. The limit shows how good the plan is |
| Payment matching | [Cash-flow matching](https://en.wikipedia.org/wiki/Dedicated_portfolio_theory), used for pension and bond portfolios: deposits end just before each payment is due | None on its own. The limit shows how good the plan is |

Problems of this kind with fixed fees and minimum deposits are [NP-hard in general](https://arxiv.org/abs/1511.08179), so no fast method is known that always finds the best plan. This is why the plan is compared with a limit.

Payment matching works backwards to find the least cash needed on each day to make a payment. It then decides, for each strict payment, whether to fund it now, share a deposit with nearby payments to meet a minimum, or leave it for money that arrives later. It is used only for accounts whose payments are all strict, because flexible payments can be delayed.

## Beam search

1. Build a simulation context containing accounts, eligible FD products, cash-flow schedules, transfer fees and the scoped investment horizon.
2. Run Greedy to obtain a feasible incumbent.
3. Expand each retained search state into feasible local booking, consolidation and carry decisions.
4. Advance each candidate to the next relevant event date, including FD cash flows/maturities, inflows and outflows.
5. Score states using the scoped terminal-portfolio objective and retain a bounded frontier.
6. Compare the best retained path with the Greedy and GSS plans, and use GSS only when it is worth more. With a time limit, the GSS check counts towards it and is skipped when Greedy alone takes more than a quarter of it.
7. Emit the chosen plan as revision-bound session decisions. `SimulationRuntime` processes actual events and executes those decisions.

Scoped state identity, memoisation, terminal-value ranking, local ordering and root-strategy diversity remain the strategy's defining behaviour.

## Search controls

These settings affect only the beam search. The time limit covers the whole run, but is checked only between methods, so the fast strategies always finish.

| Setting | Default | Meaning |
|---|---:|---|
| `beam_width` | 256 | Maximum candidate states retained at each search layer. |
| `max_local_branches` | 128 | Maximum partial local-booking combinations retained during one state expansion. `null` disables this local limit. |
| `max_decisions` | Unlimited | Optional cap on expanded search states. |
| `time_limit_ms` | 0 (unlimited) | Optional search time limit in milliseconds. When it is reached, the best plan found so far is used. |

The web app starts with 10,000 expanded states and a 30-second limit.

These controls limit different parts of the search. Increasing a limit can improve the best result found, but may increase runtime and memory. A larger setting is not guaranteed to improve the result monotonically because search ordering and pruning effects remain.

## Optimality and limitations

`optimality_proven` is true when the plan is within LKR 1 of the limit. Otherwise `range_outcome.gap` is the most that any other plan could add. A gap does not mean a better plan exists, because the limit can be slightly too high.

The proof assumes today's rates stay the same until the end date.

When the beam search runs on its own, it reports a proof only if it finishes without a budget stop, beam pruning or local-combination pruning. Its diagnostics include expanded states, terminal leaves, bound and memo pruning, beam pruning, local-combination pruning, peak root strategy frontier, alternative leaf returns and effective settings.

## Benchmark and sensitivity

The following controlled experiment varies one beam search limit at a time, without the faster methods. All runs use the actual `SimulationEngine`, the repository's DFCC, Commercial Bank and NDB catalogues, and an identical scoped scenario:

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

The sweeps above use smaller limits than the web app so they stay repeatable. This chart runs the complete planner with the web app defaults (beam width 256, local branch limit 128, 10,000 states, 30 seconds) on plans of 12 to 60 months, next to Greedy.

<BenchmarkChart :rows="appDefaultRows" group-key="sweep" category="app_defaults" x-label="Horizon (months)" :metrics="appDefaultMetrics" />

Expanded states stay at zero when the beam search is not needed. If it runs, it can stop at the time limit, so a faster or slower computer may return a different plan.

### Reading the results

- Compare net interest with runtime. A larger limit is only worth its cost when net interest rises.
- Results do not always improve steadily, because pruning can drop a path that would have paid off later.
- In these sweeps, a run that stops at its state cap or time limit, or that prunes any candidates, does not prove its plan is the best possible.

The charts are rebuilt from the current bank data each time the docs are published. They cover one scenario and are not a universal tuning prescription. Re-run it with different horizons, inflows and bank/account mixes before choosing production defaults. Measurements were produced by the [Absolute R+ sensitivity runner](../../scripts/gaml-sensitivity.js).

## Diagnostics

The public display name is **Absolute R+**, where R denotes the scoped date range. The JSON strategy identifier remains `gaml`, and `gaml_settings`, `gaml` and the historical source module path remain supported for compatibility. The CLI accepts `absolute-r-plus` and the legacy `absolute-plus` alias.

## Runtime boundary

Absolute R+ emits revision-bound session decisions. Its hypothetical search state is not the authoritative simulation ledger. `SimulationRuntime` processes actual events, validates and executes decisions, and constructs the final result.

## Source map

| Concern | Implementation |
|---|---|
| Comparing methods, and the limit | `src/strategies/range-planner.js` |
| Exact search | `src/strategies/exact-plan.js` |
| Best value and its value tables | `src/strategies/best-value.js`, `src/strategies/cash-value.js` |
| Payment matching | `src/strategies/payment-matching.js` |
| Bounded search and frontier controls | `src/strategies/absolute-plus.js`, `src/strategies/search-strategy-base.js` |
| Authoritative event processing and decision execution | `src/core/simulation-runtime.js` |
| Sensitivity benchmark runner | `scripts/gaml-sensitivity.js` |
