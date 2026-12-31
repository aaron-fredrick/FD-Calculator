# Ongoing growth

Use this when there is no end date and you simply want to keep reinvesting. It answers: **which deposit pattern grows my money fastest if I keep repeating it?**

## Use it

In the web app, set **Plan for** to **Ongoing growth, no end date**. In a configuration file, leave out `investment.end_date`:

```json
{
  "simulation": { "mode": "continuous", "continuous": { "pattern": "auto", "projection": "10y" } },
  "investment": { "start_date": "2027-01-04" }
}
```

`projection` (1 to 30 years) only sets how far ahead values are shown. The plan does not work towards that date.

## Why the highest rate is not always best

Most deposits pay simple interest at maturity. A shorter deposit lets you earn interest on that interest sooner. With 10% tax:

| Deposit | Yearly yield when repeated |
|---|---|
| 5 years at 13% | about 9.6% |
| 200 days at 11.5% | about 10.6% |

The planner compares products by this repeated yearly yield, after tax and including the timing of any payouts.

## Patterns

| Pattern | Setting | What it repeats |
|---|---|---|
| Best value | `best_value` | Each time cash is free, makes the choice worth most in the long run, including which account to use |
| Roll at maturity | `maturity_roll` | Opens the best-yielding deposit that pays at maturity, and renews into the best one again |
| Reinvest payouts | `payout_reinvest` | Also allows deposits that pay monthly, quarterly or yearly, and reinvests each payout |
| Build up to better rates | `build_up` | Uses short deposits when expected cash will soon reach the minimum of a better one |

Best value decides where to keep money. Each other pattern is tried with every account keeping its own money, and with money gathered in each account in turn. Money is only moved when the better yield repays the transfer fee within a year. `auto` compares all of them and keeps the most profitable.

## The method

With no end date, the best plan is the cycle with the highest growth per day. This is the [maximum cycle ratio](https://doi.org/10.1145/1027084.1027085) problem. After any deposit matures you hold cash again, so every cycle is made of single deposits and none can grow faster than the best one. The answer is therefore direct: the product with the highest repeated yearly yield. The report shows this as the most a repeated deposit can earn.

Minimum deposits, fees and existing cash decide how to get to that product. Best value works this out with backward dynamic programming. Money at the projection date is valued by its best long-run growth, so no deposit is chosen just because it ends on that date. With regular payments out, it is also tried with [payment matching](./ABSOLUTE-PLUS.md#the-methods), so money kept for a payment earns interest until it is due.

## How patterns are compared

Every pattern runs through the normal simulation engine, with real minimums, tax, fees, inflows and outflows. They are compared by total value on the projection date: cash, open deposits, and the interest those deposits have earned so far.

No new deposit opens after the projection date. Deposits still open then run to maturity in the report, so the report ends slightly later.

## Benchmarks

The [ongoing growth benchmark](./benchmarks.md#ongoing-growth) compares the yearly return of every pattern.

## Limits

- Rates are assumed never to change. In practice, check rates each time a deposit matures.
- With several accounts, minimums or payments in and out, the plan is not proven to be the best. Compare its yearly return with the most a repeated deposit can earn.
- When the time limit ends the comparison early, the report says so.
