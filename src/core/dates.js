const DAY_MS = 86_400_000;
const KNOWN_DATE_LIMIT = 50_000;
/** Valid date text already read, as milliseconds. Simulations read the same dates many times. */
const knownDates = new Map();

const knownPeriods = new Map();

export function parsePeriod(period) {
  const known = knownPeriods.get(period);
  if (known) return known;
  const match = /^(\d+)([dmy])$/i.exec(String(period).trim());
  if (!match) throw new RangeError(`Unknown period format ${period}; use e.g. 100d, 1m, or 1y.`);
  const parsed = Object.freeze({ amount: Number(match[1]), unit: match[2].toLowerCase() });
  if (knownPeriods.size >= KNOWN_DATE_LIMIT) knownPeriods.clear();
  knownPeriods.set(period, parsed);
  return parsed;
}

export function parseISODate(value) {
  if (value instanceof Date) return new Date(Math.floor(value.getTime() / DAY_MS) * DAY_MS);
  const known = knownDates.get(value);
  if (known !== undefined) return new Date(known);
  if (typeof value !== "string" || !/^\d{4}-\d{2}-\d{2}$/.test(value)) throw new TypeError("Date must use YYYY-MM-DD.");
  const [year, month, day] = value.split("-").map(Number);
  const result = new Date(Date.UTC(year, month - 1, day));
  if (result.getUTCFullYear() !== year || result.getUTCMonth() !== month - 1 || result.getUTCDate() !== day) throw new RangeError(`Invalid calendar date: ${value}`);
  if (knownDates.size >= KNOWN_DATE_LIMIT) knownDates.clear();
  knownDates.set(value, result.getTime());
  return result;
}

export function formatISODate(value) {
  const d = parseISODate(value);
  return [d.getUTCFullYear(), String(d.getUTCMonth() + 1).padStart(2, "0"), String(d.getUTCDate()).padStart(2, "0")].join("-");
}

export function addPeriod(start, period, multiplier = 1) {
  const date = parseISODate(start);
  const { amount, unit } = parsePeriod(period);
  const count = amount * multiplier;
  if (!Number.isInteger(count)) throw new RangeError("Period multiplier must produce a whole number.");
  if (unit === "d") return new Date(date.getTime() + count * DAY_MS);
  const months = unit === "m" ? count : count * 12;
  const targetMonth = date.getUTCMonth() + months;
  const year = date.getUTCFullYear() + Math.floor(targetMonth / 12);
  const month = ((targetMonth % 12) + 12) % 12;
  const lastDay = new Date(Date.UTC(year, month + 1, 0)).getUTCDate();
  return new Date(Date.UTC(year, month, Math.min(date.getUTCDate(), lastDay)));
}

const dayNumber = value => Math.floor(value.getTime() / DAY_MS);

export function daysBetween(start, end) {
  if (start instanceof Date && end instanceof Date) return dayNumber(end) - dayNumber(start);
  return Math.round((parseISODate(end) - parseISODate(start)) / DAY_MS);
}

export function parsePeriodDays(period, start = null) {
  if (start !== null) return daysBetween(start, addPeriod(start, period));
  const { amount, unit } = parsePeriod(period);
  if (unit === "d") return amount;
  return Math.round(amount * (unit === "m" ? 30.4375 : 365.25));
}
