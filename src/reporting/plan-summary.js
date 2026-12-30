import { CUMULATIVE, INSTALLMENT } from "../core/models.js";
import { DEPOSIT_INSURANCE_LIMIT, isFinanceCompany } from "../core/finance-companies.js";
import { percentage } from "./planned-modes.js";

const DAY_MS = 86_400_000, EPS = 0.005;
const dayOf = value => new Date(value).toISOString().slice(0, 10);
const daysApart = (from, to) => Math.round((Date.parse(to) - Date.parse(from)) / DAY_MS);
const amount = value => Number(value ?? 0).toLocaleString("en-LK", { minimumFractionDigits: 2, maximumFractionDigits: 2 });
const LONG_DATE = new Intl.DateTimeFormat("en-GB", { day: "numeric", month: "long", year: "numeric", timeZone: "UTC" });
export const plainDate = value => LONG_DATE.format(new Date(value));

const UNITS = { d: "day", m: "month", y: "year" };
const split = period => { const [, count, unit] = /^(\d+)([dmy])$/i.exec(period); return [Number(count), UNITS[unit.toLowerCase()]]; };
/** "100d" becomes "100-day". */
const tenor = period => split(period).join("-");
const every = period => {
  const [count, unit] = split(period);
  return count === 1 ? "every " + unit : "every " + count + " " + unit + "s";
};

/** A deposit in everyday words, such as "3-month eFD". */
export function productName(option) {
  const segment = { senior: "senior citizen ", minor: "minor’s " }[option.customer_segment] ?? "";
  return tenor(option.period_str) + " " + segment + (option.is_efd ? "eFD" : "FD");
}

function payoutText(option) {
  if (option.payout_type === CUMULATIVE) return "interest paid at maturity";
  return (option.payout_type === INSTALLMENT ? "paid back " : "interest paid ") + every(option.payout_period_str);
}

/** "7 months" for long gaps, "12 days" for short ones. */
function gapText(days) {
  if (days < 60) return days + (days === 1 ? " day" : " days");
  return "about " + Math.round(days / 30.4375) + " months";
}

/**
 * First day the goal account could hold the target with no deposits at all.
 * Null when it never does; undefined when withdrawals make the comparison unclear.
 */
export function dateWithoutDeposits(target, config) {
  if (Object.keys(config.outflow_schedule ?? {}).length) return undefined;
  const goal = config.accounts.find(account => account.id === config.consolidation_account_id);
  if (!goal) return undefined;
  const cash = new Map(config.accounts.map(account => [account.id, Number(account.balance) || 0]));
  // Money in other accounts counts once it is moved to the goal account.
  const reachable = () => config.accounts.reduce((sum, account) => {
    const held = cash.get(account.id);
    const fee = account.id === goal.id ? 0 : config.fee_config.getFee(account.bank_identity, goal.bank_identity);
    return sum + Math.max(0, held - fee);
  }, 0);
  if (reachable() + EPS >= target) return dayOf(config.start);
  for (const date of Object.keys(config.inflow_schedule ?? {}).sort()) {
    for (const [id, value] of Object.entries(config.inflow_schedule[date])) cash.set(id, (cash.get(id) ?? 0) + Number(value));
    if (reachable() + EPS >= target) return date;
  }
  return null;
}

function costs(result) {
  const parts = [];
  if (result.ait_withheld > EPS) parts.push(amount(result.ait_withheld) + " AIT");
  if (result.total_transfer_fees > EPS) parts.push(amount(result.total_transfer_fees) + " in transfer fees");
  return parts.length ? " after " + parts.join(" and ") : "";
}

function headline(result, config) {
  const goal = result.goal_outcome, continuous = result.continuous_outcome;
  if (goal?.metric === "account_balance") {
    const without = dateWithoutDeposits(goal.target, config);
    const saved = without ? daysApart(goal.achievement_date, without) : 0;
    return {
      lead: "You could reach LKR " + amount(goal.target) + " on", value: plainDate(goal.achievement_date),
      detail: without === undefined ? "This takes " + gapText(goal.elapsed_days) + " from your start date."
        : without === null ? "Without FDs, your planned savings would not reach this amount within 30 years."
          : saved > 0 ? "That is " + gapText(saved) + " sooner than saving without FDs, which gets there on " + plainDate(without) + "."
            : "Saving without FDs gets there on the same date, because your own deposits already cover it."
    };
  }
  if (continuous) {
    return {
      lead: "On " + plainDate(continuous.projection_date) + " you could have",
      value: "LKR " + amount(continuous.projected_value),
      detail: percentage(continuous.annual_return) + " a year after tax and fees, if today’s rates never change."
    };
  }
  const withdrawn = result.total_outflows_paid, unpaid = result.outstanding_liabilities, profit = result.net_interest_after_ait;
  // Built from the figures in the sentence, so the two always add up to the cent.
  const total = result.contributed_capital + profit - withdrawn - unpaid;
  return {
    lead: "On " + plainDate(result.end_date) + " you could have", value: "LKR " + amount(total),
    detail: "You put in " + amount(result.contributed_capital) + (result.bookings.length
      ? profit >= 0 ? " and earn " + amount(profit) + costs(result) + "." : " and lose " + amount(-profit) + costs(result) + "."
      : ". No deposit fits this plan, so your money earns nothing." +
        (result.total_transfer_fees > EPS ? " Transfer fees take " + amount(result.total_transfer_fees) + "." : "")) +
      (withdrawn > EPS ? " Withdrawals of " + amount(withdrawn) + " are already taken out." : "") +
      (unpaid > EPS ? " Another " + amount(unpaid) + " of withdrawals could not be paid." : "")
  };
}

/** Transfers of one day, pairing each sent amount with the account that received it. */
function transfersOn(events) {
  const moves = events.filter(event => event.event_type === "transfer");
  const received = moves.filter(event => / received from /.test(event.label));
  return moves.filter(event => !received.includes(event)).map(event => {
    const arrives = Math.abs(event.amount) - (event.fee || 0);
    const index = received.findIndex(other => Boolean(other.is_final_sweep) === Boolean(event.is_final_sweep) &&
      Math.abs(Math.abs(other.amount) - arrives) < 0.011);
    const target = index < 0 ? null : received.splice(index, 1)[0];
    return { from: event.account_id, to: target?.account_id ?? null, sent: Math.abs(event.amount), arrives, fee: event.fee || 0 };
  });
}

const listed = names => new Intl.ListFormat("en-GB").format(names);

/** What a deposit is worth just before money is paid on `date`: principal plus the interest earned since the last payout. */
function valueBefore(date, booking) {
  let previous = dayOf(booking.start);
  if (date <= previous) return 0;
  for (const [index, flow] of booking.cash_flows.entries()) {
    const paid = dayOf(flow.date);
    if (date <= paid) {
      const interest = flow.amount - (index === booking.cash_flows.length - 1 ? booking.principal : 0);
      return booking.principal + interest * daysApart(previous, date) / daysApart(previous, paid);
    }
    previous = paid;
  }
  return 0;
}

/** The most these deposits hold together at any time. Their value only falls when one pays out, so those days decide. */
function mostHeld(bookings) {
  const payouts = new Set(bookings.flatMap(booking => booking.cash_flows.map(flow => dayOf(flow.date))));
  return Math.max(...[...payouts].map(date => bookings.reduce((sum, booking) => sum + valueBefore(date, booking), 0)));
}

/** What to know before putting money in finance companies. */
function companyNotices(bookings, config) {
  const companies = new Map(config.accounts.filter(account => isFinanceCompany(config.bank_registry?.[account.bank_id]))
    .map(account => [account.id, account.bank_id]));
  const held = new Map();
  for (const booking of bookings) {
    const bank = companies.get(booking.account_id);
    if (bank) held.set(bank, [...(held.get(bank) ?? []), booking]);
  }
  if (!held.size) return [];
  const names = [...held.keys()].map(bank => config.bank_registry[bank].name);
  const over = [...held].map(([bank, list]) => ({ name: config.bank_registry[bank].name, most: mostHeld(list) }))
    .filter(item => item.most > DEPOSIT_INSURANCE_LIMIT + EPS)
    .map(item => item.name + " (up to LKR " + amount(item.most) + ")");
  return [
    "This plan uses " + listed(names) + ". Open an account with " + (names.length > 1 ? "each company" : "the company") + " before your first deposit there.",
    ...(over.length ? ["Deposit insurance covers up to LKR " + DEPOSIT_INSURANCE_LIMIT.toLocaleString("en-LK") +
      " per person at each company, including interest earned so far. This plan goes above that at " + listed(over) + "."] : [])
  ];
}

/**
 * Everything a person needs to follow a finished plan, in plain words.
 * Ongoing plans stop at the projection date, because later dates only let deposits mature.
 */
export function planSummary(result, config) {
  const names = new Map(config.accounts.map(account => [account.id, account.label || account.id]));
  const name = id => names.get(id) ?? id;
  const last = result.continuous_outcome?.projection_date ?? dayOf(result.end_date);
  const planned = result.bookings.filter(booking => dayOf(booking.start) <= last);
  const deposits = planned.map(booking => ({
    account_id: booking.account_id, account: name(booking.account_id), principal: booking.principal,
    rate: booking.option.annual_rate, product: productName(booking.option),
    payout: payoutText(booking.option), start: dayOf(booking.start), end: dayOf(booking.end)
  })).sort((a, b) => a.start.localeCompare(b.start) || a.end.localeCompare(b.end));

  const days = new Map();
  for (const event of Object.values(result.timeline).flat()) {
    const date = dayOf(event.on_date);
    if (date <= last) days.set(date, [...(days.get(date) ?? []), event]);
  }
  const steps = [...new Set([...days.keys(), ...deposits.map(deposit => deposit.start)])].sort().map(date => ({
    date,
    actions: [
      ...transfersOn(days.get(date) ?? []).map(move => ({
        text: "Move " + amount(move.sent) + " from " + name(move.from) + (move.to ? " to " + name(move.to) : ""),
        detail: move.fee > EPS ? "The transfer costs " + amount(move.fee) + ", so " + amount(move.arrives) + " arrives." : ""
      })),
      ...deposits.filter(deposit => deposit.start === date).map(deposit => ({
        text: "Open a " + deposit.product + " at " + deposit.account + " with " + amount(deposit.principal),
        detail: deposit.rate + "% a year, " + deposit.payout + ". Matures on " + plainDate(deposit.end) + "."
      }))
    ]
  })).filter(step => step.actions.length);

  const start = dayOf(config.start);
  if (steps.length && steps[0].date > start) steps.unshift({ date: start, actions: [{
    text: "Leave your money where it is",
    detail: "There is nothing to open or move until " + plainDate(steps[0].date) + "."
  }] });
  return { headline: headline(result, config), notices: companyNotices(planned, config), deposits, steps };
}
