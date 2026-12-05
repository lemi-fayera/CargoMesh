export const DOCUMENT_TYPES = Object.freeze([
  'proof_of_delivery',
  'delivery_receipt',
  'cargo_photo',
  'other',
]);

export const DOCUMENT_UPLOAD_ALLOWED_SHIPMENT_STATUSES = Object.freeze([
  'in_transit',
  'delivered',
]);

export const MAX_DOCUMENT_SIZE_BYTES = 10 * 1024 * 1024; // 10 MB
export const MULTIPART_OVERHEAD_BYTES = 64 * 1024; // 64 KB for form fields & multipart boundaries
export const MAX_DOCUMENT_DESCRIPTION_LENGTH = 500;
export const MAX_DOCUMENT_FILENAME_LENGTH = 200;

export const ALLOWED_DOCUMENT_FORMATS = Object.freeze({
  'application/pdf': Object.freeze({
    extensions: Object.freeze(['.pdf']),
    canonicalExtension: '.pdf',
  }),
  'image/jpeg': Object.freeze({
    extensions: Object.freeze(['.jpg', '.jpeg']),
    canonicalExtension: '.jpg',
  }),
  'image/png': Object.freeze({
    extensions: Object.freeze(['.png']),
    canonicalExtension: '.png',
  }),
});

export const ALLOWED_DOCUMENT_MIME_TYPES = Object.freeze(Object.keys(ALLOWED_DOCUMENT_FORMATS));
