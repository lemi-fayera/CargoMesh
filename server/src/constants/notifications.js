export const NOTIFICATION_TYPES = Object.freeze([
  'shipment_submitted',
  'assignment_created',
  'assignment_cancelled',
  'pickup_confirmed',
  'in_transit_marked',
  'delivery_confirmed',
  'quotation_selected',
  'quotation_rejected',
]);

export const NOTIFICATION_RESOURCE_TYPES = Object.freeze(['shipment', 'quotation']);

export const MAX_NOTIFICATION_TITLE_LENGTH = 160;
export const MAX_NOTIFICATION_MESSAGE_LENGTH = 500;
