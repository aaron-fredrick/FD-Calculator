import { formatISODate } from "./dates.js";

/** Goal and continuous modes choose their own dates, so a planner runs the engine for them. */
export const isPlannedMode = mode => mode === "goal" || mode === "continuous";

/** Limit cash-plan summaries to what happened before the goal date, for reports. */
export function configurationForReport(config, result) {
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
