/** Wording shared by the console and HTML reports for planned results. */
export const percentage = value => value === null || value === undefined ? "N/A" : (value * 100).toFixed(2) + "%";

export function goalConfidence(goal) {
  if (goal.earliest_proven) return "No plan can reach the goal earlier with these accounts, rates and cash flows.";
  const limit = "No plan can reach it before " + goal.earliest_possible_date + ".";
  return goal.every_earlier_day_checked
    ? "Every earlier date was checked with the selected strategies and none reached the goal. " + limit
    : "The time limit ended the search before every earlier date was checked, so an earlier date may exist. " + limit;
}

export function rangeConfidence(outcome) {
  if (outcome.best_proven) return "No plan can end with more money using these accounts, rates and cash flows.";
  const gap = outcome.gap.toLocaleString("en-US", { maximumFractionDigits: 0 });
  const share = outcome.gap / outcome.limit;
  return "No plan can end with more than LKR " + gap + " (" + (share < 0.0001 ? "less than 0.01%" : percentage(share)) + ") above this one.";
}

export function continuousNote(outcome) {
  return "This plan has no end date. Values include interest earned so far on open deposits and assume today's rates never change. " +
    (outcome.fastest_growth ? "Repeating any single deposit grows money by at most " + percentage(outcome.fastest_growth) + " a year. " : "") +
    "Deposits open on " + outcome.projection_date + " run to maturity in this report." +
    (outcome.every_pattern_checked ? "" : " The time limit ended the comparison early, so a better pattern may exist.");
}
