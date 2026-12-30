---
title: Age-based FD eligibility
description: Bank-specific senior and minor fixed-deposit age rules, verified product rates, catalogue fields and current coverage limits.
---

# Age-based FD eligibility

Some Sri Lankan banks publish separate fixed-deposit products or rates for senior customers and minors. These are **product eligibility rules**, not universal age rules: each bank defines its own cutoff, boundary wording, minimum deposit, permitted tenure and account-opening requirements.

## How FD Cal represents age eligibility

The bank product CSVs can record:

| Field | Meaning |
| --- | --- |
| `customer_segment` | `general`, `senior` or `minor` |
| `min_age`, `max_age` | Published lower and upper age bounds; blank means the bank did not publish that bound in the source we verified |
| `min_age_inclusive`, `max_age_inclusive` | Whether the corresponding boundary is inclusive |
| `guardian_required` | Whether the source explicitly requires a parent or guardian |

The browser exposes **Include senior citizen FDs** and **Include child / minor FDs** switches. They default off, preserve all general products, and add only the selected age-segment products. The switches do not collect a date of birth or claim that a particular person qualifies. For products actually booked by a simulation, the standalone report displays the age bounds, inclusive/exclusive boundary and guardian requirement recorded in the catalogue. These conditions remain informational and must be confirmed with the bank. A bank's wording such as “over 60” is stored as a strict lower bound, not silently rounded to “60+”.

## Verified products currently represented in the rate catalogue

Rates were last checked against each bank's own pages on 28 December 2026.

| Bank / product | Published age rule | Dataset coverage | Source |
| --- | --- | --- | --- |
| Bank of Ceylon — Senior Citizens FD | Over 60 years | 12 months, maturity and monthly; minimum LKR 10,000 | [Product page](https://www.boc.lk/personal-banking/term-deposits/fixed-deposits/senior-citizens-fixed-deposits) |
| Hatton National Bank — Sathkara FD | 55 years or above. The bank words this for all parties to a joint account; confirm the sole-holder rule | Maturity for 3, 6 and 12 months; monthly for 12 months; minimum LKR 200,000 | [Official rates](https://www.hnb.lk/interest-rates/savings/fixed-deposits) |
| HDFC Bank — Vishrama Udana | Above 60 years | Maturity for 3–60 months; monthly for 6–60 months; minimum LKR 25,000 | [Product page](https://www.hdfc.lk/fd-%26-investments/vishrama-udana-fixed-deposit) · [Official rates](https://www.hdfc.lk/rates-%26-tarfiffs) |
| Sampath Bank — Sanhinda FD | Above 55 years | Maturity for 6–60 months; monthly for 12–60 months; annual for 24–60 months; minimum LKR 100,000 | [Product page](https://www.sampath.lk/personal-banking/term-deposit-accounts/senior-citizens-deposits/Sampath-Sanhinda-FD?category=personal_banking) |
| SANASA Development Bank — Upahara FD | Over 55 years | Maturity rates for 1, 3, 6, 12, 13, 24, 36, 48, 60 and 120 months; monthly rates for 12, 13, 24, 36, 48, 60 and 120 months; minimum LKR 10,000 | [Official rates](https://www.sdb.lk/en/rates?tableid=4) |
| SANASA Development Bank — Minor FD | Sri Lankan citizens below 18, with a guardian | Maturity rates for 12, 24, 36, 48, 60 and 120 months; minimum LKR 10,000 | [Official rates](https://www.sdb.lk/en/rates?tableid=4) · [Minor FD KFD](https://www.sdb.lk/images/pdf/kfd/sdb-minor-fd-en.pdf) |
| Seylan Bank — Senior Citizens FD | Over 60 years | Only terms with a published minimum: LKR 100,000 for 1, 48 and 60 months; LKR 2,000,000 for 5 and 7 months; monthly interest for deposits over LKR 25,000. Maturity rates for 2, 3, 6, 12, 24 and 36 months are held back | [Official rate schedule](https://www.seylan.lk/interest-rates?url=senior-citizen-fds) |
| State Mortgage and Investment Bank — Senior Citizen FD | Over 60 years | Maturity for 3–120 months; monthly for 3–60 months; minimum LKR 10,000. The schedule is dated 1 November 2025 but was still the published sheet when checked | [Product page](https://www.smib.lk/en/investments/senior-citizen-fixed-deposits) · [Official rates](https://www.smib.lk/en/senior-citizen-fd-rates) |

Rates retain their source effective dates and minimum-deposit values in the CSV rows. They should be checked against the linked bank schedule before an actual placement.

### Finance companies

Rates were last checked on 30 December 2026. Only senior rates that beat the same company's general rate are stored. They are used when both **Include senior citizen FDs** and **Include finance companies** are on.

| Company | Published age rule | Senior products | Source |
| --- | --- | --- | --- |
| Abans Finance | Over 60 | 16 | [Rate page](https://abansfinance.lk/services/fixed-deposits/) |
| Alliance Finance | Over 60 | 24 | [Rate page](https://www.alliancefinance.lk/investments/fixed-deposits/) |
| CBC Finance | 60 and above | 18 | [Rate page](https://cbcfinance.lk/tariffs-rates/) |
| Citizens Development Business Finance | 60 and above | 2 | [Rate page](https://www.cdb.lk/rates-tariffs) |
| Fintrex Finance | Over 60 | 14 | [Rate page](https://fintrexfinance.com/en/products-and-services/fixed-deposit/) |
| Janashakthi Finance | Over 60 | 20 | [Rate page](https://www.janashakthifinance.lk/services/fixed-deposits/) |
| Sarvodaya Development Finance | 60 and above | 13 | [Rate page](https://www.sarvodayafinance.lk/en/products/fixed-deposits) |
| Singer Finance | 60 and above | 39 | [Rate page](https://www.singerfinance.com/products/fixed-deposit/standard-fixed-deposits) |
| Siyapatha Finance | 60 and above | 16 | [Rate page](https://www.siyapatha.lk/fixed-deposits/) |
| Softlogic Finance | 60 and above | 14 | [Rate page](https://softlogicfinance.lk/fixed-deposit-rates/) |
| UB Finance | 60 and above | 8 | [Rate page](https://www.ubf.lk/sec/2_fixed_deposits.php) |
| Vallibel Finance | Over 60 | 16 | [Rate page](https://vallibelfinance.com/services/fixed-deposits/) |

AMW Capital Leasing, Asia Asset, Assetline, HNB Finance, Lanka Credit and Business, LB Finance, Mahindra Ideal, MBSL, Mercantile Investments, PMF, Richard Pieris and SMB publish senior rates without stating the age limit, so those rates are held back. Commercial Credit only says it "may consider" a higher rate. Dialog Finance and Senkadagala pay seniors the general rate.

## Identified products not yet added as simulated rate rows

Each of these has a published rate or age rule, but at least one condition is missing. The figures are in the research ledger.

- **Minimum deposit not published:** [Pan Asia Senior Citizen's FD](https://www.pabcbank.com/personal-banking/senior-citizen-accounts/senior-citizens-fd/) (over 60), [RDB Senior Citizen FD](https://www.rdb.lk/interest-rates/) (over 60) and [Seylan Minor FD](https://www.seylan.lk/minor-fixed-deposit) (under 18, opened by a parent or guardian).
- **Age limit not published:** [DFCC](https://www.dfcc.lk/rates-and-tariff?tab=senior_citizen_fixed), [Union Bank](https://www.unionb.com/interest-rates/fixed-deposits/) and HNB 12-month senior rates, and [NSB Gaurawa](https://www.nsb.lk/product/senior-citizens-term/nsb-gaurawa-term/).
- **Term and minimum not published:** [Commercial Bank Udara Fixed Deposit](https://www.combank.lk/personal-banking/savings-accounts/udara-senior-citizens-account) (60 and above).
- **Restricted to pensioners, not to an age group:** [NSB Pensioners' Account](https://www.nsb.lk/product/senior-citizens-term/pensioners-account/) and [Cargills Wishrama](https://www.cargillsbank.com/products/wishrama-fixed-deposits/).
- **People's Bank senior / Parinatha FDs:** the term-deposit page lists a senior FD for customers over 55 (minimum LKR 100,000; 12/24 months) and a special senior product for customers over 60 (minimum LKR 5,000; cumulative cap LKR 1.5 million; interest exempt from income tax). The rate page's Parinatha bands show a LKR 5,000 minimum, so the rate/product mapping is unresolved. The over-60 cap and tax treatment are also not enforced by the simulator. See [term-deposit terms](https://www.peoplesbank.lk/term-deposite/) and [rate schedule](https://www.peoplesbank.lk/interest-rates/).
- **[People's Bank Minor FD](https://www.peoplesbank.lk/term-deposite/):** the bank says the product is for children up to 18 years, can be opened by a parent or guardian, and pays 0.5 percentage points above normal FD rates. It does not clearly publish a separate minimum deposit or complete rate table.
- **[Nations Trust Bank — Nations Prabuddha Senior Citizen FD](https://www.nationstrust.com/images/pdf/key-facts-doc/kfd-senior-citizen-savings-en.pdf):** over 60, 12–60 months, monthly or maturity payout. Current senior-specific rates are not published.
- **[Sampath Bank — special senior scheme](https://www.sampath.lk/api/uploads/senior_citizen_opening_special_fd_accounts_d3405c3b1a_a20fdec085.pdf):** separate from Sanhinda; resident citizens over 60, with a scheme-wide LKR 1.5 million cap across banks. Current rates are not confirmed.

## Research ledger

The machine-readable research ledger includes products whose eligibility is known even when a current matching rate or minimum deposit is not yet safe to simulate: [age_eligibility.csv](https://github.com/aaron-fredrick/FD-Calculator/blob/main/data/fd_options/age_eligibility.csv). Its `research_status` distinguishes catalogue-ready entries from incomplete or conflicting evidence.

## Data policy

No age threshold is inferred from a product name, tax treatment, general account eligibility or another bank's rules. No dummy rates are inserted. If a bank publishes a rate but omits an age cutoff, or publishes eligibility but not a current rate, that information remains documented as incomplete rather than becoming an optimisable product.

Age eligibility is evaluated at the product/account-opening point where the bank's terms say so. Where the bank does not specify the exact reference date or boundary, the catalogue must retain that uncertainty rather than invent a rule.
