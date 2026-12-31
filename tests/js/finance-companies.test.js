import test from "node:test";
import assert from "node:assert/strict";
import { fileURLToPath } from "node:url";
import { validateConfiguration } from "../../src/core/configuration.js";
import { validateConfigurationShape } from "../../src/core/config-schema.js";
import { includedFinanceCompanies, isFinanceCompany, scenarioBankIds, shortlistCompanies } from "../../src/core/finance-companies.js";
import { Account, FDOption, TransferFeeConfig } from "../../src/core/models.js";
import { configurationForReport } from "../../src/core/simulation-modes.js";
import { loadBankCatalogue, loadFDOptions } from "../../src/io/data-loader.js";
import { parseCSV } from "../../src/io/csv.js";
import { readFileSync } from "node:fs";
import { planSummary } from "../../src/reporting/plan-summary.js";
import { runSimulationTask } from "../../src/web/simulation-task.js";

const INDEX = fileURLToPath(new URL("../../data/fd_options/fd_options.csv", import.meta.url));
const registry = await loadBankCatalogue();
const index = Object.fromEntries(parseCSV(readFileSync(INDEX, "utf8")).map(row => [row.bank_id, row]));
const keys = Object.fromEntries(Object.values(index).map(row => [row.bank_id, row.bank_key]));
const listed = Object.keys(registry).filter(id => isFinanceCompany(registry[id]));

const scenario = (extra = {}) => ({
  strategy: "gaml", investment: { start_date: "2026-12-30", end_date: "2027-12-30" },
  accounts: { main: { bank_id: "LK_COMMERCIAL_BANK_OF_CEYLON", label: "Main", balance: 500000 } },
  consolidation_account_id: "main", ...extra
});
async function validated(raw) {
  const options = await loadFDOptions(INDEX, scenarioBankIds(raw, registry, index));
  const config = validateConfiguration(raw, { bankRegistry: registry, bankKeyById: keys, options, today: "2026-12-30" });
  config.bank_registry = registry;
  return config;
}
const run = config => {
  const result = runSimulationTask(config);
  return { result, reported: configurationForReport(config, result) };
};

test("every licensed finance company is in the catalogue with a LKR 25 transfer fee", () => {
  assert.equal(listed.length, 30);
  for (const id of listed) {
    assert.equal(registry[id].intra_bank_transfer_fee, "0", id);
    assert.equal(registry[id].domestic_inter_bank_transfer_fee, "25", id);
    assert.ok(index[id], id + " needs an index entry");
  }
});

test("finance company rates are complete, unique and senior rates state their age rule", async () => {
  const withRates = listed.filter(id => index[id].research_status !== "no_public_rate_verified");
  assert.equal(withRates.length, 28);
  const options = await loadFDOptions(INDEX, withRates);
  for (const id of withRates) {
    const own = options.filter(option => option.bank_id === id);
    assert.equal(new Set(own.map(option => option.label)).size, own.length, id + " repeats a label");
    assert.ok(own.some(option => option.customer_segment === "general"), id);
  }
  for (const option of options) {
    const name = option.bank_id + " " + option.label;
    assert.ok(option.annual_rate >= 5 && option.annual_rate <= 18, name);
    assert.ok(option.min_amount >= 1000 && /^https:/.test(option.source_url), name);
    if (option.customer_segment === "senior") assert.equal(option.min_age, 60, name);
  }
});

test("finance companies stay out of a plan unless they are included", async () => {
  for (const raw of [scenario(), scenario({ finance_companies: { include: false, excluded: [] } })]) {
    assert.deepEqual(includedFinanceCompanies(raw, registry, index), []);
    const config = await validated(raw);
    assert.deepEqual(config.accounts.map(account => account.id), ["main"]);
  }
});

test("an included company needs no account from the user, and an unticked one is never used", async () => {
  const everyone = await validated(scenario({ finance_companies: { include: true } }));
  assert.equal(everyone.accounts.length, 29);
  assert.equal(everyone.consolidation_account_id, "main");
  assert.ok(everyone.accounts.slice(1).every(account => account.balance === 0));

  const excluded = listed.filter(id => id !== "LK_LB_FINANCE" && id !== "LK_CENTRAL_FINANCE");
  const { result, reported } = run(await validated(scenario({ finance_companies: { include: true, excluded } })));
  assert.deepEqual([...new Set(result.bookings.map(booking => booking.bank_id))], ["LK_LB_FINANCE"]);
  // One transfer there and one back.
  assert.equal(result.total_transfer_fees, 50);
  assert.deepEqual(reported.accounts.map(account => account.label), ["Main", "LB Finance PLC"]);
  assert.deepEqual(Object.keys(result.accounts), ["main", "LK_LB_FINANCE"]);
});

test("a company the user already has an account at is not added twice", async () => {
  const raw = scenario({ finance_companies: { include: true } });
  raw.accounts.own = { bank_id: "LK_LB_FINANCE", label: "My LB account", balance: 0 };
  const config = await validated(raw);
  assert.deepEqual(config.accounts.filter(account => account.bank_id === "LK_LB_FINANCE").map(account => account.id), ["own"]);
});

test("including more companies never lowers the proven result of a single deposit plan", async () => {
  const banks = run(await validated(scenario())).result;
  const all = run(await validated(scenario({ finance_companies: { include: true } }))).result;
  assert.ok(all.range_outcome.best_proven);
  assert.ok(all.range_outcome.value > banks.range_outcome.value);
});

test("results name the companies to open accounts with and warn above the insurance limit", async () => {
  const only = id => ({ include: true, excluded: listed.filter(item => item !== id) });
  const small = run(await validated(scenario({ finance_companies: only("LK_LB_FINANCE") })));
  const notices = planSummary(small.result, small.reported).notices;
  assert.equal(notices.length, 1);
  assert.match(notices[0], /uses LB Finance PLC\. Open an account with the company/);

  const raw = scenario({ finance_companies: only("LK_LB_FINANCE") });
  raw.accounts.main.balance = 2_000_000;
  const large = run(await validated(raw));
  assert.match(planSummary(large.result, large.reported).notices[1], /covers up to LKR 1,100,000 per person at each bank or finance company, including savings and interest.*LB Finance PLC \(up to LKR 2,\d{3},\d{3}\.\d\d\)/);

  const banks = run(await validated(scenario()));
  assert.deepEqual(planSummary(banks.result, banks.reported).notices, []);
  const rich = scenario();
  rich.accounts.main.balance = 2_000_000;
  const bank = run(await validated(rich));
  const bankNotices = planSummary(bank.result, bank.reported).notices;
  assert.equal(bankNotices.length, 1, "banks have the same insurance limit");
  assert.match(bankNotices[0], /goes above that at Commercial Bank of Ceylon/);
});

test("the insurance warning counts interest that has not been paid out yet", () => {
  const id = "LK_LB_FINANCE", day = text => new Date(text + "T00:00:00Z");
  const booking = (principal, start, end, cash_flows) => ({
    account_id: id, principal, start: day(start), end: day(end),
    cash_flows: cash_flows.map(([date, amount]) => ({ date: day(date), amount })),
    option: { annual_rate: 12, period_str: "12m", payout_type: "cumulative", payout_period_str: "" }
  });
  const warning = (...bookings) => planSummary(
    { bookings, timeline: {}, end_date: day("2029-01-01"), contributed_capital: 0, net_interest_after_ait: 0, total_outflows_paid: 0, outstanding_liabilities: 0 },
    { start: day("2027-01-01"), accounts: [{ id, bank_id: id, label: "LB" }], bank_registry: registry }
  ).notices[1];

  assert.match(warning(booking(1_050_000, "2027-01-01", "2028-01-01", [["2028-01-01", 1_176_000]])), /up to LKR 1,176,000\.00/);
  assert.equal(warning(booking(980_000, "2027-01-01", "2028-01-01", [["2028-01-01", 1_097_600]])), undefined);
  assert.equal(warning(booking(982_142.86, "2027-01-01", "2028-01-01", [["2028-01-01", 1_100_000]])), undefined, "exactly at the limit is covered");
  // Interest that is paid out no longer sits at the company.
  assert.equal(warning(booking(1_050_000, "2027-01-01", "2027-03-01", [["2027-02-01", 10_500], ["2027-03-01", 1_060_500]])), undefined);
  // Money that matures and is deposited again the same day is counted once.
  assert.equal(warning(
    booking(600_000, "2027-01-01", "2027-07-01", [["2027-07-01", 636_000]]),
    booking(636_000, "2027-07-01", "2028-01-01", [["2028-01-01", 674_000]])
  ), undefined);
  // Halfway through its year the first deposit has earned half of its interest.
  assert.match(warning(
    booking(600_000, "2027-01-01", "2028-01-01", [["2028-01-01", 673_000]]),
    booking(500_000, "2027-01-01", "2027-07-03", [["2027-07-03", 530_000]])
  ), /up to LKR 1,166,600\.00/);

  // Installments return part of the deposit each time, so only the interest share adds to what is held.
  const installments = principal => {
    const option = new FDOption({ label: "Installments", period_str: "12m", annual_rate: 12, payout_type: "installment", payout_period_str: "1m" });
    const start = day("2027-01-01");
    return { account_id: id, principal, start, end: day("2028-01-01"), cash_flows: option.generateCashFlows(principal, start), option };
  };
  assert.equal(warning(installments(1_010_000)), undefined);
  assert.match(warning(installments(1_095_000)), /up to LKR 1,105,950\.00/);
});

test("the insurance warning counts savings at the same bank", async () => {
  const bank = "LK_LB_FINANCE", other = "LK_COMMERCIAL_BANK_OF_CEYLON", day = text => new Date(text + "T00:00:00Z");
  const deposit = {
    account_id: "a", principal: 1_000_000, start: day("2027-01-01"), end: day("2028-01-01"),
    cash_flows: [{ date: day("2027-07-01"), amount: 60_000 }, { date: day("2028-01-01"), amount: 1_060_000 }],
    option: { annual_rate: 12, period_str: "12m", payout_type: "periodic_interest", payout_period_str: "6m" }
  };
  const event = (date, account_id, balance_after) => ({ event_type: "cash_flow", on_date: day(date), account_id, amount: 0, label: "", balance_after });
  const warning = (accounts, ...events) => planSummary(
    { bookings: [deposit], timeline: { 1: events }, end_date: day("2028-01-01"), contributed_capital: 0, net_interest_after_ait: 0, total_outflows_paid: 0, outstanding_liabilities: 0 },
    { start: day("2027-01-01"), accounts, bank_registry: registry }
  ).notices.find(notice => /insurance/.test(notice));
  const own = [{ id: "a", bank_id: bank, balance: 1_000_000 }], opened = event("2027-01-01", "a", 0);

  assert.equal(warning(own, opened, event("2027-07-01", "a", 0), event("2028-01-01", "a", 1_060_000)), undefined, "interest was moved away");
  assert.match(warning(own, opened, event("2027-07-01", "a", 60_000), event("2028-01-01", "a", 1_120_000)), /up to LKR 1,120,000\.00/);
  // A second account counts at the same bank, and not at another one.
  const second = bank_id => [...own, { id: "b", bank_id, balance: 200_000 }];
  assert.match(warning(second(bank), opened, event("2027-07-01", "a", 0)), /up to LKR 1,260,000\.00/);
  assert.equal(warning(second(other), opened, event("2027-07-01", "a", 0)), undefined);

  // Savings that stay put for the whole plan count, even when nothing happens after the first day.
  const idle = planSummary(
    { bookings: [], timeline: { 1: [event("2027-01-01", "a", 1_200_000)] }, end_date: day("2028-01-01"), contributed_capital: 0, net_interest_after_ait: 0, total_outflows_paid: 0, outstanding_liabilities: 0, total_transfer_fees: 0 },
    { start: day("2027-01-01"), accounts: [{ id: "a", bank_id: bank, balance: 1_200_000 }], bank_registry: registry }
  );
  assert.match(idle.notices.join(), /up to LKR 1,200,000\.00/);

  // Plans that end on their first day: no time to deposit, or a goal that is already met.
  const large = { accounts: { main: { bank_id: other, label: "Main", balance: 2_000_000 } } };
  const oneDay = [
    ...["gaml", "greedy", "gss"].map(strategy => ({ strategy, investment: { start_date: "2026-12-30", end_date: "2026-12-30" } })),
    { investment: { start_date: "2026-12-30" }, simulation: { mode: "goal", goal: { metric: "account_balance", target: 1_500_000 } } }
  ];
  for (const extra of oneDay) {
    const { result, reported } = run(await validated(scenario({ ...large, ...extra })));
    assert.match(planSummary(result, reported).notices.join(), /up to LKR 2,000,000\.00/, JSON.stringify(extra));
  }

  // The recorded balances agree with the finished simulation for every strategy.
  for (const strategy of ["gaml", "greedy", "gss"]) {
    const { result } = run(await validated(scenario({ strategy })));
    const events = Object.values(result.timeline).flat().filter(item => item.balance_after >= 0);
    assert.ok(Math.abs(events.at(-1).balance_after - result.accounts.main.balance) < 0.011, strategy);
  }
});

test("the shortlist keeps the best product for every term, payout and minimum", () => {
  const option = (bank_id, period_str, annual_rate, min_amount) =>
    new FDOption({ label: [bank_id, period_str, annual_rate].join(" "), bank_id, period_str, annual_rate, min_amount });
  const accounts = ["BANK", "A", "B", "C"].map(id => new Account({ id, bank_id: id, bank_key: id, label: id, balance: 0 }));
  const fee_config = new TransferFeeConfig({ default_inter_bank_fee: 25 });
  const options = [
    option("BANK", "3m", 1, 5000),
    option("A", "3m", 10, 5000), option("B", "3m", 11, 50000), option("C", "3m", 9.5, 5000),
    option("B", "6m", 10, 5000), option("C", "6m", 10, 5000)
  ];
  const short = shortlistCompanies({ accounts, options, fee_config }, ["A", "B", "C"]);
  assert.deepEqual(short.options.map(item => item.label), ["BANK 3m 1", "A 3m 10", "B 3m 11", "B 6m 10"]);
  assert.deepEqual(short.accounts.map(account => account.id), ["BANK", "A", "B"]);
  const untouched = { accounts, options };
  assert.equal(shortlistCompanies(untouched, []), untouched);
});

test("the shortlist keeps a bank that is cheaper to leave, and never keeps an FD the account cannot open", () => {
  const option = (bank_id, annual_rate, is_efd = false) =>
    new FDOption({ label: bank_id + " " + annual_rate, bank_id, period_str: "2m", annual_rate, min_amount: 10000, is_efd });
  const account = (id, supports_efd = true) => new Account({ id, bank_id: id, bank_key: id, label: id, balance: 0, supports_efd });
  const labels = (accounts, options, fees = {}) => shortlistCompanies(
    { accounts, options, fee_config: new TransferFeeConfig({ default_inter_bank_fee: 25, ...fees }) }, ["A", "B"]
  ).options.map(item => item.label);

  const banks = [account("BANK"), account("A"), account("B")], tied = [option("A", 7.75), option("B", 7.75)];
  assert.deepEqual(labels(banks, tied), ["A 7.75"], "equal fees need only one");
  assert.deepEqual(labels(banks, tied, { bank_fees: { A: [0, 30] } }), ["A 7.75", "B 7.75"]);
  assert.deepEqual(labels(banks, tied, { custom_fees: { [JSON.stringify(["BANK", "B"])]: 0 } }), ["A 7.75", "B 7.75"]);

  const standardOnly = [account("BANK", false), account("A", false), account("B", false)];
  assert.deepEqual(labels(standardOnly, [option("A", 9, true), option("B", 8)]), ["B 8"]);
});

test("finance company settings are checked", async () => {
  for (const [value, message] of [
    [true, /must be an object/], [{ include: "yes" }, /include: must be boolean/],
    [{ excluded: "LK_LB_FINANCE" }, /excluded: must be an array/], [{ excluded: ["A", "A"] }, /different/], [{ only: [] }, /unknown property/]
  ]) assert.throws(() => validateConfigurationShape(scenario({ finance_companies: value })), message);
  await assert.rejects(validated(scenario({ finance_companies: { include: true, excluded: ["LK_DFCC_BANK"] } })), /unknown finance company LK_DFCC_BANK/);
});
