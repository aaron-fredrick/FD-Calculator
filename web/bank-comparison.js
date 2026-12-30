import { validateConfiguration } from "../core/configuration.js?v=clearer-results-1";
import { otherBanks } from "../core/finance-companies.js";
import { finalValue, plainAmount, plainDate, shortList } from "../reporting/plan-summary.js";
import { percentage } from "../reporting/planned-modes.js";

/** The comparison is extra information, so it never searches as long as the plan itself may. */
export const COMPARISON_TIME_LIMIT_MS = 10_000;

/**
 * The same scenario with every other bank added, or null when there are no other banks.
 * It always uses Absolute R+, because the faster strategies can miss a better plan among this many banks.
 */
export async function widerScenario(raw, { bankRegistry, bankKeyById, datasetIndex, options, loadOptions, today }) {
  const otherBankIds = otherBanks(raw, bankRegistry, datasetIndex);
  if (!otherBankIds.length) return null;
  const limit = raw.gaml_settings?.time_limit_ms;
  const config = validateConfiguration({
    ...raw, strategy: "gaml",
    gaml_settings: { ...raw.gaml_settings, time_limit_ms: Math.min(limit || COMPARISON_TIME_LIMIT_MS, COMPARISON_TIME_LIMIT_MS) }
  }, { bankRegistry, bankKeyById, options: [...options, ...await loadOptions(otherBankIds)], today, otherBankIds });
  return { config, otherBankIds };
}

function improvement(own, wider) {
  if (own.goal_outcome) {
    const days = own.goal_outcome.elapsed_days - wider.goal_outcome.elapsed_days;
    return days >= 1 && "could reach your goal " + days + (days === 1 ? " day" : " days") + " sooner, on " +
      plainDate(wider.goal_outcome.achievement_date);
  }
  if (own.continuous_outcome) {
    const before = percentage(own.continuous_outcome.annual_return), after = percentage(wider.continuous_outcome.annual_return);
    return wider.continuous_outcome.annual_return > own.continuous_outcome.annual_return && before !== after &&
      "could grow your money by " + after + " a year instead of " + before;
  }
  const more = finalValue(wider) - finalValue(own);
  return more >= 1 && "could leave you with LKR " + plainAmount(more) + " more on " + plainDate(own.end_date);
}

/** What the other banks would change, and what to do about it. */
export function comparisonText(own, wider, { config, otherBankIds }, raw) {
  const count = otherBankIds.length, others = count === 1 ? "the other bank" : "the " + count + " other banks";
  const gain = improvement(own, wider);
  if (!gain) {
    return { finding: "No better plan was found with " + others + " that " + (count === 1 ? "has" : "have") + " rates in FD Cal.", next: "" };
  }
  const added = new Set(otherBankIds);
  const used = wider.bookings.filter(booking => added.has(booking.bank_id));
  const names = [...new Set(used.map(booking => booking.bank_id))].map(id => config.bank_registry[id].name);
  if (!names.length) return { finding: "", next: "" };
  const several = names.length > 1;
  const strategy = config.simulation.mode !== "continuous" && raw.strategy !== "gaml" ? " and choose Absolute R+" : "";
  return {
    finding: "Using " + shortList(names) + " as well " + gain + ", after transfer fees" + (raw.ait_enabled === false ? "" : " and tax") + ".",
    next: "To see that plan, add " + (several ? "them" : "it") + " under Bank accounts" + strategy + ". You would need to open " +
      (several ? "an account at each." : "an account there.") +
      (used.some(booking => booking.option.min_amount_assumed)
        ? " Some of the minimum deposits are not published, so ask the bank first." : "")
  };
}
