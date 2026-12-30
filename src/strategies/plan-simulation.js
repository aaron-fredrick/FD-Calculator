import { AbsolutePlusStrategy } from "./absolute-plus.js";
import { BestValueStrategy } from "./best-value.js";
import { effectiveAnnualYield } from "./cash-value.js";
import { planContinuous, RepeatingPatternStrategy } from "./continuous-planner.js";
import { parseISODate } from "../core/dates.js";
import { shortlistCompanies } from "../core/finance-companies.js";
import { FDOptionManager } from "../fd-options/index.js";
import { planGoal } from "./goal-planner.js";
import { planRange } from "./range-planner.js";
import { GreedyStrategy } from "./greedy.js";
import { GSSStrategy } from "./gss.js";

/** Repeating patterns worth trying for a goal: stay put, use the goal account, or use the best bank. */
function patternStrategies(input, settings) {
  const start = parseISODate(input.start);
  const catalogue = new FDOptionManager(input.options);
  const terms = { ...settings, ait_rate: settings.ait_enabled ? settings.ait_rate : 0 };
  const best = input.accounts.map(account => ({
    id: account.id,
    yield: Math.max(0, ...catalogue.getAccountOptions(account)
      .map(option => effectiveAnnualYield(option, start, terms)))
  })).reduce((top, item) => item.yield > top.yield ? item : top);
  const homes = input.accounts.length > 1 ? [null, input.consolidation_account_id, best.id] : [null];
  return [...new Set(homes)].map(home =>
    new RepeatingPatternStrategy({ pattern: "payout_reinvest", home, ...settings }));
}

/** Best value in each form that suits the scenario, most promising first. */
function bestValueStrategies(input, settings) {
  const paysOut = Object.keys(input.outflow_schedule ?? {}).length > 0;
  return [...(paysOut ? [true] : []), false].flatMap(match_payments =>
    ["future", "current"].map(reach => new BestValueStrategy({ ...settings, reach, match_payments })));
}

function goalStrategies(input, config, settings) {
  const greedy = () => new GreedyStrategy({ ...settings, ...config.greedy_settings });
  const gss = () => new GSSStrategy({ ...settings, ...config.gss_settings });
  if (config.strategy === "greedy") return { strategies: [greedy()] };
  if (config.strategy === "gss") return { strategies: [gss()] };
  if (config.strategy !== "gaml") {
    throw new RangeError("Goal mode supports the greedy, gss and gaml (Absolute R+) strategies.");
  }
  return {
    exact: true,
    // Ordered by how often they reach the earliest date; the rest run only when the first miss.
    strategies: [
      ...bestValueStrategies(input, settings),
      ...patternStrategies(input, settings), gss(), greedy()
    ],
    refine: time_limit_ms => new AbsolutePlusStrategy({ ...settings, ...config.gaml_settings, time_limit_ms })
  };
}

const planningSettings = config => ({
  compound: config.compound, actual_leap_year: config.actual_leap_year,
  ait_enabled: config.ait_enabled, ait_rate: config.ait_rate
});

/** Run a validated fixed-date configuration with Absolute R+: the best plan from every method. */
export function runRangeSimulation(input, config) {
  const settings = planningSettings(config);
  const result = planRange({
    input, shortlist: shortlistCompanies(input, config.finance_company_account_ids), settings, time_limit_ms: config.gaml_settings?.time_limit_ms ?? 0,
    strategies: [
      ...bestValueStrategies(input, settings),
      new GSSStrategy({ ...settings, ...config.gss_settings }), new GreedyStrategy({ ...settings, ...config.greedy_settings })
    ],
    search: time_limit_ms => new AbsolutePlusStrategy({ ...settings, ...config.gaml_settings, time_limit_ms })
  });
  result.strategy_name = "Absolute R+";
  result.optimality_proven = result.range_outcome.best_proven;
  return result;
}

/** Run a validated goal or continuous configuration. */
export function runPlannedSimulation(input, config) {
  const settings = planningSettings(config);
  const time_limit_ms = config.gaml_settings?.time_limit_ms ?? 0;
  const shortlist = shortlistCompanies(input, config.finance_company_account_ids);
  if (config.simulation.mode === "goal") {
    return planGoal({
      input, shortlist, target: config.simulation.goal.target, time_limit_ms, ...goalStrategies(shortlist, config, settings)
    });
  }
  return planContinuous({
    input: shortlist, optional_homes: config.finance_company_account_ids, settings,
    pattern: config.simulation.continuous.pattern, time_limit_ms
  });
}
