export const SHIPMENT_CARGO_TYPE_OPTIONS = [
  { value: 'general_freight', label: 'General Freight' },
  { value: 'palletized', label: 'Palletized' },
  { value: 'bulk_dry', label: 'Bulk Dry' },
  { value: 'perishable', label: 'Perishable' },
  { value: 'cold_chain', label: 'Cold Chain' },
  { value: 'fragile', label: 'Fragile' },
  { value: 'machinery', label: 'Heavy Machinery' },
  { value: 'hazardous', label: 'Hazardous' },
  { value: 'containerized', label: 'Containerized' },
  { value: 'other', label: 'Other' },
];

export const SHIPMENT_CARGO_TYPE_LABELS = Object.fromEntries(
  SHIPMENT_CARGO_TYPE_OPTIONS.map((option) => [option.value, option.label]),
);

export const MAX_SHIPMENT_WEIGHT_KG = 500000;

export const SHIPMENT_STATUS_LABELS = {
  draft: 'Draft',
  pending: 'Pending',
  assigned: 'Assigned',
  picked_up: 'Picked Up',
  in_transit: 'In Transit',
  delivered: 'Delivered',
  cancelled: 'Cancelled',
};

export const SHIPMENT_STATUS_TONES = {
  draft: 'warning',
  pending: 'neutral',
  assigned: 'neutral',
  picked_up: 'warning',
  in_transit: 'warning',
  delivered: 'success',
  cancelled: 'error',
};

export const EXECUTION_TIMELINE_STEPS = [
  { key: 'draft', label: 'Draft' },
  { key: 'pending', label: 'Pending' },
  { key: 'assigned', label: 'Assigned' },
  { key: 'picked_up', label: 'Picked Up' },
  { key: 'in_transit', label: 'In Transit' },
  { key: 'delivered', label: 'Delivered' },
];

export function formatWeightDisplay(weightKg) {
  if (typeof weightKg !== 'number' || !Number.isFinite(weightKg) || weightKg <= 0) {
    return 'Not specified';
  }
  const tonnes = weightKg / 1000;
  const formattedTonnes = Number.isInteger(tonnes)
    ? tonnes.toFixed(1)
    : Number(tonnes.toFixed(3)).toString();
  return `${formattedTonnes} t (${weightKg.toLocaleString()} kg)`;
}
