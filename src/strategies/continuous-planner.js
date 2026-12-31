import { addPeriod, daysBetween, formatISODate, parseISODate } from "../core/dates.js";
import { CUMULATIVE } from "../core/models.js";
import { EventType } from "../core/events.js";
import { SimulationEngine } from "../core/simulation.js";
import { createStrategyDecision, StrategyDecisionType } from "../core/strategy-contracts.js";
import { BestValueStrategy } from "./best-value.js";
import { effectiveAnnualYield, fastestGrowth, yearlyReturn } from "./cash-value.js";
import { recordDecisions, replayDecisions } from "./decision-replay.js";
import { FDOptionManager } from "../fd-options/index.js";
import { projectCashMovements, requiredCashReserve } from "./greedy.js";

const DAY_MS = 86_400_000;
const EPS = 0.001;
const BUILD_UP_DAYS = 100;
const CHECKPOINT_YEARS = [1, 3, 5, 10, 15, 20, 25, 30];

export const DEFAULT_PROJECTION_PERIOD = "10y";
export const CONTINUOUS_PATTERNS = Object.freeze({
  best_value: "Best value",
  maturity_roll: "Roll at maturity",
  payout_reinvest: "Reinvest payouts",
  build_up: "Build up to better rates"
});

const round2 = value => Math.round((value + Number.EPSILON) * 100) / 100;
const total = values => values.reduce((sum, value) => sum + value, 0);

/**
 * Repeats one simple rule forever: put available cash into the product with the
 * best effective yield. `home` gathers money in one account when that repays its
 * transfer fee within a year; without it every account reinvests its own money.
 */
export class RepeatingPatternStrategy {
  constructor({ pattern, home = null, last_booking_date = null, ...settings }) {
    if (!CONTINUOUS_PATTERNS[pattern] || pattern === "best_value") throw new RangeError("Unknown repeating pattern: " + pattern);
    this.name = CONTINUOUS_PATTERNS[pattern];
    this.pattern = pattern;
    this.home = home;
    this.last_booking_date = last_booking_date;
    this.compound = Boolean(settings.compound);
    this.actual_leap_year = settings.actual_leap_year ?? true;
    this.ait_enabled = Boolean(settings.ait_enabled);
    this.ait_rate = settings.ait_rate ?? 0.10;
  }

  #rankedProducts(context) {
    const settings = {
      compound: this.compound, actual_leap_year: this.actual_leap_year,
      ait_rate: this.ait_enabled ? this.ait_rate : 0
    };
    const products = context.options.map((option, index) => ({
      option, index, yield: effectiveAnnualYield(option, context.start, settings)
    })).filter(item => item.yield > 0 &&
      (this.pattern !== "maturity_roll" || item.option.payout_type === CUMULATIVE))
      .sort((a, b) => b.yield - a.yield || a.option.days - b.option.days || a.index - b.index);
    const catalogue = new FDOptionManager(context.options);
    return new Map(context.accounts.map(account => {
      const offered = new Set(catalogue.getAccountOptions(account));
      return [account.id, products.filter(item => offered.has(item.option))];
    }));
  }

  createSession(context) {
    const products = this.#rankedProducts(context);
    const accounts = new Map(context.accounts.map(account => [account.id, account]));

    const choose = (accountId, cash, view, movements) => {
      const today = parseISODate(view.date);
      const affordable = products.get(accountId).map(item => ({
        ...item,
        maturity: item.option.maturityDate(today),
        principal: Math.floor((cash - requiredCashReserve(
          movements.get(accountId), formatISODate(item.option.maturityDate(today)))) * 100 + 1e-6) / 100
      })).filter(item => item.maturity <= context.end && item.principal > EPS &&
        item.principal >= item.option.min_amount);
      const best = affordable[0] ?? null;
      if (this.pattern !== "build_up") return best;

      // Keep money available when a better product will soon come within reach.
      const credits = view.scheduled_credits.filter(credit => credit.account_id === accountId &&
        daysBetween(today, parseISODate(credit.date)) <= BUILD_UP_DAYS);
      let reachable = cash;
      for (const credit of credits) {
        reachable += credit.amount;
        const better = products.get(accountId).some(item =>
          item.yield > (best?.yield ?? 0) + 1e-9 && item.option.min_amount <= reachable);
        if (better) {
          const until = parseISODate(credit.date);
          return affordable.find(item => item.maturity <= until) ?? null;
        }
      }
      return best;
    };

    const gather = (view, movements) => {
      const home = accounts.get(this.home);
      const cash = new Map(view.accounts.map(account => [account.id, account.balance]));
      let sources = view.accounts.filter(account => account.id !== home.id && account.balance > EPS).map(account => ({
        id: account.id,
        amount: round2(account.balance - requiredCashReserve(movements.get(account.id))),
        fee: context.fee_config.getFee(accounts.get(account.id).bank_identity, home.bank_identity),
        local: choose(account.id, account.balance, view, movements)
      })).filter(source => source.amount > source.fee + EPS);
      while (sources.length) {
        const pooled = cash.get(home.id) + total(sources.map(source => source.amount - source.fee));
        const target = choose(home.id, pooled, view, movements);
        if (!target) return null;
        const worthwhile = sources.filter(source =>
          (source.amount - source.fee) * target.yield - source.amount * (source.local?.yield ?? 0) >= source.fee);
        if (worthwhile.length === sources.length) return { target, sources };
        sources = worthwhile;
      }
      return null;
    };

    return {
      nextSignal: view => {
        const decision = (action, plan) =>
          createStrategyDecision({ revision: view.revision, date: view.date, action, plan });
        const actions = [], used = new Set();
        if (this.last_booking_date === null || view.date < this.last_booking_date) {
          const movements = view.pending_outflows.length || Object.keys(context.outflows).length
            ? projectCashMovements(view, context.outflows) : new Map();
          const move = this.home ? gather(view, movements) : null;
          if (move) {
            actions.push({ action: StrategyDecisionType.CONSOLIDATE, plan: {
              target_account_id: this.home, option_index: move.target.index, principal: move.target.principal,
              transfers: move.sources.map(source => ({
                source_account_id: source.id, target_account_id: this.home, amount: source.amount, fee: source.fee
              })), carries: []
            } });
            for (const id of [this.home, ...move.sources.map(source => source.id)]) used.add(id);
          }
          const bookings = view.accounts.filter(account => !used.has(account.id) && account.balance > EPS)
            .map(account => ({ account, item: choose(account.id, account.balance, view, movements) }))
            .filter(({ item }) => item);
          if (bookings.length) actions.push({ action: StrategyDecisionType.SPLIT, plan: {
            bookings: bookings.map(({ account, item }) => ({
              account_id: account.id, option_index: item.index, principal: item.principal
            })), carries: []
          } });
        }
        if (!actions.length) return decision(StrategyDecisionType.CARRY, { carries: [] });
        return actions.length === 1 ? decision(actions[0].action, actions[0].plan)
          : decision(StrategyDecisionType.BATCH, { actions });
      }
    };
  }
}

/** Cash plus open deposits with the interest earned so far, after tax and fees paid by `date`. */
function valueOn(date, result, openingBalance, settings) {
  let value = openingBalance;
  for (const event of Object.values(result.timeline).flat()) {
    if (event.on_date > date || event.is_final_sweep) continue;
    if (event.event_type === EventType.INFLOW) value += event.amount;
    else if (event.event_type === EventType.OUTFLOW && event.amount < 0) value += event.amount;
    else if (event.event_type === EventType.TRANSFER) value -= event.fee || 0;
    else if (event.cash_components) value += event.cash_components.interest;
  }
  for (const booking of result.bookings) {
    if (booking.start > date || booking.end <= date) continue;
    let previous = booking.start;
    for (const flow of booking.option.generateCashFlowComponentsAfterAIT(
      booking.principal, booking.start, settings.ait_rate, settings.compound, settings.actual_leap_year)) {
      if (flow.date > date) {
        value += flow.interest * daysBetween(previous, date) / daysBetween(previous, flow.date);
        break;
      }
      previous = flow.date;
    }
  }
  return round2(value);
}

/**
 * Accounts worth keeping all the money in. Of the optional ones, only those that no other
 * beats on both the best yearly yield and the minimum deposit needed to earn it.
 */
function homeAccounts(input, optional, start, valuation) {
  const catalogue = new FDOptionManager(input.options), chosen = new Set(optional);
  const best = input.accounts.filter(account => chosen.has(account.id)).map(account => catalogue.getAccountOptions(account)
    .map(option => ({ id: account.id, minimum: option.min_amount, yield: effectiveAnnualYield(option, start, valuation) }))
    .reduce((top, item) => item.yield > top.yield || (item.yield === top.yield && item.minimum < top.minimum) ? item : top))
    .sort((a, b) => b.yield - a.yield || a.minimum - b.minimum);
  const useful = best.filter((item, index) => best.slice(0, index).every(other => other.minimum > item.minimum));
  return [...input.accounts.filter(account => !chosen.has(account.id)), ...useful].map(item => item.id);
}

/**
 * Compare repeating patterns that have no end date and return the most profitable.
 *
 * Patterns never plan towards the projection date. Money still on deposit then is
 * valued with the interest earned so far, so a pattern is not rewarded or punished
 * for where its deposits happen to stand. No new deposit opens after that date.
 */
export function planContinuous({
  input, optional_homes = [], settings = {}, pattern = "auto", time_limit_ms = 0, clock = () => performance.now()
}) {
  const patterns = pattern === "auto" ? Object.keys(CONTINUOUS_PATTERNS) : [pattern];
  if (patterns.some(key => !CONTINUOUS_PATTERNS[key])) throw new RangeError("Unknown continuous pattern: " + pattern);
  const startedAt = clock();
  const start = parseISODate(input.start), horizon = parseISODate(input.end);
  if (horizon <= start) throw new RangeError("The projection must end after the start date.");
  const horizonKey = formatISODate(horizon);
  const valuation = {
    compound: Boolean(settings.compound), actual_leap_year: settings.actual_leap_year ?? true,
    ait_rate: settings.ait_enabled ? settings.ait_rate ?? 0.10 : 0
  };
  const longest = Math.max(...input.options.map(option => daysBetween(horizon, option.maturityDate(horizon))));
  const windDown = new Date(horizon.getTime() + (longest + 7) * DAY_MS);
  const opening = total(input.accounts.map(account => round2(account.balance)));
  const simulate = (strategy, end) => new SimulationEngine().run(strategy, {
    ...input, start, end, simulation: { mode: "scoped" }
  });

  // Best value decides for itself where to keep money, so it needs no fixed home account.
  const createStrategy = ({ pattern: key, home, reach, match_payments }) => key === "best_value"
    ? new BestValueStrategy({ ...settings, reach, match_payments, last_booking_date: horizonKey })
    : new RepeatingPatternStrategy({ pattern: key, home, ...settings, last_booking_date: horizonKey });
  const homes = input.accounts.length > 1 ? [null, ...homeAccounts(input, optional_homes, start, valuation)] : [null];
  // Counting later cash changes nothing for one account with no payments in or out.
  const paymentsExpected = [input.inflow_schedule, input.outflow_schedule].some(item => Object.keys(item ?? {}).length);
  const reaches = paymentsExpected || input.accounts.length > 1 ? ["future", "current"] : ["future"];
  const matching = Object.keys(input.outflow_schedule ?? {}).length ? [true, false] : [false];
  const candidates = [
    ...(patterns.includes("best_value") ? matching.flatMap(match_payments =>
      reaches.map(reach => ({ pattern: "best_value", home: null, reach, match_payments }))) : []),
    ...homes.flatMap(home => patterns.filter(key => key !== "best_value").map(key => ({ pattern: key, home })))
  ];
  const compared = [];
  let best = null;
  for (const candidate of candidates) {
    if (best && time_limit_ms > 0 && clock() - startedAt >= time_limit_ms) break;
    const strategy = createStrategy(candidate);
    const { strategy: recorder, decisions } = recordDecisions(strategy);
    const result = simulate(recorder, windDown);
    const value = result.valid && result.outstanding_liabilities <= EPS
      ? valueOn(horizon, result, opening, valuation) : -Infinity;
    const entry = { ...candidate, name: strategy.name, value, strategy, decisions, result };
    compared.push({ pattern: entry.pattern, name: entry.name, home: entry.home, value, transfer_fees: result.total_transfer_fees });
    if (value > (best?.value ?? -Infinity) + EPS ||
        (best && Math.abs(value - best.value) <= EPS && result.bookings.length < best.result.bookings.length)) best = entry;
  }
  if (!best || best.value === -Infinity) {
    throw new RangeError("No repeating pattern can pay every outflow. Reduce the outflows, or use a fixed end date.");
  }
  if (!best.result.bookings.length) {
    throw new RangeError("No FD can be opened. Your money never reaches the smallest minimum deposit.");
  }

  const lastDay = new Date(Math.max(horizon, ...best.result.bookings.map(booking => booking.end)));
  const result = simulate(replayDecisions(best.strategy, best.decisions), lastDay);
  const value = date => valueOn(date, best.result, opening, valuation);

  // Outside money in and out, seen from the investor.
  const years = date => daysBetween(start, date) / 365;
  const flows = [{ amount: -opening, years: 0 }, { amount: best.value, years: years(horizon) }];
  for (const event of Object.values(best.result.timeline).flat()) {
    if (event.on_date > horizon) continue;
    if (event.event_type === EventType.INFLOW || (event.event_type === EventType.OUTFLOW && event.amount < 0)) {
      flows.push({ amount: -event.amount, years: years(event.on_date) });
    }
  }

  // The settled pattern: what most money is doing in the second half of the projection.
  const half = new Date((start.getTime() + horizon.getTime()) / 2);
  const settled = best.result.bookings.filter(booking => booking.end > half);
  const weights = new Map();
  for (const booking of settled.length ? settled : best.result.bookings) {
    const id = booking.account_id + "|" + booking.option.economic_terms_key + "|" + booking.option.is_efd;
    const previous = weights.get(id) ?? { booking, weight: 0, count: 0 };
    const overlap = Math.max(0, Math.min(booking.end, horizon) - Math.max(booking.start, settled.length ? half : start));
    weights.set(id, { ...previous, weight: previous.weight + booking.principal * overlap, count: previous.count + 1 });
  }
  const weightTotal = total([...weights.values()].map(item => item.weight)) || 1;
  const steps = [...weights.values()].sort((a, b) => b.weight - a.weight).slice(0, 5).map(({ booking, weight, count }) => ({
    account_id: booking.account_id, option: booking.option.label, period: booking.option.period_str,
    annual_rate: booking.option.annual_rate, payout_type: booking.option.payout_type, is_efd: booking.option.is_efd,
    effective_annual_yield: effectiveAnnualYield(booking.option, start, valuation),
    share: weight / weightTotal, bookings: count
  }));

  result.simulation_mode = "continuous";
  result.continuous_outcome = {
    pattern: best.pattern, pattern_name: best.name, home_account_id: best.home,
    projection_date: horizonKey, projected_value: best.value,
    annual_return: yearlyReturn(flows), fastest_growth: fastestGrowth(input, start, valuation), steps,
    checkpoints: [...CHECKPOINT_YEARS.map(count => ({ years: count, date: addPeriod(start, count + "y") }))
      .filter(item => item.date < horizon), { years: null, date: horizon }]
      .map(item => ({ years: item.years, date: formatISODate(item.date), value: value(item.date) })),
    compared: compared.map(item => ({ ...item, value: Number.isFinite(item.value) ? item.value : null }))
      .sort((a, b) => (b.value ?? -1) - (a.value ?? -1)),
    every_pattern_checked: compared.length === candidates.length,
    search_ms: Math.round(clock() - startedAt)
  };
  return result;
}
