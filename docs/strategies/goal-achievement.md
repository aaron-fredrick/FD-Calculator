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
- Recurring inflows without an end date continue until the goal is reached.

## How the date is found

A goal reached on a given date is the same as a date-range plan that ends that day with enough money. The planner runs complete date-range simulations and looks for the earliest end date that works. The strategies themselves are unchanged.

1. **Rule out dates that are certainly too early.** Even if every rupee grew at the best available rate, with no fees or minimum deposits, the target could not be reached before this date.
2. **Find a date that works** by trying dates further and further away. The day before each large outflow is tried too, because the goal may only be met for a short time.
3. **Narrow it down**, then check every remaining earlier date. This matters because a later date can sometimes be worse than an earlier one.
4. **Look for something even earlier** with Absolute R+, if it is selected.

| Strategy | What is tried on each date |
|---|---|
| Absolute R+ (`gaml`) | [Repeating patterns](./continuous-growth.md), GSS and Greedy, then Absolute R+ |
| GSS | GSS only |
| Greedy | Greedy only |

Absolute R is not available in goal mode, because it would repeat a full exhaustive search for every date.

## How sure is the answer?

The report says which of these applies:

- **No plan can reach the goal earlier.** The date found is also the first date that could not be ruled out.
- **Every earlier date was checked.** None of the selected strategies reached the goal sooner. Another plan might still exist.
- **The time limit ended the search.** An earlier date may exist. Raise the search time limit to check more.

On small cases, the tests compare the date with an exhaustive search of every deposit sequence.

## Limits

- Goals more than 30 years away are reported as not reachable.
- Runs stop after 30 seconds unless you change the time limit. The limit is checked between simulations, so large scenarios can run a little longer.
- Rates are assumed to stay the same until the goal date.
