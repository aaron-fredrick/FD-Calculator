import test from "node:test";
import assert from "node:assert/strict";
import { fileURLToPath } from "node:url";
import { readFileSync } from "node:fs";
import { catalogueMinimum } from "../../src/core/catalogue-minimum.js";
import { validateConfiguration } from "../../src/core/configuration.js";
import { otherBanks, scenarioBankIds } from "../../src/core/finance-companies.js";
import { configurationForReport } from "../../src/core/simulation-modes.js";
import { parseCSV } from "../../src/io/csv.js";
import { loadBankCatalogue, loadFDOptions } from "../../src/io/data-loader.js";
import { finalValue, planSummary } from "../../src/reporting/plan-summary.js";
import { comparisonText, widerScenario } from "../../src/web/bank-comparison.js";
import { planView } from "../../src/web/plan-view.js";
import { runSimulationTask } from "../../src/web/simulation-task.js";

const INDEX = fileURLToPath(new URL("../../data/fd_options/fd_options.csv", import.meta.url));
const bankRegistry = await loadBankCatalogue();
const datasetIndex = Object.fromEntries(parseCSV(readFileSync(INDEX, "utf8")).map(row => [row.bank_id, row]));
const bankKeyById = Object.fromEntries(Object.values(datasetIndex).map(row => [row.bank_id, row.bank_key]));
const loadOptions = ids => loadFDOptions(INDEX, ids), today = "2026-12-30";

const scenario = (extra = {}, account = {}) => ({
  strategy: "gaml", investment: { start_date: "2026-12-30", end_date: "2027-12-30" },
  accounts: { main: { bank_id: "LK_BANK_OF_CEYLON", label: "Main", balance: 1_000_000, ...account } },
  consolidation_account_id: "main", ...extra
});
async function own(raw) {
  const options = await loadOptions(scenarioBankIds(raw, bankRegistry, datasetIndex));
  const config = validateConfiguration(raw, { bankRegistry, bankKeyById, options, today });
  config.bank_registry = bankRegistry;
  return { options, config, result: runSimulationTask(config) };
}
async function compared(raw) {
  const mine = await own(raw);
  const wider = await widerScenario(raw, { bankRegistry, bankKeyById, datasetIndex, options: mine.options, loadOptions, today });
  wider.config.bank_registry = bankRegistry;
  const result = runSimulationTask(wider.config);
  return { mine, wider, result, text: comparisonText(mine.result, result, wider, raw).finding };
}

test("a one-bank plan says what it compared and how much more other banks could pay", async () => {
  const { mine, wider, result, text } = await compared(scenario());
  const reported = configurationForReport(mine.config, mine.result);
  assert.equal(planSummary(mine.result, reported).scope, "This plan compares FDs at Bank of Ceylon only.");
  const more = Number(text.match(/LKR ([\d,.]+) more on 30 December 2027/)[1].replaceAll(",", ""));
  assert.ok(more > 0 && Math.abs(more - (finalValue(result) - finalValue(mine.result))) < 0.006);
  assert.match(text, /after transfer fees and tax/);
  // The wider plan keeps the user's own account as the one that holds the money.
  assert.equal(wider.config.consolidation_account_id, "main");
  assert.ok(wider.config.accounts.slice(1).every(account => account.balance === 0));
  assert.ok(wider.config.gaml_settings.time_limit_ms <= 10_000);
});

test("goals and ongoing plans are compared by date and by yearly return", async () => {
  const goal = await compared(scenario({ investment: { start_date: "2026-12-30" }, simulation: { mode: "goal", goal: { metric: "account_balance", target: 1_200_000 } } }));
  assert.match(goal.text, /could reach your goal \d+ days? sooner, on \d+ \w+ 20\d\d/);
  const ongoing = await compared(scenario({ investment: { start_date: "2026-12-30" }, simulation: { mode: "continuous", continuous: { pattern: "auto", projection: "5y" } } }));
  assert.match(ongoing.text, /could grow your money by [\d.]+% a year instead of [\d.]+%/);
});

test("the text is honest when nothing better was found", async () => {
  const { mine, wider } = await compared(scenario());
  assert.match(comparisonText(mine.result, mine.result, wider, scenario()).finding, /^No better plan was found with the \d+ other banks that have rates/);
});

test("a faster strategy still gets the best comparison, and is told how to see it", async () => {
  const raw = scenario({ strategy: "gss" });
  const { mine, wider, result } = await compared(raw);
  assert.equal(wider.config.strategy, "gaml");
  assert.match(comparisonText(mine.result, result, wider, raw).next, /under Bank accounts and choose Absolute R\+/);
});

test("only other banks with rates join, with the kind of FD the user chose", async () => {
  const ids = otherBanks(scenario(), bankRegistry, datasetIndex);
  assert.ok(!ids.includes("LK_BANK_OF_CEYLON") && ids.length > 15);
  assert.ok(ids.every(id => bankRegistry[id].bank_type !== "finance_company" && datasetIndex[id].research_status !== "no_public_rate_verified"));
  const raw = scenario({}, { supports_efd: false });
  const { options } = await own(raw);
  const { config } = await widerScenario(raw, { bankRegistry, bankKeyById, datasetIndex, options, loadOptions, today });
  assert.ok(config.accounts.length > 15 && config.accounts.every(account => !account.supports_efd));

  const everything = scenario();
  for (const id of ids) everything.accounts[id] = { bank_id: id, balance: 0 };
  assert.equal(await widerScenario(everything, { bankRegistry, bankKeyById, datasetIndex, options, loadOptions, today }), null);
});

test("an unpublished minimum is marked from the catalogue through to the plan", async () => {
  assert.deepEqual(catalogueMinimum(" "), { min_amount: 25000, min_amount_assumed: true });
  assert.deepEqual(catalogueMinimum("5000"), { min_amount: 5000, min_amount_assumed: false });
  const { config, result } = await own(scenario({}, { bank_id: "LK_PAN_ASIA_BANKING_CORPORATION" }));
  assert.ok(result.bookings.some(booking => booking.option.min_amount_assumed));
  const reported = configurationForReport(config, result);
  assert.match(planSummary(result, reported).notices[0], /minimum deposit is not published.*Pan Asia.*assumes LKR 25,000/);
  assert.match(planView(result, reported), /id="bank-comparison"/);
  const published = await own(scenario());
  assert.deepEqual(planSummary(published.result, configurationForReport(published.config, published.result)).notices, []);
});

test("the docs use the light accent from the shared tokens", () => {
  const read = path => readFileSync(new URL("../../" + path, import.meta.url), "utf8");
  const light = read("src/brand/tokens.css").split('[data-theme="light"]')[1];
  const docs = read("docs/.vitepress/theme/custom.css").split(".dark")[0];
  assert.equal(docs.match(/--vp-c-brand-1: (#\w+)/)[1], light.match(/--fd-color-accent: (#\w+)/)[1]);
});
