import { daysBetween, formatISODate, parseISODate } from "../core/dates.js";
import { SimulationEngine } from "../core/simulation.js";
import { FDOptionManager } from "../fd-options/index.js";
import { PayoutReader, solveValueLimit } from "./cash-value.js";
import { findExactPlan } from "./exact-plan.js";

const EPS = 0.005;
// Interest is rounded to cents on every deposit, so a limit is compared to the nearest rupee.
const PROOF_TOLERANCE = 1;
// The slower search is worth its time only when more than this share could still be gained.
const SEARCH_GAP_SHARE = 0.001;

const total = values => values.reduce((sum, value) => sum + value, 0);
const round2 = value => Math.round((value + Number.EPSILON) * 100) / 100;
/** What a plan is worth: money at the end plus payments made, less payments still owed. */
const worth = result => result?.valid ? result.final_value - result.outstanding_liabilities : -Infinity;

/**
 * The most any plan could be worth on the end date.
 *
 * Every rupee grows as fast as the products allow, with free transfers. Minimum
 * deposits count only where all the money together could not meet them. Each strict
 * payment uses up the money that would have to be set aside for it, at the best
 * growth possible by its due date. Each funded account outside the closing account
 * must also pay for at least one transfer.
 */
export function rangeLimit({ accounts, options, fee_config, inflows, outflows, endDay, goalAccountId, reader }) {
  const catalogue = new FDOptionManager(options);
  const products = [...new Set(accounts.flatMap(account => catalogue.getAccountOptions(account)))];
  const capital = total(accounts.map(account => account.balance));
  const growing = values => capital * values[0] + total(inflows.map(item => item.amount * values[item.day]));
  const everything = growing(solveValueLimit(products, reader, endDay));
  const usable = products.filter(option => option.min_amount <= everything);
  const values = solveValueLimit(usable, reader, endDay);
  const sources = [...new Set([0, ...inflows.map(item => item.day)])];
  const costs = new Map();
  const costOfRupeeOn = day => {
    if (!costs.has(day)) {
      const growth = solveValueLimit(usable, reader, day);
      costs.set(day, Math.min(...sources.filter(source => source <= day).map(source => values[source] / growth[source])));
    }
    return costs.get(day);
  };
  // Paid money still counts in a plan's worth, so only the growth it gives up is taken off.
  const paid = total(outflows.filter(item => item.strict).map(item => item.amount * (costOfRupeeOn(item.day) - 1)));
  const transfers = outflows.length ? 0 : total(accounts.filter(account => String(account.id) !== goalAccountId).map(from => {
    const fees = accounts.filter(to => to !== from).map(to => fee_config?.getFee(from.bank_identity, to.bank_identity) ?? 0);
    // Money too small to move still counts where it is.
    return from.balance > Math.max(...fees) ? Math.min(...fees) : 0;
  }));
  return { values, value: growing(values) - paid - transfers };
}

/**
 * Find the most valuable plan for fixed start and end dates.
 *
 * The exact search and the fast strategies run first. Their best plan is compared
 * with a limit that no plan can beat. The slower search runs only when that leaves
 * a noticeable gap, so a proven or nearly perfect plan is returned straight away.
 *
 * @param shortlist the same scenario with fewer products, for every strategy except the exact search
 * @param strategies fast strategies to compare
 * @param search optional function returning a slower strategy for the time left (0 = no limit)
 */
export function planRange({ input, shortlist = input, settings, strategies, search = null, time_limit_ms = 0, clock = () => performance.now() }) {
  const startedAt = clock();
  const start = parseISODate(input.start), endDay = daysBetween(start, input.end);
  const goalAccountId = String(input.consolidation_account_id ?? input.inflow_account_id ?? input.accounts[0].id);
  const dayOf = date => daysBetween(start, parseISODate(date));
  const inflows = Object.entries(input.inflow_schedule ?? {}).map(([date, amounts]) =>
    ({ day: dayOf(date), amount: total(Object.values(amounts).map(Number)) })).filter(item => item.day <= endDay);
  const outflows = Object.entries(input.outflow_schedule ?? {}).flatMap(([date, entries]) => entries.map(entry => ({
    day: dayOf(date), amount: Number(entry.amount),
    strict: String(entry.payment_policy ?? "strict").toLowerCase() === "strict"
  }))).filter(item => item.day <= endDay);
  const reader = new PayoutReader(start, settings);
  const common = { accounts: input.accounts, options: input.options, fee_config: input.fee_config, goalAccountId, reader };
  const relaxed = rangeLimit({ ...common, inflows, outflows, endDay });
  let limit = relaxed.value;

  let exactPlan = null;
  const onePot = !inflows.length && !outflows.length && input.accounts.some(account => account.balance > EPS);
  if (onePot) {
    const exact = options => findExactPlan({ ...common, start, lastDay: endDay, settings, ...options });
    exactPlan = exact().strategy;
    const gathered = exact({ limit_only: true });
    if (!gathered.canBeat(endDay, relaxed.values)) limit = Math.min(limit, gathered.value);
  }

  let best = null, failure = null;
  const consider = (strategy, scenario = shortlist) => {
    try {
      const result = new SimulationEngine().run(strategy, scenario);
      if (worth(result) > worth(best?.result) + EPS) best = { result, planned_by: strategy.name };
    } catch (error) {
      // Strategies throw when a strict outflow cannot be paid.
      if (!/strict outflow/i.test(String(error?.message))) throw error;
      failure ??= error;
    }
  };
  const proven = () => worth(best?.result) + PROOF_TOLERANCE >= limit;
  if (exactPlan) consider(exactPlan, input);
  for (const strategy of strategies) {
    if (proven()) break;
    consider(strategy);
  }
  const remaining = Math.ceil(time_limit_ms - (clock() - startedAt));
  const wide = limit - worth(best?.result) > limit * SEARCH_GAP_SHARE;
  const searched = Boolean(search) && !proven() && wide && (time_limit_ms === 0 || remaining > 0);
  if (searched) consider(search(time_limit_ms === 0 ? 0 : remaining));
  if (!best) throw failure ?? new Error("No valid plan: one or more strict outflows cannot be paid.");

  const { result, planned_by } = best;
  const value = worth(result);
  result.range_outcome = {
    planned_by, value: round2(value), limit: round2(Math.max(limit, value)), limit_date: formatISODate(input.end),
    gap: round2(Math.max(0, limit - value)), best_proven: proven(), searched, search_ms: Math.round(clock() - startedAt)
  };
  return result;
}
