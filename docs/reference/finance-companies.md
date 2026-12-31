---
title: Finance companies
description: How FD Cal uses licensed finance companies, which companies have rates, transfer fees, deposit insurance and known gaps.
---

# Finance companies

Licensed finance companies also take fixed deposits, often at higher rates than banks. FD Cal can include them in a plan. They are **off by default**.

## Turn them on

In **Strategy & settings**, tick **Include finance companies**. All companies with rates are then selected. Open **Choose companies** to untick the ones you do not want.

You do not need to add an account for a company. The plan may open a deposit at any selected company, and the result lists the companies you would need to open an account with. Your choice is saved in this browser and is part of the exported JSON.

In a configuration file, use:

```json
"finance_companies": { "include": true, "excluded": ["LK_LOLC_FINANCE"] }
```

`excluded` holds company IDs from `data/banks/banks.csv`. A company added to the catalogue later is included unless you exclude it.

## Transfer fees

Each transfer from a finance company costs LKR 25, the most the Central Bank allows for an online CEFTS transfer. A transfer to a company costs your own bank's fee, which is also LKR 25 at most banks. Money still at a company on the end date is moved back to your main account, and that fee is counted too.

## Before you deposit

- The Central Bank licenses and supervises these companies. It does not guarantee deposits.
- The [Sri Lanka Deposit Insurance Scheme](https://www.cbsl.gov.lk/en/sri-lanka-deposit-insurance-scheme) covers up to LKR 1,100,000 per person at each company or bank, including interest earned but not yet paid out. The result says so when a plan goes above that at one company. The plan itself does not limit how much goes to one company.
- FD Cal compares rates, fees and terms only. It does not compare how safe companies are, so check the credit rating.

## Companies in the catalogue

The list follows the Central Bank's [licensed finance companies](https://www.cbsl.gov.lk/en/authorized-financial-institutions/licensed-finance-companies) as at 17 November 2026. Rates were checked on 30 December 2026.

| Company | Minimum (LKR) | Products | Rates effective |
| --- | --- | --- | --- |
| [Abans Finance PLC](https://abansfinance.lk/services/fixed-deposits/) | 5,000 | 39 | 2026-12-10 |
| [Alliance Finance Company PLC](https://www.alliancefinance.lk/investments/fixed-deposits/) | 5,000 | 63 | 2026-10-01 |
| [AMW Capital Leasing and Finance PLC](https://www.capitalleasing.lk/fixed-deposits/) | 5,000 | 21 | 2026-10-01 |
| [Asia Asset Finance PLC](https://www.asiaassetfinance.com/fixed-deposit) | 50,000 | 23 | Not shown |
| [Assetline Finance PLC](https://assetlinefinance.lk/product/fixed-deposits/22) | 100,000 | 17 | 2026-12-09 |
| [CBC Finance PLC](https://cbcfinance.lk/tariffs-rates/) | 100,000 | 49 | Not shown |
| Central Finance Company PLC | — | — | No usable rates |
| [Citizens Development Business Finance PLC](https://www.cdb.lk/rates-tariffs) | 5,000 | 60 | 2026-10-28 |
| [Commercial Credit and Finance PLC](https://www.cclk.lk/products/deposits/fixed-deposit/en) | 5,000 | 17 | 2026-12-01 |
| [Dialog Finance PLC](https://www.dialogfinance.lk/rates-and-charges) | 5,000 | 17 | 2026-09-08 |
| [Fintrex Finance Limited](https://fintrexfinance.com/en/products-and-services/fixed-deposit/) | 5,000 | 34 | Not shown |
| [HNB Finance PLC](https://www.hnbfinance.lk/fixed-deposits/) | 25,000 | 31 | Not shown |
| [Janashakthi Finance PLC](https://www.janashakthifinance.lk/services/fixed-deposits/) | 5,000 | 56 | Not shown |
| [Lanka Credit and Business Finance PLC](https://www.lcbfinance.lk/product_categories/fixed-deposits/) | 10,000 | 17 | Not shown |
| [LB Finance PLC](https://www.lbfinance.com/fixed-deposits/fixed-deposits) | 5,000 | 25 | 2026-12-16 |
| [LOLC Finance PLC](https://www.lolcfinance.com/rates-and-returns/interest-rates/) | 5,000 | 29 | Not shown |
| [Mahindra Ideal Finance Limited](https://www.mahindraifl.lk/products/fixed-deposits/) | 50,000 | 20 | Not shown |
| [Mercantile Investments and Finance PLC](https://www.mi.com.lk/index.php/en/products-and-services/main-products/fixed-deposit) | 25,000 | 34 | 2026-10-01 |
| [Merchant Bank of Sri Lanka & Finance PLC](https://www.mbslbank.com/en/services/personal-services/deposits/fixed-deposits/) | 5,000 / 10,000 | 29 | 2026-12-10 |
| [People's Leasing & Finance PLC](https://www.plc.lk/products/fixed-deposits-savings/fixed-deposits/) | 10,000 / 100,000 | 15 | 2026-12-14 |
| [PMF Finance PLC](https://pmf.lk/en/fixed-deposit/) | 5,000 | 31 | Not shown |
| Richard Pieris Finance Limited | — | — | No usable rates |
| [Sarvodaya Development Finance PLC](https://www.sarvodayafinance.lk/en/products/fixed-deposits) | 5,000 | 34 | 2026-10-01 |
| [Senkadagala Finance PLC](https://www.senfin.com/en/personal/fixed-deposits) | 1,000 | 19 | 2026-12-30 |
| [Singer Finance (Lanka) PLC](https://www.singerfinance.com/products/fixed-deposit/standard-fixed-deposits) | 5,000 | 78 | 2026-10-01 |
| [Siyapatha Finance PLC](https://www.siyapatha.lk/fixed-deposits/) | 10,000 | 40 | 2026-08-17 |
| [SMB Finance PLC](https://www.smblk.com/products-services/fixed-deposits/) | 5,000 | 15 | 2026-10-15 |
| [Softlogic Finance PLC](https://softlogicfinance.lk/fixed-deposit-rates/) | 10,000 | 37 | 2026-11-04 |
| [UB Finance PLC](https://www.ubf.lk/sec/2_fixed_deposits.php) | 25,000 | 45 | 2026-10-02 |
| [Vallibel Finance PLC](https://vallibelfinance.com/services/fixed-deposits/) | 5,000 | 41 | Not shown |

Two minimums mean the higher one applies to deposits that pay monthly interest. Where a company publishes effective annual rates, they were used to check the stored rates.

### Known gaps

- **Central Finance:** the website did not respond when checked.
- **Richard Pieris Finance:** only a senior citizen table is published, without an age limit.
- **People's Leasing:** the site blocks automated access, so its rates come from web search results of its own page and are marked as a secondary source. Some terms are missing.
- **Senior citizen rates:** used only where the company states the age limit. See [age-based FD eligibility](./fd-eligibility.md#finance-companies).

## How plans stay fast

With every company on, a plan has more than 700 extra products to choose from. The fast strategies skip a product when another company with the same transfer fees offers the same term and payout at the same or a better rate, with the same or a lower minimum. The limit used to judge a plan, and the exact search, still use every product.
