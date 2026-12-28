import test from "node:test";
import assert from "node:assert/strict";
import { importCashPlan, importDate, intervalChoices } from "../../src/web/scenario-import.js";
import { buildCashSchedule } from "../../src/core/configuration.js";

const period = { startDate: "2027-01-01", endDate: "2028-01-01", today: "2026-12-28" };

test("imported plans keep the schedule the engine would use", () => {
  const plans = [
    { interval: "14d" }, { interval: "1M" }, { interval: "18m", start_date: "2027-01-15" },
    { interval: "1m", start_date: "investment_start+3m", end_date: "end" },
    { type: "scheduled", dates: ["start", "investment_start+2m", "2027-12-31"] }
  ];
  for (const plan of plans) {
    const raw = { account_id: "a", amount: 1000, ...plan };
    const form = importCashPlan(raw, period);
    const dates = entry => buildCashSchedule([entry], "inflow", {
      start: period.startDate, end: period.endDate, accountIds: new Set(["a"]), today: period.today
    }).summaries[0].dates;
    assert.deepEqual(dates({ ...form, dates: form.dates.split(",") }), dates(raw), JSON.stringify(plan));
    if (form.type === "recurring") {
      assert.ok(intervalChoices(form.interval).some(([value]) => value === form.interval));
    }
  }
});

test("blank and half-typed draft dates fall back instead of failing", () => {
  assert.equal(importDate("", "2027-01-01"), "2027-01-01");
  assert.equal(importDate("2027-13-45", "2027-01-01"), "2027-01-01");
  const plan = importCashPlan({ type: "recurring", interval: "1m", start_date: "", end_date: "" }, period);
  assert.deepEqual([plan.start_date, plan.end_date], ["2027-01-01", "2028-01-01"]);
  assert.doesNotThrow(() => importCashPlan({ interval: "1m" }, { startDate: "", endDate: "", today: period.today }));
});

test("uncommon imported intervals get a readable choice", () => {
  assert.equal(intervalChoices("1m").length, 5);
  assert.equal(intervalChoices(undefined).length, 5);
  assert.deepEqual(intervalChoices("14d").at(-1), ["14d", "Every 14 days"]);
  assert.deepEqual(intervalChoices("1d").at(-1), ["1d", "Every day"]);
});
