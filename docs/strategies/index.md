# Strategy documentation

FD Cal documents strategy behaviour separately for each simulation objective.

## Scoped Range

The supported strategies optimise the selected start and end dates. Their current objective, trade-offs and optimality limits are summarised in the [strategy guide](/STRATEGIES#scoped-range).

### Technical references

- [Greedy](/strategies/GREEDY) — local SPLIT/CONSOLIDATE/CARRY decisions and option-selection rules.
- [GSS](/strategies/GSS) — recursive scoped planning, liquidity-aware waiting and candidate ordering.
- [Absolute R](/strategies/ABSOLUTE) — exhaustive scoped branch-and-bound search and optimality proof conditions.
- [Absolute R+](/strategies/ABSOLUTE-PLUS) — compares every method with a proven limit, then searches further if needed.

### Benchmark

- [Scoped Range benchmark](/strategies/benchmarks#scoped-range) — measured net-interest response to horizon, capital, account/bank diversity, inflows and eFD eligibility.

## Savings goal

- [Savings goal](/strategies/goal-achievement) — finds the earliest date one account can hold a target amount.

## Ongoing growth

- [Ongoing growth](/strategies/continuous-growth) — finds the most profitable deposit pattern to repeat, with no end date.

No benchmark data is published for these two modes yet.

## Architecture

- [Codebase map](/reference/CODEBASE) — where strategy implementations fit into the application architecture.
