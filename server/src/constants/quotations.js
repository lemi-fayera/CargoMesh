export const QUOTATION_CURRENCIES = Object.freeze(['ETB', 'USD']);

export const QUOTATION_STATUSES = Object.freeze([
  'draft',
  'submitted',
  'selected',
  'rejected',
  'withdrawn',
  'expired',
]);

// Positive integer minor units cap (10,000,000.00 in ETB/USD).
export const MAX_QUOTED_AMOUNT_MINOR_UNITS = 1000000000;
export const MAX_ESTIMATED_TRANSIT_DAYS = 365;
export const MAX_QUOTATION_TERMS_LENGTH = 1000;
export const MAX_QUOTATION_NOTES_LENGTH = 2000;
export const QUOTATION_SORT_OPTIONS = Object.freeze([
  'newest',
  'amount_asc',
  'amount_desc',
  'duration_asc',
]);
