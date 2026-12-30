/**
 * Keeps the scenario draft in this browser as separate parts.
 *
 * Typing in one field rewrites only the part that changed, and one damaged part does
 * not lose the others. Drafts saved by older versions as a single entry are still read,
 * then replaced the next time the draft is saved.
 */
const OLD_KEY = "fd-cal:draft:v1";
const PREFIX = "fd-cal:draft:v2:";
const PARTS = {
  plan: ["strategy", "simulation", "investment"],
  accounts: ["accounts", "consolidation_account_id"],
  cashflows: ["inflows", "outflows"],
  companies: ["finance_companies"]
};
const SETTINGS = "settings";
const KEYS = [...Object.keys(PARTS), SETTINGS].map(name => PREFIX + name);

function split(config) {
  const rest = { ...config }, parts = {};
  for (const [name, fields] of Object.entries(PARTS)) {
    parts[name] = Object.fromEntries(fields.filter(field => rest[field] !== undefined).map(field => [field, rest[field]]));
    for (const field of fields) delete rest[field];
  }
  return { ...parts, [SETTINGS]: rest };
}

function read(storage, key) {
  const text = storage.getItem(key);
  if (text === null) return null;
  try {
    const value = JSON.parse(text);
    return value && typeof value === "object" && !Array.isArray(value) ? value : null;
  } catch {
    return null;
  }
}

/** Save the parts that differ from what is stored. */
export function saveDraftParts(storage, config) {
  for (const [name, part] of Object.entries(split(config))) {
    const text = JSON.stringify(part);
    if (storage.getItem(PREFIX + name) !== text) storage.setItem(PREFIX + name, text);
  }
  if (storage.getItem(OLD_KEY) !== null) storage.removeItem(OLD_KEY);
}

/** The saved parts merged into one configuration, or null when nothing usable is saved. */
export function loadDraftParts(storage) {
  const [plan, accounts, cashflows, companies, settings] = KEYS.map(key => read(storage, key));
  if (!plan && !accounts && !cashflows && !companies && !settings) return read(storage, OLD_KEY);
  // Cash flows belong to accounts, so they mean nothing without them.
  return { ...settings, ...companies, ...(accounts ? cashflows : {}), ...accounts, ...plan };
}

export function clearDraftParts(storage) {
  for (const key of [...KEYS, OLD_KEY]) storage.removeItem(key);
}
