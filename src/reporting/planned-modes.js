/** Wording shared by the console and HTML reports for goal and continuous plans. */
export const percentage = value => value === null || value === undefined ? "N/A" : (value * 100).toFixed(2) + "%";

export function goalConfidence(goal) {
  if (goal.earliest_proven) return "No plan can reach the goal earlier with these rates and cash flows.";
  const limit = "No plan can reach it before " + goal.earliest_possible_date + ".";
  return goal.every_earlier_day_checked
    ? "Every earlier date was checked with the selected strategies and none reached the goal. " + limit
    : "The time limit ended the search before every earlier date was checked, so an earlier date may exist. " + limit;
}

export function continuousNote(outcome) {
  return "This plan has no end date. Values include interest earned so far on open deposits and assume today's rates never change. " +
    "Deposits open on " + outcome.projection_date + " run to maturity in this report." +
    (outcome.every_pattern_checked ? "" : " The time limit ended the comparison early, so a better pattern may exist.");
}
