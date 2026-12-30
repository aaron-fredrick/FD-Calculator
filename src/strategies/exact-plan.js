import { formatISODate } from "../core/dates.js";
import { CUMULATIVE } from "../core/models.js";
import { createStrategyDecision, createStrategyWait, StrategyDecisionType } from "../core/strategy-contracts.js";
import { FDOptionManager } from "../fd-options/index.js";
import { valueOfPayouts } from "./cash-value.js";

const DAY_MS = 86_400_000;
const EPS = 0.005;
const cents = value => Math.round(value * 100) / 100;

/** Follows a fixed list of deposits, first moving all cash to the account that opens each one. */
class DepositListStrategy {
  constructor(steps, settings) {
    this.name = "Exact search";
    this.steps = steps;
    Object.assign(this, settings);
  }

  createSession(context) {
    const identity = id => context.accounts.find(account => account.id === id).bank_identity;
    return {
      nextSignal: view => {
        const decide = (action, plan) => createStrategyDecision({ revision: view.revision, date: view.date, action, plan });
        const step = this.steps.find(item => item.date === view.date);
        if (!step) {
          const next = this.steps.find(item => item.date > view.date);
          return next ? createStrategyWait({ revision: view.revision, until: next.date })
            : decide(StrategyDecisionType.CARRY, { carries: [] });
        }
        const { to, option_index } = step;
        const transfers = view.accounts.filter(account => account.id !== to).map(account => ({
          source_account_id: account.id, target_account_id: to, amount: account.balance,
          fee: context.fee_config.getFee(identity(account.id), identity(to))
        })).filter(transfer => transfer.amount > transfer.fee + EPS);
        const principal = cents(view.accounts.find(account => account.id === to).balance +
          transfers.reduce((sum, transfer) => sum + transfer.amount - transfer.fee, 0));
        return transfers.length
          ? decide(StrategyDecisionType.CONSOLIDATE, { target_account_id: to, option_index, principal, transfers, carries: [] })
          : decide(StrategyDecisionType.SPLIT, { bookings: [{ account_id: to, option_index, principal }], carries: [] });
      }
    };
  }
}

/**
 * The earliest day one pot of money can reach the target, with minimum deposits,
 * transfer fees, tax and cent rounding all counted. Without a target, it is the most
 * the pot can be worth on the last day. Money in several accounts is gathered when
 * the first deposit opens.
 *
 * With one funded account and no payments in or out, splitting the money never
 * helps, and having more cash on a day is never worse. So it is enough to keep the
 * most cash possible for each account and day, going forward in time. This is
 * label-setting dynamic programming, as used for earliest-arrival problems.
 *
 * Products that pay out before maturity would split the pot, so the search leaves
 * them out. `canBeat(day, values)` tells whether one of them could still win, where
 * `values` holds the most one rupee can become from each day (see cash-value.js).
 *
 * With `limit_only` the pot is gathered for free, except that each funded account
 * outside the goal account pays its cheapest transfer once, which no plan can avoid.
 * No real plan can do better, so the result is then a limit instead of a plan.
 *
 * @returns null when the target is not reached by the last day
 */
export function findExactPlan({ accounts, options, fee_config, start, target = null, goalAccountId, lastDay, reader, settings, limit_only = false }) {
  const catalogue = new FDOptionManager(options);
  const fees = accounts.map(from => accounts.map(to => from === to ? 0
    : fee_config?.getFee(from.bank_identity, to.bank_identity) ?? 0));
  const products = accounts.map(account => catalogue.getAccountOptions(account).filter(option => option.annual_rate > 0)
    .map(option => ({ option, index: options.indexOf(option), payoutsOn: reader.product(option) })));
  const deposits = products.map(list => list.filter(item => item.option.payout_type === CUMULATIVE));
  const paysOut = products.map(list => list.filter(item => item.option.payout_type !== CUMULATIVE));
  const goal = accounts.findIndex(account => String(account.id) === goalAccountId);
  const funded = accounts.flatMap((account, index) => account.balance > EPS ? [index] : []);
  let prepaid = 0;
  if (limit_only) {
    for (const from of funded.filter(index => index !== goal)) {
      const cheapest = Math.min(...fees[from].filter((_, to) => to !== from));
      const fixedDate = target === null;
      // By a fixed date, money too small to move still counts where it is.
      const unavoidable = !fixedDate || accounts[from].balance > Math.max(...fees[from]);
      fees[from] = fees[from].map((fee, to) => to === from ? 0 : fee - cheapest);
      if (unavoidable) prepaid += Math.min(cheapest, accounts[from].balance);
    }
  }
  const everything = accounts.reduce((sum, account) => sum + account.balance, 0);
  // Cash for a first deposit in each account.
  const opening = accounts.map((_, to) => cents(limit_only
    ? everything - Math.min(...funded.map(from => fees[from][to]))
    : funded.reduce((sum, from) => sum + Math.max(0, accounts[from].balance - fees[from][to]), 0)));
  const most = accounts.map(() => new Float64Array(lastDay + 2));
  const steps = accounts.map(() => []);

  /** Calls `visit` with the cash each account could deposit on a day, and where it came from. */
  const eachMove = (day, visit) => {
    opening.forEach((cash, to) => { if (cash > EPS) visit(null, to, cash); });
    for (let from = 0; from < accounts.length; from++) for (let to = 0; to < accounts.length; to++) {
      const cash = cents(most[from][day] - fees[from][to]);
      if (cash > EPS) visit(from, to, cash);
    }
  };
  const planTo = (place, day) => {
    const plan = [];
    while (place !== null && day > 0) {
      const step = steps[place][day];
      if (!step) { day--; continue; }
      plan.unshift({
        date: formatISODate(new Date(start.getTime() + step.day * DAY_MS)), option_index: step.index, to: accounts[place].id
      });
      place = step.from;
      day = step.day;
    }
    return plan;
  };

  for (let day = 0; day <= lastDay; day++) {
    const inGoal = accounts.map((_, place) => most[place][day] - fees[place][goal]);
    const best = Math.max(opening[goal], ...inGoal);
    if (target === null ? day === lastDay : best + EPS / 2 >= target + prepaid) {
      const finish = best > opening[goal] ? inGoal.indexOf(best) : -1;
      const needed = target === null ? best + EPS : target + prepaid;
      return {
        day, value: best - prepaid, strategy: new DepositListStrategy(finish >= 0 ? planTo(finish, day) : [], settings),
        canBeat: (end, values) => {
          for (let opened = 0; opened < end; opened++) {
            let possible = false;
            eachMove(opened, (_, to, cash) => {
              possible ||= paysOut[to].some(item => item.option.min_amount <= cash + EPS &&
                cash * valueOfPayouts(item.payoutsOn(opened), opened, values) >= needed);
            });
            if (possible) return true;
          }
          return false;
        }
      };
    }
    for (let place = 0; place < accounts.length; place++) {
      // Holding cash: keep it unless a deposit ending tomorrow already gives more.
      if (most[place][day] >= most[place][day + 1]) {
        most[place][day + 1] = most[place][day];
        steps[place][day + 1] = undefined;
      }
    }
    eachMove(day, (from, to, cash) => {
      for (const { option, index, payoutsOn } of deposits[to]) {
        if (option.min_amount > cash) continue;
        const [length, perRupee] = payoutsOn(day), end = day + length;
        const value = end <= lastDay ? cents(cash * perRupee) : 0;
        if (value > most[to][end]) {
          most[to][end] = value;
          steps[to][end] = { day, from, index };
        }
      }
    });
  }
  return null;
}
