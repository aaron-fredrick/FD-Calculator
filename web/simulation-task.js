import { Account, FDOption, TransferFeeConfig } from "../core/models.js";
import { restoreCatalogueMetadata } from "../core/catalogue-metadata.js";
import { GreedyStrategy } from "../strategies/greedy.js";
import { GSSStrategy } from "../strategies/gss.js";
import { isPlannedMode } from "../core/simulation-modes.js";
import { runPlannedSimulation, runRangeSimulation } from "../strategies/plan-simulation.js";
import { SimulationEngine } from "../core/simulation.js";

/** Execute the existing shared engine with worker-rehydrated domain objects. */
export function runSimulationTask(payload) {
  const config = {
    ...payload,
    options: payload.options.map(option => new FDOption(option)),
    accounts: payload.accounts.map(account => new Account(account)),
    fee_config: new TransferFeeConfig(payload.fee_config)
  };
  const input = {
    options: config.options,
    start: config.start,
    end: config.end,
    simulation: config.simulation,
    inflow_schedule: config.inflow_schedule,
    accounts: config.accounts,
    inflow_account_id: config.accounts[0].id,
    fee_config: config.fee_config,
    consolidation_account_id: config.consolidation_account_id,
    outflow_schedule: config.outflow_schedule
  };
  const settings = {
    compound: config.compound,
    actual_leap_year: config.actual_leap_year,
    ait_enabled: config.ait_enabled,
    ait_rate: config.ait_rate
  };
  const createStrategy = () => config.strategy === "greedy"
    ? new GreedyStrategy({ ...settings, ...config.greedy_settings })
    : new GSSStrategy({ ...settings, ...config.gss_settings });
  const result = isPlannedMode(config.simulation?.mode) ? runPlannedSimulation(input, config)
    : config.strategy === "gaml" ? runRangeSimulation(input, config)
    : new SimulationEngine().run(createStrategy(), input);
  if (!result.valid) {
    throw new Error("The strategy could not satisfy one or more strict outflows. Review amounts, dates and payment policies.");
  }

  return restoreCatalogueMetadata(result, config.options);
}
