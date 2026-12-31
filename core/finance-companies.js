/**
 * Licensed finance companies as an optional addition to a plan.
 *
 * When they are included, the planner may open deposits at any chosen company, even
 * one the depositor has no account with. Each company joins the plan as an account
 * with no money in it, so every rupee that reaches it pays the normal transfer fee.
 */
export const FINANCE_COMPANY = "finance_company";
/** Most the Sri Lanka Deposit Insurance Scheme pays one person per institution. */
export const DEPOSIT_INSURANCE_LIMIT = 1_100_000;

export const isFinanceCompany = bank => bank?.bank_type === FINANCE_COMPANY;

/** Companies the scenario adds by itself: chosen, with published rates, and not already an account. */
export function includedFinanceCompanies(raw, bankRegistry, datasetIndex) {
  if (raw?.finance_companies?.include !== true) return [];
  const skipped = new Set([
    ...(raw.finance_companies.excluded ?? []),
    ...Object.values(raw.accounts ?? {}).map(account => String(account?.bank_id ?? "").trim())
  ]);
  return Object.keys(bankRegistry).filter(id => isFinanceCompany(bankRegistry[id]) && !skipped.has(id) &&
    datasetIndex?.[id] && datasetIndex[id].research_status !== "no_public_rate_verified").sort();
}

/** Banks with published rates that the scenario does not use. Finance companies stay the user's own choice. */
export function otherBanks(raw, bankRegistry, datasetIndex) {
  const own = new Set(Object.values(raw.accounts ?? {}).map(account => String(account?.bank_id ?? "").trim()));
  return Object.keys(bankRegistry).filter(id => !isFinanceCompany(bankRegistry[id]) && !own.has(id) &&
    datasetIndex?.[id] && datasetIndex[id].research_status !== "no_public_rate_verified").sort();
}

/** Every bank whose products a scenario needs. */
export function scenarioBankIds(raw, bankRegistry, datasetIndex) {
  const own = Object.values(raw?.accounts ?? {}).map(account => String(account?.bank_id ?? "").trim());
  return [...new Set([...own, ...includedFinanceCompanies(raw, bankRegistry, datasetIndex)])];
}

/**
 * The added institutions and products worth trying in the fast strategies.
 *
 * A product is left out when the added account cannot open it, or when another added
 * institution with the same transfer fees offers the same term and payout at the same or
 * a better rate with the same or a lower minimum. This can only miss the fee saved by
 * staying at one institution. Limits
 * and the exact search still use every product.
 */
export function shortlistCompanies(input, addedAccountIds = []) {
  const added = new Set(addedAccountIds);
  if (added.size < 2) return input;
  const own = input.accounts.filter(account => !added.has(account.id)).map(account => account.bank_identity);
  const companies = new Map(input.accounts.filter(account => added.has(account.id)).map(account => [account.bank_identity, {
    account,
    fees: own.map(bank => [input.fee_config.getFee(bank, account.bank_identity), input.fee_config.getFee(account.bank_identity, bank)]).join("|")
  }]));
  const groups = new Map();
  for (const option of input.options.filter(item => companies.get(item.bank_identity)?.account.canUseOption(item))) {
    const key = [companies.get(option.bank_identity).fees, option.period_str, option.payout_type, option.payout_period_str].join("|");
    groups.set(key, [...(groups.get(key) ?? []), option]);
  }
  const kept = new Set();
  for (const group of groups.values()) {
    let minimum = Infinity;
    for (const option of group.sort((a, b) => b.annual_rate - a.annual_rate || a.min_amount - b.min_amount)) {
      if (option.min_amount < minimum) { kept.add(option); minimum = option.min_amount; }
    }
  }
  const useful = new Set([...kept].map(option => option.bank_identity));
  return {
    ...input,
    options: input.options.filter(option => !companies.has(option.bank_identity) || kept.has(option)),
    accounts: input.accounts.filter(account => !added.has(account.id) || useful.has(account.bank_identity))
  };
}

/** Drop the companies a finished plan never used, so results list only accounts that matter. */
export function withoutUnusedCompanies(config, result) {
  const added = new Set(config.finance_company_account_ids ?? []);
  if (!added.size) return config;
  for (const booking of result.bookings ?? []) added.delete(booking.account_id);
  for (const event of Object.values(result.timeline ?? {}).flat()) added.delete(event.account_id);
  if (result.accounts) {
    result.accounts = Object.fromEntries(Object.entries(result.accounts).filter(([id]) => !added.has(id)));
  }
  return { ...config, accounts: config.accounts.filter(account => !added.has(account.id)) };
}
