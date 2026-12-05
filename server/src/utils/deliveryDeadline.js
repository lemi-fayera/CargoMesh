import mongoose from 'mongoose';

/**
 * CargoMesh currently stores Shipment.expectedDeliveryDate as a calendar date normalized to
 * UTC midnight (00:00:00.000Z), matching <input type="date"> on the client and
 * formatUtcDateOnly() in API serializers. Because Organization does not yet store a per-tenant
 * timezone preference, deadlines are evaluated against the UTC calendar date by default so behavior
 * never depends on server OS timezone or arbitrary browser guesses.
 */
export const DEFAULT_ORGANIZATION_TIMEZONE = 'UTC';

export const OVERDUE_ELIGIBLE_SHIPMENT_STATUSES = Object.freeze([
  'pending',
  'assigned',
  'picked_up',
  'in_transit',
]);

function resolveValidTimeZone(timeZone) {
  const candidate =
    typeof timeZone === 'string' && timeZone.trim()
      ? timeZone.trim()
      : DEFAULT_ORGANIZATION_TIMEZONE;
  // Throws RangeError if an invalid IANA timezone is passed explicitly.
  new Intl.DateTimeFormat('en-CA', { timeZone: candidate });
  return candidate;
}

/**
 * Extract calendar { year, month, day } (1-based month) for an instant in the target IANA timezone.
 */
export function getCalendarDateInTimeZone(date, timeZone = DEFAULT_ORGANIZATION_TIMEZONE) {
  const instant = date instanceof Date ? date : new Date(date);
  if (Number.isNaN(instant.getTime())) {
    throw new TypeError('Expected a valid Date instance for deadline evaluation.');
  }

  const validZone = resolveValidTimeZone(timeZone);
  if (validZone === 'UTC') {
    return {
      year: instant.getUTCFullYear(),
      month: instant.getUTCMonth() + 1,
      day: instant.getUTCDate(),
    };
  }

  const parts = new Intl.DateTimeFormat('en-CA', {
    timeZone: validZone,
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  }).formatToParts(instant);

  const lookup = Object.fromEntries(parts.map((part) => [part.type, part.value]));
  return {
    year: Number(lookup.year),
    month: Number(lookup.month),
    day: Number(lookup.day),
  };
}

/**
 * Return the exclusive UTC-midnight cutoff representing the start of today's calendar date in
 * the configured timezone. Any stored date-only expectedDeliveryDate strictly earlier than this
 * cutoff belongs to a previous calendar day and is therefore past its end-of-day deadline.
 */
export function getOverdueDateOnlyCutoff(
  referenceNow = new Date(),
  timeZone = DEFAULT_ORGANIZATION_TIMEZONE,
) {
  const { year, month, day } = getCalendarDateInTimeZone(referenceNow, timeZone);
  return new Date(Date.UTC(year, month - 1, day));
}

/**
 * Build the single canonical MongoDB filter used by both overdue KPI counts and attention queue items
 * across all active post-draft execution/dispatch statuses so counts and listed shipments agree.
 */
export function buildOverdueShipmentFilter({
  organizationId,
  now = new Date(),
  timeZone = DEFAULT_ORGANIZATION_TIMEZONE,
}) {
  const orgObjectId =
    organizationId instanceof mongoose.Types.ObjectId
      ? organizationId
      : new mongoose.Types.ObjectId(String(organizationId));
  const overdueCutoff = getOverdueDateOnlyCutoff(now, timeZone);

  return {
    organization: orgObjectId,
    status: { $in: OVERDUE_ELIGIBLE_SHIPMENT_STATUSES },
    expectedDeliveryDate: { $ne: null, $lt: overdueCutoff },
  };
}

/**
 * Evaluate whether a shipment record is overdue under the date-only calendar deadline rule.
 */
export function isShipmentDeliveryOverdue(
  shipment,
  referenceNow = new Date(),
  timeZone = DEFAULT_ORGANIZATION_TIMEZONE,
) {
  if (
    !shipment ||
    !OVERDUE_ELIGIBLE_SHIPMENT_STATUSES.includes(shipment.status) ||
    !shipment.expectedDeliveryDate
  ) {
    return false;
  }

  const stored =
    shipment.expectedDeliveryDate instanceof Date
      ? shipment.expectedDeliveryDate
      : new Date(shipment.expectedDeliveryDate);
  if (Number.isNaN(stored.getTime())) {
    return false;
  }

  // Normalize stored expectedDeliveryDate to its UTC calendar-date midnight before comparison.
  const storedCalendarMidnight = Date.UTC(
    stored.getUTCFullYear(),
    stored.getUTCMonth(),
    stored.getUTCDate(),
  );
  const cutoff = getOverdueDateOnlyCutoff(referenceNow, timeZone);
  return storedCalendarMidnight < cutoff.getTime();
}
