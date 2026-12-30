import { AIT_RATE, CUMULATIVE } from "../core/models.js";
import { isFinanceCompany } from "../core/finance-companies.js";
import { effectiveAnnualYield } from "../strategies/cash-value.js";

export const DEFAULT_FILTERS = { term: "12m", payout: "maturity", place: "all", person: "general", efd: true, tax: true, every: false, amount: null };
const CHOICES = { payout: ["maturity", "monthly", "any"], place: ["all", "bank", "company"], person: ["general", "senior", "minor"] };

/** "3y" and "36m" are the same term. */
export function termKey(period) {
  const [, count, unit] = /^(\d+)([dmy])$/i.exec(period);
  return unit.toLowerCase() === "y" ? Number(count) * 12 + "m" : Number(count) + unit.toLowerCase();
}
export function termText(period) {
  const key = termKey(period), count = parseInt(key, 10), unit = key.endsWith("d") ? "day" : "month";
  return count + " " + unit + (count === 1 ? "" : "s");
}

/** Every term in the catalogue, shortest first. */
export function termsOf(options) {
  const days = new Map(options.map(option => [termKey(option.period_str), option.days]));
  return [...days].sort((a, b) => a[1] - b[1]).map(([key]) => key);
}

/** Filters from the page address. Anything unknown falls back to the default. */
export function readFilters(search, terms) {
  const query = new URLSearchParams(search), filters = { ...DEFAULT_FILTERS };
  if (query.get("term") === "any" || terms.includes(query.get("term"))) filters.term = query.get("term");
  for (const [name, allowed] of Object.entries(CHOICES)) if (allowed.includes(query.get(name))) filters[name] = query.get(name);
  for (const name of ["efd", "tax", "every"]) if (["0", "1"].includes(query.get(name))) filters[name] = query.get(name) === "1";
  return filters;
}

/** The address for these filters. The amount is private, so it never goes in. */
export function writeFilters(filters) {
  const query = new URLSearchParams();
  for (const [name, value] of Object.entries(DEFAULT_FILTERS)) {
    if (name === "amount" || filters[name] === value) continue;
    query.set(name, typeof value === "boolean" ? (filters[name] ? "1" : "0") : filters[name]);
  }
  return query.size ? "?" + query : "";
}

const paysMonthly = option => option.payout_type !== CUMULATIVE && ["1m", "30d"].includes(option.payout_period_str);

function matches(option, bank, filters) {
  const company = isFinanceCompany(bank);
  return (filters.term === "any" || termKey(option.period_str) === filters.term) &&
    (filters.payout === "any" || (filters.payout === "monthly" ? paysMonthly(option) : option.payout_type === CUMULATIVE)) &&
    (filters.place === "all" || (filters.place === "company") === company) &&
    (option.customer_segment === "general" || option.customer_segment === filters.person) &&
    (filters.efd || !option.is_efd) &&
    (!filters.amount || filters.amount >= option.min_amount);
}

/** What a deposit of `amount` pays: each regular payment, and the interest over the whole term. */
export function earnings(option, amount, start, taxRate) {
  const flows = option.generateCashFlowComponentsAfterAIT(amount, start, taxRate);
  const total = flows.reduce((sum, flow) => sum + flow.amount, 0) - amount;
  return { total, monthly: paysMonthly(option) ? total / flows.length : null };
}

const SORTS = {
  yield: (a, b) => b.yield - a.yield, rate: (a, b) => b.option.annual_rate - a.option.annual_rate,
  name: (a, b) => a.bank.name.localeCompare(b.bank.name), minimum: (a, b) => a.option.min_amount - b.option.min_amount
};
const best = (a, b) => SORTS.yield(a, b) || SORTS.rate(a, b) || a.option.min_amount - b.option.min_amount ||
  a.option.days - b.option.days || SORTS.name(a, b);

/** Matching products, best first. Shows one per institution unless every product is wanted. */
export function rankRates(options, banks, filters, start, sort = "yield") {
  const taxRate = filters.tax ? AIT_RATE : 0;
  let rows = options.filter(option => matches(option, banks[option.bank_id], filters)).map(option => ({
    option, bank: banks[option.bank_id], yield: effectiveAnnualYield(option, start, { ait_rate: taxRate })
  })).sort(best);
  if (!filters.every) {
    const seen = new Set();
    rows = rows.filter(row => !seen.has(row.option.bank_id) && seen.add(row.option.bank_id));
  }
  return sort === "yield" ? rows : rows.sort((a, b) => SORTS[sort](a, b) || best(a, b));
}

/** Who may open it, in plain words. Empty when anyone can. */
export function ageText(option) {
  if (option.customer_segment === "general") return "";
  const kind = option.customer_segment === "senior" ? "Senior citizens" : "Children";
  const limits = [];
  if (option.min_age !== null) limits.push(option.min_age_inclusive ? option.min_age + " or older" : "over " + option.min_age);
  if (option.max_age !== null) limits.push(option.max_age_inclusive ? option.max_age + " or younger" : "under " + option.max_age);
  return kind + (limits.length ? ", " + limits.join(" and ") : "");
}
