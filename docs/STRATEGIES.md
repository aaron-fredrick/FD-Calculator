# Strategy guide

FD Cal separates strategy documentation by simulation objective. Strategies are not assumed to be interchangeable across objectives.

## Scoped Range

All four currently supported strategies optimise the selected date range: maximise the portfolio outcome within the user's start and end dates, subject to cash-flow, liquidity, FD eligibility and transfer constraints.

| Strategy | Search method | Typical use | Optimality |
|---|---|---|---|
| **Greedy** | Immediate SPLIT / CONSOLIDATE / CARRY decisions. | Fast, deterministic baseline. | Heuristic; no proof |
| **GSS** | Recursive SPLIT / CONSOLIDATE planning with liquidity-aware waits. | Recursive scoped plans with interim investments. | Heuristic; no proof |
| **Absolute R** | Exhaustive branch-and-bound over the scoped decision space. | CLI-only exhaustive search and optimality proof on tractable scenarios. | Proven when search completes with valid bounds |
| **Absolute R+** | Exact search, Best value, payment matching, GSS and Greedy compared with a proven limit, then a beam search if a gap is left. | The recommended choice for almost every plan. | Proven when the plan reaches the limit; otherwise the largest possible gap is shown |

### Technical references

- [Greedy](strategies/GREEDY.md)
- [GSS](strategies/GSS.md)
- [Absolute R](strategies/ABSOLUTE.md)
- [Absolute R+](strategies/ABSOLUTE-PLUS.md)

### Scoped Range benchmark

See the [Scoped Range sensitivity benchmark](strategies/benchmarks.md#scoped-range) for the shared scenario, bank catalogues, graphs, findings and reproducibility details.

## Goal and ongoing plans

Goal mode finds the earliest date one account can hold a target balance. It runs the scoped strategies above on different end dates, so they behave exactly as they do for a fixed date range. See [Savings goal](strategies/goal-achievement.md).

With no end date, continuous mode compares repeating deposit patterns instead. See [Ongoing growth](strategies/continuous-growth.md). No benchmark data is published for either mode yet.


## Simulation boundary

The simulation runtime owns chronological event processing, actual account balances, FD cash flows and maturities, outflow settlement, transfer execution, result construction and finalisation. Strategies own hypothetical planning and decision selection. The runtime validates and executes their decisions.

Every run the engine executes has a start and end date. Goal and continuous modes choose the end date themselves. The final consolidation sweep occurs once after the scoped horizon completes.
