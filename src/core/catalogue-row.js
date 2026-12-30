import { catalogueMinimum } from "./catalogue-minimum.js";
import { FDOption } from "./models.js";

const flag = (value, whenEmpty) => value === "" || value == null ? whenEmpty : String(value).toLowerCase() === "true";

/** One catalogue CSV row as a product. Throws when the row is not usable. */
export function optionFromRow(row, { bank_id, bank_key }) {
  return new FDOption({
    label: String(row.name ?? "").trim(), period_str: row.period, annual_rate: Number(row.annual_rate),
    ...catalogueMinimum(row.min_amount),
    payout_type: row.payout_type || "cumulative", payout_period_str: row.payout_period || "",
    bank_key, bank_id, is_efd: flag(row.eFD, false),
    customer_segment: row.customer_segment || "general",
    min_age: row.min_age === "" ? null : row.min_age, max_age: row.max_age === "" ? null : row.max_age,
    min_age_inclusive: flag(row.min_age_inclusive, true), max_age_inclusive: flag(row.max_age_inclusive, true),
    guardian_required: flag(row.guardian_required, null),
    source_url: row.source_url || "", source_effective_date: row.source_effective_date || "",
    source_type: row.source_type || "", source_notes: row.notes || ""
  });
}
