import { parseCSV } from "../io/csv.js";
import { getDatasetFreshness } from "../core/catalogue-freshness.js";
import { optionFromRow } from "../core/catalogue-row.js";
import { isFinanceCompany } from "../core/finance-companies.js";
import { AIT_RATE, CUMULATIVE } from "../core/models.js";
import { escapeHtml as esc } from "./escape-html.js";
import { ageText, earnings, rankRates, readFilters, termsOf, termText, writeFilters } from "./rates-table.js";

const DATA_ROOT = new URL(import.meta.url).pathname.includes("/src/web/") ? "../../data/" : "../data/";
const PAGE = 60, EXAMPLE_AMOUNT = 1_000_000;
const $ = id => document.getElementById(id), form = $("rates-form");
const now = new Date(), today = new Date(Date.UTC(now.getFullYear(), now.getMonth(), now.getDate()));
const shortDate = new Intl.DateTimeFormat("en-GB", { day: "numeric", month: "short", year: "numeric", timeZone: "UTC" });
const whole = value => value.toLocaleString("en-LK", { maximumFractionDigits: 0 });
let banks, index, options, sort = "yield", shown = PAGE;

async function csv(path) {
  const response = await fetch(DATA_ROOT + path);
  if (!response.ok) throw new Error("Unable to load " + path + " (" + response.status + ")");
  return parseCSV(await response.text(), path);
}

async function productsOf(entry) {
  const products = [];
  for (const row of await csv("fd_options/" + entry.options_file)) {
    try { products.push(optionFromRow(row, entry)); }
    catch (error) { console.warn("[FD Cal] Skipped a product of " + entry.bank_id + ": " + error.message); }
  }
  return products;
}

function filters() {
  const amount = Number(form.amount.value);
  return {
    term: form.term.value, payout: form.payout.value, place: form.place.value, person: form.person.value,
    tax: form.tax.checked, efd: form.efd.checked, every: form.every.checked, amount: amount > 0 ? amount : null
  };
}

function fillForm(values) {
  for (const name of ["term", "payout", "place", "person"]) form[name].value = values[name];
  for (const name of ["tax", "efd", "every"]) form[name].checked = values[name];
}

function payoutText(option) {
  if (option.payout_type === CUMULATIVE) return "Paid at the end";
  return { "1m": "Paid every month", "3m": "Paid every 3 months", "6m": "Paid every 6 months" }[option.payout_period_str] ?? "Paid every year";
}

function rowHtml({ option, bank, yield: value }, { amount, tax }) {
  const { total, monthly } = earnings(option, amount ?? EXAMPLE_AMOUNT, today, tax ? AIT_RATE : 0);
  const earn = monthly === null ? whole(total) : whole(monthly) + " a month";
  const minimum = option.min_amount_assumed ? "Not published" : whole(option.min_amount);
  const entry = index[option.bank_id], freshness = getDatasetFreshness(entry.dataset_reviewed_at, today);
  const checked = freshness.ageDays === null ? "Not recorded" : shortDate.format(new Date(entry.dataset_reviewed_at));
  const kind = [isFinanceCompany(bank) ? "Finance company" : "Bank", ageText(option), option.is_efd ? "Online FD" : ""].filter(Boolean).join(", ");
  const source = /^https:\/\/[^\s"'<>]+$/i.test(option.source_url)
    ? '<a href="' + esc(option.source_url) + '" target="_blank" rel="noopener noreferrer" aria-label="Source for ' + esc(bank.name) + ', opens in a new tab">Source</a>' : "";
  const secondary = option.source_type === "direct" ? "" : "<small>Not from its own rate page</small>";
  return '<tr><th scope="row">' + esc(bank.name) + "<small>" + esc(kind) + '</small><small class="phone">' + esc(termText(option.period_str)) + ", " + esc(payoutText(option).toLowerCase()) +
    "<br>You earn LKR " + earn + "<br>Minimum " + (option.min_amount_assumed ? "not published" : "LKR " + minimum) + "<br>Checked " + checked + " " + source + "</small></th>" +
    '<td class="wide">' + esc(termText(option.period_str)) + "<small>" + esc(payoutText(option)) + "</small></td>" +
    '<td class="number">' + option.annual_rate.toFixed(2) + '%</td><td class="number"><b>' + (value * 100).toFixed(2) + "%</b></td>" +
    '<td class="number wide">' + earn + '</td><td class="number wide">' + minimum + "</td>" +
    '<td class="wide">' + checked + "<small>" + source + "</small>" + secondary + "</td></tr>";
}

function render() {
  const chosen = filters(), rows = rankRates(options, banks, chosen, today, sort);
  const places = new Set(rows.map(row => row.option.bank_id)).size;
  $("rates-count").textContent = !rows.length ? "No FDs match"
    : chosen.every ? rows.length + (rows.length === 1 ? " FD" : " FDs") + " from " + places + (places === 1 ? " place" : " places")
      : "Best FD from " + (places === 1 ? "1 place" : "each of " + places + " places");
  $("rates-note").textContent = !rows.length ? "Try another term, a different way to be paid, or a larger deposit."
    : "Returns are " + (chosen.tax ? "after 10% tax" : "before tax") + ". Earnings are for the whole term on LKR " + whole(chosen.amount ?? EXAMPLE_AMOUNT) + ", unless they say a month.";
  $("rates-results").hidden = !rows.length;
  $("rates-body").innerHTML = rows.slice(0, shown).map(row => rowHtml(row, chosen)).join("");
  $("rates-more").hidden = rows.length <= shown;
  $("rates-more").textContent = "Show " + Math.min(PAGE, rows.length - shown) + " more";
  for (const button of document.querySelectorAll("[data-sort]")) {
    const heading = button.closest("th"), active = button.dataset.sort === sort;
    if (active) heading.setAttribute("aria-sort", ["name", "minimum"].includes(sort) ? "ascending" : "descending");
    else heading.removeAttribute("aria-sort");
  }
  history.replaceState(null, "", location.pathname + writeFilters(chosen));
}

function listMissing() {
  const missing = Object.values(banks).filter(bank => !options.some(option => option.bank_id === bank.id)).map(bank => bank.name).sort();
  if (!missing.length) return;
  const box = $("rates-missing");
  box.querySelector("summary").textContent = missing.length + " licensed banks and companies are not listed";
  box.querySelector("p").textContent = "FD Cal has no fixed rate it could check for: " + new Intl.ListFormat("en-GB").format(missing) + ".";
  box.hidden = false;
}

async function start() {
  try {
    const [bankRows, indexRows] = await Promise.all([csv("banks/banks.csv"), csv("fd_options/fd_options.csv")]);
    banks = Object.fromEntries(bankRows.map(row => [row.id, row]));
    index = Object.fromEntries(indexRows.map(row => [row.bank_id, row]));
    options = (await Promise.all(indexRows.filter(row => row.research_status !== "no_public_rate_verified").map(productsOf))).flat();
  } catch (error) {
    console.error("[FD Cal] Rates could not be loaded:", error);
    $("rates-count").textContent = "The rates could not be loaded";
    $("rates-note").textContent = "Check your connection and reload the page.";
    return;
  }
  const terms = termsOf(options), listed = new Set(options.map(option => option.bank_id));
  const companies = [...listed].filter(id => isFinanceCompany(banks[id])).length;
  $("rates-intro").textContent = "Published rates from " + (listed.size - companies) + " banks and " + companies + " finance companies in Sri Lanka.";
  $("rate-term").innerHTML = '<option value="any">Any term</option>' + terms.map(term => '<option value="' + term + '">' + termText(term) + "</option>").join("");
  fillForm(readFilters(location.search, terms));
  listMissing();
  form.addEventListener("input", () => { shown = PAGE; render(); });
  form.addEventListener("submit", event => event.preventDefault());
  $("rates-results").addEventListener("click", event => {
    const button = event.target.closest("[data-sort]");
    if (button) { sort = button.dataset.sort; shown = PAGE; render(); }
  });
  $("rates-more").onclick = () => {
    const next = shown;
    shown += PAGE; render();
    const row = $("rates-body").rows[next];
    row.tabIndex = -1; row.focus();
  };
  render();
}
start();
