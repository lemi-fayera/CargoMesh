import { useEffect, useState } from 'react';
import { formatQuotationAmount } from '../../constants/quotations.js';
import { formatWeightDisplay } from '../../constants/shipments.js';
import { formatCapacityDisplay, VEHICLE_TYPE_LABELS } from '../../constants/vehicles.js';
import { StatusBadge } from '../StatusBadge.jsx';

export function AssignmentDetailsPanel({
  assignment,
  isLoading = false,
  canManage = false,
  isCancelling = false,
  onCancelAssignment,
}) {
  const [confirmingCancel, setConfirmingCancel] = useState(false);
  const [cancellationReason, setCancellationReason] = useState('');

  useEffect(() => {
    setConfirmingCancel(false);
    setCancellationReason('');
  }, [assignment?.id, assignment?.status]);

  if (isLoading) {
    return (
      <aside
        aria-label="Assignment details"
        className="rounded-xl border border-slate-200 bg-white p-6 shadow-xs"
      >
        <p role="status" className="text-sm text-slate-600">
          Loading assignment details...
        </p>
      </aside>
    );
  }

  if (!assignment) {
    return (
      <aside
        aria-label="Assignment details"
        className="rounded-xl border border-slate-200 bg-white p-6 shadow-xs"
      >
        <h2 className="text-base font-semibold text-slate-900">Assignment Details</h2>
        <p className="mt-2 text-sm text-slate-500">
          Select an assignment from the directory to review the linked shipment, transport
          provider, vehicle availability sync, driver credentials, and cancellation controls.
        </p>
      </aside>
    );
  }

  const isActive = assignment.status === 'active';

  return (
    <aside
      aria-labelledby="assignment-details-heading"
      className="rounded-xl border border-slate-200 bg-white p-6 shadow-xs"
    >
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <p className="font-mono text-xs font-semibold uppercase tracking-wide text-slate-500">
            {assignment.shipment?.shipmentNumber || 'Shipment Assignment'}
          </p>
          <h2
            id="assignment-details-heading"
            className="mt-0.5 text-lg font-semibold text-slate-900"
          >
            {assignment.shipment?.description || 'Assigned Transport'}
          </h2>
          <div className="mt-2 flex flex-wrap gap-1.5">
            <StatusBadge
              tone={isActive ? 'success' : 'neutral'}
              label={assignment.status}
            />
          </div>
        </div>

        {canManage && isActive && (
          <button
            type="button"
            onClick={() => setConfirmingCancel(true)}
            disabled={isCancelling}
            className="rounded-lg border border-rose-300 bg-white px-3 py-1.5 text-xs font-medium text-rose-700 hover:bg-rose-50 disabled:opacity-60"
          >
            Cancel Assignment
          </button>
        )}
      </div>

      {confirmingCancel && canManage && isActive && (
        <div
          role="region"
          aria-label="Confirm assignment cancellation"
          className="mt-4 rounded-lg border border-rose-200 bg-rose-50 p-4 text-sm text-rose-900"
        >
          <p className="font-medium">
            Cancel assignment for {assignment.shipment?.shipmentNumber || 'this shipment'}?
          </p>
          <p className="mt-1 text-xs text-rose-800">
            This preserves the historical record and releases vehicle{' '}
            {assignment.vehicle?.registrationNumber} if it remains operational.
          </p>
          <div className="mt-3">
            <label
              htmlFor="assignment-cancellation-reason"
              className="block text-xs font-medium text-rose-900"
            >
              Cancellation Reason (Optional)
            </label>
            <input
              id="assignment-cancellation-reason"
              type="text"
              maxLength={500}
              value={cancellationReason}
              onChange={(event) => setCancellationReason(event.target.value)}
              disabled={isCancelling}
              placeholder="e.g. Reassigning to another vehicle"
              className="mt-1 w-full rounded-lg border border-rose-300 bg-white px-3 py-1.5 text-xs text-slate-900 focus:border-rose-700 focus:outline-none"
            />
          </div>
          <div className="mt-3 flex gap-2">
            <button
              type="button"
              onClick={async () => {
                await onCancelAssignment(assignment.id, {
                  cancellationReason: cancellationReason.trim(),
                });
                setConfirmingCancel(false);
              }}
              disabled={isCancelling}
              className="rounded-lg bg-rose-700 px-3 py-1.5 text-xs font-medium text-white hover:bg-rose-800 disabled:opacity-60"
            >
              {isCancelling ? 'Cancelling...' : 'Confirm cancellation'}
            </button>
            <button
              type="button"
              onClick={() => setConfirmingCancel(false)}
              disabled={isCancelling}
              className="rounded-lg border border-slate-300 bg-white px-3 py-1.5 text-xs font-medium text-slate-700 hover:bg-slate-50 disabled:opacity-60"
            >
              Keep assignment
            </button>
          </div>
        </div>
      )}

      {!canManage && (
        <p className="mt-4 rounded-lg border border-slate-200 bg-slate-50 px-3 py-2 text-xs text-slate-600">
          Read-only access: viewers can inspect assignments, while dispatchers, operations managers,
          admins, and owners can create and cancel assignments.
        </p>
      )}

      <dl className="mt-5 space-y-3 text-sm">
        <div>
          <dt className="text-xs font-medium uppercase tracking-wide text-slate-500">
            Shipment Route &amp; Cargo
          </dt>
          <dd className="mt-0.5 text-slate-900">
            <p className="font-medium">
              {assignment.shipment?.origin?.city} &rarr; {assignment.shipment?.destination?.city}
            </p>
            <p className="text-xs text-slate-600">
              Weight: {formatWeightDisplay(assignment.shipment?.weightKg)} &bull; Pickup{' '}
              {assignment.shipment?.pickupDate}
            </p>
          </dd>
        </div>

        <div>
          <dt className="text-xs font-medium uppercase tracking-wide text-slate-500">
            Transport Provider
          </dt>
          <dd className="mt-0.5 flex flex-wrap items-center gap-2 text-slate-900">
            <span>{assignment.transportProvider?.name || 'Unknown provider'}</span>
            {assignment.transportProvider?.status === 'inactive' && (
              <StatusBadge tone="warning" label="provider inactive" />
            )}
          </dd>
        </div>

        <div>
          <dt className="text-xs font-medium uppercase tracking-wide text-slate-500">Vehicle</dt>
          <dd className="mt-0.5 text-slate-900">
            <p className="font-medium">
              {assignment.vehicle?.registrationNumber}{' '}
              <span className="font-normal text-slate-600">
                (
                {VEHICLE_TYPE_LABELS[assignment.vehicle?.vehicleType] ||
                  assignment.vehicle?.vehicleType}
                , {formatCapacityDisplay(assignment.vehicle?.capacityKg)})
              </span>
            </p>
            <p className="text-xs text-slate-500">
              Status: {assignment.vehicle?.operationalStatus} &bull;{' '}
              {assignment.vehicle?.availabilityStatus}
            </p>
          </dd>
        </div>

        <div>
          <dt className="text-xs font-medium uppercase tracking-wide text-slate-500">Driver</dt>
          <dd className="mt-0.5 text-slate-900">
            <p className="font-medium">{assignment.driver?.fullName}</p>
            <p className="text-xs text-slate-600">
              Licence {assignment.driver?.licenseNumber} ({assignment.driver?.licenseClass}) &bull;{' '}
              {assignment.driver?.phone}
            </p>
          </dd>
        </div>

        {assignment.selectedQuotation && (
          <div>
            <dt className="text-xs font-medium uppercase tracking-wide text-slate-500">
              Selected Quotation
            </dt>
            <dd className="mt-0.5 text-sm font-medium text-emerald-800">
              {formatQuotationAmount(
                assignment.selectedQuotation.quotedAmount,
                assignment.selectedQuotation.currency,
              )}
            </dd>
            <dd className="text-xs text-slate-600">
              Transit: {assignment.selectedQuotation.estimatedTransitDays} day(s) &bull; Valid until{' '}
              {assignment.selectedQuotation.validUntil}
            </dd>
          </div>
        )}

        <div>
          <dt className="text-xs font-medium uppercase tracking-wide text-slate-500">
            Assigned At
          </dt>
          <dd className="mt-0.5 text-xs text-slate-700">
            {assignment.assignedAt ? new Date(assignment.assignedAt).toLocaleString() : '—'}
          </dd>
        </div>

        {!isActive && (
          <div>
            <dt className="text-xs font-medium uppercase tracking-wide text-slate-500">
              Cancellation Audit
            </dt>
            <dd className="mt-0.5 text-xs text-slate-700">
              <p>
                Cancelled:{' '}
                {assignment.cancelledAt
                  ? new Date(assignment.cancelledAt).toLocaleString()
                  : 'Recorded'}
              </p>
              <p className="mt-0.5 text-slate-600">
                Reason: {assignment.cancellationReason || 'No cancellation reason recorded.'}
              </p>
            </dd>
          </div>
        )}
      </dl>
    </aside>
  );
}
