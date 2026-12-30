import { plainDate, planSummary } from "../reporting/plan-summary.js";
import { escapeHtml as esc } from "./escape-html.js";

const MAX_DEPOSITS = 12, FIRST_STEPS = 6, SERIES = 6, DAY_MS = 86_400_000;
const money = value => value.toLocaleString("en-LK", { minimumFractionDigits: 2, maximumFractionDigits: 2 });
const day = value => Date.parse(value) / DAY_MS;

/** First-of-month labels, thinned so they never collide on a phone. */
export function axisLabels(start, end) {
  const from = new Date(start), span = day(end) - day(start), months = [];
  for (let index = 1; ; index++) {
    const date = new Date(Date.UTC(from.getUTCFullYear(), from.getUTCMonth() + index, 1));
    const position = (date.getTime() / DAY_MS - day(start)) / span * 100;
    if (position > 86) break;
    months.push({ date, position });
  }
  const long = span > 330, step = Math.max(1, Math.ceil(months.length / (long ? 3 : 6)));
  const format = new Intl.DateTimeFormat("en-GB", { month: "short", ...(long ? { year: "numeric" } : {}), timeZone: "UTC" });
  return months.filter((_, index) => index % step === 0).map(item => ({ text: format.format(item.date), position: item.position }));
}

function ladder(deposits) {
  if (!deposits.length) return "";
  const shown = deposits.slice(0, MAX_DEPOSITS);
  const start = shown[0].start, end = shown.reduce((latest, item) => item.end > latest ? item.end : latest, start);
  const span = day(end) - day(start), percent = value => (value / span * 100).toFixed(1) + "%";
  const accounts = [...new Map(shown.map(item => [item.account_id, item.account]))];
  const series = id => "series-" + (accounts.findIndex(([key]) => key === id) % SERIES + 1);
  return "<h3>Your deposits</h3><ul class=\"ladder\">" + shown.map(item =>
    "<li><span class=\"ladder-name\">" + money(item.principal) + "<small>" + esc(item.account) + "</small></span>" +
    "<span class=\"ladder-track\" aria-hidden=\"true\"><span class=\"ladder-bar " + series(item.account_id) + "\" style=\"left:" +
    percent(day(item.start) - day(start)) + ";width:" + percent(day(item.end) - day(item.start)) + "\"></span></span>" +
    "<span class=\"ladder-rate\">" + item.rate + "%</span>" +
    "<span class=\"sr-only\">" + esc(item.account) + ", from " + plainDate(item.start) + " to " + plainDate(item.end) + "</span></li>").join("") + "</ul>" +
    "<div class=\"ladder-axis\" aria-hidden=\"true\">" + axisLabels(start, end).map(label =>
      "<span style=\"left:" + label.position.toFixed(1) + "%\">" + label.text + "</span>").join("") + "</div>" +
    "<div class=\"ladder-legend\">" + accounts.map(([id, name]) =>
      "<span><i class=\"" + series(id) + "\" aria-hidden=\"true\"></i>" + esc(name) + "</span>").join("") + "</div>" +
    (deposits.length > shown.length ? "<p class=\"plan-note\">First " + shown.length + " of " + deposits.length + " deposits. The report shows them all.</p>" : "");
}

function stepList(steps) {
  if (!steps.length) return "";
  const list = items => "<ol class=\"plan-steps\">" + items.map(step => "<li><time>" + plainDate(step.date) + "</time><div>" +
    step.actions.map(action => "<div><b>" + esc(action.text) + "</b>" +
      (action.detail ? "<small>" + esc(action.detail) + "</small>" : "") + "</div>").join("") + "</div></li>").join("") + "</ol>";
  // Never hide just one or two dates behind a button.
  const first = steps.length <= FIRST_STEPS + 2 ? steps.length : FIRST_STEPS, later = steps.slice(first);
  return "<h3>What to do and when</h3>" + list(steps.slice(0, first)) +
    (later.length ? "<details class=\"plan-more\"><summary>Show " + later.length + " more dates</summary>" + list(later) + "</details>" : "");
}

/** The plan result as HTML: the answer first, then the deposits, then the steps. */
export function planView(result, config) {
  const { headline, scope, notices, deposits, steps } = planSummary(result, config);
  return "<p class=\"plan-lead\">" + esc(headline.lead) + "</p><p class=\"plan-value\">" + esc(headline.value) + "</p>" +
    "<p class=\"plan-detail\">" + esc(headline.detail) + "</p>" +
    "<div class=\"plan-scope\"><p>" + esc(scope) + "</p><p id=\"bank-comparison\" role=\"status\"></p></div>" +
    (notices.length ? "<div class=\"hint\">" + notices.map(text => "<p>" + esc(text) + "</p>").join("") + "</div>" : "") + ladder(deposits) + stepList(steps);
}
