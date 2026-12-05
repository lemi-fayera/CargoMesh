import { useEffect, useState } from 'react';
import {
  formatMinorUnitsToInput,
  formatQuotationAmount,
  parseMajorAmountToMinorUnits,
  QUOTATION_CURRENCY_OPTIONS,
  QUOTATION_SORT_OPTIONS,
  QUOTATION_STATUS_LABELS,
  QUOTATION_STATUS_TONES,
} from '../../constants/quotations.js';
import { StatusBadge } from '../StatusBadge.jsx';

function buildInitialFormValues(quotation, activeProviders) {
  return {
    transportProvider:
      quotation?.transportProviderId || activeProviders[0]?.id || '',
    amountInput: quotation ? formatMinorUnitsToInput(quotation.quotedAmount) : '',
    currency: quotation?.currency || 'ETB',
    estimatedTransitDays: quotation?.estimatedTransitDays
      ? String(quotation.estimatedTransitDays)
      : '',
    validUntil: quotation?.validUntil || '',
    terms: quotation?.terms || '',
    notes: quotation?.notes || '',
  };
}

export function ShipmentQuotationsSection({
  shipment,
  quotations = [],
  providers = [],
  filters = { status: 'all', currency: 'all', sortBy: 'newest' },
  isLoading = false,
  canManage = false,
  isMutating = false,
  onFiltersChange,
  onCreateQuotation,
  onUpdateQuotation,
  onSubmitQuotation,
  onSelectQuotation,
  onRejectQuotation,
  onWithdrawQuotation,
}) {
  const activeProviders = providers.filter((p) => p.status === 'active');

  const [formMode, setFormMode] = useState(null); // null | 'create' | 'edit'
  const [editingQuotation, setEditingQuotation] = useState(null);
  const [values, setValues] = useState(() => buildInitialFormValues(null, activeProviders));
  const [validationError, setValidationError] = useState(null);
  const [serverFormError, setServerFormError] = useState(null);
  const [pendingAction, setPendingAction] = useState(null); // { type: 'select'|'reject'|'withdraw', quotation }

  useEffect(() => {
    setFormMode(null);
    setEditingQuotation(null);
    setValidationError(null);
    setServerFormError(null);
    setPendingAction(null);
  }, [shipment?.id]);

  if (!shipment) {
    return null;
  }

  const canCreateForShipment = canManage && shipment.status === 'pending';
  const selectedQuotation = quotations.find((q) => q.status === 'selected') || null;
  const hasSelectedQuotation = Boolean(selectedQuotation);
  const parsedPreviewMinor = parseMajorAmountToMinorUnits(values.amountInput);

  function openCreate() {
    setEditingQuotation(null);
    setValues(buildInitialFormValues(null, activeProviders));
    setValidationError(null);
    setServerFormError(null);
    setFormMode('create');
  }

  function openEdit(quotation) {
    setEditingQuotation(quotation);
    setValues(buildInitialFormValues(quotation, activeProviders));
    setValidationError(null);
    setServerFormError(null);
    setFormMode('edit');
  }

  async function handleFormSubmit(event) {
    event.preventDefault();
    setValidationError(null);
    setServerFormError(null);

    const minorUnits = parseMajorAmountToMinorUnits(values.amountInput);
    const transitDays = Number(values.estimatedTransitDays);
    const validUntil = values.validUntil.trim();
    const terms = values.terms.trim();
    const notes = values.notes.trim();

    if (formMode === 'create' && !values.transportProvider) {
      setValidationError('Select an active transport provider.');
      return;
    }
    if (minorUnits === null) {
      setValidationError(
        'Enter a valid positive quoted amount with up to 2 decimal places (e.g. 1450.50).',
      );
      return;
    }
    if (!Number.isInteger(transitDays) || transitDays < 1 || transitDays > 365) {
      setValidationError('Estimated transit duration must be a whole number between 1 and 365 days.');
      return;
    }
    if (!/^\d{4}-\d{2}-\d{2}$/.test(validUntil)) {
      setValidationError('Valid until date (YYYY-MM-DD) is required.');
      return;
    }
    if (terms.length > 1000) {
      setValidationError('Terms cannot exceed 1000 characters.');
      return;
    }
    if (notes.length > 2000) {
      setValidationError('Notes cannot exceed 2000 characters.');
      return;
    }

    try {
      if (formMode === 'edit' && editingQuotation) {
        await onUpdateQuotation(editingQuotation.id, {
          quotedAmount: minorUnits,
          currency: values.currency,
          estimatedTransitDays: transitDays,
          validUntil,
          terms,
          notes,
        });
      } else {
        await onCreateQuotation(shipment.id, {
          transportProvider: values.transportProvider,
          quotedAmount: minorUnits,
          currency: values.currency,
          estimatedTransitDays: transitDays,
          validUntil,
          terms,
          notes,
        });
      }
      setFormMode(null);
      setEditingQuotation(null);
    } catch (error) {
      setServerFormError(error?.message || 'Unable to save quotation.');
    }
  }

  return (
    <section
      aria-labelledby="shipment-quotations-heading"
      className="mt-6 border-t border-slate-200 pt-4"
    >
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h3
          id="shipment-quotations-heading"
          className="text-xs font-semibold uppercase tracking-wide text-slate-600"
        >
          Transport Quotations ({quotations.length})
        </h3>
        {canCreateForShipment && (
          <button
            type="button"
            onClick={() => (formMode ? setFormMode(null) : openCreate())}
            disabled={isMutating}
            className="rounded-lg border border-slate-300 bg-white px-2.5 py-1 text-xs font-medium text-slate-700 hover:bg-slate-50 disabled:opacity-60"
          >
            {formMode ? 'Close Quotation Form' : 'New Quotation'}
          </button>
        )}
      </div>

      {selectedQuotation && (
        <div className="mt-3 rounded-lg border border-emerald-200 bg-emerald-50 px-3 py-2 text-xs text-emerald-900">
          <p className="font-semibold">
            Selected Quotation: {selectedQuotation.transportProvider?.name} —{' '}
            {formatQuotationAmount(selectedQuotation.quotedAmount, selectedQuotation.currency)}
          </p>
          <p className="mt-0.5 text-emerald-800">
            Estimated transit: {selectedQuotation.estimatedTransitDays} day(s) &bull; Assignment is
            locked to this provider.
          </p>
        </div>
      )}

      {/* Filter & Compare Controls */}
      <div className="mt-3 grid gap-2 sm:grid-cols-3">
        <div>
          <label htmlFor="quotation-status-filter" className="sr-only">
            Filter quotations by status
          </label>
          <select
            id="quotation-status-filter"
            value={filters.status}
            onChange={(e) => onFiltersChange({ ...filters, status: e.target.value })}
            className="w-full rounded-lg border border-slate-300 bg-white px-2.5 py-1.5 text-xs text-slate-700 focus:border-slate-900 focus:outline-none"
          >
            <option value="all">All statuses</option>
            <option value="draft">Draft</option>
            <option value="submitted">Submitted</option>
            <option value="selected">Selected</option>
            <option value="rejected">Rejected</option>
            <option value="withdrawn">Withdrawn</option>
            <option value="expired">Expired</option>
          </select>
        </div>

        <div>
          <label htmlFor="quotation-currency-filter" className="sr-only">
            Filter quotations by currency
          </label>
          <select
            id="quotation-currency-filter"
            value={filters.currency}
            onChange={(e) => onFiltersChange({ ...filters, currency: e.target.value })}
            className="w-full rounded-lg border border-slate-300 bg-white px-2.5 py-1.5 text-xs text-slate-700 focus:border-slate-900 focus:outline-none"
          >
            <option value="all">All currencies</option>
            <option value="ETB">ETB</option>
            <option value="USD">USD</option>
          </select>
        </div>

        <div>
          <label htmlFor="quotation-sort-by" className="sr-only">
            Compare and sort quotations
          </label>
          <select
            id="quotation-sort-by"
            value={filters.sortBy}
            onChange={(e) => onFiltersChange({ ...filters, sortBy: e.target.value })}
            className="w-full rounded-lg border border-slate-300 bg-white px-2.5 py-1.5 text-xs text-slate-700 focus:border-slate-900 focus:outline-none"
          >
            {QUOTATION_SORT_OPTIONS.map((opt) => (
              <option key={opt.value} value={opt.value}>
                {opt.label}
              </option>
            ))}
          </select>
        </div>
      </div>

      {/* Create / Edit Quotation Form */}
      {formMode && canManage && (
        <form
          onSubmit={handleFormSubmit}
          noValidate
          className="mt-3 space-y-3 rounded-lg border border-slate-200 bg-slate-50 p-3 text-xs"
        >
          <p className="font-semibold text-slate-900">
            {formMode === 'edit' ? 'Edit Draft Quotation' : 'Record Provider Quotation'}
          </p>

          {(validationError || serverFormError) && (
            <p role="alert" className="font-medium text-rose-700">
              {validationError || serverFormError}
            </p>
          )}

          {formMode === 'create' && (
            <div>
              <label
                htmlFor="quotation-provider"
                className="block font-medium text-slate-700"
              >
                Transport Provider *
              </label>
              <select
                id="quotation-provider"
                value={values.transportProvider}
                onChange={(e) =>
                  setValues((prev) => ({ ...prev, transportProvider: e.target.value }))
                }
                disabled={isMutating}
                className="mt-1 w-full rounded-lg border border-slate-300 bg-white px-2.5 py-1.5 text-xs text-slate-900 focus:border-slate-900 focus:outline-none"
              >
                <option value="">Select active provider...</option>
                {activeProviders.map((provider) => (
                  <option key={provider.id} value={provider.id}>
                    {provider.name}
                  </option>
                ))}
              </select>
            </div>
          )}

          <div className="grid gap-2 sm:grid-cols-2">
            <div>
              <label htmlFor="quotation-amount" className="block font-medium text-slate-700">
                Quoted Amount ({values.currency}) *
              </label>
              <input
                id="quotation-amount"
                type="text"
                inputMode="decimal"
                value={values.amountInput}
                onChange={(e) => setValues((prev) => ({ ...prev, amountInput: e.target.value }))}
                disabled={isMutating}
                placeholder="e.g. 1450.50"
                className="mt-1 w-full rounded-lg border border-slate-300 bg-white px-2.5 py-1.5 text-xs text-slate-900 focus:border-slate-900 focus:outline-none"
              />
              {parsedPreviewMinor !== null && (
                <p className="mt-0.5 text-[11px] text-slate-500">
                  Exact minor units: {parsedPreviewMinor.toLocaleString()}
                </p>
              )}
            </div>

            <div>
              <label htmlFor="quotation-currency" className="block font-medium text-slate-700">
                Currency *
              </label>
              <select
                id="quotation-currency"
                value={values.currency}
                onChange={(e) => setValues((prev) => ({ ...prev, currency: e.target.value }))}
                disabled={isMutating}
                className="mt-1 w-full rounded-lg border border-slate-300 bg-white px-2.5 py-1.5 text-xs text-slate-900 focus:border-slate-900 focus:outline-none"
              >
                {QUOTATION_CURRENCY_OPTIONS.map((opt) => (
                  <option key={opt.value} value={opt.value}>
                    {opt.label}
                  </option>
                ))}
              </select>
            </div>
          </div>

          <div className="grid gap-2 sm:grid-cols-2">
            <div>
              <label
                htmlFor="quotation-transit-days"
                className="block font-medium text-slate-700"
              >
                Estimated Transit Days *
              </label>
              <input
                id="quotation-transit-days"
                type="number"
                min="1"
                max="365"
                value={values.estimatedTransitDays}
                onChange={(e) =>
                  setValues((prev) => ({ ...prev, estimatedTransitDays: e.target.value }))
                }
                disabled={isMutating}
                placeholder="e.g. 4"
                className="mt-1 w-full rounded-lg border border-slate-300 bg-white px-2.5 py-1.5 text-xs text-slate-900 focus:border-slate-900 focus:outline-none"
              />
            </div>

            <div>
              <label
                htmlFor="quotation-valid-until"
                className="block font-medium text-slate-700"
              >
                Valid Until *
              </label>
              <input
                id="quotation-valid-until"
                type="date"
                value={values.validUntil}
                onChange={(e) => setValues((prev) => ({ ...prev, validUntil: e.target.value }))}
                disabled={isMutating}
                className="mt-1 w-full rounded-lg border border-slate-300 bg-white px-2.5 py-1.5 text-xs text-slate-900 focus:border-slate-900 focus:outline-none"
              />
            </div>
          </div>

          <div>
            <label htmlFor="quotation-terms" className="block font-medium text-slate-700">
              Commercial Terms (Optional)
            </label>
            <input
              id="quotation-terms"
              type="text"
              maxLength={1000}
              value={values.terms}
              onChange={(e) => setValues((prev) => ({ ...prev, terms: e.target.value }))}
              disabled={isMutating}
              placeholder="e.g. Net 15 days after delivery confirmation"
              className="mt-1 w-full rounded-lg border border-slate-300 bg-white px-2.5 py-1.5 text-xs text-slate-900 focus:border-slate-900 focus:outline-none"
            />
          </div>

          <div>
            <label htmlFor="quotation-notes" className="block font-medium text-slate-700">
              Notes (Optional)
            </label>
            <textarea
              id="quotation-notes"
              rows={2}
              maxLength={2000}
              value={values.notes}
              onChange={(e) => setValues((prev) => ({ ...prev, notes: e.target.value }))}
              disabled={isMutating}
              className="mt-1 w-full rounded-lg border border-slate-300 bg-white px-2.5 py-1.5 text-xs text-slate-900 focus:border-slate-900 focus:outline-none"
            />
          </div>

          <div className="flex justify-end gap-2">
            <button
              type="button"
              onClick={() => {
                setFormMode(null);
                setEditingQuotation(null);
              }}
              disabled={isMutating}
              className="rounded-lg border border-slate-300 bg-white px-3 py-1.5 font-medium text-slate-700 hover:bg-slate-50"
            >
              Cancel
            </button>
            <button
              type="submit"
              disabled={isMutating}
              className="rounded-lg bg-slate-900 px-3 py-1.5 font-medium text-white hover:bg-slate-800 disabled:opacity-60"
            >
              {isMutating
                ? 'Saving...'
                : formMode === 'edit'
                  ? 'Save Draft Changes'
                  : 'Save Draft Quotation'}
            </button>
          </div>
        </form>
      )}

      {/* Confirmation dialog for Select / Reject / Withdraw */}
      {pendingAction && canManage && (
        <div
          role="region"
          aria-label="Confirm quotation action"
          className="mt-3 rounded-lg border border-amber-200 bg-amber-50 p-3 text-xs text-amber-950"
        >
          <p className="font-semibold">
            {pendingAction.type === 'select'
              ? `Select quotation from ${pendingAction.quotation.transportProvider?.name} (${formatQuotationAmount(pendingAction.quotation.quotedAmount, pendingAction.quotation.currency)})?`
              : pendingAction.type === 'reject'
                ? `Reject quotation from ${pendingAction.quotation.transportProvider?.name}?`
                : `Withdraw quotation from ${pendingAction.quotation.transportProvider?.name}?`}
          </p>
          <p className="mt-1 text-amber-900">
            {pendingAction.type === 'select'
              ? 'Only one quotation can be selected per shipment, and future assignment will be restricted to this transport provider.'
              : 'This quotation will be preserved for historical comparison and can no longer be selected.'}
          </p>
          <div className="mt-2 flex gap-2">
            <button
              type="button"
              disabled={isMutating}
              onClick={async () => {
                const { type, quotation } = pendingAction;
                if (type === 'select') {
                  await onSelectQuotation(quotation.id);
                } else if (type === 'reject') {
                  await onRejectQuotation(quotation.id);
                } else {
                  await onWithdrawQuotation(quotation.id);
                }
                setPendingAction(null);
              }}
              className="rounded-lg bg-slate-900 px-3 py-1.5 font-medium text-white hover:bg-slate-800 disabled:opacity-60"
            >
              Confirm {pendingAction.type}
            </button>
            <button
              type="button"
              disabled={isMutating}
              onClick={() => setPendingAction(null)}
              className="rounded-lg border border-slate-300 bg-white px-3 py-1.5 font-medium text-slate-700 hover:bg-slate-50"
            >
              Keep unchanged
            </button>
          </div>
        </div>
      )}

      {/* Quotations Comparison List */}
      {isLoading ? (
        <p role="status" className="mt-3 text-xs text-slate-500">
          Loading quotations...
        </p>
      ) : quotations.length === 0 ? (
        <p className="mt-3 text-xs text-slate-500">
          No transport quotations match the current filters for this shipment.
        </p>
      ) : (
        <ul className="mt-3 space-y-2">
          {quotations.map((quotation) => {
            const isDraft = quotation.status === 'draft';
            const isSubmitted = quotation.status === 'submitted';
            const isExpired = quotation.status === 'expired' || quotation.isExpired;
            const isProviderInactive = quotation.transportProvider?.status === 'inactive';

            return (
              <li
                key={quotation.id}
                className={`rounded-lg border px-3 py-2.5 text-xs ${
                  quotation.status === 'selected'
                    ? 'border-emerald-300 bg-emerald-50/70'
                    : isExpired
                      ? 'border-rose-200 bg-rose-50/40'
                      : 'border-slate-200 bg-slate-50'
                }`}
              >
                <div className="flex flex-wrap items-start justify-between gap-2">
                  <div>
                    <div className="flex flex-wrap items-center gap-1.5">
                      <span className="font-semibold text-slate-900">
                        {quotation.transportProvider?.name || 'Unknown Provider'}
                      </span>
                      {isProviderInactive && (
                        <StatusBadge tone="warning" label="Provider inactive" />
                      )}
                    </div>
                    <p className="mt-0.5 font-medium text-slate-800">
                      {formatQuotationAmount(quotation.quotedAmount, quotation.currency)} &bull;{' '}
                      {quotation.estimatedTransitDays} day(s) &bull; Valid until{' '}
                      {quotation.validUntil}
                    </p>
                    {quotation.terms && (
                      <p className="mt-0.5 text-slate-600">Terms: {quotation.terms}</p>
                    )}
                    {isExpired && (
                      <p className="mt-0.5 font-medium text-rose-700">
                        Expired — unavailable for submission or selection.
                      </p>
                    )}
                  </div>

                  <StatusBadge
                    tone={QUOTATION_STATUS_TONES[quotation.status] || 'neutral'}
                    label={QUOTATION_STATUS_LABELS[quotation.status] || quotation.status}
                  />
                </div>

                {canManage && !isExpired && (isDraft || isSubmitted) && (
                  <div className="mt-2 flex flex-wrap gap-1.5">
                    {isDraft && (
                      <>
                        <button
                          type="button"
                          onClick={() => openEdit(quotation)}
                          disabled={isMutating}
                          className="rounded border border-slate-300 bg-white px-2 py-1 text-[11px] font-medium text-slate-700 hover:bg-slate-100 disabled:opacity-60"
                        >
                          Edit
                        </button>
                        <button
                          type="button"
                          onClick={() => onSubmitQuotation(quotation.id)}
                          disabled={isMutating || shipment.status !== 'pending' || isProviderInactive}
                          className="rounded bg-slate-900 px-2 py-1 text-[11px] font-medium text-white hover:bg-slate-800 disabled:opacity-50"
                        >
                          Submit
                        </button>
                      </>
                    )}

                    {isSubmitted && (
                      <>
                        <button
                          type="button"
                          onClick={() => setPendingAction({ type: 'select', quotation })}
                          disabled={
                            isMutating ||
                            hasSelectedQuotation ||
                            shipment.status !== 'pending' ||
                            isProviderInactive
                          }
                          className="rounded bg-emerald-700 px-2 py-1 text-[11px] font-medium text-white hover:bg-emerald-800 disabled:opacity-50"
                        >
                          Select
                        </button>
                        <button
                          type="button"
                          onClick={() => setPendingAction({ type: 'reject', quotation })}
                          disabled={isMutating}
                          className="rounded border border-rose-300 bg-white px-2 py-1 text-[11px] font-medium text-rose-700 hover:bg-rose-50 disabled:opacity-50"
                        >
                          Reject
                        </button>
                      </>
                    )}

                    <button
                      type="button"
                      onClick={() => setPendingAction({ type: 'withdraw', quotation })}
                      disabled={isMutating}
                      className="rounded border border-slate-300 bg-white px-2 py-1 text-[11px] font-medium text-slate-600 hover:bg-slate-100 disabled:opacity-50"
                    >
                      Withdraw
                    </button>
                  </div>
                )}
              </li>
            );
          })}
        </ul>
      )}
    </section>
  );
}
