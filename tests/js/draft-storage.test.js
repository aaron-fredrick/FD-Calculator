import test from "node:test";
import assert from "node:assert/strict";
import { clearDraftParts, loadDraftParts, saveDraftParts } from "../../src/web/draft-storage.js";

const PREFIX = "fd-cal:draft:v2:", OLD = "fd-cal:draft:v1";
function memory(entries = {}) {
  const map = new Map(Object.entries(entries)), writes = [];
  return {
    map, writes, getItem: key => map.get(key) ?? null, removeItem: key => map.delete(key),
    setItem: (key, value) => { writes.push(key.replace(PREFIX, "")); map.set(key, value); }
  };
}
const draft = () => ({
  strategy: "gaml", simulation: { mode: "scoped" }, investment: { start_date: "2027-01-01", end_date: "2028-01-01" },
  accounts: { a: { bank_id: "X", balance: 5 } }, consolidation_account_id: "a",
  inflows: [{ amount: 1, account_id: "a" }], outflows: [],
  finance_companies: { include: true, excluded: ["Y"] }, ait_enabled: true, gaml_settings: { max_decisions: null }
});

test("a draft is stored in parts and comes back complete", () => {
  const storage = memory();
  saveDraftParts(storage, draft());
  assert.deepEqual(storage.writes.sort(), ["accounts", "cashflows", "companies", "plan", "settings"]);
  assert.deepEqual(loadDraftParts(storage), draft());
});

test("only the part that changed is written again", () => {
  const storage = memory();
  saveDraftParts(storage, draft());
  storage.writes.length = 0;
  saveDraftParts(storage, draft());
  assert.deepEqual(storage.writes, []);
  saveDraftParts(storage, { ...draft(), finance_companies: { include: false, excluded: [] } });
  assert.deepEqual(storage.writes, ["companies"]);
});

test("a draft from an older version is read, then replaced on the next save", () => {
  const storage = memory({ [OLD]: JSON.stringify(draft()) });
  assert.deepEqual(loadDraftParts(storage), draft());
  assert.ok(storage.map.has(OLD), "reading alone must not remove anything");
  saveDraftParts(storage, draft());
  assert.ok(!storage.map.has(OLD));
  assert.deepEqual(loadDraftParts(storage), draft());
});

test("one damaged part does not lose the others", () => {
  const storage = memory();
  saveDraftParts(storage, draft());
  storage.map.set(PREFIX + "settings", "{broken");
  assert.deepEqual(loadDraftParts(storage).accounts, draft().accounts);
  storage.map.set(PREFIX + "accounts", "[]");
  const loaded = loadDraftParts(storage);
  assert.equal(loaded.inflows, undefined, "cash flows without accounts are dropped");
  assert.deepEqual(loaded.finance_companies, draft().finance_companies);
});

test("clearing removes every part, old and new, and nothing else", () => {
  const storage = memory({ [OLD]: "{}", "fd-cal:theme:v1": "dark" });
  saveDraftParts(storage, draft());
  storage.map.set(OLD, "{}");
  clearDraftParts(storage);
  assert.deepEqual([...storage.map.keys()], ["fd-cal:theme:v1"]);
  assert.equal(loadDraftParts(storage), null);
});
