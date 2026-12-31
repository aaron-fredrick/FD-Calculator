# Strategy benchmarks

<script setup>
import benchmarkResults from './benchmarks/results.json'
import goalResults from './benchmarks/goal-results.json'
import growthResults from './benchmarks/growth-results.json'

const goalMetrics = [
  { key: 'days_to_goal', label: 'Days to reach the goal', format: 'number' },
  { key: 'days_above_limit', label: 'Days after the earliest possible date', format: 'number' },
  { key: 'duration_ms', label: 'Runtime (ms)', format: 'number' },
  { key: 'bookings', label: 'Bookings', format: 'number' }
]
const growthMetrics = [
  { key: 'annual_return_pct', label: 'Yearly return (%)', format: 'percent' },
  { key: 'projected_value', label: 'Value after 10 years (LKR)', format: 'currency' },
  { key: 'duration_ms', label: 'Runtime (ms)', format: 'number' },
  { key: 'bookings', label: 'Bookings', format: 'number' }
]

// Every sentence with a result is worked out from the published data.
const byScenario = rows => {
  const groups = new Map()
  for (const row of rows) {
    const key = row.category + '|' + row.value
    groups.set(key, { ...groups.get(key), [row.strategy]: row })
  }
  return [...groups.values()]
}
const range = byScenario(benchmarkResults.results).map(group => {
  const others = [group.Greedy, group.GSS].filter(row => row.valid).map(row => row.net_interest)
  const best = group['Absolute R+']
  return { best, only: best.valid && !others.length, gain: others.length ? best.net_interest - Math.max(...others) : null }
})
const rangeSummary = {
  total: range.length,
  better: range.filter(item => item.gain > 0.5).length,
  same: range.filter(item => item.gain !== null && Math.abs(item.gain) <= 0.5).length,
  worse: range.filter(item => item.gain !== null && item.gain < -0.5).length,
  only: range.filter(item => item.only).length,
  proven: range.filter(item => item.best.optimality_proven).length
}
const goals = byScenario(goalResults.results).map(group => ({
  best: group['Absolute R+'],
  saved: Math.min(group.Greedy.days_to_goal, group.GSS.days_to_goal) - group['Absolute R+'].days_to_goal
}))
const goalSummary = {
  total: goals.length,
  earlier: goals.filter(item => item.saved > 0).length,
  same: goals.filter(item => item.saved === 0).length,
  later: goals.filter(item => item.saved < 0).length,
  mostSaved: Math.max(...goals.map(item => item.saved)),
  proven: goals.filter(item => item.best.earliest_proven).length,
  furthest: Math.max(...goals.map(item => item.best.days_above_limit))
}
const spread = Math.max(...byScenario(growthResults.results).map(group => {
  const returns = Object.values(group).map(row => row.annual_return_pct)
  return Math.max(...returns) - Math.min(...returns)
}))
const lowestGrowth = Math.min(...growthResults.results.map(row => row.annual_return_pct))
const highestGrowth = Math.max(...growthResults.results.map(row => row.annual_return_pct))
const growthLimit = Math.max(...growthResults.results.map(row => row.fastest_growth_pct))
</script>

FD Cal plans for three things, and each has its own benchmark: a [fixed end date](#scoped-range), a [savings goal](#savings-goal) and [ongoing growth](#ongoing-growth).

| Planning for | Result |
|---|---|
| Fixed end date | Across {{ rangeSummary.total }} scenarios, Absolute R+ earned more than both Greedy and GSS in {{ rangeSummary.better }}, the same as the better one in {{ rangeSummary.same }} and less in {{ rangeSummary.worse }}. In {{ rangeSummary.only }}, only Absolute R+ could make every payment. |
| Savings goal | Across {{ goalSummary.total }} scenarios, Absolute R+ was earlier than both in {{ goalSummary.earlier }}, on the same date as the better one in {{ goalSummary.same }} and later in {{ goalSummary.later }}. It saved up to {{ goalSummary.mostSaved }} days. |
| Ongoing growth | Patterns earned {{ lowestGrowth.toFixed(2) }}% to {{ highestGrowth.toFixed(2) }}% a year. No repeated deposit can earn more than {{ growthLimit.toFixed(2) }}%. |

## Scoped Range

This study runs the repository's `SimulationEngine` with the three web strategies: **Greedy**, **Absolute R+** and **GSS**. Most sweeps vary one factor at a time; a separate capital × horizon matrix tests their interaction. Each strategy receives identical inputs at every scenario point.

The expanded dataset contains **324 strategy observations** across 108 scenario points, evaluated by all three strategies. The default chart metric is **net interest after AIT and transfer fees**, in LKR; interactive selectors also expose the difference vs Greedy, runtime, booking count, simulation validity and unpaid outflows where applicable. Net interest is not gross interest or final portfolio value. This is the scoped date-range study. All strategies receive the same selected start and end dates.

## Benchmark setup

| Parameter | Setting |
|---|---|
| Start date | 5 November 2026 |
| Investment horizon | 0–60 months in 3-month increments |
| Starting capital sweep | LKR 25,000; 100,000; 300,000; 1,000,000 |
| Account sweep | 1, 2 and 3 accounts, all at DFCC |
| Bank sweep | 1, 2 and 3 banks across a fixed 3-account portfolio |
| Cash inflows | 2-year monthly amount sweep (LKR 0–200,000, LKR 10,000 steps) and fixed LKR 100,000 paid monthly for 1–12 months |
| Cash outflows | LKR 1,500,000 starting capital; 2-year strict monthly amount sweep (LKR 0–60,000, LKR 3,000 steps) and fixed LKR 100,000 paid monthly for 1–12 months |
| eFD eligibility | Standard-only vs eFD-eligible accounts |
| AIT | Enabled at 10% |
| Interest calculation | Simple interest; actual leap-year day basis |
| Transfer fees | Bank-specific catalogue fees; applied to transfers and final sweep |

The base portfolio is LKR 300,000 across three accounts and three banks. The outflow sweeps use LKR 1,500,000, because with the base portfolio almost every withdrawal plan was unaffordable for every strategy. The horizon sweep runs from 0 to 60 months in 3-month steps. All four cash-flow sweeps use a fixed 24-month simulation horizon. Amount sweeps vary the recurring monthly amount while keeping monthly payments active for the full 24 months. Duration sweeps fix the monthly amount at LKR 100,000 and apply one payment per month for 1–12 consecutive months, beginning one month after the simulation start. Cash flows are applied to the first (DFCC) account. The capital/horizon matrix tests LKR 100,000, 300,000 and 1,000,000 at 6, 12 and 24 months. For the account-count sweep, all accounts use DFCC; for the bank-count sweep, the account count and total capital remain fixed.

## Bank product catalogues

The benchmark uses the product rows stored in the repository. This table is filled from the published benchmark data. All three catalogues come directly from the banks.

<table>
  <thead><tr><th>Bank</th><th>Product rows</th><th>Latest rate date stated by the bank</th></tr></thead>
  <tbody>
    <tr v-for="bank in benchmarkResults.banks" :key="bank.id">
      <td>{{ bank.name }}</td><td>{{ bank.options }}</td><td>{{ bank.source_effective_date ?? 'Not stated' }}</td>
    </tr>
  </tbody>
</table>

Sources: [DFCC rates](https://www.dfcc.lk/personal-banking/dfcc-leasing/rates-and-tariff?tab=fixed_deposits), [Commercial Bank rates](https://www.combank.lk/rates-tariff), [NDB deposit rates](https://www.ndbbank.com/rates/interest-rates-on-deposits).

Transfer fees follow the bank catalogue: DFCC LKR 30 inter-bank, Commercial Bank LKR 25, and NDB LKR 25; intra-bank transfers are configured at LKR 0. The DFCC fee source includes a note that its published amount conflicts with the CBSL digital CEFTS maximum, so verify the current channel tariff before treating the modelled fee as a live quote. Sources: [DFCC local payments](https://www.dfcc.lk/personal/local-payments), [Commercial Bank tariff](https://www.combank.lk/rates-tariff), [NDB general tariff](https://ndbbankweb.ndbbank.com/images/download/pdf/General_Tariff_-_English.pdf).

## Sensitivity graphs

Charts compare the same inputs across all three strategies. Hover points for exact values, switch metrics and toggle strategies. Full observations are available in [benchmark-results.json](./benchmarks/results.json).

### Investment horizon

<BenchmarkChart :rows="benchmarkResults.results" category="horizon_months" x-label="Horizon (months)" />

The sweep covers 0–60 months in 3-month steps.

### Starting capital

<BenchmarkChart :rows="benchmarkResults.results" category="starting_capital_lkr" x-label="Starting capital (LKR)" />

Capital is varied while the base horizon and portfolio remain fixed.

### Number of accounts

<BenchmarkChart :rows="benchmarkResults.results" category="account_count" x-label="Number of accounts" />

All accounts are at one bank here, so splitting the same capital across more accounts is not expected to improve the available rate. Small differences come from how each strategy moves and books the money.

### Number of banks

<BenchmarkChart :rows="benchmarkResults.results" category="bank_count" x-label="Number of banks" />

The capital is split evenly across the accounts, so adding a bank also moves money to that bank. This raises interest only when the added bank's rates make up for the transfer fees and for money leaving a better-paying bank. More banks is not always better.

### Cash inflows

**Monthly amount** — fixed monthly frequency for the full 24-month simulation, varied from LKR 0 to 200,000 in LKR 10,000 steps.

<BenchmarkChart :rows="benchmarkResults.results" category="inflow_monthly_amount_lkr" x-label="Monthly inflow (LKR)" :x-tick-step="20000" />

**Inflow duration** — fixed LKR 100,000 per month, paid monthly for 1–12 consecutive months within the 24-month simulation.

<BenchmarkChart :rows="benchmarkResults.results" category="inflow_duration_months" x-label="Inflow duration (months)" :x-tick-step="2" />

### eFD eligibility

<BenchmarkChart :rows="benchmarkResults.results" category="efd_eligibility" x-label="Eligibility" chart-type="bar" />

### Cash outflows

Strict outflows use the same two sweeps as inflows. They are due from the designated account and are not covered by balances in other accounts.

**Monthly amount** — fixed monthly frequency for the full 24-month simulation, varied from LKR 0 to 60,000 in LKR 3,000 steps.

<BenchmarkChart :rows="benchmarkResults.results" category="outflow_monthly_amount_lkr" x-label="Monthly outflow (LKR)" :x-tick-step="6000" />

**Outflow duration** — fixed LKR 100,000 per month, paid monthly for 1–12 consecutive months within the 24-month simulation.

<BenchmarkChart :rows="benchmarkResults.results" category="outflow_duration_months" x-label="Outflow duration (months)" :x-tick-step="2" />

Outflow charts include validity and unpaid-obligation metrics. A line that ends early marks the largest withdrawal plan that strategy could pay. If a strategy stops before producing a result, paid and unpaid totals are left unmeasured; the scheduled total is shown separately. Invalid observations are not treated as competitive interest results.

## Capital and horizon interaction

The one-factor sweeps above do not reveal whether a strategy responds differently to larger capital at longer horizons. The additional 3 × 3 interaction matrix runs nine combined capital/horizon scenarios for every strategy. Select a strategy and metric, then inspect individual cells for exact runtime and booking counts.

<BenchmarkHeatmap :rows="benchmarkResults.results" />

## Reading the results

Net interest is measured after AIT and transfer fees; it excludes principal. The cash-flow studies use a 24-month horizon. Amount sweeps vary the monthly amount over the full horizon; duration sweeps hold the amount at LKR 100,000 and vary the number of consecutive monthly payments from 1 to 12.

For strict outflows, use validity and unpaid-obligation metrics alongside interest. If a strategy throws before a result is available, payment totals remain unmeasured and the scheduled amount is reported separately. Absolute R+ was proven best in {{ rangeSummary.proven }} of {{ rangeSummary.total }} scenarios, marked `optimality_proven` in the raw data. For the rest, a better plan may or may not exist.

## Absolute R+ search-parameter sensitivity

A separate controlled experiment varies the beam width of Absolute R+'s beam search, local branch limit and expanded-state decision cap independently. Each sweep holds the other two settings and the financial scenario constant. Interactive charts and exact measurements are shown in the [Absolute R+ technical reference](./ABSOLUTE-PLUS#benchmark-and-sensitivity).

## Reproducibility and limitations

- Run `node scripts/strategy-sensitivity.js` from the repository root to repeat the fixed-date study.
- Run `node scripts/planning-modes-benchmark.js` to repeat the savings goal and ongoing growth studies.
- The workflow archives the raw output as a GitHub Actions artifact.
- When Absolute R+ needs its beam search, it uses a 96-state beam, 48 local branches and a 5,000 expanded-state budget, without a time limit, so results are repeatable. The web app's larger limits and 30-second stop are measured separately in the [Absolute R+ reference](./ABSOLUTE-PLUS#app-defaults).
- Absolute R is CLI-only and exhaustive; it is not included in this web-strategy comparison.
- Strict outflows test whether the designated account can meet recurring obligations over the 24-month horizon. Duration cases schedule one strict payment per month for the selected 1–12-month period. They are a liquidity-feasibility study, not a full liquidity-preference model.
- Published bank rates are a dated data snapshot, not guaranteed live offers. Confirm minimum balances, account eligibility, payout conditions and current tariffs with each bank before investing.

## Savings goal

These charts show how many days each strategy needs to reach a target balance. **Fewer days is better.** Money starts evenly split across DFCC, Commercial Bank and NDB, and finishes in the DFCC account. Tax and transfer fees are counted.

Absolute R+ was proven to find the earliest possible date in {{ goalSummary.proven }} of {{ goalSummary.total }} scenarios. In the others it was at most {{ goalSummary.furthest }} days after the first date that could not be ruled out. See [how the date is found](./goal-achievement.md#how-the-date-is-found).

**Goal amount** — starting with LKR 300,000 and no payments in or out.

<BenchmarkChart :rows="goalResults.results" category="goal_target_lkr" x-label="Goal amount (LKR)" :metrics="goalMetrics" />

**Monthly savings** — starting with LKR 300,000 and aiming for LKR 600,000.

<BenchmarkChart :rows="goalResults.results" category="goal_monthly_inflow_lkr" x-label="Monthly inflow (LKR)" :metrics="goalMetrics" />

**Monthly payments out** — starting with LKR 1,500,000 and aiming for LKR 1,700,000.

<BenchmarkChart :rows="goalResults.results" category="goal_monthly_outflow_lkr" x-label="Monthly outflow (LKR)" :metrics="goalMetrics" />

Runs use the web app's search limits, including its 30-second limit, so slower computers can get later dates. Full data: [goal-results.json](./benchmarks/goal-results.json).

## Ongoing growth

These charts compare the four [repeating patterns](./continuous-growth.md#patterns) over a 10-year projection. **A higher yearly return is better.** Money starts evenly split across the same three banks.

With these banks and rates, the patterns finish within {{ spread.toFixed(3) }} percentage points of each other. Where lines overlap, the patterns did equally well. Other rates or minimum deposits can give a clearer winner, so the app compares every pattern by default.

**Starting capital** — no payments in or out.

<BenchmarkChart :rows="growthResults.results" category="growth_capital_lkr" x-label="Starting capital (LKR)" :metrics="growthMetrics" />

**Monthly savings** — starting with LKR 300,000.

<BenchmarkChart :rows="growthResults.results" category="growth_monthly_inflow_lkr" x-label="Monthly inflow (LKR)" :metrics="growthMetrics" />

**Monthly payments out** — starting with LKR 1,500,000.

<BenchmarkChart :rows="growthResults.results" category="growth_monthly_outflow_lkr" x-label="Monthly outflow (LKR)" :metrics="growthMetrics" />

Rates are assumed to stay the same for all 10 years. Full data: [growth-results.json](./benchmarks/growth-results.json).
