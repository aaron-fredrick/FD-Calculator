import { createStrategyDecision, createStrategyWait, StrategyDecisionType, StrategySignalType } from "../core/strategy-contracts.js";

const RUNTIME_SETTINGS = [
  "compound", "actual_leap_year", "ait_enabled", "ait_rate", "outflow_account_tiebreak",
  "outflow_due_date_sort", "round_balances", "opening_trigger_always"
];

const movesMoney = signal => signal.signal_type === StrategySignalType.DECISION &&
  signal.action !== StrategyDecisionType.CARRY;

function withRuntimeSettings(strategy, createSession) {
  return {
    name: strategy.name,
    ...Object.fromEntries(RUNTIME_SETTINGS.map(key => [key, strategy[key]])),
    createSession
  };
}

/** Run a strategy unchanged while noting every decision that moves money. */
export function recordDecisions(strategy) {
  const decisions = [];
  const recorder = withRuntimeSettings(strategy, context => {
    const session = strategy.createSession(context);
    return {
      resultMetadata: session.resultMetadata,
      nextSignal: view => {
        const signal = session.nextSignal(view);
        if (movesMoney(signal)) decisions.push({ date: signal.date, action: signal.action, plan: signal.plan });
        return signal;
      }
    };
  });
  return { strategy: recorder, decisions };
}

/** Repeat recorded decisions, for example with an earlier end date. */
export function replayDecisions(strategy, decisions) {
  return withRuntimeSettings(strategy, () => {
    const queue = [...decisions];
    return {
      nextSignal: view => {
        if (queue[0]?.date === view.date) {
          const { action, plan } = queue.shift();
          return createStrategyDecision({ revision: view.revision, date: view.date, action, plan });
        }
        if (queue.length) return createStrategyWait({ revision: view.revision, until: queue[0].date });
        return createStrategyDecision({
          revision: view.revision, date: view.date,
          action: StrategyDecisionType.CARRY, plan: { carries: [] }
        });
      }
    };
  });
}
