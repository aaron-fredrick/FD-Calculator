/** Used when an institution does not publish the smallest deposit it accepts. */
export const ASSUMED_MINIMUM = 25_000;

/** The minimum deposit of a catalogue row, and whether FD Cal had to assume it. */
export function catalogueMinimum(value) {
  const text = String(value ?? "").trim();
  return text ? { min_amount: Number(text), min_amount_assumed: false }
    : { min_amount: ASSUMED_MINIMUM, min_amount_assumed: true };
}
