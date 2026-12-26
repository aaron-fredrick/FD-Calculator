import test from "node:test";
import assert from "node:assert/strict";
import { Account, FDOption } from "../../src/core/models.js";
import { SimulationEngine } from "../../src/core/simulation.js";
import { GreedyStrategy, requiredCashReserve } from "../../src/strategies/greedy.js";

const account = (id, balance) => new Account({ id, bank_id: "BANK_A", bank_key: "a", balance });
const option = (label, period_str, annual_rate) => new FDOption({
  label, period_str, annual_rate, min_amount: 1000, bank_id: "BANK_A", bank_key: "a"
});
const bill = (account_id, amount, payment_policy = "strict") => ({
  account_id, amount, name: payment_policy + " bill", payment_policy
});
const runGreedy = input => new SimulationEngine().run(new GreedyStrategy({ actual_leap_year: false }), {
  start: "2027-01-01", end: "2028-01-01",
  inflow_account_id: input.accounts[0].id, consolidation_account_id: input.accounts[0].id,
  ...input
});

test("Greedy invests idle cash while another account's income covers its own strict outflows", () => {
  const inflow_schedule = {}, outflow_schedule = {};
  for (let month = 1; month <= 12; month++) {
    const date = "2027-" + String(month).padStart(2, "0") + "-15";
    inflow_schedule[date] = { bills: 10000 };
    outflow_schedule[date] = [bill("bills", 10000)];
  }
  const result = runGreedy({
    accounts: [account("savings", 1000000), account("bills", 0)],
    options: [option("12m", "12m", 10)], inflow_schedule, outflow_schedule
  });
  assert.equal(result.valid, true);
  assert.equal(result.total_outflows_paid, 120000);
  assert.equal(result.bookings[0]?.principal, 1000000);
  assert.equal(Math.round(result.net_interest), 100000);
});

test("Greedy reserves only the part of a strict outflow that earlier income does not cover", () => {
  const result = runGreedy({
    accounts: [account("main", 100000)], options: [option("12m", "12m", 10)],
    inflow_schedule: { "2027-05-01": { main: 30000 } },
    outflow_schedule: { "2027-06-01": [bill("main", 50000)] }
  });
  assert.equal(result.valid, true);
  assert.equal(result.bookings[0]?.principal, 80000);
});

test("Greedy does not rely on income that arrives after the strict outflow", () => {
  const result = runGreedy({
    accounts: [account("main", 100000)], options: [option("12m", "12m", 10)],
    inflow_schedule: { "2027-06-02": { main: 50000 } },
    outflow_schedule: { "2027-06-01": [bill("main", 50000)] }
  });
  assert.equal(result.valid, true);
  assert.equal(result.bookings[0]?.principal, 50000);
});

test("Greedy counts the maturity of an FD it already booked towards a later strict outflow", () => {
  const result = runGreedy({
    accounts: [account("main", 100000)],
    options: [option("6m", "6m", 10), option("5m", "5m", 9)],
    inflow_schedule: { "2027-03-01": { main: 100000 } },
    outflow_schedule: { "2027-08-01": [bill("main", 100000)] }
  });
  const marchBooking = result.bookings.find(booking => booking.start.toISOString().startsWith("2027-03-01"));
  assert.equal(result.valid, true);
  assert.equal(marchBooking?.principal, 100000);
});

test("a flexible outflow cannot consume cash that a later strict outflow needs", () => {
  const result = runGreedy({
    accounts: [account("main", 50000)], options: [option("12m", "12m", 10)],
    inflow_schedule: { "2027-02-01": { main: 10000 } },
    outflow_schedule: {
      "2027-02-01": [bill("main", 10000, "best_effort")],
      "2027-03-01": [bill("main", 10000)]
    }
  });
  assert.equal(result.valid, true);
  assert.equal(result.total_outflows_paid, 20000);
});

for (const policy of ["defer", "best_effort"]) {
  test("a " + policy + " outflow followed by income does not make Greedy hold cash", () => {
    const result = runGreedy({
      accounts: [account("main", 50000)], options: [option("12m", "12m", 10)],
      inflow_schedule: { "2027-04-01": { main: 20000 } },
      outflow_schedule: { "2027-03-05": [bill("main", 25000, policy)] }
    });
    assert.equal(result.valid, true);
    assert.equal(result.bookings[0]?.principal, 50000);
  });
}

for (const policy of ["defer", "best_effort"]) {
  test("an unpaid " + policy + " outflow does not add to the reserve for a strict one income covers", () => {
    const result = runGreedy({
      accounts: [account("main", 50000)], options: [option("12m", "12m", 10)],
      inflow_schedule: { "2027-04-01": { main: 20000 }, "2027-06-01": { main: 25000 } },
      outflow_schedule: { "2027-03-05": [bill("main", 25000, policy)], "2027-04-01": [bill("main", 20000)] }
    });
    assert.equal(result.valid, true);
    assert.equal(result.total_outflows_paid, 45000);
    assert.equal(result.bookings[0]?.principal, 50000);
  });
}

test("cash reserve allows for a best-effort outflow taking the cash held for a strict one", () => {
  const movements = [
    { date: "2027-02-01", credits: 0, strict: 0, flexible: [{ name: "bill", amount: 25, payment_policy: "best_effort" }] },
    { date: "2027-03-01", credits: 0, strict: 20, flexible: [] }
  ];
  assert.equal(requiredCashReserve(movements), 45);
});

test("cash reserve follows settlement order and stops at the FD maturity date", () => {
  const movements = [
    { date: "2027-02-01", credits: 100, strict: 150, flexible: [{ name: "bill", amount: 20, payment_policy: "defer" }] },
    { date: "2027-03-01", credits: 0, strict: 30, flexible: [] }
  ];
  // Holding only 80 would let the deferred outflow be paid first and leave the second strict one short.
  assert.equal(requiredCashReserve(movements), 100);
  assert.equal(requiredCashReserve(movements, "2027-03-01"), 50);
  assert.equal(requiredCashReserve([]), 0);
});
