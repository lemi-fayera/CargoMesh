export const QUOTATION_CURRENCY_OPTIONS = [
  { value: 'ETB', label: 'ETB (Ethiopian Birr)' },
  { value: 'USD', label: 'USD (US Dollar)' },
];

export const QUOTATION_STATUS_LABELS = {
  draft: 'Draft',
  submitted: 'Submitted',
  selected: 'Selected',
  rejected: 'Rejected',
  withdrawn: 'Withdrawn',
  expired: 'Expired',
};

export const QUOTATION_STATUS_TONES = {
  draft: 'warning',
  submitted: 'neutral',
  selected: 'success',
  rejected: 'error',
  withdrawn: 'neutral',
  expired: 'error',
};

export const QUOTATION_SORT_OPTIONS = [
  { value: 'newest', label: 'Newest first' },
  { value: 'amount_asc', label: 'Lowest amount' },
  { value: 'amount_desc', label: 'Highest amount' },
  { value: 'duration_asc', label: 'Fastest transit' },
];

export const MAX_QUOTED_AMOUNT_MINOR_UNITS = 1000000000;
const MAJOR_AMOUNT_REGEX = /^\d+(?:\.\d{1,2})?$/;

/**
 * Parse a decimal currency string (up to 2 decimal places) strictly into integer minor units
 * without floating-point arithmetic.
 */
export function parseMajorAmountToMinorUnits(rawValue) {
  if (typeof rawValue !== 'string') {
    return null;
  }
  const trimmed = rawValue.trim();
  if (!MAJOR_AMOUNT_REGEX.test(trimmed)) {
    return null;
  }

  const [wholePart, fractionalPart = ''] = trimmed.split('.');
  const paddedFraction = (fractionalPart + '00').slice(0, 2);
  const wholeInt = Number.parseInt(wholePart, 10);
  const fractionInt = Number.parseInt(paddedFraction, 10);
  if (!Number.isSafeInteger(wholeInt) || !Number.isSafeInteger(fractionInt)) {
    return null;
  }

  const minorUnits = wholeInt * 100 + fractionInt;
  if (
    !Number.isSafeInteger(minorUnits) ||
    minorUnits < 1 ||
    minorUnits > MAX_QUOTED_AMOUNT_MINOR_UNITS
  ) {
    return null;
  }

  return minorUnits;
}

/**
 * Format integer minor units into a fixed 2-decimal string without float division rounding issues.
 */
export function formatMinorUnitsToInput(minorUnits) {
  if (typeof minorUnits !== 'number' || !Number.isSafeInteger(minorUnits) || minorUnits < 0) {
    return '';
  }
  const whole = Math.floor(minorUnits / 100);
  const fraction = String(minorUnits % 100).padStart(2, '0');
  return `${whole}.${fraction}`;
}

export function formatQuotationAmount(minorUnits, currency = 'ETB') {
  if (typeof minorUnits !== 'number' || !Number.isSafeInteger(minorUnits) || minorUnits < 0) {
    return '—';
  }
  const whole = Math.floor(minorUnits / 100);
  const fraction = String(minorUnits % 100).padStart(2, '0');
  return `${whole.toLocaleString()}.${fraction} ${currency}`;
}
