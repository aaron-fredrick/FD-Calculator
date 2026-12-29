import { AbsolutePlusStrategy } from "./absolute-plus.js";
import { planContinuous, effectiveAnnualYield, RepeatingPatternStrategy } from "./continuous-planner.js";
import { parseISODate } from "../core/dates.js";
import { FDOptionManager } from "../fd-options/index.js";
import { planGoal } from "./goal-planner.js";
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

function goalStrategies(input, config, settings) {
  const greedy = () => new GreedyStrategy({ ...settings, ...config.greedy_settings });
  const gss = () => new GSSStrategy({ ...settings, ...config.gss_settings });
  if (config.strategy === "greedy") return { strategies: [greedy()] };
  if (config.strategy === "gss") return { strategies: [gss()] };
  if (config.strategy !== "gaml") {
    throw new RangeError("Goal mode supports the greedy, gss and gaml (Absolute R+) strategies.");
  }
  return {
    strategies: [...patternStrategies(input, settings), gss(), greedy()],
    refine: time_limit_ms => new AbsolutePlusStrategy({ ...settings, ...config.gaml_settings, time_limit_ms })
  };
}

/** Run a validated goal or continuous configuration. */
export function runPlannedSimulation(input, config) {
  const settings = {
    compound: config.compound, actual_leap_year: config.actual_leap_year,
    ait_enabled: config.ait_enabled, ait_rate: config.ait_rate
  };
  const time_limit_ms = config.gaml_settings?.time_limit_ms ?? 0;
  if (config.simulation.mode === "goal") {
    return planGoal({
      input, target: config.simulation.goal.target, time_limit_ms, ...goalStrategies(input, config, settings)
    });
  }
  return planContinuous({ input, settings, pattern: config.simulation.continuous.pattern, time_limit_ms });
}
