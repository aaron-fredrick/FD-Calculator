import { daysBetween, formatISODate } from "../core/dates.js";
import { FDOptionManager } from "../fd-options/index.js";

const DAY_MS = 86_400_000;
const SAMPLE_PRINCIPAL = 100_000_000;
const YIELD_PRINCIPAL = 1_000_000;
// Leap years change a product's yearly yield slightly, depending on its start date.
const YIELD_TOLERANCE = 0.002;
const YIELD_SAMPLE_DAYS = 7;
// Calendar months and leap years repeat exactly every four years (1901 to 2099).
const CALENDAR_CYCLE_DAYS = 1461;
const PRODUCT_LIMIT = 2000;

const total = values => values.reduce((sum, value) => sum + value, 0);

/** Payouts per rupee by product and start day, shared by every table. */
const productPayouts = new Map();

function payoutsByStartDay(option, settings) {
  const key = [option.period_str, option.annual_rate, option.payout_type, option.payout_period_str, ...settings].join("|");
  if (!productPayouts.has(key)) {
    if (productPayouts.size >= PRODUCT_LIMIT) productPayouts.clear();
    productPayouts.set(key, []);
  }
  return productPayouts.get(key);
}

/** Products that differ only in rate: the best one is always at least as good. */
function withoutDominated(options) {
  const best = new Map();
  for (const option of options) {
    if (option.annual_rate <= 0) continue;
    const key = option.period_str + "|" + option.payout_type + "|" + option.payout_period_str;
    if (option.annual_rate > (best.get(key)?.annual_rate ?? 0)) best.set(key, option);
  }
  return [...best.values()];
}

/** Reads payouts per rupee as [days later, amount, days later, amount, ...]. */
export class PayoutReader {
  #start; #startDay; #settings;

  constructor(start, { compound = false, actual_leap_year = true, ait_enabled = false, ait_rate = 0.10 } = {}) {
    this.#start = start.getTime();
    this.#startDay = Math.round(this.#start / DAY_MS);
    this.#settings = [ait_enabled ? ait_rate : 0, Boolean(compound), Boolean(actual_leap_year)];
  }

  /** A function giving the payouts of one product opened on a given day of the plan. */
  product(option) {
    const known = payoutsByStartDay(option, this.#settings);
    return day => {
      const slot = (this.#startDay + day) % CALENDAR_CYCLE_DAYS;
      if (known[slot]) return known[slot];
      const date = new Date(this.#start + day * DAY_MS);
      return known[slot] = option.generateCashFlowComponentsAfterAIT(SAMPLE_PRINCIPAL, date, ...this.#settings)
        .flatMap(flow => [daysBetween(date, flow.date), flow.amount / SAMPLE_PRINCIPAL]);
    };
  }
}

/** Value of payouts per rupee, or 0 when the deposit would end after the last day. */
export function valueOfPayouts(payouts, day, values) {
  if (day + payouts[payouts.length - 2] >= values.length) return 0;
  let total = 0;
  for (let index = 0; index < payouts.length; index += 2) total += payouts[index + 1] * values[day + payouts[index]];
  return total;
}

/**
 * What one rupee of cash in each place, on each day, can become by the end day.
 *
 * This is backward induction (dynamic programming) on the time-expanded network
 * of a generalized flow: places and days are nodes, while deposits and transfers
 * are arcs with gains and losses. Minimum deposits are left out.
 *
 * @param places [{ options, endValue }] one entry per bank account
 * @param keep keep[from][to] is the part of a rupee left after a transfer
 * @param endless { fromDay, rate } for plans with no end. From that day a rupee's value
 *   falls by the best long-run daily growth, so no deposit is favoured for ending on a
 *   given date. This is relative value iteration with the maximum cycle ratio as gain.
 */
export function solveCashValues(places, keep, reader, endDay, endless = null) {
  const products = places.map(place => withoutDominated(place.options).map(option => reader.product(option)));
  const values = places.map(() => new Float64Array(endDay + 1));
  for (let day = endDay; day >= 0; day--) {
    for (let place = 0; place < places.length; place++) {
      if (endless && day >= endless.fromDay) {
        values[place][day] = places[place].endValue * Math.exp(endless.rate * (endless.fromDay - day));
        continue;
      }
      let best = day === endDay ? places[place].endValue : values[place][day + 1];
      for (const payoutsOn of products[place]) best = Math.max(best, valueOfPayouts(payoutsOn(day), day, values[place]));
      values[place][day] = best;
    }
    // Moving is worthwhile when another place is better even after the fee.
    const before = values.map(row => row[day]);
    for (let to = 0; to < places.length; to++) for (let from = 0; from < places.length; from++) {
      if (from !== to) values[from][day] = Math.max(values[from][day], before[to] * keep[from][to]);
    }
  }
  return values;
}

/**
 * The most each rupee can become when transfers are free and there are no minimum
 * deposits. No real plan can do better, so this proves how good a plan is.
 */
export function solveValueLimit(options, reader, endDay) {
  return solveCashValues([{ options, endValue: 1 }], [[1]], reader, endDay)[0];
}

/** Yearly rate r where money put in and taken out balances to zero, or null. */
export function yearlyReturn(flows) {
  const present = rate => total(flows.map(flow => flow.amount * Math.exp(-rate * flow.years)));
  let low = -1, high = 1;
  if (!(present(low) > 0 && present(high) < 0)) return null;
  while (high - low > 1e-10) {
    const middle = (low + high) / 2;
    if (present(middle) > 0) low = middle;
    else high = middle;
  }
  return Math.expm1(low);
}

const knownYields = new Map();
const KNOWN_YIELD_LIMIT = 5000;

/** Effective yearly yield after tax when every payout is reinvested at the same yield. */
export function effectiveAnnualYield(option, start, { compound = false, actual_leap_year = true, ait_rate = 0 } = {}) {
  if (option.annual_rate <= 0) return 0;
  const key = [option.period_str, option.annual_rate, option.payout_type, option.payout_period_str,
    formatISODate(start), compound, actual_leap_year, ait_rate].join("|");
  if (knownYields.has(key)) return knownYields.get(key);
  const flows = option.generateCashFlowComponentsAfterAIT(YIELD_PRINCIPAL, start, ait_rate, compound, actual_leap_year)
    .map(flow => ({ amount: flow.amount, years: daysBetween(start, flow.date) / 365 }));
  const value = yearlyReturn([{ amount: -YIELD_PRINCIPAL, years: 0 }, ...flows]) ?? 0;
  if (knownYields.size >= KNOWN_YIELD_LIMIT) knownYields.clear();
  knownYields.set(key, value);
  return value;
}

/**
 * The fastest long-run growth any plan can have with these accounts.
 *
 * Repeating deposits form cycles, and a cycle grows no faster than its best single
 * deposit (the maximum cycle ratio). So the limit is the best yield of any product
 * on any start date.
 */
export function fastestGrowth({ options, accounts }, start, terms) {
  const catalogue = new FDOptionManager(options);
  const products = [...new Set(accounts.flatMap(account => catalogue.getAccountOptions(account)))];
  const yields = products.map(option => effectiveAnnualYield(option, start, terms));
  const best = Math.max(0, ...yields);
  let fastest = best;
  products.filter((_, index) => best > 0 && yields[index] >= best - YIELD_TOLERANCE).forEach(option => {
    for (let day = 1; day < CALENDAR_CYCLE_DAYS; day += YIELD_SAMPLE_DAYS) {
      fastest = Math.max(fastest, effectiveAnnualYield(option, new Date(start.getTime() + day * DAY_MS), terms));
    }
  });
  return fastest;
}
