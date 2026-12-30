import { FDOption } from "./models.js";
import { Booking } from "./results.js";

const FIELDS = [
  "customer_segment", "min_age", "max_age", "min_age_inclusive", "max_age_inclusive", "guardian_required",
  "source_url", "source_effective_date", "source_type", "source_notes", "min_amount_assumed"
];
const optionKey = option => JSON.stringify([
  option.bank_id || option.bank_key, option.label, option.period_str,
  option.annual_rate, option.min_amount, option.payout_type,
  option.payout_period_str, Boolean(option.is_efd)
]);

/**
 * Put catalogue details back on a finished plan's deposits.
 * The engine works without them, so reports would otherwise have no source or eligibility to show.
 */
export function restoreCatalogueMetadata(result, options) {
  const metadata = new Map(options.map(option =>
    [optionKey(option), Object.fromEntries(FIELDS.map(field => [field, option[field]]))]));
  result.bookings = (result.bookings ?? []).map(booking => new Booking({
    option: new FDOption({ ...booking.option, ...(metadata.get(optionKey(booking.option)) ?? {}) }),
    principal: booking.principal,
    start: booking.start,
    cash_flows: booking.cash_flows,
    account_id: booking.account_id,
    bank_key: booking.bank_key,
    bank_id: booking.bank_id
  }));
  return result;
}
