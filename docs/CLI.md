# Command-line interface

The CLI runs the shared JavaScript financial engine and supports all four **scoped date-range** strategies.

## Strategies

- **Absolute R** — exhaustive branch-and-bound search. CLI-only.
- **Absolute R+** — compares several methods with a proven limit, then uses a bounded beam search if a gap is left.
- **Greedy** — fast immediate-decision baseline.
- **GSS** — recursive scoped planner.

These strategies plan for the configured start and end dates. Goal and continuous modes choose their own dates; see below.

## Run

```bash
npm run cli -- --config ./config.json --strategy absolute-r
npm run cli -- --config ./config.json --strategy absolute-r-plus
npm run cli -- --config ./config.json --strategy greedy
npm run cli -- --config ./config.json --strategy gss
```

For compatibility, `absolute` remains an alias for `absolute-r`, and `absolute-plus` remains an alias for `absolute-r-plus`. The JSON strategy identifiers remain `absolute` and `gaml`; existing configuration files do not need to be renamed.

## Standard FDs and eFDs

Each account chooses which products it may use:

| Products used | `supports_efd` | `efd_only` |
|---|---|---|
| Standard FDs only | `false` | `false` |
| Standard and eFDs (default) | `true` | `false` |
| eFDs only | `true` | `true` |

Setting `efd_only` to `true` with `supports_efd` set to `false` is rejected. So is an eFDs-only account whose bank has no matching eFD.

## Absolute R+ settings

`gaml_settings` is the canonical configuration object. The historical aliases `gaml` and `strategy_settings.gaml` remain accepted.

| Setting | Default | Meaning |
|---|---:|---|
| `beam_width` | 256 | Maximum number of candidate states retained at each search layer. |
| `max_local_branches` | 128 | Maximum partial local-booking combinations retained during one state expansion. Set to null for exhaustive local combinations. |
| `max_decisions` | Unlimited | Optional cap on expanded search states. |
| `time_limit_ms` | 0 (unlimited) | Optional search time limit in milliseconds. Set it in the JSON file; there is no CLI flag. |

The web app starts with tighter limits: 10,000 expanded states and 30 seconds.

CLI flags override JSON values:

```bash
npm run cli -- --strategy absolute-r-plus --beam-width 512 --max-local-branches 256 --max-decisions 20000
npm run cli -- --strategy absolute-r-plus --max-local-branches none --max-decisions none
```

These settings affect only the beam search, which runs when more than 0.1% could still be gained. Absolute R+ always reports which method made the plan and the most any other plan could add. When the beam search made the plan, its state and pruning counts are shown too.

## GSS settings

The GSS recursion threshold defaults to 30 days. Override it with `--small-period-days N`. Short waits skip deeper future-goal subdivision while preserving scoped liquidity constraints.

## Goal and continuous modes

Set `simulation.mode` in the configuration and leave out `investment.end_date`.

- `"goal"` finds the earliest date the consolidation account holds `simulation.goal.target`. It supports `gaml` (default), `gss` and `greedy`. See [Savings goal](strategies/goal-achievement.md).
- `"continuous"` finds the best repeating pattern. `simulation.continuous` accepts an optional `pattern` and `projection`; `strategy` is not used. See [Ongoing growth](strategies/continuous-growth.md).

Both stop after 30 seconds unless `gaml_settings.time_limit_ms` is set (0 means no limit).
