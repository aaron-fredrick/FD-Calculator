import { addPeriod, daysBetween, formatISODate, parseISODate } from "../core/dates.js";
import { CUMULATIVE } from "../core/models.js";
import { createStrategyDecision, createStrategyWait, StrategyDecisionType } from "../core/strategy-contracts.js";
import { FDOptionManager } from "../fd-options/index.js";
import { effectiveAnnualYield, PayoutReader, solveCashValues, valueOfPayouts } from "./cash-value.js";
import { projectCashMovements, requiredCashReserve } from "./greedy.js";
import { matchPayments, PaymentPlan } from "./payment-matching.js";

const EPS = 0.001;
const AMOUNT_STEPS = 1;
const total = values => values.reduce((sum, value) => sum + value, 0);
const toCentsDown = value => Math.floor(value * 100 + 1e-6) / 100;

/** A payment plan for each account with only strict outflows. Flexible ones are too uncertain to match. */
function planPayments(context, products, dayOf) {
  const plans = new Map();
  const entries = Object.entries(context.outflows).flatMap(([date, items]) => items.map(item => ({
    id: String(item.account_id), day: dayOf(date), amount: Number(item.amount),
    strict: String(item.payment_policy || "strict").toLowerCase() === "strict"
  })));
  const byDay = items => [...items.reduce((days, { day, amount }) => days.set(day, (days.get(day) ?? 0) + amount), new Map())]
    .map(([day, amount]) => ({ day, amount })).sort((a, b) => a.day - b.day);
  for (const [id, list] of products) {
    const payments = entries.filter(item => item.id === id);
    if (!payments.length || payments.some(item => !item.strict)) continue;
    const inflows = Object.entries(context.inflows).flatMap(([date, amounts]) =>
      amounts[id] ? [{ day: dayOf(date), amount: Number(amounts[id]) }] : []);
    plans.set(id, new PaymentPlan(byDay(payments), byDay(inflows), list.filter(item => item.option.payout_type === CUMULATIVE)
      .map(item => ({ minimum: item.option.min_amount, payoutsOn: item.payoutsOn }))));
  }
  return plans;
}

/**
 * Plans towards a fixed end date using exact cash values (see cash-value.js).
 *
 * Each day it makes the choice that leaves the most value by the end date, after
 * minimum deposits, transfer fees and reserved outflows. `reach` decides which
 * products later cash is expected to afford: "current" uses the cash in hand, and
 * "future" also counts all planned inflows. With `match_payments`, money kept for
 * strict outflows goes into deposits that mature in time. `last_booking_date` is for plans with no end:
 * no deposit opens from that date, and cash is valued by its best long-run growth.
 */
export class BestValueStrategy {
  constructor({ reach = "future", last_booking_date = null, match_payments = false, ...settings } = {}) {
    if (!["current", "future"].includes(reach)) throw new RangeError("Unknown reach: " + reach);
    this.name = "Best value";
    this.reach = reach;
    this.last_booking_date = last_booking_date;
    this.match_payments = match_payments;
    this.compound = Boolean(settings.compound);
    this.actual_leap_year = settings.actual_leap_year ?? true;
    this.ait_enabled = Boolean(settings.ait_enabled);
    this.ait_rate = settings.ait_rate ?? 0.10;
  }

  createSession(context) {
    const start = context.start, endDay = daysBetween(start, context.end);
    const lastBookingDay = this.last_booking_date === null ? null : daysBetween(start, parseISODate(this.last_booking_date));
    const terms = { ...this, ait_rate: this.ait_enabled ? this.ait_rate : 0 };
    const reader = new PayoutReader(start, this);
    const catalogue = new FDOptionManager(context.options);
    const accounts = new Map(context.accounts.map(account => [account.id, account]));
    const goal = accounts.get(context.consolidation_account_id);
    const fee = (from, to) => context.fee_config.getFee(accounts.get(from).bank_identity, to.bank_identity);
    const products = new Map(context.accounts.map(account => [account.id, catalogue.getAccountOptions(account)
      .filter(option => option.annual_rate > 0)
      .map(option => ({ option, index: context.options.indexOf(option), payoutsOn: reader.product(option) }))]));

    const ids = [...accounts.keys()];
    const minimums = [...new Set([...products.values()].flat().map(item => item.option.min_amount))];
    const tables = new Map();
    // A fixed fee becomes a loss per rupee, so values depend on roughly how much is moved.
    const valuesFor = (accountId, cash, reachable) => {
      const size = 2 ** (Math.round(Math.log2(Math.max(cash, 1)) * AMOUNT_STEPS) / AMOUNT_STEPS);
      const key = size + "|" + minimums.filter(minimum => minimum <= reachable).length;
      if (!tables.has(key)) {
        const kept = amount => Math.max(0, 1 - amount / size);
        const usable = ids.map(id => products.get(id).map(item => item.option).filter(option => option.min_amount <= reachable));
        const yields = usable.map(options => Math.max(0, ...options.map(option => effectiveAnnualYield(option, start, terms))));
        const fastest = Math.max(...yields);
        const endless = lastBookingDay === null ? null : { fromDay: lastBookingDay, rate: Math.log1p(fastest) / 365 };
        const endValue = id => {
          if (endless) return Math.max(...ids.map((other, to) =>
            yields[to] === fastest ? (other === id ? 1 : kept(fee(id, accounts.get(other)))) : 0));
          return id === goal.id ? 1 : kept(fee(id, goal));
        };
        const solved = solveCashValues(ids.map((id, index) => ({ options: usable[index], endValue: endValue(id) })),
          ids.map(from => ids.map(to => from === to ? 1 : kept(fee(from, accounts.get(to))))), reader, endDay, endless);
        tables.set(key, new Map(ids.map((id, index) => [id, solved[index]])));
      }
      return tables.get(key).get(accountId);
    };

    const dayOf = date => daysBetween(start, parseISODate(date));
    const paymentPlans = this.match_payments ? planPayments(context, products, dayOf) : new Map();

    /** Cash to keep for strict outflows before a day, and the deposits that can hold it until then. */
    const keepForPayments = (accountId, cash, movements, untilDay, day, values, otherwise) => {
      const own = movements.get(accountId);
      if (paymentPlans.has(accountId)) {
        let needs = paymentPlans.get(accountId).needs(day);
        const deposits = products.get(accountId).filter(item => item.option.payout_type === CUMULATIVE).map(item => {
          const payouts = item.payoutsOn(day), end = day + payouts[0];
          return { index: item.index, minimum: item.option.min_amount, end, growth: payouts[1], value: valueOfPayouts(payouts, day, values) };
        }).filter(item => item.end <= endDay);
        const costOfWaiting = need => need.day >= untilDay ? need.least[untilDay] * values[untilDay] : Infinity;
        let plan = matchPayments(needs, deposits, otherwise, costOfWaiting);
        // With too little cash for everything, pay for the earliest payments first.
        let unpaid = 0;
        while (untilDay > endDay && plan.used > cash + EPS && needs.length) {
          unpaid += needs.at(-1).least[day] * otherwise;
          needs = needs.slice(0, -1);
          plan = matchPayments(needs, deposits, otherwise);
        }
        const { later } = plan;
        const cost = total(later.map(costOfWaiting));
        const needed = total(later.map(need => need.least[untilDay]));
        return { used: plan.used, value: plan.spare - cost - unpaid, deposits: plan.deposits, later, needed };
      }
      const amount = own ? requiredCashReserve(own, formatISODate(addPeriod(start, untilDay + "d"))) : 0;
      return { used: amount, value: amount * values[Math.min(day + 1, endDay)], deposits: [] };
    };

    /** How far this much cash is from covering all of an account's strict payments. */
    const shortfall = (accountId, cash, day) => {
      if (!paymentPlans.has(accountId)) return 0;
      return Math.max(0, total(paymentPlans.get(accountId).needs(day).map(need => need.least[day])) - cash);
    };

    /** Best use of this much cash in one account: a deposit now, or holding it. */
    const bestUse = (accountId, cash, view, movements, nextDay, alone) => {
      const day = dayOf(view.date);
      if (cash <= EPS) return { value: 0, item: null, deposits: [] };
      const planned = this.reach === "future"
        ? total(view.accounts.map(account => account.balance)) + total(view.scheduled_credits.map(credit => credit.amount)) : cash;
      const values = valuesFor(accountId, cash, Math.max(cash, planned));
      let best = { value: cash * values[Math.min(nextDay, endDay)], item: null, wait: null, deposits: [] };
      if (paymentPlans.has(accountId)) {
        // Payments can take all the cash, which leaves only the matching deposits.
        const held = values[Math.min(nextDay, endDay)];
        const kept = keepForPayments(accountId, cash, movements, endDay + 1, day, values, held);
        const value = kept.value + (cash - kept.used) * held;
        best = { value, item: null, wait: null, deposits: kept.used <= cash ? kept.deposits : [] };
      }
      const affordable = amount => minimums.filter(minimum => minimum <= amount).length;
      if (alone && !paymentPlans.has(accountId) && affordable(cash) === affordable(planned)) {
        // Starting on a later day can fit the remaining time better.
        let later = day + 1;
        while (later < endDay && values[later] <= values[later + 1]) later++;
        if (later < Math.min(nextDay, endDay) && cash * values[later] > best.value) {
          best = { value: cash * values[later], item: null, wait: later, deposits: [] };
        }
      }
      for (const item of products.get(accountId)) {
        if (item.option.min_amount > cash + EPS) continue;
        const payouts = item.payoutsOn(day), maturity = day + payouts[payouts.length - 2];
        if (maturity > endDay) continue;
        const perRupee = valueOfPayouts(payouts, day, values);
        const kept = keepForPayments(accountId, cash, movements, maturity, day, values, perRupee);
        const principal = toCentsDown(cash - kept.used);
        if (principal <= EPS || principal < item.option.min_amount) continue;
        if (kept.needed > principal * total(payouts.filter((_, index) => index % 2)) + EPS) continue;
        const value = principal * perRupee + kept.value;
        if (value > best.value + EPS / 10) best = { value, item: { ...item, principal, end: maturity, needs: kept.later ?? [] }, wait: null, deposits: kept.deposits };
      }
      return best;
    };

    const choosePlan = (view, movements, nextDay) => {
      const active = view.accounts.filter(account => account.balance > EPS);
      const alone = active.length === 1;
      const local = new Map(active.map(account =>
        [account.id, bestUse(account.id, account.balance, view, movements, nextDay, alone)]));
      // Money an account keeps for its own payments when the rest moves elsewhere.
      const keptHere = new Map(active.map(account => {
        const day = dayOf(view.date), values = valuesFor(account.id, account.balance, account.balance);
        return [account.id, keepForPayments(account.id, account.balance, movements, endDay + 1, day, values, values[Math.min(nextDay, endDay)])];
      }));
      const today = dayOf(view.date);
      const missing = new Map(view.accounts.map(account => [account.id, shortfall(account.id, account.balance, today)]));
      let best = {
        value: total([...local.values()].map(use => use.value)), home: null, sources: [], missing: total([...missing.values()])
      };
      for (const home of view.accounts) {
        let sources = active.filter(account => account.id !== home.id).map(account => {
          const kept = keptHere.get(account.id);
          return {
            id: account.id, balance: account.balance, fee: fee(account.id, accounts.get(home.id)),
            amount: toCentsDown(account.balance - kept.used), kept
          };
        }).filter(source => source.amount > source.fee + EPS);
        while (sources.length) {
          const pooled = home.balance + total(sources.map(source => source.amount - source.fee));
          const use = bestUse(home.id, pooled, view, movements, nextDay, false);
          if (!use.item) break;
          const perRupee = use.value / pooled;
          const short = total([...missing].map(([id, amount]) => id === home.id ? shortfall(id, pooled, today) : amount));
          const rescue = short < best.missing - EPS;
          const kept = rescue ? sources : sources.filter(source =>
            (source.amount - source.fee) * perRupee + source.kept.value > local.get(source.id).value);
          if (kept.length === sources.length) {
            const moved = new Set(sources.map(source => source.id));
            const others = active.filter(account => !moved.has(account.id) && account.id !== home.id);
            const value = use.value + total(others.map(account => local.get(account.id).value)) +
              total(sources.map(source => source.kept.value));
            if (rescue || (short <= best.missing + EPS && value > best.value + EPS)) {
              best = { value, home: home.id, use, sources, missing: short };
            }
            break;
          }
          sources = kept;
        }
      }
      return { ...best, local, active };
    };

    return {
      nextSignal: view => {
        const decide = (action, plan) => createStrategyDecision({ revision: view.revision, date: view.date, action, plan });
        const movements = view.pending_outflows.length || Object.keys(context.outflows).length
          ? projectCashMovements(view, context.outflows) : new Map();
        const nextDate = view.scheduled_dates.find(date => date > view.date);
        const nextDay = nextDate ? daysBetween(start, parseISODate(nextDate)) : endDay;
        if (this.last_booking_date !== null && view.date >= this.last_booking_date) {
          return decide(StrategyDecisionType.CARRY, { carries: [] });
        }
        const plan = choosePlan(view, movements, nextDay);
        const remember = (accountId, { end, needs = [] }) => paymentPlans.get(accountId)?.cover(end, needs);
        const actions = [];
        const used = new Set(plan.sources.map(source => source.id));
        if (plan.home) {
          used.add(plan.home);
          remember(plan.home, plan.use.item);
          actions.push({ action: StrategyDecisionType.CONSOLIDATE, plan: {
            target_account_id: plan.home, option_index: plan.use.item.index, principal: plan.use.item.principal,
            transfers: plan.sources.map(source => ({
              source_account_id: source.id, target_account_id: plan.home, amount: source.amount, fee: source.fee
            })), carries: []
          } });
        }
        const uses = plan.active.filter(account => !used.has(account.id))
          .map(account => ({ account, use: plan.local.get(account.id) }));
        const booking = (account_id, item) => {
          remember(account_id, item);
          return { account_id, option_index: item.index, principal: item.principal };
        };
        const bookings = [
          ...(plan.home ? plan.use.deposits.map(item => booking(plan.home, item)) : []),
          ...plan.sources.flatMap(source => source.kept.deposits.map(item => booking(source.id, item))),
          ...uses.flatMap(({ account, use }) => [...(use.item ? [use.item] : []), ...use.deposits].map(item => booking(account.id, item)))
        ];
        if (bookings.length) actions.push({ action: StrategyDecisionType.SPLIT, plan: { bookings, carries: [] } });
        if (actions.length > 1) return decide(StrategyDecisionType.BATCH, { actions });
        if (actions.length) return decide(actions[0].action, actions[0].plan);
        const wait = uses.length === 1 ? uses[0].use.wait : null;
        if (wait) return createStrategyWait({ revision: view.revision, until: formatISODate(addPeriod(start, wait + "d")) });
        return decide(StrategyDecisionType.CARRY, { carries: [] });
      }
    };
  }
}
