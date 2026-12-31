import { Account, FDOption, TransferFeeConfig, AIT_RATE } from "./models.js";
import { addPeriod, formatISODate, parseISODate, parsePeriod } from "./dates.js";
import { validateConfigurationShape } from "./config-schema.js?v=clearer-results-1";
import { isFinanceCompany } from "./finance-companies.js";

// Goal and continuous modes run many simulations, so they stop after 30 seconds by default.
const PLANNED_TIME_LIMIT_MS = 30_000;

function finiteNonNegative(value, field) {
  const number = Number(value);
  if (!Number.isFinite(number) || number < 0) throw new RangeError(`${field} must be finite and non-negative.`);
  return number;
}

export function resolveDate(value, { investmentStart = null, investmentEnd = null, today = null } = {}) {
  if (value === null || value === undefined || !String(value).trim()) throw new TypeError("Date value is required.");
  const token = String(value).trim().toLowerCase();
  if (token === "today") {
    if (!today) throw new TypeError("A deterministic today value must be supplied when using the 'today' token.");
    return parseISODate(today);
  }
  if (["investment_start", "start"].includes(token)) {
    if (!investmentStart) throw new TypeError("'investment_start' requires a resolved investment start date.");
    return parseISODate(investmentStart);
  }
  if (["investment_end", "end"].includes(token)) {
    if (!investmentEnd) throw new TypeError("'investment_end' requires a resolved investment end date.");
    return parseISODate(investmentEnd);
  }
  if (token.startsWith("investment_start+") && investmentStart) {
    return addPeriod(investmentStart, token.slice("investment_start+".length));
  }
  return parseISODate(token);
}

export function buildCashSchedule(rawEvents = [], kind, { start, end, accountIds, today = null } = {}) {
  if (!["inflow", "outflow"].includes(kind)) throw new RangeError("Schedule kind must be inflow or outflow.");
  if (!Array.isArray(rawEvents)) throw new TypeError(`'${kind}s' must be an array.`);
  const startDate = parseISODate(start), endDate = parseISODate(end);
  const schedule = {};
  const summaries = [];

  rawEvents.forEach((entry, index) => {
    if (!entry || typeof entry !== "object" || Array.isArray(entry)) throw new TypeError(`${kind}s[${index}] must be an object.`);
    const name = String(entry.name || `${kind[0].toUpperCase() + kind.slice(1)} ${index + 1}`).trim();
    const accountId = String(entry.account_id ?? "").trim();
    if (!accountIds.has(accountId)) throw new RangeError(`${kind} ${name} targets unknown account ${accountId}.`);
    const amount = Number(entry.amount);
    if (!Number.isFinite(amount) || amount <= 0) throw new RangeError(`${kind} ${name} amount must be finite and greater than zero.`);
    const eventType = String(entry.type ?? "recurring").trim().toLowerCase();
    if (!["recurring", "scheduled"].includes(eventType)) throw new RangeError(`${kind} ${name} type must be recurring or scheduled.`);
    let dates = [];
    let interval = "";

    if (eventType === "scheduled") {
      if (!Array.isArray(entry.dates) || entry.dates.length === 0) throw new TypeError(`${kind} ${name} requires a non-empty dates array.`);
      dates = entry.dates.map(value => resolveDate(value, { investmentStart: startDate, investmentEnd: endDate, today }));
      const unique = new Set(dates.map(formatISODate));
      if (unique.size !== dates.length) throw new RangeError(`${kind} ${name} contains duplicate scheduled dates.`);
    } else {
      interval = String(entry.interval ?? "").trim().toLowerCase();
      const { amount: intervalAmount } = parsePeriod(interval);
      if (intervalAmount <= 0) throw new RangeError(`${kind} ${name} interval must be positive.`);
      const first = entry.start_date == null ? addPeriod(startDate, interval) : resolveDate(entry.start_date, { investmentStart: startDate, investmentEnd: endDate, today });
      const last = resolveDate(entry.end_date ?? "end", { investmentStart: startDate, investmentEnd: endDate, today });
      if (first < startDate || last > endDate || first > last) throw new RangeError(`${kind} ${name} dates must fall within the investment period.`);
      for (let step = 0; ; step++) {
        const date = addPeriod(first, interval, step);
        if (date > last) break;
        dates.push(date);
      }
    }

    if (dates.some(date => date < startDate || date > endDate)) throw new RangeError(`${kind} ${name} has a date outside the investment period.`);
    const policy = kind === "outflow" ? String(entry.payment_policy ?? "strict").trim().toLowerCase() : "";
    if (kind === "outflow" && !["strict", "defer", "best_effort"].includes(policy)) throw new RangeError(`Outflow ${name} has invalid payment_policy ${policy}.`);

    for (const date of dates) {
      const key = formatISODate(date);
      if (kind === "inflow") {
        schedule[key] ??= {};
        schedule[key][accountId] = (schedule[key][accountId] ?? 0) + amount;
      } else {
        schedule[key] ??= [];
        schedule[key].push({ name, amount, account_id: accountId, payment_policy: policy, type: eventType });
      }
    }
    summaries.push({
      name, amount, type: eventType, account_id: accountId,
      dates: dates.map(formatISODate), occurrences: dates.length, total: amount * dates.length,
      ...(kind === "outflow" ? { payment_policy: policy } : {}),
      ...(eventType === "recurring" && dates.length ? { interval, start_date: formatISODate(dates[0]), end_date: formatISODate(dates.at(-1)) } : {})
    });
  });
  return { schedule, summaries };
}

/**
 * Runtime-neutral configuration validation. The caller supplies bank catalogue,
 * FD index mapping and already-loaded products; file access stays in Node/browser adapters.
 * `otherBankIds` adds banks the user has no account at, to show what they would change.
 */
export function validateConfiguration(raw, { bankRegistry, bankKeyById, options, today = null, otherBankIds = [] } = {}) {
  validateConfigurationShape(raw);
  const investment = raw.investment;
  if (!investment || typeof investment !== "object") throw new TypeError("Configuration requires an investment object.");
  const simulation = raw.simulation ?? { mode: "scoped" };
  const simulationMode = simulation.mode ?? "scoped";
  const start = resolveDate(investment.start_date, { today });
  let end;
  let goal = null, continuous = null;
  if (simulationMode === "goal") {
    goal = { metric: "account_balance", target: simulation.goal.target };
    end = addPeriod(start, "30y");
  } else if (simulationMode === "continuous") {
    continuous = {
      pattern: simulation.continuous?.pattern ?? "auto", projection: simulation.continuous?.projection ?? "10y"
    };
    end = addPeriod(start, continuous.projection);
  } else {
    end = resolveDate(investment.end_date, { investmentStart: start, today });
  }
  if (end < start) throw new RangeError("Investment end date is before investment start date.");
  if (!raw.accounts || typeof raw.accounts !== "object" || Array.isArray(raw.accounts) || !Object.keys(raw.accounts).length) throw new TypeError("accounts must be a non-empty object keyed by account ID.");

  const accounts = [];
  const accountIds = new Set();
  const bankIds = [];
  for (const [idRaw, entry] of Object.entries(raw.accounts)) {
    const id = idRaw.trim();
    if (!id) throw new TypeError("Account IDs must not be empty.");
    if (accountIds.has(id)) throw new TypeError(`Duplicate account ID after trimming: ${id}.`);
    if (!entry || typeof entry !== "object" || Array.isArray(entry)) throw new TypeError(`accounts[${id}] must be an object.`);
    const bankId = String(entry.bank_id ?? "").trim();
    if (!bankId) throw new TypeError(`accounts[${id}].bank_id must not be empty.`);
    if (!bankRegistry?.[bankId]) throw new RangeError(`Account ${id} references unknown bank_id ${bankId}.`);
    const bankKey = bankKeyById?.[bankId];
    if (!bankKey) throw new RangeError(`Bank ${bankId} has no FD-options index entry.`);
    const supportsEfd = entry.supports_efd ?? true;
    if (typeof supportsEfd !== "boolean") throw new TypeError(`accounts[${id}].supports_efd must be boolean.`);
    const efdOnly = entry.efd_only ?? false;
    if (typeof efdOnly !== "boolean") throw new TypeError(`accounts[${id}].efd_only must be boolean.`);
    if (efdOnly && !supportsEfd) throw new TypeError(`accounts[${id}].efd_only requires supports_efd to be true.`);
    const account = new Account({ id, bank_id: bankId, bank_key: bankKey, label: String(entry.label ?? "").trim(), balance: finiteNonNegative(entry.balance ?? 0, `accounts[${id}].balance`), supports_efd: supportsEfd, efd_only: efdOnly });
    accounts.push(account); accountIds.add(id);
    if (!bankIds.includes(bankId)) bankIds.push(bankId);
  }

  for (const id of raw.finance_companies?.excluded ?? []) {
    if (!isFinanceCompany(bankRegistry[id])) throw new RangeError(`finance_companies.excluded references unknown finance company ${id}.`);
  }

  const consolidationAccountId = String(raw.consolidation_account_id ?? accounts[0].id).trim();
  if (!accountIds.has(consolidationAccountId)) throw new RangeError("consolidation_account_id must reference a configured account.");
  if (!Array.isArray(options) || options.length === 0) throw new TypeError("At least one FD option must be loaded.");
  const fdEligibility = raw.fd_eligibility ?? {};
  const eligibleOptions = options.filter(option => {
    const segment = option.customer_segment ?? "general";
    return segment === "general" || (segment === "senior" && fdEligibility.include_senior === true) || (segment === "minor" && fdEligibility.include_minor === true);
  });
  if (!eligibleOptions.length) throw new RangeError("No FD products match the selected age-based product filters. Enable senior citizen or minor FDs, or select general products.");
  for (const account of accounts) {
    const eligible = eligibleOptions.some(option => (!option.bank_identity || option.bank_identity === account.bank_identity) && account.canUseOption(option));
    if (!eligible) throw new RangeError(`Account ${account.id} has no compatible FD products.${account.efd_only ? " It is set to eFDs only, but no eFD at its bank matches the selected product filters." : ""}`);
  }

  // Added after the depositor's own accounts, so they can never receive cash flows or be the main account.
  const companyAccountIds = [];
  const others = new Set(otherBankIds), excluded = new Set(raw.finance_companies?.excluded ?? []);
  // Someone who uses only standard FDs, or only eFDs, wants the same at another bank.
  const ownProducts = { supports_efd: accounts.some(account => account.supports_efd), efd_only: accounts.every(account => account.efd_only) };
  for (const bankId of [...new Set(eligibleOptions.map(option => option.bank_id))].sort()) {
    const company = isFinanceCompany(bankRegistry[bankId]) && raw.finance_companies?.include === true && !excluded.has(bankId);
    if (!(company || others.has(bankId)) || bankIds.includes(bankId)) continue;
    let id = bankId;
    while (accountIds.has(id)) id += "_ADDED";
    accounts.push(new Account({ id, bank_id: bankId, bank_key: bankKeyById[bankId], label: bankRegistry[bankId].name, balance: 0, ...(company ? {} : ownProducts) }));
    bankIds.push(bankId); companyAccountIds.push(id);
  }

  const inflows = buildCashSchedule(raw.inflows ?? [], "inflow", { start, end, accountIds, today });
  const outflows = buildCashSchedule(raw.outflows ?? [], "outflow", { start, end, accountIds, today });
  const fees = raw.transfer_fees ?? {};
  if (!Array.isArray(fees.custom_fees ?? [])) throw new TypeError("transfer_fees.custom_fees must be an array.");
  if (typeof fees !== "object" || Array.isArray(fees)) throw new TypeError("transfer_fees must be an object.");
  const customFees = {};
  for (const [index, item] of (fees.custom_fees ?? []).entries()) {
    if (!bankRegistry[item.from_bank_id] || !bankRegistry[item.to_bank_id]) throw new RangeError(`Custom transfer fee ${index} references an unknown bank.`);
    const feeKey = JSON.stringify([item.from_bank_id.toUpperCase(), item.to_bank_id.toUpperCase()]);
    if (Object.prototype.hasOwnProperty.call(customFees, feeKey)) throw new RangeError(`Duplicate custom transfer fee for ${item.from_bank_id} to ${item.to_bank_id}.`);
    customFees[feeKey] = finiteNonNegative(item.amount, `custom_fees[${index}].amount`);
  }
  const bankFees = {};
  for (const bankId of bankIds) {
    const row = bankRegistry[bankId];
    bankFees[bankId.toUpperCase()] = [
      finiteNonNegative(row.intra_bank_transfer_fee ?? fees.same_bank_fee ?? 0, `${bankId}.intra_bank_transfer_fee`),
      finiteNonNegative(row.domestic_inter_bank_transfer_fee ?? fees.default_inter_bank_fee ?? 30, `${bankId}.domestic_inter_bank_transfer_fee`)
    ];
  }
  const feeConfig = new TransferFeeConfig({
    default_inter_bank_fee: finiteNonNegative(fees.default_inter_bank_fee ?? 30, "default_inter_bank_fee"),
    same_bank_fee: finiteNonNegative(fees.same_bank_fee ?? 0, "same_bank_fee"),
    custom_fees: customFees, bank_fees: bankFees
  });
  const compound = raw.compound ?? false;
  if (typeof compound !== "boolean") throw new TypeError("compound must be boolean.");
  const actualLeapYear = raw.actual_leap_year ?? true;
  if (typeof actualLeapYear !== "boolean") throw new TypeError("actual_leap_year must be boolean.");
  const aitEnabled = raw.ait_enabled ?? true;
  if (typeof aitEnabled !== "boolean") throw new TypeError("ait_enabled must be boolean.");
  const strategy = String(raw.strategy ?? (simulationMode === "scoped" ? "absolute" : "gaml")).trim().toLowerCase();
  if (!["absolute", "greedy", "gaml", "gss"].includes(strategy)) throw new RangeError(`Unsupported strategy ${strategy}.`);
  const gamlRaw = raw.gaml_settings ?? raw.gaml ?? raw.strategy_settings?.gaml ?? {};
  if (!gamlRaw || typeof gamlRaw !== "object" || Array.isArray(gamlRaw)) throw new TypeError("gaml_settings must be an object.");
  const positiveInteger = (value, field, fallback, allowNull = false) => {
    if (value === undefined) return fallback;
    if (value === null && allowNull) return null;
    const number = Number(value);
    if (!Number.isInteger(number) || number < 1) throw new RangeError(field + " must be a positive integer" + (allowNull ? " or null." : "."));
    return number;
  };
  const nonNegativeInteger = (value, field, fallback) => {
    if (value === undefined) return fallback;
    const number = Number(value);
    if (!Number.isInteger(number) || number < 0) throw new RangeError(field + " must be a non-negative integer.");
    return number;
  };
  const gamlSettings = {
    beam_width: positiveInteger(gamlRaw.beam_width, "gaml_settings.beam_width", 256),
    max_local_branches: positiveInteger(gamlRaw.max_local_branches, "gaml_settings.max_local_branches", 128, true),
    max_decisions: positiveInteger(gamlRaw.max_decisions ?? gamlRaw.state_cap, "gaml_settings.max_decisions", null, true),
    time_limit_ms: nonNegativeInteger(gamlRaw.time_limit_ms, "gaml_settings.time_limit_ms",
      simulationMode === "scoped" ? 0 : PLANNED_TIME_LIMIT_MS)
  };
  const greedyRaw = raw.greedy_settings ?? raw.greedy ?? raw.strategy_settings?.greedy ?? {};
  const greedySettings = {
    tenor_tiebreaker: greedyRaw.tenor_tiebreaker ?? "shortest",
    plan_tenor_tiebreaker: greedyRaw.plan_tenor_tiebreaker ?? "shortest"
  };
  const gssRaw = raw.gss_settings ?? raw.gss ?? raw.strategy_settings?.gss ?? {};
  const gssSettings = {
    small_period_days: positiveInteger(gssRaw.small_period_days, "gss_settings.small_period_days", 30)
  };
  return {
    finance_company_account_ids: companyAccountIds,
    start, end, simulation: { mode: simulationMode, goal, ...(continuous ? { continuous } : {}) }, accounts, accountIds, bankIds, options: eligibleOptions, fd_eligibility: { include_senior: fdEligibility.include_senior === true, include_minor: fdEligibility.include_minor === true }, consolidation_account_id: consolidationAccountId,
    inflow_schedule: inflows.schedule, inflow_summaries: inflows.summaries,
    outflow_schedule: outflows.schedule, outflow_summaries: outflows.summaries,
    fee_config: feeConfig, strategy, gaml_settings: gamlSettings, greedy_settings: greedySettings, gss_settings: gssSettings, compound,
    actual_leap_year: actualLeapYear, ait_enabled: aitEnabled, ait_rate: AIT_RATE,
    report_output_file: String(raw.report_output_file ?? "fd_cal_report.html").trim()
  };
}
