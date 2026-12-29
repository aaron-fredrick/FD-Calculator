import { addPeriod, daysBetween, formatISODate, parseISODate } from "../core/dates.js";
import { INSTALLMENT } from "../core/models.js";
import { SimulationEngine } from "../core/simulation.js";
import { recordDecisions, replayDecisions } from "./decision-replay.js";
import { maximumGrowthRate } from "./search-strategy-base.js";

const DAY_MS = 86_400_000;
const EPS = 0.005;
// Interest is rounded to cents on every deposit, which can add a little to a bound.
const ROUNDING_ALLOWANCE = 1;
const LARGE_OUTFLOW_SHARE = 0.02;
export const GOAL_LIMIT_PERIOD = "30y";
export const GOAL_METRIC = "account_balance";

const round2 = value => Math.round((value + Number.EPSILON) * 100) / 100;
const upTo = (schedule, endKey) =>
  Object.fromEntries(Object.entries(schedule ?? {}).filter(([date]) => date <= endKey));

/** Fastest growth any product allows. Used only to skip dates that are certainly too early. */
function optimisticGrowth(options, start, end, { compound, actual_leap_year, ait_enabled, ait_rate }) {
  // Tax on compounded interest is paid at the end, so only simple interest can use the lower rate.
  const kept = ait_enabled && !compound ? 1 - ait_rate : 1;
  const simple = Math.max(0, ...options.filter(option => option.payout_type !== INSTALLMENT)
    .map(option => option.annual_rate / 100)) * kept;
  const installments = options.filter(option => option.payout_type === INSTALLMENT);
  return installments.length
    ? Math.max(simple, maximumGrowthRate(installments, start, end, compound, actual_leap_year)) : simple;
}

/**
 * Find the earliest date the goal account can hold the target.
 *
 * Each candidate date is an ordinary date-range simulation ending that day,
 * where all money finishes in the goal (consolidation) account. The strategies
 * therefore keep their normal behaviour, and the shared engine does all the
 * accounting. Outflows due after the goal date are not considered.
 *
 * @param strategies fast strategies tried on every candidate date
 * @param refine optional slower strategy used to look for an even earlier date
 */
export function planGoal({
  input, target, strategies, refine = null, time_limit_ms = 0, clock = () => performance.now()
}) {
  target = Number(target);
  if (!Number.isFinite(target) || target <= 0) throw new RangeError("Goal target must be greater than zero.");
  if (!strategies?.length) throw new TypeError("Goal planning requires at least one strategy.");

  const startedAt = clock();
  const elapsed = () => clock() - startedAt;
  const timeLeft = share => time_limit_ms === 0 || elapsed() < time_limit_ms * share;
  const start = parseISODate(input.start);
  const limit = addPeriod(start, GOAL_LIMIT_PERIOD);
  const limitDay = daysBetween(start, limit);
  const dateOn = day => new Date(start.getTime() + day * DAY_MS);
  const goalAccountId = String(input.consolidation_account_id ?? input.inflow_account_id ?? input.accounts[0].id);
  let simulations = 0;

  const simulate = (strategy, day) => {
    const end = dateOn(day), endKey = formatISODate(end);
    simulations++;
    const result = new SimulationEngine().run(strategy, {
      ...input, start, end, simulation: { mode: "scoped" }, consolidation_account_id: goalAccountId,
      inflow_schedule: upTo(input.inflow_schedule, endKey),
      outflow_schedule: upTo(input.outflow_schedule, endKey)
    });
    const value = result.valid
      ? result.accounts[goalAccountId].balance - result.outstanding_liabilities : -Infinity;
    return { day, result, value };
  };

  const attempt = (strategy, day) => {
    const { strategy: recorder, decisions } = recordDecisions(strategy);
    try {
      return { ...simulate(recorder, day), strategy, decisions };
    } catch (error) {
      // Strategies throw when a strict outflow cannot be paid by this date.
      if (/strict outflow/i.test(String(error?.message))) return { day, value: -Infinity, strategy, decisions };
      throw error;
    }
  };
  const reached = plan => plan.value + EPS >= target;

  // A plan can hold the target before its end date, once its last deposit has matured.
  const inflowDays = Object.keys(input.inflow_schedule ?? {})
    .map(date => daysBetween(start, parseISODate(date)));
  const tighten = plan => {
    const settled = Math.max(0, ...plan.result.bookings.map(booking => daysBetween(start, booking.end)),
      ...plan.decisions.map(item => daysBetween(start, parseISODate(item.date))));
    const days = [settled, ...inflowDays.filter(day => day > settled)]
      .filter(day => day < plan.day).sort((a, b) => a - b);
    for (const day of days) {
      const shorter = simulate(replayDecisions(plan.strategy, plan.decisions), day);
      if (reached(shorter)) return { ...plan, ...shorter };
    }
    return plan;
  };
  const bestOn = (day, candidates = strategies) => candidates.map(strategy => attempt(strategy, day))
    .reduce((best, plan) => plan.value > best.value + EPS ? plan : best);

  // No plan can beat every rupee growing at the fastest rate with no fees or minimums.
  const growth = optimisticGrowth(input.options, start, limit, strategies[0]) / 365;
  const capital = input.accounts.reduce((total, account) => total + account.balance, 0);
  const inflows = Object.entries(input.inflow_schedule ?? {}).map(([date, destinations]) => ({
    day: daysBetween(start, parseISODate(date)),
    amount: Object.values(destinations).reduce((total, amount) => total + Number(amount), 0)
  }));
  const optimisticValue = day => inflows.reduce((total, item) =>
    item.day <= day ? total + item.amount * Math.exp(growth * (day - item.day)) : total,
  capital * Math.exp(growth * day));
  if (optimisticValue(limitDay) + ROUNDING_ALLOWANCE < target) {
    throw new RangeError("Goal target cannot be reached within 30 years, even at the highest available rate. Lower the target, or add starting money or inflows.");
  }
  let low = 0, high = limitDay;
  while (low < high) {
    const middle = Math.floor((low + high) / 2);
    if (optimisticValue(middle) + ROUNDING_ALLOWANCE >= target) high = middle;
    else low = middle + 1;
  }
  const earliestPossible = low;

  // Widen the gap until some date works, then narrow it. A large outflow can end a short
  // period when the goal is met, so the day before each one is always tried as well.
  const beforeOutflows = Object.entries(input.outflow_schedule ?? {})
    .filter(([, entries]) => entries.reduce((sum, entry) => sum + Number(entry.amount), 0) >= target * LARGE_OUTFLOW_SHARE)
    .map(([date]) => daysBetween(start, parseISODate(date)) - 1).sort((a, b) => a - b);
  const checked = new Set();
  let failed = earliestPossible - 1, best = null, gap = 0;
  while (!best) {
    const widened = Math.min(limitDay, earliestPossible + gap);
    const day = beforeOutflows.find(item => item > failed && item < widened) ?? widened;
    const plan = bestOn(day);
    checked.add(day);
    if (reached(plan)) best = tighten(plan);
    else {
      failed = day;
      if (day === limitDay) {
        if (plan.value === -Infinity) throw new RangeError("No valid plan: one or more strict outflows cannot be paid.");
        throw new RangeError("Goal target was not reached within 30 years by the selected strategy. Lower the target, or add starting money or inflows.");
      }
      if (!timeLeft(1)) {
        throw new RangeError("Goal target was not reached before the search time limit. Increase the time limit, or choose Greedy or GSS.");
      }
      if (day === widened) gap = Math.max(1, gap * 2);
    }
  }
  while (best.day - failed > 1 && timeLeft(0.4)) {
    const day = Math.floor((failed + best.day) / 2);
    const plan = bestOn(day);
    checked.add(day);
    if (reached(plan)) best = tighten(plan);
    else failed = day;
  }
  // Values can dip between dates, so check every remaining earlier day. The latest
  // days are the most likely to work, so they come first in case time runs out.
  let everyDayChecked = true;
  for (let day = best.day - 1; day >= earliestPossible; day--) {
    if (day >= best.day || checked.has(day)) continue;
    if (!timeLeft(refine ? 0.6 : 1)) { everyDayChecked = false; break; }
    const plan = bestOn(day);
    if (reached(plan)) best = tighten(plan);
  }

  let refinedDates = 0;
  if (refine) {
    let lower = earliestPossible, day = best.day - 1;
    while (day >= lower && timeLeft(1)) {
      const remaining = time_limit_ms === 0 ? 0 : Math.max(1, Math.ceil((time_limit_ms - elapsed()) / 2));
      const plan = attempt(refine(remaining), day);
      refinedDates++;
      if (reached(plan)) best = tighten(plan);
      else if (day === best.day - 1) break;
      else lower = day + 1;
      day = Math.floor((lower + best.day - 1) / 2);
    }
  }

  const { result } = best;
  result.simulation_mode = "goal";
  result.goal_outcome = {
    metric: GOAL_METRIC, target, actual: round2(best.value), achieved: true, account_id: goalAccountId,
    achievement_date: formatISODate(dateOn(best.day)), elapsed_days: best.day,
    overshoot: round2(best.value - target), shortfall: 0, stopping_reason: "goal_achieved",
    planned_by: best.strategy.name,
    earliest_possible_date: formatISODate(dateOn(earliestPossible)),
    earliest_proven: best.day === earliestPossible,
    every_earlier_day_checked: everyDayChecked,
    dates_refined: refinedDates, simulations, search_ms: Math.round(elapsed())
  };
  return result;
}
