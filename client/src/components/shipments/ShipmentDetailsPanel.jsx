import { useEffect, useState } from 'react';
import {
  EXECUTION_TIMELINE_STEPS,
  formatWeightDisplay,
  SHIPMENT_CARGO_TYPE_LABELS,
  SHIPMENT_STATUS_LABELS,
  SHIPMENT_STATUS_TONES,
} from '../../constants/shipments.js';
import { StatusBadge } from '../StatusBadge.jsx';
import { ShipmentDocumentsSection } from './ShipmentDocumentsSection.jsx';
import { ShipmentQuotationsSection } from './ShipmentQuotationsSection.jsx';

export function ShipmentDetailsPanel({
  shipment,
  assignments = [],
  events = [],
  quotations = [],
  documents = [],
  providers = [],
  quotationFilters = { status: 'all', currency: 'all', sortBy: 'newest' },
  isLoadingAssignments = false,
  isLoadingEvents = false,
  isLoadingQuotations = false,
  isLoadingDocuments = false,
  isLoading = false,
  canManage = false,
  isUpdatingStatus = false,
  isMutatingQuotation = false,
  isUploadingDocument = false,
  downloadingDocumentId = null,
  onEdit,
  onStatusChange,
  onConfirmPickup,
  onMarkInTransit,
  onConfirmDelivery,
  onQuotationFiltersChange,
  onCreateQuotation,
  onUpdateQuotation,
  onSubmitQuotation,
  onSelectQuotation,
  onRejectQuotation,
  onWithdrawQuotation,
  onUploadDocument,
  onDownloadDocument,
}) {
  const [confirmingCancel, setConfirmingCancel] = useState(false);
  const [activeActionForm, setActiveActionForm] = useState(null); // 'pickup' | 'in_transit' | 'deliver'

  // Pickup form state
  const [driverConfirmed, setDriverConfirmed] = useState(true);
  const [pickupNotes, setPickupNotes] = useState('');

  // In-transit form state
  const [transitNotes, setTransitNotes] = useState('');

  // Delivery form state
  const [receiverName, setReceiverName] = useState('');
  const [deliveredAtInput, setDeliveredAtInput] = useState('');
  const [deliveryNotes, setDeliveryNotes] = useState('');
  const [deliveryValidationError, setDeliveryValidationError] = useState(null);
  const [confirmingDeliveryIrreversible, setConfirmingDeliveryIrreversible] = useState(false);

  useEffect(() => {
    setConfirmingCancel(false);
    setActiveActionForm(null);
    setDriverConfirmed(true);
    setPickupNotes('');
    setTransitNotes('');
    setReceiverName('');
    setDeliveredAtInput('');
    setDeliveryNotes('');
    setDeliveryValidationError(null);
    setConfirmingDeliveryIrreversible(false);
  }, [shipment?.id, shipment?.status]);

  if (isLoading) {
    return (
      <aside
        aria-label="Shipment details"
        className="rounded-xl border border-slate-200 bg-white p-6 shadow-xs"
      >
        <p role="status" className="text-sm text-slate-600">
          Loading shipment details...
        </p>
      </aside>
    );
  }

  if (!shipment) {
    return (
      <aside
        aria-label="Shipment details"
        className="rounded-xl border border-slate-200 bg-white p-6 shadow-xs"
      >
        <h2 className="text-base font-semibold text-slate-900">Shipment Details</h2>
        <p className="mt-2 text-sm text-slate-500">
          Select a shipment from the directory to review cargo specifications, execution timeline,
          assigned transport, delivery confirmation, and event history.
        </p>
      </aside>
    );
  }

  const isDraft = shipment.status === 'draft';
  const isPending = shipment.status === 'pending';
  const isAssigned = shipment.status === 'assigned';
  const isPickedUp = shipment.status === 'picked_up';
  const isInTransit = shipment.status === 'in_transit';
  const isDelivered = shipment.status === 'delivered';
  const isCancelled = shipment.status === 'cancelled';

  const canEditShipment = canManage && !isCancelled && !isDelivered;
  const activeOrCompletedAssignment =
    assignments.find((item) => item.status === 'active') ||
    assignments.find((item) => item.status === 'completed') ||
    null;

  const currentStepIndex = EXECUTION_TIMELINE_STEPS.findIndex(
    (step) => step.key === shipment.status,
  );

  function handleReviewDelivery(event) {
    event.preventDefault();
    setDeliveryValidationError(null);
    const cleanedReceiver = receiverName.trim().replace(/\s+/g, ' ');
    if (cleanedReceiver.length < 2 || cleanedReceiver.length > 150) {
      setDeliveryValidationError(
        'Receiver name is required (2 to 150 characters) to confirm delivery.',
      );
      return;
    }
    if (deliveredAtInput.trim()) {
      const parsed = new Date(deliveredAtInput.trim());
      if (Number.isNaN(parsed.getTime())) {
        setDeliveryValidationError('Delivery timestamp must be a valid date and time.');
        return;
      }
    }
    if (deliveryNotes.trim().length > 1000) {
      setDeliveryValidationError('Delivery notes cannot exceed 1000 characters.');
      return;
    }
    setConfirmingDeliveryIrreversible(true);
  }

  async function handleFinalizeDelivery() {
    const cleanedReceiver = receiverName.trim().replace(/\s+/g, ' ');
    const payload = {
      receiverName: cleanedReceiver,
      deliveryNotes: deliveryNotes.trim(),
    };
    if (deliveredAtInput.trim()) {
      payload.deliveredAt = new Date(deliveredAtInput.trim()).toISOString();
    }
    await onConfirmDelivery(shipment.id, payload);
  }

  return (
    <aside
      aria-labelledby="shipment-details-heading"
      className="rounded-xl border border-slate-200 bg-white p-6 shadow-xs"
    >
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <p className="font-mono text-xs font-semibold uppercase tracking-wide text-slate-500">
            {shipment.shipmentNumber}
          </p>
          <h2 id="shipment-details-heading" className="mt-0.5 text-lg font-semibold text-slate-900">
            {shipment.description}
          </h2>
          <div className="mt-2 flex flex-wrap gap-1.5">
            <StatusBadge
              tone={SHIPMENT_STATUS_TONES[shipment.status] || 'neutral'}
              label={SHIPMENT_STATUS_LABELS[shipment.status] || shipment.status}
            />
            <StatusBadge
              tone="neutral"
              label={SHIPMENT_CARGO_TYPE_LABELS[shipment.cargoType] || shipment.cargoType}
            />
          </div>
        </div>

        {canManage && !isCancelled && !isDelivered && (
          <div className="flex flex-wrap gap-2">
            {canEditShipment && (
              <button
                type="button"
                onClick={() => onEdit(shipment)}
                disabled={isUpdatingStatus}
                className="rounded-lg border border-slate-300 bg-white px-3 py-1.5 text-xs font-medium text-slate-700 hover:bg-slate-50 disabled:opacity-60"
              >
                Edit
              </button>
            )}

            {isDraft && (
              <button
                type="button"
                onClick={() => onStatusChange(shipment.id, 'pending')}
                disabled={isUpdatingStatus}
                className="rounded-lg bg-slate-900 px-3 py-1.5 text-xs font-medium text-white hover:bg-slate-800 disabled:opacity-60"
              >
                {isUpdatingStatus ? 'Submitting...' : 'Submit to Pending'}
              </button>
            )}

            {(isDraft || isPending) && (
              <button
                type="button"
                onClick={() => setConfirmingCancel(true)}
                disabled={isUpdatingStatus}
                className="rounded-lg border border-rose-300 bg-white px-3 py-1.5 text-xs font-medium text-rose-700 hover:bg-rose-50 disabled:opacity-60"
              >
                Cancel Shipment
              </button>
            )}

            {isAssigned && (
              <button
                type="button"
                onClick={() =>
                  setActiveActionForm((prev) => (prev === 'pickup' ? null : 'pickup'))
                }
                disabled={isUpdatingStatus}
                className="rounded-lg bg-slate-900 px-3 py-1.5 text-xs font-medium text-white hover:bg-slate-800 disabled:opacity-60"
              >
                Confirm Pickup
              </button>
            )}

            {isPickedUp && (
              <button
                type="button"
                onClick={() =>
                  setActiveActionForm((prev) => (prev === 'in_transit' ? null : 'in_transit'))
                }
                disabled={isUpdatingStatus}
                className="rounded-lg bg-slate-900 px-3 py-1.5 text-xs font-medium text-white hover:bg-slate-800 disabled:opacity-60"
              >
                Mark In Transit
              </button>
            )}

            {isInTransit && (
              <button
                type="button"
                onClick={() =>
                  setActiveActionForm((prev) => (prev === 'deliver' ? null : 'deliver'))
                }
                disabled={isUpdatingStatus}
                className="rounded-lg bg-emerald-700 px-3 py-1.5 text-xs font-medium text-white hover:bg-emerald-800 disabled:opacity-60"
              >
                Confirm Delivery
              </button>
            )}
          </div>
        )}
      </div>

      {/* Execution Timeline */}
      <section aria-label="Execution timeline" className="mt-4 rounded-lg border border-slate-200 bg-slate-50 p-3">
        <p className="text-[11px] font-semibold uppercase tracking-wide text-slate-500">
          Execution Timeline
        </p>
        {isCancelled ? (
          <p className="mt-1.5 text-xs font-medium text-rose-700">
            Cancelled — Cancelled shipments are permanently closed and cannot be edited or
            transitioned.
          </p>
        ) : (
          <ol className="mt-2 grid grid-cols-3 gap-1.5 sm:grid-cols-6">
            {EXECUTION_TIMELINE_STEPS.map((step, index) => {
              const reached = currentStepIndex >= index;
              const isCurrent = step.key === shipment.status;
              return (
                <li
                  key={step.key}
                  aria-current={isCurrent ? 'step' : undefined}
                  className={`rounded-md border px-2 py-1.5 text-center text-[11px] font-medium ${
                    isCurrent
                      ? 'border-slate-900 bg-slate-900 text-white'
                      : reached
                        ? 'border-emerald-200 bg-emerald-50 text-emerald-800'
                        : 'border-slate-200 bg-white text-slate-400'
                  }`}
                >
                  {step.label}
                </li>
              );
            })}
          </ol>
        )}
      </section>

      {isDelivered && (
        <div className="mt-4 rounded-lg border border-emerald-200 bg-emerald-50 p-4 text-xs text-emerald-900">
          <p className="font-semibold">Delivery Completed</p>
          <p className="mt-1">
            Receiver: <span className="font-medium">{shipment.receiverName}</span>
          </p>
          {shipment.deliveredAt && (
            <p className="mt-0.5 text-emerald-800">
              Delivered at: {new Date(shipment.deliveredAt).toLocaleString()}
            </p>
          )}
          {shipment.deliveryNotes && (
            <p className="mt-0.5 text-emerald-800">Notes: {shipment.deliveryNotes}</p>
          )}
        </div>
      )}

      {/* Operational Execution Forms */}
      {canManage && activeActionForm === 'pickup' && isAssigned && (
        <form
          onSubmit={async (event) => {
            event.preventDefault();
            await onConfirmPickup(shipment.id, {
              driverConfirmed,
              notes: pickupNotes.trim(),
            });
          }}
          className="mt-4 space-y-3 rounded-lg border border-slate-200 bg-slate-50 p-4"
        >
          <p className="text-xs font-semibold text-slate-900">Confirm Cargo Pickup</p>
          <label className="flex items-center gap-2 text-xs text-slate-700">
            <input
              type="checkbox"
              checked={driverConfirmed}
              onChange={(event) => setDriverConfirmed(event.target.checked)}
              disabled={isUpdatingStatus}
            />
            Driver confirmed cargo handover at origin
          </label>
          <div>
            <label htmlFor="pickup-notes" className="block text-xs font-medium text-slate-700">
              Pickup Notes (Optional)
            </label>
            <input
              id="pickup-notes"
              type="text"
              maxLength={1000}
              value={pickupNotes}
              onChange={(event) => setPickupNotes(event.target.value)}
              disabled={isUpdatingStatus}
              placeholder="Seal number, pallet count, or dock notes..."
              className="mt-1 w-full rounded-lg border border-slate-300 bg-white px-3 py-1.5 text-xs text-slate-900 focus:border-slate-900 focus:outline-none"
            />
          </div>
          <div className="flex gap-2">
            <button
              type="submit"
              disabled={isUpdatingStatus}
              className="rounded-lg bg-slate-900 px-3 py-1.5 text-xs font-medium text-white hover:bg-slate-800 disabled:opacity-60"
            >
              {isUpdatingStatus ? 'Confirming...' : 'Submit Pickup Confirmation'}
            </button>
            <button
              type="button"
              onClick={() => setActiveActionForm(null)}
              disabled={isUpdatingStatus}
              className="rounded-lg border border-slate-300 bg-white px-3 py-1.5 text-xs font-medium text-slate-700 hover:bg-slate-50"
            >
              Close
            </button>
          </div>
        </form>
      )}

      {canManage && activeActionForm === 'in_transit' && isPickedUp && (
        <form
          onSubmit={async (event) => {
            event.preventDefault();
            await onMarkInTransit(shipment.id, { notes: transitNotes.trim() });
          }}
          className="mt-4 space-y-3 rounded-lg border border-slate-200 bg-slate-50 p-4"
        >
          <p className="text-xs font-semibold text-slate-900">Mark Shipment In Transit</p>
          <div>
            <label htmlFor="transit-notes" className="block text-xs font-medium text-slate-700">
              Operational Notes (Optional)
            </label>
            <input
              id="transit-notes"
              type="text"
              maxLength={1000}
              value={transitNotes}
              onChange={(event) => setTransitNotes(event.target.value)}
              disabled={isUpdatingStatus}
              placeholder="Dispatch departure confirmation or checkpoint note..."
              className="mt-1 w-full rounded-lg border border-slate-300 bg-white px-3 py-1.5 text-xs text-slate-900 focus:border-slate-900 focus:outline-none"
            />
          </div>
          <div className="flex gap-2">
            <button
              type="submit"
              disabled={isUpdatingStatus}
              className="rounded-lg bg-slate-900 px-3 py-1.5 text-xs font-medium text-white hover:bg-slate-800 disabled:opacity-60"
            >
              {isUpdatingStatus ? 'Updating...' : 'Confirm In Transit'}
            </button>
            <button
              type="button"
              onClick={() => setActiveActionForm(null)}
              disabled={isUpdatingStatus}
              className="rounded-lg border border-slate-300 bg-white px-3 py-1.5 text-xs font-medium text-slate-700 hover:bg-slate-50"
            >
              Close
            </button>
          </div>
        </form>
      )}

      {canManage && activeActionForm === 'deliver' && isInTransit && (
        <div className="mt-4 rounded-lg border border-emerald-200 bg-emerald-50 p-4">
          <p className="text-xs font-semibold text-emerald-950">Delivery Confirmation</p>
          {deliveryValidationError && (
            <p role="alert" className="mt-2 text-xs font-medium text-rose-700">
              {deliveryValidationError}
            </p>
          )}

          {!confirmingDeliveryIrreversible ? (
            <form onSubmit={handleReviewDelivery} className="mt-3 space-y-3" noValidate>
              <div>
                <label
                  htmlFor="delivery-receiver-name"
                  className="block text-xs font-medium text-slate-800"
                >
                  Receiver Name *
                </label>
                <input
                  id="delivery-receiver-name"
                  type="text"
                  value={receiverName}
                  onChange={(event) => setReceiverName(event.target.value)}
                  disabled={isUpdatingStatus}
                  placeholder="Full name of authorized consignee receiver"
                  className="mt-1 w-full rounded-lg border border-slate-300 bg-white px-3 py-1.5 text-xs text-slate-900 focus:border-slate-900 focus:outline-none"
                />
              </div>

              <div>
                <label
                  htmlFor="delivery-timestamp"
                  className="block text-xs font-medium text-slate-800"
                >
                  Delivery Date &amp; Time (Optional, defaults to now)
                </label>
                <input
                  id="delivery-timestamp"
                  type="datetime-local"
                  value={deliveredAtInput}
                  onChange={(event) => setDeliveredAtInput(event.target.value)}
                  disabled={isUpdatingStatus}
                  className="mt-1 w-full rounded-lg border border-slate-300 bg-white px-3 py-1.5 text-xs text-slate-900 focus:border-slate-900 focus:outline-none"
                />
              </div>

              <div>
                <label
                  htmlFor="delivery-notes"
                  className="block text-xs font-medium text-slate-800"
                >
                  Delivery Notes (Optional)
                </label>
                <textarea
                  id="delivery-notes"
                  rows={2}
                  maxLength={1000}
                  value={deliveryNotes}
                  onChange={(event) => setDeliveryNotes(event.target.value)}
                  disabled={isUpdatingStatus}
                  placeholder="Condition notes, dock reference, or handoff remarks..."
                  className="mt-1 w-full rounded-lg border border-slate-300 bg-white px-3 py-1.5 text-xs text-slate-900 focus:border-slate-900 focus:outline-none"
                />
              </div>

              <div className="flex gap-2">
                <button
                  type="submit"
                  disabled={isUpdatingStatus}
                  className="rounded-lg bg-emerald-700 px-3 py-1.5 text-xs font-medium text-white hover:bg-emerald-800 disabled:opacity-60"
                >
                  Review &amp; Confirm Delivery
                </button>
                <button
                  type="button"
                  onClick={() => setActiveActionForm(null)}
                  disabled={isUpdatingStatus}
                  className="rounded-lg border border-slate-300 bg-white px-3 py-1.5 text-xs font-medium text-slate-700 hover:bg-slate-50"
                >
                  Close
                </button>
              </div>
            </form>
          ) : (
            <div role="region" aria-label="Confirm irreversible delivery" className="mt-3 space-y-2">
              <p className="text-xs font-medium text-emerald-950">
                Finalize delivery of {shipment.shipmentNumber} to {receiverName.trim()}?
              </p>
              <p className="text-xs text-emerald-900">
                This action is irreversible: the shipment will be marked delivered, its active
                assignment completed, and its operational vehicle released.
              </p>
              <div className="flex gap-2 pt-1">
                <button
                  type="button"
                  onClick={handleFinalizeDelivery}
                  disabled={isUpdatingStatus}
                  className="rounded-lg bg-emerald-700 px-3 py-1.5 text-xs font-medium text-white hover:bg-emerald-800 disabled:opacity-60"
                >
                  {isUpdatingStatus ? 'Completing...' : 'Finalize Delivery'}
                </button>
                <button
                  type="button"
                  onClick={() => setConfirmingDeliveryIrreversible(false)}
                  disabled={isUpdatingStatus}
                  className="rounded-lg border border-slate-300 bg-white px-3 py-1.5 text-xs font-medium text-slate-700 hover:bg-slate-50"
                >
                  Back
                </button>
              </div>
            </div>
          )}
        </div>
      )}

      {confirmingCancel && canManage && (isDraft || isPending) && (
        <div
          role="region"
          aria-label="Confirm shipment cancellation"
          className="mt-4 rounded-lg border border-rose-200 bg-rose-50 p-4 text-sm text-rose-900"
        >
          <p className="font-medium">Cancel shipment {shipment.shipmentNumber}?</p>
          <p className="mt-1 text-xs text-rose-800">
            Cancelled shipments remain visible for audit history, but can no longer be edited or
            submitted.
          </p>
          <div className="mt-3 flex gap-2">
            <button
              type="button"
              onClick={async () => {
                await onStatusChange(shipment.id, 'cancelled');
                setConfirmingCancel(false);
              }}
              disabled={isUpdatingStatus}
              className="rounded-lg bg-rose-700 px-3 py-1.5 text-xs font-medium text-white hover:bg-rose-800 disabled:opacity-60"
            >
              {isUpdatingStatus ? 'Cancelling...' : 'Confirm cancellation'}
            </button>
            <button
              type="button"
              onClick={() => setConfirmingCancel(false)}
              disabled={isUpdatingStatus}
              className="rounded-lg border border-slate-300 bg-white px-3 py-1.5 text-xs font-medium text-slate-700 hover:bg-slate-50 disabled:opacity-60"
            >
              Keep shipment
            </button>
          </div>
        </div>
      )}

      {!canManage && (
        <p className="mt-4 rounded-lg border border-slate-200 bg-slate-50 px-3 py-2 text-xs text-slate-600">
          Read-only access: viewers can inspect shipments, while dispatchers, operations managers,
          admins, and owners can create, edit, and update shipment statuses.
        </p>
      )}

      {/* Assigned Provider, Vehicle, and Driver Summary */}
      {activeOrCompletedAssignment && (
        <section
          aria-label="Assigned transport"
          className="mt-5 rounded-lg border border-slate-200 bg-slate-50 p-3 text-xs"
        >
          <p className="font-semibold uppercase tracking-wide text-slate-600">
            {activeOrCompletedAssignment.status === 'active'
              ? 'Active Transport Assignment'
              : 'Completed Transport Assignment'}
          </p>
          <p className="mt-1 text-slate-800">
            <span className="font-medium">Provider:</span>{' '}
            {activeOrCompletedAssignment.transportProvider?.name}
          </p>
          <p className="mt-0.5 text-slate-800">
            <span className="font-medium">Vehicle:</span>{' '}
            {activeOrCompletedAssignment.vehicle?.registrationNumber} &bull;{' '}
            <span className="font-medium">Driver:</span>{' '}
            {activeOrCompletedAssignment.driver?.fullName} (
            {activeOrCompletedAssignment.driver?.phone})
          </p>
        </section>
      )}

      <dl className="mt-5 space-y-3 text-sm">
        <div>
          <dt className="text-xs font-medium uppercase tracking-wide text-slate-500">Weight</dt>
          <dd className="mt-0.5 font-medium text-slate-900">
            {formatWeightDisplay(shipment.weightKg)}
          </dd>
        </div>

        <div className="grid gap-3 sm:grid-cols-2">
          <div>
            <dt className="text-xs font-medium uppercase tracking-wide text-slate-500">Origin</dt>
            <dd className="mt-0.5 text-slate-900">
              <p className="font-medium">{shipment.origin?.city}</p>
              <p className="text-xs text-slate-600">{shipment.origin?.address}</p>
              {shipment.origin?.region && (
                <p className="text-xs text-slate-500">{shipment.origin.region}</p>
              )}
            </dd>
          </div>
          <div>
            <dt className="text-xs font-medium uppercase tracking-wide text-slate-500">
              Destination
            </dt>
            <dd className="mt-0.5 text-slate-900">
              <p className="font-medium">{shipment.destination?.city}</p>
              <p className="text-xs text-slate-600">{shipment.destination?.address}</p>
              {shipment.destination?.region && (
                <p className="text-xs text-slate-500">{shipment.destination.region}</p>
              )}
            </dd>
          </div>
        </div>

        <div className="grid gap-3 sm:grid-cols-2">
          <div>
            <dt className="text-xs font-medium uppercase tracking-wide text-slate-500">
              Pickup Date
            </dt>
            <dd className="mt-0.5 text-slate-900">{shipment.pickupDate}</dd>
          </div>
          <div>
            <dt className="text-xs font-medium uppercase tracking-wide text-slate-500">
              Expected Delivery Date
            </dt>
            <dd className="mt-0.5 text-slate-900">{shipment.expectedDeliveryDate}</dd>
          </div>
        </div>

        <div>
          <dt className="text-xs font-medium uppercase tracking-wide text-slate-500">Notes</dt>
          <dd className="mt-0.5 whitespace-pre-wrap text-slate-700">
            {shipment.notes || 'No handling notes recorded.'}
          </dd>
        </div>
      </dl>

      {/* Event History */}
      <section aria-labelledby="shipment-event-history-heading" className="mt-6 border-t border-slate-200 pt-4">
        <h3
          id="shipment-event-history-heading"
          className="text-xs font-semibold uppercase tracking-wide text-slate-600"
        >
          Event History ({events.length})
        </h3>
        {isLoadingEvents ? (
          <p className="mt-2 text-xs text-slate-500">Loading event history...</p>
        ) : events.length === 0 ? (
          <p className="mt-2 text-xs text-slate-500">No lifecycle events recorded yet.</p>
        ) : (
          <ol className="mt-2 space-y-2">
            {events.map((evt) => (
              <li
                key={evt.id}
                className="rounded-lg border border-slate-200 bg-slate-50 px-3 py-2 text-xs text-slate-700"
              >
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <span className="font-semibold text-slate-900">{evt.description}</span>
                  <span className="font-mono text-[11px] text-slate-500">{evt.newStatus}</span>
                </div>
                <p className="mt-1 text-[11px] text-slate-500">
                  {evt.occurredAt ? new Date(evt.occurredAt).toLocaleString() : '—'}
                  {evt.recordedBy?.fullName ? ` • By ${evt.recordedBy.fullName}` : ''}
                </p>
                {evt.metadata?.notes && (
                  <p className="mt-1 text-slate-600">Notes: {evt.metadata.notes}</p>
                )}
                {evt.metadata?.deliveryNotes && (
                  <p className="mt-1 text-slate-600">Delivery note: {evt.metadata.deliveryNotes}</p>
                )}
              </li>
            ))}
          </ol>
        )}
      </section>

      {/* Assignment History */}
      <section aria-labelledby="shipment-assignment-history-heading" className="mt-6 border-t border-slate-200 pt-4">
        <h3
          id="shipment-assignment-history-heading"
          className="text-xs font-semibold uppercase tracking-wide text-slate-600"
        >
          Assignment History ({assignments.length})
        </h3>
        {isLoadingAssignments ? (
          <p className="mt-2 text-xs text-slate-500">Loading assignment history...</p>
        ) : assignments.length === 0 ? (
          <p className="mt-2 text-xs text-slate-500">
            No transport assignments recorded for this shipment yet.
          </p>
        ) : (
          <ul className="mt-2 space-y-2">
            {assignments.map((assignment) => (
              <li
                key={assignment.id}
                className="rounded-lg border border-slate-200 bg-slate-50 px-3 py-2 text-xs text-slate-700"
              >
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <span className="font-semibold text-slate-900">
                    {assignment.transportProvider?.name || 'Provider'}
                  </span>
                  <StatusBadge
                    tone={assignment.status === 'active' ? 'success' : 'neutral'}
                    label={assignment.status}
                  />
                </div>
                <p className="mt-1 text-slate-600">
                  Vehicle: {assignment.vehicle?.registrationNumber || '—'} &bull; Driver:{' '}
                  {assignment.driver?.fullName || '—'}
                </p>
                {assignment.cancellationReason && (
                  <p className="mt-1 text-slate-500">Reason: {assignment.cancellationReason}</p>
                )}
              </li>
            ))}
          </ul>
        )}
      </section>

      <ShipmentQuotationsSection
        shipment={shipment}
        quotations={quotations}
        providers={providers}
        filters={quotationFilters}
        isLoading={isLoadingQuotations}
        canManage={canManage}
        isMutating={isMutatingQuotation}
        onFiltersChange={onQuotationFiltersChange}
        onCreateQuotation={onCreateQuotation}
        onUpdateQuotation={onUpdateQuotation}
        onSubmitQuotation={onSubmitQuotation}
        onSelectQuotation={onSelectQuotation}
        onRejectQuotation={onRejectQuotation}
        onWithdrawQuotation={onWithdrawQuotation}
      />

      <ShipmentDocumentsSection
        shipment={shipment}
        documents={documents}
        isLoading={isLoadingDocuments}
        canManage={canManage}
        isUploading={isUploadingDocument}
        downloadingDocumentId={downloadingDocumentId}
        onUploadDocument={onUploadDocument}
        onDownloadDocument={onDownloadDocument}
      />
    </aside>
  );
}
