# Getting started

FD Cal has two entry points: the browser application for interactive scenarios and the Node.js CLI for development, diagnostics and automated workflows.

## Use the web application

Open the [FD Cal web application](https://aaron-fredrick.github.io/FD-Calculator/web/). The browser runs the shared JavaScript calculation engine in a background worker, keeping the page responsive during expensive optimisation. A scenario draft, including your choice of finance companies, is saved locally in this browser; account data is not uploaded.

## Compare rates first

If you do not know which bank to use, open [Compare rates](https://aaron-fredrick.github.io/FD-Calculator/web/rates.html). It lists the published rates of banks and finance companies, using the same data as the planner.

- Choose the term, how interest is paid, who can open the FD and how much you have. FDs with a higher minimum are left out. An unpublished minimum counts as LKR 25,000.
- You see the best FD from each place. Tick **Show every product** for the rest.
- **Rate** is the published rate. **Yearly return** also counts when interest is paid and assumes it earns the same rate again, so different terms and payouts can be compared.
- The page address remembers your filters, so you can share or bookmark it. It never includes your amount.

## Configure a scenario

The web configurator follows four stages:

1. **Investment window** — set the start and end dates. Deposits that cannot mature within the selected window are excluded.
2. **Bank accounts** — select the banks and enter only the amount allocated to this plan, not the full bank-account balance. Choose the consolidation account that receives the portfolio's remaining cash for final valuation. This is not an executable transfer. Under **Which FDs can this account open?**, choose **Standard only**, **Both** or **eFDs only**. An eFDs-only account needs a bank with eFDs in the catalogue.
3. **Cash-flow plans** — add recurring or date-specific inflows and outflows. Specific dates use `YYYY-MM-DD`, separated by commas, and must fall within the investment window. Outflow policies mean:
   - **Strict:** the simulation is invalid if the account cannot pay the full amount.
   - **Defer:** carry the unpaid amount forward.
   - **Best effort:** pay what is available and carry any remainder forward.
4. **Strategy and assumptions** — choose a supported strategy, review transfer-fee defaults, age-segmented product inclusion, [finance companies](../reference/finance-companies.md), AIT, compounding and leap-year assumptions.

The senior/minor switches add products with bank-published age conditions to the candidate set. They do not verify a depositor's age or guarantee eligibility. Where a booked product has catalogue age/guardian conditions, the standalone report displays those conditions for manual bank verification.

## Choose a strategy

The web application can plan for a fixed end date, a [savings goal](../strategies/goal-achievement.md), or [ongoing growth](../strategies/continuous-growth.md) with no end date. The first two offer **Greedy**, **Absolute R+** and **GSS**; ongoing growth compares repeating patterns. **Absolute R** is CLI-only and works with a fixed end date.

- **Greedy** — fast local decisions; useful as a baseline, but it does not guarantee the best full-horizon result.
- **Absolute R+** — compares several planning methods and shows how close the result is to the best possible. It searches further only when a noticeable gap is left. This is the best choice for most plans.
- **GSS** — recursive scoped planning with liquidity-aware SPLIT and CONSOLIDATE evaluation. It is a heuristic, not an exhaustive optimality proof.
- **Absolute R** — exhaustive branch-and-bound search; CLI only.

Read the [strategy guide](/STRATEGIES) before comparing results. Outcomes depend on the supplied data, assumptions and simulation horizon.

## Understand the result

**Your plan** starts with the answer: the balance you could have, or the date you could reach your goal. Goals without withdrawals are also compared with saving the same money without FDs.

- Below it, the app says **which banks and companies the plan compared**. It then runs the plan again with every other bank that has rates, for up to 10 seconds, and tells you if one would leave you with more. It does not look at finance companies there; you can include those yourself.
- **Warnings** appear when a minimum deposit is not published, or when one bank or company would hold more than deposit insurance covers, counting savings, FDs and interest earned so far.
- **Your deposits** shows when each deposit opens and matures, coloured by account. Long plans show the first 12.
- **What to do and when** lists each transfer and deposit by date, with its amount, rate and maturity date.
- **Full breakdown** lists gross interest, AIT withheld, transfer fees and the other totals.

The app follows your device's light or dark setting. Use **Theme** in the header to choose one yourself; the report has the same choice, and always prints in light colours.

Use **Download HTML report** or **Open report** for the full inspection record: selected FD bookings, account movements, cash-flow schedules, maturities, performance charts and the event ledger. The generated HTML report is standalone and can be opened offline without fetching external fonts, scripts or chart assets.

The report may contain account labels, opening balances, selected deposits and a full event history. Treat it as a private financial document when saving or sharing it. Its catalogue fingerprint identifies the bank/product and fee snapshot used; the generated timestamp comes from the local device clock.

## Tax on interest

Banks and finance companies deduct 10% Advance Income Tax (AIT) from interest. If you are resident in Sri Lanka and your income from all sources is LKR 1,800,000 a year or less, you can give each one a self-declaration so that nothing is deducted. It stays valid in later tax years until you tell the bank your income has gone above the limit, or the law changes. Each joint holder needs their own. Use the [self-declaration form](https://www.ird.gov.lk/en/Downloads/Forms_WHT_AIT/ISD_WHT_02_2026_E.pdf) and read the [Inland Revenue rules](https://www.ird.gov.lk/en/publications/Circulars_Circulars/SEC_2026_E_01_E.pdf) first. [Common questions](https://aaron-fredrick.github.io/FD-Calculator/web/questions.html) explains more, including refunds, joint FDs and children's FDs.

If your declarations are accepted, untick **Deduct 10% tax (AIT) from interest**. FD Cal applies one choice to the whole plan, so it cannot mix accounts with and without tax.

## Data and assumptions

Where an institution does not publish a minimum deposit, FD Cal assumes LKR 25,000. The plan and the report say so whenever such a deposit is used. If you have less than that, those products are left out.

FD Cal uses its configured bank/product data and financial assumptions. Product annual rates are nominal terms; portfolio-level annualised money-weighted return reflects the timing of deposits and withdrawals. Verify current rates, fees, eligibility and tax treatment with the relevant bank or authority before acting on a result. FD Cal is a planning tool, not financial or tax advice.

## Run locally

### Requirements

- Node.js 22 or newer
- npm

### Install and test

Clone the repository, then run:

```sh
npm ci
npm test
```

Run the CLI help:

```sh
npm run cli -- --help
```

### Configure a CLI scenario

Copy the example configuration before editing it:

```sh
cp config.json.example config.json
```

The local `config.json` is ignored by Git because it may contain private financial information. Do not commit real account details or personal financial records.
