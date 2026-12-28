const isoDate = value => {
  if (value instanceof Date) return value.toISOString().slice(0, 10);
  const text = String(value ?? "");
  return /^\d{8}$/.test(text) ? text.slice(0, 4) + "-" + text.slice(4, 6) + "-" + text.slice(6) : text.slice(0, 10);
};
const dayNumber = date => Date.parse(date + "T00:00:00Z") / 86_400_000;

/**
 * Annualised money-weighted return in percent, or null when it is undefined.
 * Opening balances count as invested on the first day of the simulation.
 */
export function xirr(result) {
  const events = Object.values(result.timeline ?? {}).flat().map(event => ({ ...event, date: isoDate(event.on_date) }));
  const inflows = events.filter(event => event.event_type === "inflow" && event.amount > 0);
  const paid = events.filter(event => event.event_type === "outflow" && event.amount < 0);
  const opening = Math.max(0, Number(result.total_principal || 0) - inflows.reduce((sum, event) => sum + event.amount, 0));
  const liabilities = (result.outstanding_outflows ?? []).reduce((sum, item) => sum + Number(item.remaining || 0), 0);
  const terminal = Number(result.final_value ?? 0) - Number(result.total_outflows_paid || 0) - liabilities;

  const flows = [...inflows, ...paid].map(event => [event.date, -event.amount]);
  const start = result.start_date ? isoDate(result.start_date) : events.map(event => event.date).sort()[0];
  if (opening > 0 && start) flows.push([start, -opening]);
  flows.push([isoDate(result.end_date), terminal]);
  if (!flows.some(([, value]) => value < 0)) return null;

  const origin = Math.min(...flows.map(([date]) => dayNumber(date)));
  const dated = flows.map(([date, value]) => [(dayNumber(date) - origin) / 365, value]);
  const presentValue = rate => dated.reduce((sum, [years, value]) => sum + value / Math.pow(1 + rate, years), 0);
  let low = -0.999999, high = 1, lowValue = presentValue(low), highValue = presentValue(high);
  while (lowValue * highValue > 0 && high < 1e6) {
    high = high * 2 + 1;
    highValue = presentValue(high);
  }
  if (lowValue * highValue > 0) return null;
  for (let i = 0; i < 200; i++) {
    const middle = (low + high) / 2, value = presentValue(middle);
    if (Math.abs(value) < 1e-8) return middle * 100;
    if (lowValue * value <= 0) high = middle;
    else { low = middle; lowValue = value; }
  }
  return (low + high) / 2 * 100;
}
