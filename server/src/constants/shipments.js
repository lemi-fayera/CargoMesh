export const SHIPMENT_STATUSES = Object.freeze([
  'draft',
  'pending',
  'assigned',
  'picked_up',
  'in_transit',
  'delivered',
  'cancelled',
]);

export const CLIENT_MANUAL_SHIPMENT_STATUSES = Object.freeze([
  'draft',
  'pending',
  'cancelled',
]);

export const SHIPMENT_CARGO_TYPES = Object.freeze([
  'general_freight',
  'palletized',
  'bulk_dry',
  'perishable',
  'cold_chain',
  'fragile',
  'machinery',
  'hazardous',
  'containerized',
  'other',
]);

export const MAX_SHIPMENT_WEIGHT_KG = 500000;

export const SHIPMENT_ALLOWED_TRANSITIONS = Object.freeze({
  draft: Object.freeze(['pending', 'cancelled']),
  pending: Object.freeze(['assigned', 'cancelled']),
  assigned: Object.freeze(['pending', 'picked_up']),
  picked_up: Object.freeze(['in_transit']),
  in_transit: Object.freeze(['delivered']),
  delivered: Object.freeze([]),
  cancelled: Object.freeze([]),
});

export const SHIPMENT_EVENT_TYPES = Object.freeze([
  'shipment_created',
  'shipment_submitted',
  'shipment_cancelled',
  'assignment_created',
  'assignment_cancelled',
  'pickup_confirmed',
  'in_transit_marked',
  'delivery_confirmed',
]);
