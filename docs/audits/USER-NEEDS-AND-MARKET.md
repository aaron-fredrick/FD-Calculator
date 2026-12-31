---
title: User needs and market audit
description: What Sri Lankan depositors ask about fixed deposits, how FD Cal compares with other tools, and what the app and docs are missing.
---

# User needs and market audit

**Date:** 30 December 2026. **Version checked:** `dev` at `1ac4c86` and its [preview site](https://aaron-fredrick.github.io/FD-Calculator/dev/web/).

## Fixes made since

These were fixed after the audit. The findings below describe the app before them.

| Finding | Change |
|---|---|
| UX-01 | The result says what it compared and what the other banks would add |
| UX-03 | The tax setting says who can give a self-declaration, with the form |
| UX-04 | Plans and reports mark assumed minimums. The real minimums are still missing |
| DOC-01 | Light mode links in the docs use the darker blue |
| UX-02 | A [rates page](https://aaron-fredrick.github.io/FD-Calculator/web/rates.html) compares every published rate, before and after tax, with the date each was checked |
| DOC-02 | A [common questions page](https://aaron-fredrick.github.io/FD-Calculator/web/questions.html) covers tax, safety, early withdrawal, loans, monthly income and joint FDs |
| Tax rules | Checked again on 31 December 2026. [New rules](https://www.ird.gov.lk/en/publications/Circulars_Circulars/SEC_2026_E_01_E.pdf) from 1 April 2026 let one self-declaration cover later tax years. The facts below use the old rules |
| Insurance | The warning covers savings, FDs and interest, at banks as well as finance companies |

## Summary

FD Cal answers a harder question than any other tool found: when to open which deposit, across accounts, cash flows and fees. It is weak at the simpler questions people ask first.

1. **It does not say that another bank pays more.** With LKR 1,000,000 at Bank of Ceylon for a year, FD Cal plans 83,441 of interest after tax. The same money across every bank with rates earns 109,469. The app says "No plan can end with more money with these rates and cash flows", without saying it only looked at the user's own bank.
2. **There is no rate table.** "Which place pays the most?" is the most common question, and every competitor leads with it.
3. **It does not explain how to stop the 10% tax.** People whose income is LKR 1,800,000 a year or less can ask their bank not to deduct it.
4. **Ten banks have products with no published minimum.** FD Cal assumes LKR 25,000 for 130 products and does not tell the user.
5. **Links in the docs are too pale in light mode.** Contrast is 2.0 to 2.3 to 1. The standard asks for 4.5 to 1.

The rate data itself is strong. See [rate check](#rate-check).

## How this was checked

- **Forum:** seven ElaKiri threads from 2013 to 2026, first page of each. This is a small sample and most threads are old, so it shows themes, not how common each question is.
- **Reddit and Quora:** not covered. Reddit blocks the search tool used, and no Quora threads turned up.
- **Other tools:** AnybanQ, The Board, LankaRates, FDRates.lk and Kiwi Money, opened on 30 December 2026.
- **Official sources:** Inland Revenue circulars and the Central Bank's deposit insurance pages.
- **App:** real runs in Chromium at 1280 px and 375 px wide, in light and dark, with an automated accessibility scan (axe-core). No screen reader or real phone was used.

## What people ask

| Question | Seen in | FD Cal today |
|---|---|---|
| Which bank or company pays the most? | Nearly every thread, all competitor FAQs | **Partly.** Only compares places the user adds, plus finance companies when turned on |
| Which pays the most as monthly income? | [2022](https://elakiri.com/threads/best-fixed-deposits-rates-for-monthly-interest.2077285/), [2022](https://elakiri.com/threads/fixed-deposit-%E0%B6%BB%E0%B7%99%E0%B6%A7%E0%B7%8A-%E0%B6%85%E0%B6%A9%E0%B7%94-%E0%B7%80%E0%B7%99%E0%B6%BD%E0%B7%8F.2083752/) | **Partly.** 615 monthly products are loaded and a monthly outflow can be planned, but there is no "give me monthly income" option |
| Is a finance company safe? | [2013](https://elakiri.com/threads/bank-or-financial-company-with-the-best-fd-interest.1546245/), 2022 | **Partly.** Shows the insurance limit and a warning. No credit ratings, and no option to stay under the limit |
| How much tax is taken, and can I avoid it? | Tax threads, all competitor guides | **Partly.** Deducts 10%, and can be switched off. Does not say who qualifies or how |
| Can I take my money out early? | Competitor FAQs, bank FAQs | **No.** Not mentioned in the app or user docs |
| Can I borrow against my FD? | [2020](https://elakiri.com/threads/fixed-deposit.1952280/), [2025](https://elakiri.com/threads/loan-again-sampath-fixed-deposit.2218593/) | **No** |
| I save a fixed amount every month. What should I do? | [2017](https://elakiri.com/threads/investment-plan-vs-fixed-deposit.1816888/) | **Yes.** FD Cal is the strongest tool found for this |
| Do senior citizens get more? | 2013, 2022 | **Yes,** where the age rule is published |
| Will my money keep up with prices? | 2022, competitor guides | **No** |
| Can I get a better rate by asking? | 2022 | **No.** A user cannot type in a rate their branch offered |

The last one is easy to miss. Several people in the 2022 threads said managers offer more than the published rate for larger deposits.

## How FD Cal compares

| | FD Cal | [AnybanQ](https://anybanq.lk/fixed-deposit-rates) | [The Board](https://fdrate.randhana.com/) | [LankaRates](https://lankarates.com/fixed-deposit-rates) | [FDRates.lk](https://www.fdrateslk.com/) |
|---|---|---|---|---|---|
| Rate table to browse | **No** | Yes | Yes | Yes | Yes |
| Institutions with rates | 50 | 47 | 40 | 55 listed | 12 |
| Several deposits over time | **Yes** | Ladder only | Not seen | Not seen | Not seen |
| Monthly savings and withdrawals | **Yes** | Savings goal only | Not seen | Not seen | Not seen |
| Transfer fees in the result | **Yes** | Not seen | Not seen | Not seen | Not seen |
| Earliest date for a goal | **Yes** | Monthly amount for a date | Not seen | Not seen | Not seen |
| Special terms, such as 100 days | **Yes** | Not seen | Not seen | Yes | No |
| Monthly income view | No | Yes | Yes | Yes | Not seen |
| Rate history or alerts | No | Yes, alerts are paid | History | Not seen | History |
| Plain-language guide | No | Yes | Not seen | Not seen | Yes |
| Sinhala or Tamil | No | Not seen | Yes | Not seen | Not seen |

"Not seen" means it was not on the pages opened. It may exist elsewhere on the site.

**What this means:** there is no need to become another rate table site. The gap is the first step, where a visitor finds out who pays more, before FD Cal builds the plan.

## Rate check

FD Cal's standard 3, 6, 12, 24 and 36 month rates, paid at maturity, were compared with LankaRates for 52 institutions.

- **234 of 253 rates matched exactly.** The other 19 are rates FD Cal does not have. No rate conflicted.
- **People's Leasing:** its 6, 12, 24 and 36 month rates matched, which supports figures that had come only from search results.
- LankaRates probably reads the same bank pages, so this confirms copying, not that the banks still honour the rates.

**Rates others have and FD Cal does not:**

| Institution | What was found | Next step |
|---|---|---|
| Central Finance | [Full table on AnybanQ](https://anybanq.lk/fixed-deposit-rates/bank/central-finance-co-plc), 11.50% for 12 months, senior rates for 60 and above | Try the company's site again, or mark as a secondary source |
| Richard Pieris Finance | The Board lists 13.00% for 12 months, the highest found | Find the company's general rate sheet. FD Cal only found a senior table |
| MCB Bank | 8.25% for 12 months | Look for the bank's rate sheet |
| Amana Bank | 9.53% for 12 months | Profit share, not fixed interest. Needs its own label |
| Habib Bank | 6.65% for 12 months | Low value |

**Missing minimums.** Products with a blank minimum: Pan Asia 58, Union Bank 15, Indian Bank 13, Indian Overseas Bank 13, Seylan 8, Bank of China 7, State Bank of India 6, NDB 5, HNB 4, People's Bank 1. Both the app and the command line use LKR 25,000 instead. The best all-banks plan above uses one of them, at Pan Asia.

## App findings

| ID | Finding | Priority |
|---|---|---|
| UX-01 | The result does not say it only covers the user's own accounts, or that others pay more | High |
| UX-02 | No way to see or compare rates without building a plan | High |
| UX-03 | The tax switch does not explain the self-declaration | High |
| UX-04 | Assumed minimums are not shown | High |
| UX-05 | The first screen leads with file buttons and a consent box. On a phone, "Find my best plan" is about 4,500 px down, below 31 controls | Medium |
| UX-06 | "Beam width", "Local branch limit" and "Expanded-state cap" are open by default | Medium |
| UX-07 | The balance starts at 0, so pressing the main button straight away gives an error | Medium |
| UX-08 | Fixed-date results show no yearly return, though the report has it | Medium |
| UX-09 | Steps read "Open a 1-month FD at Bank of Ceylon account". The bank name alone is clearer | Low |
| UX-10 | Help buttons are 20 px and the strategy link 28 px. The project standard is 44 px | Low |
| UX-11 | The page title and description mention banks only, not finance companies | Low |

**Working well:** the accessibility scan found no problems in the form or results, at either size. There was no sideways scrolling, results come into view after a run, and the empty-balance error is clear.

## Docs findings

| ID | Finding | Priority |
|---|---|---|
| DOC-01 | Light mode links and code use the dark theme's blue. `custom.css` takes `--fd-color-accent` (`#56b4e9`) in both themes. The light theme's `#1c6596` is never used | High |
| DOC-02 | No page answers common questions: tax, early withdrawal, safety, monthly income, joint accounts | High |
| DOC-03 | Getting started mixes app users with command line and developer steps, and opens with "two entry points" | Medium |
| DOC-04 | The home page sells the engine and architecture, not what a depositor gets | Medium |
| DOC-05 | "User guide" holds the command line, day counts and issue labels. The finance companies and age pages sit under "Tools and libraries" | Medium |
| DOC-06 | No worked example, such as "I have LKR 1,000,000 for a year" | Medium |
| DOC-07 | On first visit, the consent box covers part of the page, with a "Cookie preferences" button over the text | Low |

## Facts for the new content

Check these again before publishing.

**Tax**

- Banks deduct [10% from 1 April 2025](https://www.ird.gov.lk/en/publications/Circulars_Circulars/SEC_2025_E_02_E.pdf).
- A resident whose income from all sources is [LKR 1,800,000 a year or less](https://www.ird.gov.lk/en/publications/Circulars_Circulars/SEC_2025_E_03_e.pdf) can give the bank a self-declaration, and then nothing is deducted.
- It lasts one tax year, 1 April to 31 March. Each bank needs its own, and so does each holder of a joint deposit. A new deposit can make the old form invalid.
- The Inland Revenue has a [2026/27 form](https://www.ird.gov.lk/en/Downloads/Forms_WHT_AIT/ISD_WHT_02_2026_E.pdf).
- [One tax site](https://lankantax.com/ait-on-interest-sri-lanka/) says a false declaration can cost up to LKR 200,000. This was not checked against the Act.

**Safety**

- Insurance pays up to [LKR 1,100,000 per person at each institution](https://www.cbsl.gov.lk/en/faq/deposit-insurance), including interest earned so far. It covers banks and finance companies alike.
- Each joint holder counts separately.
- FD Cal warns about this for finance companies only. The same limit applies to banks.

**Early withdrawal**

- Terms differ and are often at the bank's discretion. [Seylan](https://www.seylan.lk/uploads/Fixed-Deposits-(E).pdf) charges a penalty and decides the rate. [LB Finance](https://www.lbfinance.com/fixed-deposits-yasa-isuru/) pays interest at management's discretion.
- No reliable penalty table was found, so FD Cal should not calculate one.

**Prices**

- Colombo inflation was [9.4% in November 2026](https://dailynews.lk/2026/12/03/business/1054485/sri-lankas-inflation-climbs-to-9-4-in-november-nearly-double-the-central-banks-target/). After 10% tax, a deposit needs about 10.4% a year to keep up.
- The Bank of Ceylon plan above returns 8.34% after tax, so it would lose buying power at that rate.
- For comparison, 364-day treasury bills paid [9.95%](https://island.lk/foreign-appetite-for-sri-lankas-rupee-debt-cools-sharply-even-as-yields-creep-higher/) before tax in December.

## Recommended order

**First: correct what could mislead**

1. Say in the result which accounts were compared, and add "Other banks could earn you LKR X more" (UX-01).
2. Mark assumed minimums in the plan and report, then look for the real ones (UX-04).
3. Fix the docs colours (DOC-01).
4. Explain the self-declaration beside the tax switch (UX-03).
5. Give the insurance warning for banks too.

**Next: answer the first question people have**

6. Add an "Include other banks" option that works like finance companies.
7. Add a rates page: sort by term, payout, bank or company, and after-tax rate, with the date each was checked.
8. Write a common questions page with worked examples, and split the app guide from the developer guide (DOC-02 to DOC-06).
9. Fold search limits into an "Advanced" section, and show the yearly return (UX-06, UX-08).
10. Add Central Finance and Richard Pieris once a source is found.

**Later: worth testing with users**

11. A monthly income plan: "I have X, how much can I take each month?"
12. A limit per institution, so a plan can stay within insurance.
13. A rate the user types in, for offers made at a branch.
14. A comparison with inflation.
15. Sinhala and Tamil, starting with the form and results.

**Not recommended:** loan comparisons, unit trusts, paid alerts, or an early withdrawal calculator. Each needs data that is not published reliably, or moves away from planning deposits.
