import { useEffect, useRef, useState } from 'react';
import {
  ALLOWED_DOCUMENT_ACCEPT,
  DOCUMENT_TYPE_LABELS,
  DOCUMENT_TYPE_OPTIONS,
  DOCUMENT_TYPE_TONES,
  formatDocumentSize,
  MAX_DOCUMENT_DESCRIPTION_LENGTH,
  validateSelectedDocumentFile,
} from '../../constants/documents.js';
import { StatusBadge } from '../StatusBadge.jsx';

export function ShipmentDocumentsSection({
  shipment,
  documents = [],
  isLoading = false,
  canManage = false,
  isUploading = false,
  downloadingDocumentId = null,
  onUploadDocument,
  onDownloadDocument,
}) {
  const fileInputRef = useRef(null);
  const [isUploadOpen, setIsUploadOpen] = useState(false);
  const [documentType, setDocumentType] = useState('proof_of_delivery');
  const [description, setDescription] = useState('');
  const [selectedFile, setSelectedFile] = useState(null);
  const [validationError, setValidationError] = useState(null);
  const [serverError, setServerError] = useState(null);

  useEffect(() => {
    setIsUploadOpen(false);
    setDocumentType('proof_of_delivery');
    setDescription('');
    setSelectedFile(null);
    setValidationError(null);
    setServerError(null);
    if (fileInputRef.current) {
      fileInputRef.current.value = '';
    }
  }, [shipment?.id]);

  if (!shipment) {
    return null;
  }

  const canUploadForStatus =
    shipment.status === 'in_transit' || shipment.status === 'delivered';
  const showUploadControl = canManage && canUploadForStatus;

  function handleFileChange(event) {
    const file = event.target.files?.[0] || null;
    setSelectedFile(file);
    setServerError(null);
    if (file) {
      setValidationError(validateSelectedDocumentFile(file));
    } else {
      setValidationError(null);
    }
  }

  async function handleSubmit(event) {
    event.preventDefault();
    setValidationError(null);
    setServerError(null);

    const fileError = validateSelectedDocumentFile(selectedFile);
    if (fileError) {
      setValidationError(fileError);
      return;
    }

    const trimmedDescription = description.trim();
    if (trimmedDescription.length > MAX_DOCUMENT_DESCRIPTION_LENGTH) {
      setValidationError(
        `Description cannot exceed ${MAX_DOCUMENT_DESCRIPTION_LENGTH} characters.`,
      );
      return;
    }

    try {
      await onUploadDocument(shipment.id, {
        file: selectedFile,
        documentType,
        description: trimmedDescription,
      });
      setIsUploadOpen(false);
      setDescription('');
      setSelectedFile(null);
      if (fileInputRef.current) {
        fileInputRef.current.value = '';
      }
    } catch (error) {
      setServerError(error?.message || 'Unable to upload shipment document.');
    }
  }

  return (
    <section
      aria-labelledby="shipment-documents-heading"
      className="mt-6 border-t border-slate-200 pt-4"
    >
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h3
          id="shipment-documents-heading"
          className="text-xs font-semibold uppercase tracking-wide text-slate-600"
        >
          Shipment Documents ({documents.length})
        </h3>
        {showUploadControl && (
          <button
            type="button"
            onClick={() => {
              setValidationError(null);
              setServerError(null);
              setIsUploadOpen((prev) => !prev);
            }}
            disabled={isUploading}
            className="rounded-lg border border-slate-300 bg-white px-2.5 py-1 text-xs font-medium text-slate-700 hover:bg-slate-50 disabled:opacity-60"
          >
            {isUploadOpen ? 'Close Upload Form' : 'Upload Document'}
          </button>
        )}
      </div>

      {canManage && !canUploadForStatus && (
        <p className="mt-2 text-xs text-slate-500">
          Documents can be uploaded while a shipment is in transit or after delivery.
        </p>
      )}

      {isUploadOpen && showUploadControl && (
        <form
          onSubmit={handleSubmit}
          noValidate
          className="mt-3 space-y-3 rounded-lg border border-slate-200 bg-slate-50 p-3 text-xs"
        >
          <p className="font-semibold text-slate-900">Attach Proof of Delivery or Document</p>

          {(validationError || serverError) && (
            <p role="alert" className="font-medium text-rose-700">
              {validationError || serverError}
            </p>
          )}

          {isUploading && (
            <div
              role="progressbar"
              aria-label="Uploading document"
              aria-valuetext="Uploading document..."
              className="space-y-1"
            >
              <div className="h-1.5 w-full overflow-hidden rounded-full bg-slate-200">
                <div className="h-full w-2/3 animate-pulse rounded-full bg-slate-900" />
              </div>
              <p className="text-[11px] font-medium text-slate-700">
                Uploading and verifying file signature...
              </p>
            </div>
          )}

          <div>
            <label htmlFor="document-type" className="block font-medium text-slate-700">
              Document Category *
            </label>
            <select
              id="document-type"
              value={documentType}
              onChange={(event) => setDocumentType(event.target.value)}
              disabled={isUploading}
              className="mt-1 w-full rounded-lg border border-slate-300 bg-white px-2.5 py-1.5 text-xs text-slate-900 focus:border-slate-900 focus:outline-none"
            >
              {DOCUMENT_TYPE_OPTIONS.map((option) => (
                <option key={option.value} value={option.value}>
                  {option.label}
                </option>
              ))}
            </select>
          </div>

          <div>
            <label htmlFor="document-file" className="block font-medium text-slate-700">
              Document File (PDF, JPEG, PNG — max 10 MB) *
            </label>
            <input
              ref={fileInputRef}
              id="document-file"
              type="file"
              accept={ALLOWED_DOCUMENT_ACCEPT}
              onChange={handleFileChange}
              disabled={isUploading}
              className="mt-1 block w-full text-xs text-slate-700 file:mr-3 file:rounded-md file:border file:border-slate-300 file:bg-white file:px-2.5 file:py-1 file:text-xs file:font-medium file:text-slate-700 hover:file:bg-slate-50"
            />
          </div>

          <div>
            <label htmlFor="document-description" className="block font-medium text-slate-700">
              Description (Optional)
            </label>
            <input
              id="document-description"
              type="text"
              maxLength={MAX_DOCUMENT_DESCRIPTION_LENGTH}
              value={description}
              onChange={(event) => setDescription(event.target.value)}
              disabled={isUploading}
              placeholder="e.g. Signed waybill at Modjo Dry Port"
              className="mt-1 w-full rounded-lg border border-slate-300 bg-white px-2.5 py-1.5 text-xs text-slate-900 focus:border-slate-900 focus:outline-none"
            />
          </div>

          <div className="flex justify-end gap-2">
            <button
              type="button"
              onClick={() => setIsUploadOpen(false)}
              disabled={isUploading}
              className="rounded-lg border border-slate-300 bg-white px-3 py-1.5 font-medium text-slate-700 hover:bg-slate-50"
            >
              Cancel
            </button>
            <button
              type="submit"
              disabled={isUploading}
              className="rounded-lg bg-slate-900 px-3 py-1.5 font-medium text-white hover:bg-slate-800 disabled:opacity-60"
            >
              {isUploading ? 'Uploading...' : 'Submit Document'}
            </button>
          </div>
        </form>
      )}

      {isLoading ? (
        <p className="mt-3 text-xs text-slate-500">Loading shipment documents...</p>
      ) : documents.length === 0 ? (
        <p className="mt-3 text-xs text-slate-500">
          No documents attached to this shipment yet.
        </p>
      ) : (
        <ul className="mt-3 space-y-2">
          {documents.map((doc) => {
            const isDownloading = downloadingDocumentId === doc.id;
            return (
              <li
                key={doc.id}
                className="rounded-lg border border-slate-200 bg-slate-50 px-3 py-2.5 text-xs text-slate-700"
              >
                <div className="flex flex-wrap items-start justify-between gap-2">
                  <div className="min-w-0 flex-1">
                    <div className="flex flex-wrap items-center gap-1.5">
                      <span className="truncate font-semibold text-slate-900">
                        {doc.originalFilename}
                      </span>
                      <StatusBadge
                        tone={DOCUMENT_TYPE_TONES[doc.documentType] || 'neutral'}
                        label={DOCUMENT_TYPE_LABELS[doc.documentType] || doc.documentType}
                      />
                    </div>
                    <p className="mt-1 text-slate-600">
                      {formatDocumentSize(doc.sizeBytes)} &bull; Uploaded by{' '}
                      {doc.uploadedBy?.fullName || 'Team member'} &bull;{' '}
                      {doc.uploadedAt ? new Date(doc.uploadedAt).toLocaleString() : '—'}
                    </p>
                    {doc.description && (
                      <p className="mt-0.5 text-slate-600">{doc.description}</p>
                    )}
                  </div>

                  <button
                    type="button"
                    onClick={() => onDownloadDocument(doc)}
                    disabled={isDownloading}
                    className="shrink-0 rounded border border-slate-300 bg-white px-2.5 py-1 text-[11px] font-medium text-slate-700 hover:bg-slate-100 disabled:opacity-60"
                  >
                    {isDownloading ? 'Downloading...' : 'Download'}
                  </button>
                </div>
              </li>
            );
          })}
        </ul>
      )}
    </section>
  );
}
