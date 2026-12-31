import { Account } from "../core/models.js";
import { formatISODate, parseISODate } from "../core/dates.js";
import { createStrategyDecision, StrategyDecisionType } from "../core/strategy-contracts.js";
import { processOutflows } from "../core/cashflows.js";
import { FDOptionManager } from "../fd-options/index.js";

const EPS = 0.001;
const RESERVE_PASS_LIMIT = 100;

const validateTenorTieBreaker = (value, name) => {
  if (!["shortest", "longest"].includes(value)) {
    throw new RangeError(name + ' must be "shortest" or "longest".');
  }
  return value;
};

export function rankOptions(candidates, tenorTieBreaker = "shortest") {
  validateTenorTieBreaker(tenorTieBreaker, "tenor_tiebreaker");
  if (!candidates.length) return [];
  return [...candidates].sort((a, b) => {
    const tenorOrder = tenorTieBreaker === "shortest"
      ? Number(a.days) - Number(b.days)
      : Number(b.days) - Number(a.days);
    return Number(b.annual_rate) - Number(a.annual_rate) ||
      tenorOrder ||
      // Prefer eFD only when economic terms are otherwise equivalent.
      (a.economic_terms_key === b.economic_terms_key
        ? Number(Boolean(b.is_efd)) - Number(Boolean(a.is_efd)) : 0);
  });
}

export function selectBestOption(candidates, tenorTieBreaker = "shortest") {
  return rankOptions(candidates, tenorTieBreaker)[0] ?? null;
}

/**
 * Known cash movements after today, per account and in date order. Credits are
 * scheduled inflows plus payouts of FDs already booked by the runtime.
 */
export function projectCashMovements({ date: today, pending_outflows, scheduled_credits }, outflows = {}) {
  const byAccount = new Map();
  const movementOn = (accountId, date) => {
    if (!byAccount.has(accountId)) byAccount.set(accountId, new Map());
    const byDate = byAccount.get(accountId);
    if (!byDate.has(date)) byDate.set(date, { date, credits: 0, strict: 0, flexible: [] });
    return byDate.get(date);
  };
  for (const { account_id, name, remaining, payment_policy } of pending_outflows) {
    movementOn(account_id, today).flexible.push({ name, amount: remaining, payment_policy });
  }
  for (const credit of scheduled_credits) movementOn(credit.account_id, credit.date).credits += credit.amount;
  for (const [date, entries] of Object.entries(outflows)) {
    if (date <= today) continue;
    for (const entry of entries) {
      const movement = movementOn(String(entry.account_id), date);
      const payment_policy = String(entry.payment_policy || "strict").toLowerCase();
      const amount = Number(entry.amount);
      if (payment_policy === "strict") movement.strict += amount;
      else movement.flexible.push({ name: entry.name, amount, payment_policy });
    }
  }
  return new Map([...byAccount].map(([accountId, byDate]) =>
    [accountId, [...byDate.values()].sort((a, b) => a.date.localeCompare(b.date))]));
}

/**
 * Amount missing at the first strict outflow before `until` (any date when
 * omitted) that `cash` cannot cover, or 0 when all can be paid. Follows the
 * runtime's settlement order: credits, strict outflows, then flexible ones.
 * Unpaid flexible outflows are retried on later dates, after strict ones.
 */
function strictShortfall(cash, movements, until) {
  let balances = [["cash", cash]], pending = [];
  for (const { date, credits, strict, flexible } of movements) {
    if (until && date >= until) break;
    const available = balances[0][1] + credits - strict;
    if (strict > 0 && available < -EPS) return -available;
    balances = [["cash", Math.max(0, available)]];
    if (!flexible.length && !pending.length) continue;
    ({ balances, pending } = processOutflows(date, balances, pending,
      flexible.map(item => ({ ...item, account_id: "cash" }))));
  }
  return 0;
}

/**
 * Smallest amount an account must hold today so every strict outflow before
 * `until` can be paid. Each pass adds only what is still missing, because extra
 * cash may first be used by a flexible outflow.
 */
export function requiredCashReserve(movements = [], until = null) {
  if (!movements.some(movement => movement.strict > 0)) return 0;
  let reserve = 0;
  for (let pass = 0; pass < RESERVE_PASS_LIMIT; pass++) {
    const shortfall = strictShortfall(reserve, movements, until);
    if (shortfall <= EPS) return reserve;
    reserve += shortfall;
  }
  // Safe upper limit: hold enough to pay flexible outflows on time as well.
  let projected = 0, lowest = 0;
  for (const { date, credits, strict, flexible } of movements) {
    if (until && date >= until) break;
    projected += credits - strict;
    if (strict > 0) lowest = Math.min(lowest, projected);
    projected -= flexible.reduce((total, item) => total + item.amount, 0);
  }
  return -lowest;
}

function investmentPrincipalForOutflow(balance, option, movements, today) {
  const investable = balance - requiredCashReserve(movements, formatISODate(option.maturityDate(today)));
  return investable + EPS >= option.min_amount ? investable : null;
}

function planPreservesUpcomingStrictOutflows(plan, accounts, cashMovements, today) {
  const projected = new Map(Object.values(accounts).map(account => [account.id, account.balance]));
  for (const transfer of plan.transfers || []) {
    projected.set(transfer.src.id, (projected.get(transfer.src.id) ?? 0) - transfer.amount);
    projected.set(transfer.tgt.id, (projected.get(transfer.tgt.id) ?? 0) + transfer.amount - transfer.fee);
  }
  const bookings = [...(plan.bookings || [])];
  if (plan.booking) bookings.push(plan.booking);
  for (const booking of bookings) {
    projected.set(booking.account.id, (projected.get(booking.account.id) ?? 0) - booking.principal);
  }
  for (const [accountId, movements] of cashMovements) {
    const booking = bookings.find(item => item.account.id === accountId);
    const maturityDate = booking ? formatISODate(booking.option.maturityDate(today)) : null;
    if (strictShortfall(projected.get(accountId) ?? 0, movements, maturityDate) > EPS) return false;
  }
  return true;
}

export function compareGreedyPlans(a, b, tenorTieBreaker = "shortest") {
  validateTenorTieBreaker(tenorTieBreaker, "plan_tenor_tiebreaker");
  const tenorOrder = tenorTieBreaker === "shortest"
    ? Number(a.days) - Number(b.days)
    : Number(b.days) - Number(a.days);
  return Number(b.rate) - Number(a.rate) ||
    tenorOrder ||
    Number(b.net_interest) - Number(a.net_interest) ||
    Number(a.fees_today) - Number(b.fees_today);
}

function firstCreditedInterest(option, principal, date, aitRate, compound, actualLeapYear) {
  const flow = option.generateCashFlowComponentsAfterAIT(
    principal, date, aitRate, compound, actualLeapYear
  ).find(item => item.interest > EPS);
  return flow ? { date: flow.date, interest: flow.interest } : null;
}

function compareGoalPlans(a, b) {
  if (a.credit.date.getTime() !== b.credit.date.getTime()) {
    return a.credit.date - b.credit.date;
  }
  return Number(b.credit.interest) - Number(a.credit.interest) ||
    Number(a.fees_today) - Number(b.fees_today) ||
    Number(b.net_interest) - Number(a.net_interest);
}

export function pickDailyGreedyPlan(accounts, options, optionManager, today, end, feeConfig, consolidationId, compound, actualLeapYear, aitRate, tenorTieBreaker, planTenorTieBreaker, goalMode = false, cashMovements = new Map()) {
  const active = Object.values(accounts).filter(account => account.balance > EPS);
  if (!active.length) return { type: "CARRY", carries: [] };
  const splitBookings = [], splitCarries = [];
  let splitGross = 0;
  for (const account of active) {
    if (goalMode && account.id !== consolidationId) {
      splitCarries.push(account);
      continue;
    }
    const eligible = optionManager.getEligibleOptions({ account, amount: account.balance, investmentDate: today, simulationEndDate: end });
    const safeEligible = rankOptions(eligible, tenorTieBreaker).map(option => ({
      option,
      principal: investmentPrincipalForOutflow(
        account.balance, option, cashMovements.get(account.id), today
      )
    })).filter(item => item.principal !== null && item.principal > EPS);
    let selected = safeEligible[0] ?? null;
    if (goalMode && safeEligible.length) {
      selected = safeEligible.map(item => ({
        ...item,
        credit: firstCreditedInterest(
          item.option, item.principal, today, aitRate, compound, actualLeapYear
        )
      })).filter(item => item.credit).sort((a, b) =>
        a.credit.date - b.credit.date ||
        b.credit.interest - a.credit.interest ||
        b.option.annual_rate - a.option.annual_rate ||
        a.option.days - b.option.days
      )[0] ?? null;
    }
    if (!selected) { splitCarries.push(account); continue; }
    const { option, principal } = selected;
    const interest = option.totalInterestOn(principal, today, compound, actualLeapYear);
    splitBookings.push({ account, option, principal, interest, rate: option.annual_rate, days: option.days });
    splitGross += interest;
  }
  let split = null;
  if (splitBookings.length) {
    split = {
      type: "SPLIT", bookings: splitBookings, transfers: [], carries: splitCarries,
      rate: Math.max(...splitBookings.map(item => item.rate)),
      days: Math.min(...splitBookings.map(item => item.days)),
      fees_today: 0, fees_eval: 0, gross_interest: splitGross,
      net_interest: splitGross * (1 - aitRate)
    };
  }

  const consolidationPlans = [];
  for (const target of Object.values(accounts)) {
    const transfers = [], carries = [];
    let deployable = 0, feesToday = 0, feesEval = 0;
    for (const source of Object.values(accounts)) {
      if (source.balance <= EPS) continue;
      if (source.id === target.id) { deployable += source.balance; continue; }
      const fee = feeConfig.getFee(source.bank_identity, target.bank_identity);
      if (source.balance <= fee) { carries.push(source); continue; }
      const net = source.balance - fee;
      deployable += net;
      feesToday += fee;
      feesEval += source.id === consolidationId ? 2 * fee : target.id === consolidationId ? fee : 2 * fee;
      transfers.push({ src: source, tgt: target, amount: source.balance, fee, net });
    }
    if (!transfers.length) continue;
    const eligible = optionManager.getEligibleOptions({ account: target, amount: deployable, investmentDate: today, simulationEndDate: end });
    for (const option of rankOptions(eligible, tenorTieBreaker)) {
      const principal = investmentPrincipalForOutflow(
        deployable, option, cashMovements.get(target.id), today
      );
      if (principal === null || principal <= EPS) continue;
      const gross = option.totalInterestOn(principal, today, compound, actualLeapYear);
      const net = gross * (1 - aitRate) - feesEval;
      if (net <= 0) continue;
      consolidationPlans.push({
        type: "CONSOLIDATE", target_account: target, option, transfers,
        booking: { account: target, option, principal }, carries,
        rate: option.annual_rate, days: option.days, fees_today: feesToday,
        fees_eval: feesEval, gross_interest: gross, net_interest: net
      });
    }
  }

  if (goalMode) {
    // Goal mode optimizes the first interest-credit boundary, not annual yield
    // over the entire 30-year safety horizon. Only interest reaching the
    // configured consolidation account advances this objective.
    const goalCandidates = [];
    const consolidationBooking = (split?.bookings || []).find(item => item.account.id === consolidationId);
    if (consolidationBooking) {
      const credit = firstCreditedInterest(
        consolidationBooking.option, consolidationBooking.principal, today,
        aitRate, compound, actualLeapYear
      );
      if (credit) goalCandidates.push({ ...split, credit });
    }
    for (const plan of consolidationPlans) {
      if (plan.target_account.id !== consolidationId) continue;
      const credit = firstCreditedInterest(
        plan.option, plan.booking.principal, today, aitRate, compound, actualLeapYear
      );
      if (credit) goalCandidates.push({ ...plan, credit });
    }
    const safeGoalCandidates = goalCandidates.filter(plan =>
      planPreservesUpcomingStrictOutflows(plan, accounts, cashMovements, today)
    );
    if (safeGoalCandidates.length) {
      safeGoalCandidates.sort(compareGoalPlans);
      return safeGoalCandidates[0];
    }
  }

  const candidates = split ? [split] : [];
  for (const plan of consolidationPlans) {
    if (split) {
      if (plan.rate > split.rate && plan.net_interest > split.net_interest) candidates.push(plan);
      else if (plan.rate === split.rate && plan.net_interest > split.net_interest + 0.01) candidates.push(plan);
    } else if (plan.net_interest > 0) candidates.push(plan);
  }
  if (!candidates.length) return { type: "CARRY", carries: active };

  const equivalentEfdCount = plan => {
    const selected = (plan.bookings || []).map(item => [item.account, item.option]);
    if (plan.option && plan.target_account) selected.push([plan.target_account, plan.option]);
    return selected.filter(([account, option]) => option.is_efd && optionManager.getAccountOptions(account).some(standard =>
      !standard.is_efd && standard.economic_terms_key === option.economic_terms_key)).length;
  };
  candidates.sort((a, b) =>
    compareGreedyPlans(a, b, planTenorTieBreaker) ||
    equivalentEfdCount(b) - equivalentEfdCount(a));
  return candidates.find(plan =>
    planPreservesUpcomingStrictOutflows(plan, accounts, cashMovements, today)
  ) ?? { type: "CARRY", carries: active };
}

export class GreedyStrategy {
  static name = "Greedy";
  constructor({
    compound = false, actual_leap_year = true, ait_enabled = false, ait_rate = 0.10,
    tenor_tiebreaker = "shortest", plan_tenor_tiebreaker = "shortest"
  } = {}) {
    this.name = "Greedy";
    this.compound = compound;
    this.actual_leap_year = actual_leap_year;
    this.ait_enabled = ait_enabled;
    this.ait_rate = ait_rate;
    this.effective_ait_rate = ait_enabled ? ait_rate : 0;
    this.tenor_tiebreaker = validateTenorTieBreaker(tenor_tiebreaker, "tenor_tiebreaker");
    this.plan_tenor_tiebreaker = validateTenorTieBreaker(plan_tenor_tiebreaker, "plan_tenor_tiebreaker");
  }

  createSession(context) {
    const optionManager = new FDOptionManager(context.options);
    return {
      nextSignal: view => {
        const accounts = Object.fromEntries(view.accounts.map(account => [account.id, new Account({
          id: account.id, bank_id: account.bank_id, bank_key: account.bank_key,
          label: account.label, balance: account.balance, supports_efd: account.supports_efd, efd_only: account.efd_only
        })]));
        const plan = pickDailyGreedyPlan(
          accounts, context.options, optionManager, parseISODate(view.date), context.end,
          context.fee_config, context.consolidation_account_id,
          this.compound, this.actual_leap_year, this.effective_ait_rate,
          this.tenor_tiebreaker, this.plan_tenor_tiebreaker,
          context.simulation?.mode === "goal", projectCashMovements(view, context.outflows)
        );
        const carries = (plan.carries || []).map(account => account.id);
        if (plan.type === "SPLIT") {
          return createStrategyDecision({
            revision: view.revision, date: view.date,
            action: StrategyDecisionType.SPLIT,
            plan: {
              bookings: plan.bookings.map(item => ({
                account_id: item.account.id,
                option_index: context.options.indexOf(item.option),
                principal: item.principal
              })),
              carries
            }
          });
        }
        if (plan.type === "CONSOLIDATE") {
          return createStrategyDecision({
            revision: view.revision, date: view.date,
            action: StrategyDecisionType.CONSOLIDATE,
            plan: {
              target_account_id: plan.target_account.id,
              option_index: context.options.indexOf(plan.option),
              principal: plan.booking.principal,
              transfers: plan.transfers.map(item => ({
                source_account_id: item.src.id,
                target_account_id: item.tgt.id,
                amount: item.amount,
                fee: item.fee
              })),
              carries
            }
          });
        }
        return createStrategyDecision({
          revision: view.revision, date: view.date,
          action: StrategyDecisionType.CARRY,
          plan: { carries }
        });
      }
    };
  }


}
