export const DOCUMENT_TYPE_OPTIONS = [
  { value: 'proof_of_delivery', label: 'Proof of Delivery (POD)' },
  { value: 'delivery_receipt', label: 'Delivery Receipt' },
  { value: 'cargo_photo', label: 'Cargo Photo' },
  { value: 'other', label: 'Other Supporting Document' },
];

export const DOCUMENT_TYPE_LABELS = {
  proof_of_delivery: 'Proof of Delivery',
  delivery_receipt: 'Delivery Receipt',
  cargo_photo: 'Cargo Photo',
  other: 'Other',
};

export const DOCUMENT_TYPE_TONES = {
  proof_of_delivery: 'success',
  delivery_receipt: 'warning',
  cargo_photo: 'neutral',
  other: 'neutral',
};

export const MAX_DOCUMENT_SIZE_BYTES = 10 * 1024 * 1024; // 10 MB
export const MAX_DOCUMENT_DESCRIPTION_LENGTH = 500;
export const ALLOWED_DOCUMENT_ACCEPT = '.pdf,.jpg,.jpeg,.png';
export const ALLOWED_DOCUMENT_MIME_TYPES = new Set([
  'application/pdf',
  'image/jpeg',
  'image/png',
]);
export const ALLOWED_DOCUMENT_EXTENSIONS = new Set(['.pdf', '.jpg', '.jpeg', '.png']);

export function validateSelectedDocumentFile(file) {
  if (!file) {
    return 'Select a PDF, JPEG, or PNG document to upload.';
  }
  if (file.size === 0) {
    return 'Selected file is empty.';
  }
  if (file.size > MAX_DOCUMENT_SIZE_BYTES) {
    return 'File size exceeds the 10 MB maximum limit.';
  }

  const name = typeof file.name === 'string' ? file.name.trim() : '';
  const dotIdx = name.lastIndexOf('.');
  const ext = dotIdx >= 0 ? name.slice(dotIdx).toLowerCase() : '';
  if (!ALLOWED_DOCUMENT_EXTENSIONS.has(ext)) {
    return 'Unsupported file type. Only PDF, JPEG, and PNG files are allowed.';
  }

  const mime = typeof file.type === 'string' ? file.type.split(';')[0].trim().toLowerCase() : '';
  if (mime && mime !== 'application/octet-stream' && !ALLOWED_DOCUMENT_MIME_TYPES.has(mime)) {
    return 'Unsupported file format. Only PDF, JPEG, and PNG files are allowed.';
  }

  return null;
}

export function formatDocumentSize(sizeBytes) {
  if (typeof sizeBytes !== 'number' || !Number.isFinite(sizeBytes) || sizeBytes < 0) {
    return '—';
  }
  if (sizeBytes < 1024) {
    return `${sizeBytes} B`;
  }
  if (sizeBytes < 1024 * 1024) {
    return `${(sizeBytes / 1024).toFixed(1)} KB`;
  }
  return `${(sizeBytes / (1024 * 1024)).toFixed(2)} MB`;
}
