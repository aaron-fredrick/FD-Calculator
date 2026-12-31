import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { optionFromRow } from "../../src/core/catalogue-row.js";
import { parseCSV } from "../../src/io/csv.js";
import { DEFAULT_FILTERS, ageText, earnings, rankRates, readFilters, termKey, termsOf, termText, writeFilters } from "../../src/web/rates-table.js";

const root = path => new URL("../../data/" + path, import.meta.url);
const table = path => parseCSV(readFileSync(root(path), "utf8"), path);
const banks = Object.fromEntries(table("banks/banks.csv").map(row => [row.id, row]));
const listed = table("fd_options/fd_options.csv").filter(row => row.research_status !== "no_public_rate_verified");
const options = listed.flatMap(entry => table("fd_options/" + entry.options_file)
  .map(row => optionFromRow(row, { bank_id: entry.bank_id, bank_key: entry.bank_key })));
const start = new Date("2026-12-30T00:00:00Z");
const rank = (filters = {}, sort) => rankRates(options, banks, { ...DEFAULT_FILTERS, ...filters }, start, sort);

const row = (bank_id, fields = {}) => optionFromRow({ name: bank_id, period: "12m", annual_rate: "10", min_amount: "1000", ...fields }, { bank_id, bank_key: bank_id });
const places = { A: { name: "A", bank_type: "commercial" }, B: { name: "B", bank_type: "finance_company" } };
const names = (list, filters, sort) => rankRates(list, places, { ...DEFAULT_FILTERS, ...filters }, start, sort).map(item => item.option.bank_id);

test("the real catalogue ranks one best product per institution", () => {
  const rows = rank();
  assert.ok(rows.length > 35);
  assert.equal(new Set(rows.map(item => item.option.bank_id)).size, rows.length);
  assert.ok(rows.every((item, index) => index === 0 || rows[index - 1].yield >= item.yield));
  assert.ok(rows.every(item => item.option.customer_segment === "general" && termKey(item.option.period_str) === "12m"));
  // Over one year with interest at the end, the return is the published rate less 10% tax.
  for (const item of rows) assert.ok(Math.abs(item.yield * 100 - item.option.annual_rate * 0.9) < 0.01, item.bank.name);
  assert.ok(rank({ every: true }).length > rows.length);
});

test("filters keep only what was asked for", () => {
  const list = [row("A"), row("B", { annual_rate: "12" })];
  assert.deepEqual(names(list), ["B", "A"]);
  assert.deepEqual(names(list, { place: "bank" }), ["A"]);
  assert.deepEqual(names(list, { place: "company" }), ["B"]);
  assert.deepEqual(names([row("A", { eFD: "true" }), row("B")], { efd: false }), ["B"]);
  assert.deepEqual(names([row("A", { min_amount: "50000" }), row("B")], { amount: 40000 }), ["B"]);
  assert.deepEqual(names([row("A", { min_amount: "" }), row("B")], { amount: 20000 }), ["B"], "an unpublished minimum counts as 25,000");
  const monthly = row("A", { payout_type: "periodic_interest", payout_period: "1m" });
  assert.deepEqual(names([monthly, row("B")], { payout: "monthly" }), ["A"]);
  assert.deepEqual(names([monthly, row("B")]), ["B"]);
  assert.deepEqual(names([row("A", { period: "1y" }), row("B", { period: "365d" })]), ["A"]);
  const senior = row("A", { customer_segment: "senior", min_age: "55", min_age_inclusive: "false" });
  assert.deepEqual(names([senior, row("B")]), ["B"]);
  assert.deepEqual(names([senior, row("B")], { person: "senior" }).sort(), ["A", "B"]);
  assert.equal(ageText(senior), "Senior citizens, over 55");
  assert.equal(ageText(row("B")), "");
});

test("interest paid monthly beats the same rate paid at the end, and long terms are not flattered", () => {
  const monthly = row("A", { payout_type: "periodic_interest", payout_period: "1m" });
  assert.deepEqual(names([row("B"), monthly], { payout: "any" }), ["A", "B"]);
  assert.deepEqual(names([row("A", { period: "60m", annual_rate: "12" }), row("B", { annual_rate: "11" })], { term: "any" }), ["B", "A"]);
  assert.deepEqual(names([row("A", { min_amount: "5000" }), row("B", { annual_rate: "12", min_amount: "9000" })], {}, "minimum"), ["A", "B"]);
});

test("earnings match the engine after tax", () => {
  const end = earnings(row("A"), 1_000_000, start, 0.1);
  assert.ok(Math.abs(end.total - 90_000) < 0.01 && end.monthly === null);
  const monthly = earnings(row("A", { payout_type: "periodic_interest", payout_period: "1m" }), 1_000_000, start, 0.1);
  assert.ok(Math.abs(monthly.monthly - 7_500) < 1);
});

test("terms and filters survive a trip through the address, but the amount stays private", () => {
  assert.equal(termKey("3y"), "36m");
  assert.equal(termText("1m"), "1 month");
  assert.equal(termText("400d"), "400 days");
  const terms = termsOf(options);
  assert.ok(terms.indexOf("100d") < terms.indexOf("4m") && new Set(terms).size === terms.length);
  const filters = { ...DEFAULT_FILTERS, term: "any", payout: "monthly", place: "bank", tax: false, amount: 750000 };
  assert.ok(!writeFilters(filters).includes("750000"));
  assert.deepEqual(readFilters(writeFilters(filters), terms), { ...filters, amount: null });
  assert.equal(writeFilters(DEFAULT_FILTERS), "");
  assert.deepEqual(readFilters("?term=9x&payout=<b>&tax=maybe&amount=5", terms), DEFAULT_FILTERS);
});
