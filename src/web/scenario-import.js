import { addPeriod, formatISODate, parsePeriod } from "../core/dates.js";
import { resolveDate } from "../core/configuration.js?v=age-eligibility-1";

const COMMON_INTERVALS = [["1m", "Monthly"], ["2m", "Every 2 months"], ["3m", "Quarterly"], ["6m", "Every 6 months"], ["1y", "Yearly"]];
const UNIT_NAMES = { d: "day", m: "month", y: "year" };
const isBlank = value => value === null || value === undefined || !String(value).trim();

/** Turn a date or keyword into YYYY-MM-DD. Blank or half-typed draft values use the fallback. */
export function importDate(value, fallback, { startDate = null, endDate = null, today = null } = {}) {
  if (isBlank(value)) return fallback;
  try {
    return formatISODate(resolveDate(value, { investmentStart: startDate, investmentEnd: endDate, today }));
  } catch {
    return fallback;
  }
}

/** Convert a configured inflow or outflow to form values without changing its schedule. */
export function importCashPlan(plan, { startDate, endDate, today }) {
  const period = { startDate, endDate, today };
  const interval = isBlank(plan.interval) ? plan.interval : String(plan.interval).trim().toLowerCase();
  // As in the engine, a recurring plan without a first date starts one interval into the period.
  const defaultStart = plan.start_date == null && interval && startDate
    ? formatISODate(addPeriod(startDate, interval)) : startDate;
  const dates = Array.isArray(plan.dates) ? plan.dates : String(plan.dates ?? "").split(",");
  return {
    ...plan,
    type: plan.type ?? "recurring",
    interval,
    start_date: importDate(plan.start_date, defaultStart, period),
    end_date: importDate(plan.end_date, endDate, period),
    dates: dates.map(date => importDate(date, String(date).trim(), period)).filter(Boolean).join(",")
  };
}

/** Interval choices, including an imported interval that is not one of the common ones. */
export function intervalChoices(selected) {
  if (isBlank(selected) || COMMON_INTERVALS.some(([value]) => value === selected)) return COMMON_INTERVALS;
  const { amount, unit } = parsePeriod(selected);
  return [...COMMON_INTERVALS, [selected, "Every " + (amount === 1 ? "" : amount + " ") + UNIT_NAMES[unit] + (amount === 1 ? "" : "s")]];
}
