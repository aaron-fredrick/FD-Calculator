import { formatISODate } from "./dates.js";
import { withoutUnusedCompanies } from "./finance-companies.js";

/** Goal and continuous modes choose their own dates, so a planner runs the engine for them. */
export const isPlannedMode = mode => mode === "goal" || mode === "continuous";

/**
 * Limit a report to what the plan used: finance companies that hold a deposit, and
 * for goals only the cash plans before the goal date.
 */
export function configurationForReport(scenario, result) {
  const config = withoutUnusedCompanies(scenario, result);
  if (config.simulation?.mode !== "goal") return config;
  const end = formatISODate(result.end_date);
  const trim = summaries => (summaries ?? []).map(item => {
    const dates = item.dates.filter(date => date <= end);
    return {
      ...item, dates, occurrences: dates.length, total: item.amount * dates.length,
      ...(item.end_date && dates.length ? { end_date: dates.at(-1) } : {})
    };
  }).filter(item => item.dates.length);
  return {
    ...config, end: result.end_date,
    inflow_summaries: trim(config.inflow_summaries), outflow_summaries: trim(config.outflow_summaries)
  };
}
