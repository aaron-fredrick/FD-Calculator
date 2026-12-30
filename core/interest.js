import { parsePeriodDays, parseISODate } from "./dates.js";

export function getYearBaseDays(onDate = null, actualLeapYear = true) {
  if (!actualLeapYear || onDate === null) return 365;
  const year = (onDate instanceof Date ? onDate : parseISODate(onDate)).getUTCFullYear();
  return year % 4 === 0 && (year % 100 !== 0 || year % 400 === 0) ? 366 : 365;
}

export function calcInterest(principal, annualRatePct, days, onDate = null, compound = false, actualLeapYear = true) {
  if (!Number.isFinite(principal)) throw new TypeError("principal must be finite.");
  if (!Number.isFinite(annualRatePct)) throw new TypeError("annualRatePct must be finite.");
  if (!Number.isFinite(days)) throw new TypeError("days must be finite.");
  if (days < 0) throw new RangeError("days cannot be negative.");
  const baseDays = getYearBaseDays(onDate, actualLeapYear);
  const rate = annualRatePct / 100;
  return compound
    ? principal * ((1 + rate / baseDays) ** days - 1)
    : principal * rate / baseDays * days;
}

export { parsePeriodDays };
