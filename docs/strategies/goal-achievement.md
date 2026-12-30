# Savings goal

Goal mode answers one question: **what is the earliest date my goal account can hold this amount?**

You can own several accounts. The goal is always counted in one of them, the account marked **Goal account**. Money in the other accounts can earn interest where it is, and moves to the goal account by the goal date.

## Use it

In the web app, set **Plan for** to **A savings goal, as early as possible**, enter the amount, and pick the goal account.

In a configuration file, leave out `investment.end_date`:

```json
{
  "strategy": "gaml",
  "simulation": { "mode": "goal", "goal": { "target": 1500000 } },
  "investment": { "start_date": "2027-01-04" },
  "consolidation_account_id": "main"
}
```

## What counts

- The target is the **total balance** in the goal account, including your starting money. It is not the interest alone.
- Tax and transfer fees are already paid when the balance is checked.
- Strict outflows due on or before the goal date must be paid. Outflows after that date are not considered.
- Flexible payments still unpaid on the goal date are taken off the balance. For another account, only up to the money it brought in: moving that money away does not reach the goal sooner, and a payment the account could never make does not delay it.
- Recurring inflows without an end date continue until the goal is reached.

## How the date is found

A goal reached on a given date is the same as a date-range plan that ends that day with enough money. The planner runs complete date-range simulations and looks for the earliest end date that works. The strategies themselves are unchanged.

1. **Rule out dates that are certainly too early.** The planner works backwards from a date to find the most each rupee could become with free transfers and no minimum deposits. If even that falls short, no plan can meet the date.
2. **Solve one pot of money exactly** (Absolute R+ only, before any payment in or out is due). See [the method](#the-method). If this date is proven, the search ends here.
3. **Find a date that works** by trying dates further and further away. The day before each large outflow is tried too, because the goal may only be met for a short time. If no date works, the day before every smaller outflow is tried as well.
4. **Narrow it down**, then check every remaining earlier date. This matters because a later date can sometimes be worse than an earlier one.
5. **Look for something even earlier** with Absolute R+, if it is selected.

| Strategy | What is tried on each date |
|---|---|
| Absolute R+ (`gaml`) | Exact search, Best value (with [payment matching](./ABSOLUTE-PLUS.md#the-methods) when payments are due), a [repeating pattern](./continuous-growth.md), GSS and Greedy, then Absolute R+ |
| GSS | GSS only |
| Greedy | Greedy only |

Absolute R is not available in goal mode, because it would repeat a full exhaustive search for every date.

## The method

These are established methods, adapted to fixed deposits.

| Part | Method | What it guarantees |
|---|---|---|
| Earliest possible date | Backward dynamic programming on a [flow over time with gains](https://link.springer.com/doi/10.1007/978-3-642-29116-6_21): days are points, deposits are links that grow money | No plan can beat it. It ignores minimums and fees, so it can be slightly early |
| Exact search | Label-setting for [earliest arrival](https://econpapers.repec.org/RePEc:inm:oropre:v:17:y:1969:i:3:p:395-412): keep only the most cash possible for each account and day | The true earliest date for one funded account with no payments in or out, with minimums, fees and tax counted |
| Best value | Each day, make the choice worth most by the end date, using the backward values | Exact for one account when minimums and fees do not matter. Otherwise a strong plan without a guarantee |

The exact search works because more cash on a day is never worse, and splitting one pot never helps. Deposits with monthly or yearly payouts do split the pot. They are left out of the exact search, and the date is called proven only if none of them could do better.

When money is in several accounts, the exact search gathers it at the first deposit. That gives a real plan, but keeping accounts apart might be better. With inflows as well, minimum deposits and fixed fees make a full exact answer impractical: general problems of this kind are NP-hard. The planner then compares good plans with the proven limit.

## How sure is the answer?

The report says which of these applies:

- **No plan can reach the goal earlier.** The date found is also the first date that could not be ruled out.
- **Every earlier date was checked.** None of the selected strategies reached the goal sooner. Another plan might still exist.
- **The time limit ended the search.** An earlier date may exist. Raise the search time limit to check more.

The tests compare dates with an exhaustive search on random small cases. "Proven" ignores gains of a few cents from interest rounding.

## Benchmarks

The [savings goal benchmark](./benchmarks.md#savings-goal) compares how soon each strategy reaches different goals.

## Limits

- Goals more than 30 years away are reported as not reachable.
- Runs stop after 30 seconds unless you change the time limit. The limit is checked between simulations, so large scenarios can run a little longer.
- Rates are assumed to stay the same until the goal date.
