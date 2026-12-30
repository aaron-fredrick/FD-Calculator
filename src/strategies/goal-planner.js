import { addPeriod, daysBetween, formatISODate, parseISODate } from "../core/dates.js";
import { EventType } from "../core/events.js";
import { INSTALLMENT } from "../core/models.js";
import { SimulationEngine } from "../core/simulation.js";
import { FDOptionManager } from "../fd-options/index.js";
import { PayoutReader, solveValueLimit } from "./cash-value.js";
import { findExactPlan } from "./exact-plan.js";
import { recordDecisions, replayDecisions } from "./decision-replay.js";
import { maximumGrowthRate } from "./search-strategy-base.js";

const DAY_MS = 86_400_000;
const EPS = 0.005;
// Interest is rounded to cents on every deposit, which can add a little to a bound.
const ROUNDING_ALLOWANCE = 1;
// Several separate deposits can each gain half a cent from rounding.
const POOLED_ROUNDING = 0.05;
const LARGE_OUTFLOW_SHARE = 0.02;
export const GOAL_LIMIT_PERIOD = "30y";
export const GOAL_METRIC = "account_balance";

const total = values => values.reduce((sum, value) => sum + value, 0);
const round2 = value => Math.round((value + Number.EPSILON) * 100) / 100;
const planSettings = ({ compound, actual_leap_year, ait_enabled, ait_rate }) => ({ compound, actual_leap_year, ait_enabled, ait_rate });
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
 * @param exact search every single-pot plan first when only one account has money
 * @param refine optional slower strategy used to look for an even earlier date
 */
export function planGoal({
  input, shortlist = input, target, strategies, exact = false, refine = null, time_limit_ms = 0, clock = () => performance.now()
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

  /** Money an account has brought to the plan by a day. */
  const broughtIn = (id, day) => {
    const endKey = formatISODate(dateOn(day));
    return input.accounts.find(account => String(account.id) === id).balance +
      total(Object.entries(input.inflow_schedule ?? {}).filter(([date]) => date <= endKey)
        .map(([, destinations]) => Number(destinations[id] ?? 0)));
  };
  // Unpaid payments of the goal account come out of its balance. Another account's count only
  // up to the money it brought in, so moving that money away cannot reach the goal sooner,
  // and a payment the account could never make does not hold the goal back.
  const owedToPayments = (result, day) => {
    const unpaid = new Map();
    for (const item of result.outstanding_outflows) {
      const id = String(item.account_id);
      unpaid.set(id, (unpaid.get(id) ?? 0) + Number(item.remaining ?? 0));
    }
    return total([...unpaid].map(([id, amount]) => {
      if (id === goalAccountId) return amount;
      const paid = -total(Object.values(result.timeline).flat()
        .filter(event => event.event_type === EventType.OUTFLOW && event.amount < 0 && String(event.account_id) === id)
        .map(event => event.amount));
      return Math.min(amount, Math.max(0, broughtIn(id, day) - paid));
    }));
  };

  // The exact search picks from every product; the other strategies use the shortlist.
  const simulate = (strategy, day, scenario = shortlist) => {
    const end = dateOn(day), endKey = formatISODate(end);
    simulations++;
    const result = new SimulationEngine().run(strategy, {
      ...scenario, start, end, simulation: { mode: "scoped" }, consolidation_account_id: goalAccountId,
      inflow_schedule: upTo(input.inflow_schedule, endKey),
      outflow_schedule: upTo(input.outflow_schedule, endKey)
    });
    const value = result.valid
      ? result.accounts[goalAccountId].balance - owedToPayments(result, day) : -Infinity;
    return { day, result, value };
  };

  const attempt = (strategy, day, scenario = shortlist) => {
    const { strategy: recorder, decisions } = recordDecisions(strategy);
    try {
      return { ...simulate(recorder, day, scenario), strategy, decisions, scenario };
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
      const shorter = simulate(replayDecisions(plan.strategy, plan.decisions), day, plan.scenario);
      if (reached(shorter)) return { ...plan, ...shorter };
    }
    return plan;
  };
  /** The first strategy that reaches the target on this day, or the closest one. */
  const bestOn = day => {
    let best = null;
    for (const strategy of strategies) {
      const plan = attempt(strategy, day);
      if (!best || plan.value > best.value + EPS) best = plan;
      if (reached(best)) break;
    }
    return best;
  };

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

  // Exact limit for each day: what every rupee could become with free transfers and no
  // minimum deposits. Cash paid out stops growing, so outflows lower the limit.
  const accountOptions = new FDOptionManager(input.options);
  const fees = input.accounts.flatMap(from => input.accounts.map(to =>
    input.fee_config?.getFee(from.bank_identity, to.bank_identity) ?? 0));
  const outflows = Object.entries(input.outflow_schedule ?? {}).flatMap(([date, entries]) => entries.map(entry => ({
    day: daysBetween(start, parseISODate(date)), amount: Number(entry.amount), account_id: String(entry.account_id),
    strict: String(entry.payment_policy ?? "strict").toLowerCase() === "strict"
  })));
  // An account holding more than this has already met the goal, so larger minimums never matter.
  const mostCash = target + Math.max(0, ...fees) + total(outflows.filter(item => !item.strict).map(item => item.amount));
  const products = [...new Set(input.accounts.flatMap(account => accountOptions.getAccountOptions(account)))]
    .filter(option => option.min_amount <= mostCash);
  const reader = new PayoutReader(start, strategies[0]);
  const limits = new Map();
  const limitOn = day => {
    if (!limits.has(day)) {
      const values = solveValueLimit(products, reader, day);
      const growing = capital * values[0] + total(inflows.filter(item => item.day <= day).map(item => item.amount * values[item.day]));
      const due = outflows.filter(item => item.day <= day);
      const strict = total(due.filter(item => item.strict).map(item => item.amount * values[item.day]));
      const flexible = total([...new Set(due.map(item => item.account_id))].map(id => {
        const amountOf = kind => total(due.filter(item => item.account_id === id && item.strict === kind).map(item => item.amount));
        return id === goalAccountId ? amountOf(false) : Math.min(amountOf(false), Math.max(0, broughtIn(id, day) - amountOf(true)));
      }));
      limits.set(day, { values, growing, after_outflows: growing - strict - flexible });
    }
    return limits.get(day);
  };
  // Without outflows the limit only rises, so the first day that could work can be bracketed.
  let step = 1, tooEarly = low - 1, enough = low;
  while (limitOn(enough).growing + ROUNDING_ALLOWANCE < target) {
    if (enough === limitDay) {
      throw new RangeError("Goal target cannot be reached within 30 years, even at the highest available rate. Lower the target, or add starting money or inflows.");
    }
    tooEarly = enough;
    enough = Math.min(limitDay, enough + step);
    step *= 2;
  }
  while (enough - tooEarly > 1) {
    const middle = Math.floor((tooEarly + enough) / 2);
    if (limitOn(middle).growing + ROUNDING_ALLOWANCE >= target) enough = middle;
    else tooEarly = middle;
  }
  const ruledOut = new Set();
  const possible = day => !ruledOut.has(day) && limitOn(day).after_outflows + ROUNDING_ALLOWANCE >= target;
  let earliestPossible = enough, best = null;

  // One pot of money has an exact answer. With several pots, treating them as one still
  // shows which days are too early. Payments due later than that day do not change it.
  const funded = input.accounts.filter(account => account.balance > EPS).length;
  if (exact && funded) {
    const search = options => findExactPlan({
      accounts: input.accounts, options: input.options, fee_config: input.fee_config, start, target, goalAccountId,
      lastDay: Math.min(limitDay, ...inflows.map(item => item.day - 1), ...outflows.map(item => item.day - 1)),
      reader, settings: planSettings(strategies[0]), ...options
    });
    const found = search();
    const plan = found && attempt(found.strategy, found.day, input);
    if (plan && reached(plan)) best = plan;
    const limited = funded > 1 ? search({ limit_only: true, target: target - POOLED_ROUNDING }) : best && found;
    if (limited) {
      for (let day = earliestPossible; day < limited.day; day++) {
        if (possible(day) && !limited.canBeat(day, limitOn(day).values.map(value => value + ROUNDING_ALLOWANCE / target))) ruledOut.add(day);
      }
      while (earliestPossible < limited.day && !possible(earliestPossible)) earliestPossible++;
    }
  }

  // Widen the gap until some date works, then narrow it. A large outflow can end a short
  // period when the goal is met, so the day before each one is always tried as well.
  // The days before smaller ones are tried when no other date works.
  const daysBefore = smallest => Object.entries(input.outflow_schedule ?? {})
    .filter(([, entries]) => total(entries.map(entry => Number(entry.amount))) >= smallest)
    .map(([date]) => daysBetween(start, parseISODate(date)) - 1)
    .filter(day => day >= 0 && day <= limitDay).sort((a, b) => a - b);
  const beforeOutflows = daysBefore(target * LARGE_OUTFLOW_SHARE);
  const checked = new Set();
  let failed = earliestPossible - 1, gap = 0;
  while (!best) {
    const widened = Math.min(limitDay, earliestPossible + gap);
    const day = beforeOutflows.find(item => item > failed && item < widened) ?? widened;
    const plan = possible(day) ? bestOn(day) : null;
    checked.add(day);
    if (plan && reached(plan)) best = tighten(plan);
    else {
      failed = day;
      if (day === limitDay) {
        for (const earlier of daysBefore(0)) {
          if (checked.has(earlier) || !possible(earlier)) continue;
          if (!timeLeft(1)) break;
          const early = bestOn(earlier);
          checked.add(earlier);
          if (reached(early)) { best = tighten(early); break; }
        }
        if (best) break;
        if (timeLeft(1) && (!plan || plan.value === -Infinity)) throw new RangeError("No valid plan: one or more strict outflows cannot be paid.");
        if (timeLeft(1)) throw new RangeError("Goal target was not reached within 30 years by the selected strategy. Lower the target, or add starting money or inflows.");
      }
      if (!timeLeft(1)) {
        throw new RangeError("Goal target was not reached before the search time limit. Increase the time limit, or choose Greedy or GSS.");
      }
      if (day === widened) gap = Math.max(1, gap * 2);
    }
  }
  while (best.day - failed > 1 && timeLeft(0.4)) {
    const day = Math.floor((failed + best.day) / 2);
    const plan = possible(day) ? bestOn(day) : null;
    checked.add(day);
    if (plan && reached(plan)) best = tighten(plan);
    else failed = day;
  }
  // Values can dip between dates, so check every remaining earlier day. The latest
  // days are the most likely to work, so they come first in case time runs out.
  let everyDayChecked = true;
  for (let day = best.day - 1; day >= earliestPossible; day--) {
    if (day >= best.day || checked.has(day) || !possible(day)) continue;
    if (!timeLeft(refine ? 0.6 : 1)) { everyDayChecked = false; break; }
    const plan = bestOn(day);
    if (reached(plan)) best = tighten(plan);
  }

  let refinedDates = 0;
  if (refine) {
    let lower = earliestPossible, day = best.day - 1;
    while (day >= lower && timeLeft(1)) {
      if (!possible(day)) {
        if (day === best.day - 1) break;
        lower = day + 1;
        day = Math.floor((lower + best.day - 1) / 2);
        continue;
      }
      const remaining = time_limit_ms === 0 ? 0 : Math.max(1, Math.ceil((time_limit_ms - elapsed()) / 2));
      const plan = attempt(refine(remaining), day);
      refinedDates++;
      if (reached(plan)) best = tighten(plan);
      else if (day === best.day - 1) break;
      else lower = day + 1;
      day = Math.floor((lower + best.day - 1) / 2);
    }
  }

  let firstPossible = earliestPossible;
  while (firstPossible < best.day && !possible(firstPossible)) firstPossible++;
  const { result } = best;
  result.simulation_mode = "goal";
  result.goal_outcome = {
    metric: GOAL_METRIC, target, actual: round2(best.value), achieved: true, account_id: goalAccountId,
    achievement_date: formatISODate(dateOn(best.day)), elapsed_days: best.day,
    overshoot: round2(best.value - target), shortfall: 0, stopping_reason: "goal_achieved",
    planned_by: best.strategy.name,
    earliest_possible_date: formatISODate(dateOn(firstPossible)),
    earliest_proven: best.day === firstPossible,
    every_earlier_day_checked: everyDayChecked,
    dates_refined: refinedDates, simulations, search_ms: Math.round(elapsed())
  };
  return result;
}
