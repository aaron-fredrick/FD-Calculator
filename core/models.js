import { addPeriod, daysBetween, parseISODate, parsePeriodDays } from "./dates.js";
import { calcInterest } from "./interest.js";

export const CUMULATIVE = "cumulative";
export const PERIODIC_INTEREST = "periodic_interest";
export const INSTALLMENT = "installment";
export const AIT_ASSUMPTION = Object.freeze({
  id: "LK-AIT-INTEREST-2025-04-01",
  rate: 0.10,
  effective_from: "2025-04-01",
  verified_at: "2026-11-09",
  reference: "IRD Circular SEC/2025/E/02",
  source_url: "https://www.ird.gov.lk/en/publications/Circulars_Circulars/SEC_2025_E_02_E.pdf"
});
export const AIT_RATE = AIT_ASSUMPTION.rate;

const KNOWN_SCHEDULE_LIMIT = 100_000;
/** Payment dates by term, payout interval and start day. Products of many banks share them. */
const knownSchedules = new Map();

/** Every payment date of a periodic deposit, ending with its maturity. */
function paymentDates(start, period, payoutPeriod) {
  const key = period + "|" + payoutPeriod + "|" + start.getTime();
  const known = knownSchedules.get(key);
  if (known) return known;
  const maturity = addPeriod(start, period), dates = [];
  for (let step = 1; ; step++) {
    const date = addPeriod(start, payoutPeriod, step);
    if (date >= maturity) break;
    dates.push(date);
  }
  dates.push(maturity);
  if (knownSchedules.size >= KNOWN_SCHEDULE_LIMIT) knownSchedules.clear();
  knownSchedules.set(key, dates);
  return dates;
}

export class Account {
  constructor({ id, bank_id = "", bank_key = "", label = "", balance = 0, supports_efd = true, efd_only = false }) {
    if (!String(id ?? "").trim()) throw new TypeError("Account id is required.");
    if (typeof supports_efd !== "boolean") throw new TypeError("supports_efd must be a boolean.");
    if (typeof efd_only !== "boolean") throw new TypeError("efd_only must be a boolean.");
    if (efd_only && !supports_efd) throw new TypeError("efd_only requires supports_efd to be true.");
    if (!Number.isFinite(balance) || balance < 0) throw new RangeError("Account balance must be finite and non-negative.");
    this.id = String(id);
    this.bank_id = bank_id;
    this.bank_key = bank_key;
    this.label = label || `${(bank_key || bank_id).replace(/\b\w/g, c => c.toUpperCase())} Account`;
    this.balance = balance;
    this.supports_efd = supports_efd;
    this.efd_only = efd_only;
  }
  get bank_identity() { return this.bank_id || this.bank_key; }
  canUseOption(option) { return option.is_efd ? this.supports_efd : !this.efd_only; }
}

export class TransferFeeConfig {
  constructor({ default_inter_bank_fee = 30, same_bank_fee = 0, custom_fees = {}, bank_fees = {} } = {}) {
    this.default_inter_bank_fee = default_inter_bank_fee;
    this.same_bank_fee = same_bank_fee;
    this.custom_fees = custom_fees;
    this.bank_fees = bank_fees;
  }
  getFee(fromBankId, toBankId) {
    const from = String(fromBankId).trim().toUpperCase();
    const to = String(toBankId).trim().toUpperCase();
    const bankFee = this.bank_fees[from] ?? [this.same_bank_fee, this.default_inter_bank_fee];
    if (from === to) return bankFee[0];
    const override = this.custom_fees[JSON.stringify([from, to])];
    return override ?? bankFee[1];
  }
}

export class FDOption {
  constructor({ label, period_str, annual_rate, min_amount = 25000, min_amount_assumed = false, payout_type = CUMULATIVE, payout_period_str = "", bank_key = "", is_efd = false, bank_id = "", customer_segment = "general", min_age = null, max_age = null, min_age_inclusive = true, max_age_inclusive = true, guardian_required = null, source_url = "", source_effective_date = "", source_type = "", source_notes = "" }) {
    this.label = String(label ?? "").trim();
    if (!this.label) throw new TypeError("FD option label is required.");
    this.period_str = String(period_str ?? "").trim();
    this.annual_rate = Number(annual_rate);
    if (annual_rate === "" || annual_rate === null || annual_rate === undefined ||
        !Number.isFinite(this.annual_rate) || this.annual_rate < 0) {
      throw new RangeError("FD annual_rate must be finite and non-negative.");
    }
    this.min_amount = Number(min_amount);
    if (!Number.isFinite(this.min_amount) || this.min_amount < 0) {
      throw new RangeError("FD min_amount must be finite and non-negative.");
    }
    this.min_amount_assumed = Boolean(min_amount_assumed);
    const aliases = { periodic: PERIODIC_INTEREST, monthly_interest: PERIODIC_INTEREST, emi: INSTALLMENT, lump: CUMULATIVE, maturity: CUMULATIVE };
    this.payout_type = aliases[String(payout_type).toLowerCase()] || String(payout_type).toLowerCase();
    if (![CUMULATIVE, PERIODIC_INTEREST, INSTALLMENT].includes(this.payout_type)) throw new RangeError(`Invalid payout type: ${payout_type}`);
    this.payout_period_str = payout_period_str;
    if (this.payout_type !== CUMULATIVE && !payout_period_str) throw new TypeError(`Option ${label} requires payout_period_str.`);
    this.bank_key = bank_key;
    this.bank_id = bank_id;
    this.is_efd = Boolean(is_efd);
    this.customer_segment = String(customer_segment || "general").trim().toLowerCase();
    if (!["general", "senior", "minor"].includes(this.customer_segment)) throw new RangeError(`Invalid FD customer segment: ${customer_segment}`);
    this.min_age = min_age === "" || min_age === undefined ? null : min_age === null ? null : Number(min_age);
    this.max_age = max_age === "" || max_age === undefined ? null : max_age === null ? null : Number(max_age);
    for (const [field, value] of [["min_age", this.min_age], ["max_age", this.max_age]]) if (value !== null && (!Number.isInteger(value) || value < 0 || value > 130)) throw new RangeError(`${field} must be an integer from 0 to 130 or null.`);
    if (this.min_age !== null && this.max_age !== null && this.min_age > this.max_age) throw new RangeError("min_age cannot exceed max_age.");
    this.min_age_inclusive = Boolean(min_age_inclusive);
    this.max_age_inclusive = Boolean(max_age_inclusive);
    this.guardian_required = guardian_required === "" || guardian_required === undefined || guardian_required === null ? null : Boolean(guardian_required);
    this.source_url = String(source_url ?? "").trim();
    this.source_effective_date = String(source_effective_date ?? "").trim();
    this.source_type = String(source_type ?? "").trim().toLowerCase();
    this.source_notes = String(source_notes ?? "").trim();
    this.days = parsePeriodDays(this.period_str);
    if (!Number.isFinite(this.days) || this.days <= 0) {
      throw new RangeError("FD tenor must be a positive period.");
    }
    this.payout_period_days = payout_period_str ? parsePeriodDays(payout_period_str) : this.days;
    if (this.payout_type !== CUMULATIVE &&
        (!Number.isFinite(this.payout_period_days) || this.payout_period_days <= 0)) {
      throw new RangeError("FD payout interval must be a positive period.");
    }
  }
  get bank_identity() { return this.bank_id || this.bank_key; }
  get economic_terms_key() {
    return JSON.stringify([this.bank_identity, this.days, this.annual_rate, this.min_amount, this.payout_type, this.payout_period_str, this.customer_segment, this.min_age, this.max_age, this.min_age_inclusive, this.max_age_inclusive, this.guardian_required]);
  }
  maturityDate(start) { return addPeriod(start, this.period_str); }
  fitsBefore(start, end) { return this.maturityDate(start) <= new Date(end); }
  canInvest(cash, start, end) { return cash >= this.min_amount && this.fitsBefore(start, end); }
  totalInterestOn(principal, start = null, compound = false, actualLeapYear = true) {
    const days = start ? daysBetween(start, this.maturityDate(start)) : this.days;
    return calcInterest(principal, this.annual_rate, days, start, compound, actualLeapYear);
  }
  generateCashFlows(principal, start, compound = false, actualLeapYear = true) {
    const maturity = this.maturityDate(start);
    const tenorDays = daysBetween(start, maturity);
    if (this.payout_type === CUMULATIVE) {
      return [{ date: maturity, amount: principal + calcInterest(principal, this.annual_rate, tenorDays, start, compound, actualLeapYear) }];
    }
    if (this.payout_type === PERIODIC_INTEREST) {
      let current = parseISODate(start);
      const dates = paymentDates(current, this.period_str, this.payout_period_str);
      return dates.map((date, index) => {
        const interest = calcInterest(principal, this.annual_rate, daysBetween(current, date), current, compound, actualLeapYear);
        current = date;
        // Dates are copied because the shared schedule must not change.
        return { date: new Date(date), amount: index === dates.length - 1 ? principal + interest : interest };
      });
    }
    const dates = [];
    for (let step = 1; ; step++) {
      const date = addPeriod(start, this.payout_period_str, step);
      dates.push(date);
      if (date >= maturity) break;
    }
    const totalInterest = calcInterest(principal, this.annual_rate, tenorDays, start, compound, actualLeapYear);
    const installment = (principal + totalInterest) / dates.length;
    return dates.map(date => ({ date, amount: installment }));
  }
  applyAITToCashFlows(principal, grossFlows, aitRate) {
    if (aitRate <= 0) return grossFlows.map(flow => ({ ...flow }));
    const totalInterest = grossFlows.reduce((sum, flow) => sum + flow.amount, 0) - principal;
    return grossFlows.map((flow, index) => {
      let interest;
      if (this.payout_type === CUMULATIVE) interest = flow.amount - principal;
      else if (this.payout_type === PERIODIC_INTEREST) interest = flow.amount - (index === grossFlows.length - 1 ? principal : 0);
      else interest = totalInterest / grossFlows.length;
      const withheld = Math.round(Math.max(0, interest) * aitRate * 100) / 100;
      return { date: flow.date, amount: Math.round((flow.amount - withheld) * 100) / 100 };
    });
  }
  generateCashFlowComponentsAfterAIT(principal, start, aitRate, compound = false, actualLeapYear = true) {
    const grossFlows = this.generateCashFlows(principal, start, compound, actualLeapYear);
    const totalInterest = grossFlows.reduce((sum, flow) => sum + flow.amount, 0) - principal;
    let principalAllocated = 0;
    return grossFlows.map((flow, index) => {
      let principalComponent = 0;
      if (this.payout_type === CUMULATIVE || this.payout_type === PERIODIC_INTEREST) {
        if (index === grossFlows.length - 1) principalComponent = principal;
      } else {
        principalComponent = index === grossFlows.length - 1
          ? Math.round((principal - principalAllocated) * 100) / 100
          : Math.round((principal / grossFlows.length) * 100) / 100;
        principalAllocated += principalComponent;
      }
      const grossInterest = Math.max(0, flow.amount - principalComponent);
      const aitBase = this.payout_type === INSTALLMENT
        ? totalInterest / grossFlows.length : grossInterest;
      const withheld = Math.round(Math.max(0, aitBase) * Math.max(0, aitRate) * 100) / 100;
      const netInterest = Math.round((grossInterest - withheld) * 100) / 100;
      const principalAmount = Math.round(principalComponent * 100) / 100;
      return {
        date: flow.date,
        principal: principalAmount,
        interest: netInterest,
        amount: Math.round((principalAmount + netInterest) * 100) / 100,
        ait_withheld: withheld
      };
    });
  }
  generateCashFlowsAfterAIT(principal, start, aitRate, compound = false, actualLeapYear = true) {
    return this.applyAITToCashFlows(principal, this.generateCashFlows(principal, start, compound, actualLeapYear), aitRate);
  }
}
