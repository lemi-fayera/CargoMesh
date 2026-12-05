import { useEffect, useState } from 'react';
import { formatCapacityDisplay, VEHICLE_TYPE_LABELS } from '../../constants/vehicles.js';
import { StatusBadge } from '../StatusBadge.jsx';

const OPERATIONAL_TONES = {
  operational: 'success',
  maintenance: 'warning',
  retired: 'error',
};

export function VehicleDetailsPanel({
  vehicle,
  isLoading = false,
  canManage = false,
  isUpdatingStatus = false,
  onEdit,
  onStatusChange,
}) {
  const [confirmingRetire, setConfirmingRetire] = useState(false);

  useEffect(() => {
    setConfirmingRetire(false);
  }, [vehicle?.id, vehicle?.operationalStatus]);

  if (isLoading) {
    return (
      <aside
        aria-label="Vehicle details"
        className="rounded-xl border border-slate-200 bg-white p-6 shadow-xs"
      >
        <p role="status" className="text-sm text-slate-600">
          Loading vehicle details...
        </p>
      </aside>
    );
  }

  if (!vehicle) {
    return (
      <aside
        aria-label="Vehicle details"
        className="rounded-xl border border-slate-200 bg-white p-6 shadow-xs"
      >
        <h2 className="text-base font-semibold text-slate-900">Vehicle Details</h2>
        <p className="mt-2 text-sm text-slate-500">
          Select a vehicle from the directory to view capacity, transport provider association, and
          status controls.
        </p>
      </aside>
    );
  }

  const isOperational = vehicle.operationalStatus === 'operational';
  const isMaintenance = vehicle.operationalStatus === 'maintenance';
  const isRetired = vehicle.operationalStatus === 'retired';
  const isAvailable = vehicle.availabilityStatus === 'available';

  return (
    <aside
      aria-labelledby="vehicle-details-heading"
      className="rounded-xl border border-slate-200 bg-white p-6 shadow-xs"
    >
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <h2 id="vehicle-details-heading" className="text-lg font-semibold text-slate-900">
            {vehicle.registrationNumber}
          </h2>
          <p className="text-xs text-slate-500">
            {VEHICLE_TYPE_LABELS[vehicle.vehicleType] || vehicle.vehicleType}
          </p>
          <div className="mt-2 flex flex-wrap gap-1.5">
            <StatusBadge
              tone={OPERATIONAL_TONES[vehicle.operationalStatus] || 'neutral'}
              label={vehicle.operationalStatus}
            />
            <StatusBadge
              tone={isAvailable ? 'success' : 'warning'}
              label={vehicle.availabilityStatus}
            />
          </div>
        </div>

        {canManage && (
          <div className="flex flex-wrap gap-2">
            <button
              type="button"
              onClick={() => onEdit(vehicle)}
              disabled={isUpdatingStatus}
              className="rounded-lg border border-slate-300 bg-white px-3 py-1.5 text-xs font-medium text-slate-700 hover:bg-slate-50 disabled:opacity-60"
            >
              Edit
            </button>

            {isOperational && (
              <button
                type="button"
                onClick={() =>
                  onStatusChange(vehicle.id, {
                    availabilityStatus: isAvailable ? 'unavailable' : 'available',
                  })
                }
                disabled={isUpdatingStatus}
                className="rounded-lg border border-slate-300 bg-white px-3 py-1.5 text-xs font-medium text-slate-700 hover:bg-slate-50 disabled:opacity-60"
              >
                {isAvailable ? 'Mark Unavailable' : 'Mark Available'}
              </button>
            )}

            {isOperational && (
              <button
                type="button"
                onClick={() =>
                  onStatusChange(vehicle.id, { operationalStatus: 'maintenance' })
                }
                disabled={isUpdatingStatus}
                className="rounded-lg border border-amber-300 bg-white px-3 py-1.5 text-xs font-medium text-amber-800 hover:bg-amber-50 disabled:opacity-60"
              >
                Send to Maintenance
              </button>
            )}

            {(isMaintenance || isRetired) && (
              <button
                type="button"
                onClick={() =>
                  onStatusChange(vehicle.id, { operationalStatus: 'operational' })
                }
                disabled={isUpdatingStatus}
                className="rounded-lg border border-emerald-300 bg-white px-3 py-1.5 text-xs font-medium text-emerald-700 hover:bg-emerald-50 disabled:opacity-60"
              >
                Restore to Operational
              </button>
            )}

            {!isRetired && (
              <button
                type="button"
                onClick={() => setConfirmingRetire(true)}
                disabled={isUpdatingStatus || confirmingRetire}
                className="rounded-lg border border-rose-300 bg-white px-3 py-1.5 text-xs font-medium text-rose-700 hover:bg-rose-50 disabled:opacity-60"
              >
                Retire Vehicle
              </button>
            )}
          </div>
        )}
      </div>

      {canManage && confirmingRetire && !isRetired && (
        <div
          role="region"
          aria-label="Confirm vehicle retirement"
          className="mt-4 rounded-lg border border-rose-200 bg-rose-50 p-4 text-sm text-rose-900"
        >
          <p className="font-medium">Retire vehicle {vehicle.registrationNumber}?</p>
          <p className="mt-1 text-xs text-rose-800">
            Retired vehicles become unavailable and cannot be assigned to future shipments unless
            explicitly restored to operational status.
          </p>
          <div className="mt-3 flex gap-2">
            <button
              type="button"
              onClick={async () => {
                await onStatusChange(vehicle.id, { operationalStatus: 'retired' });
                setConfirmingRetire(false);
              }}
              disabled={isUpdatingStatus}
              className="rounded-lg bg-rose-700 px-3 py-1.5 text-xs font-medium text-white hover:bg-rose-800 disabled:opacity-60"
            >
              {isUpdatingStatus ? 'Retiring...' : 'Confirm retirement'}
            </button>
            <button
              type="button"
              onClick={() => setConfirmingRetire(false)}
              disabled={isUpdatingStatus}
              className="rounded-lg border border-slate-300 bg-white px-3 py-1.5 text-xs font-medium text-slate-700 hover:bg-slate-50 disabled:opacity-60"
            >
              Cancel
            </button>
          </div>
        </div>
      )}

      {!canManage && (
        <p className="mt-4 rounded-lg border border-slate-200 bg-slate-50 px-3 py-2 text-xs text-slate-600">
          Read-only access: your role can view fleet records, while owners, admins, and operations
          managers can register, edit, or update vehicle statuses.
        </p>
      )}

      <dl className="mt-5 space-y-3 text-sm">
        <div>
          <dt className="text-xs font-medium uppercase tracking-wide text-slate-500">
            Transport Provider
          </dt>
          <dd className="mt-0.5 flex flex-wrap items-center gap-2 text-slate-900">
            <span>{vehicle.transportProvider?.name || 'Unknown provider'}</span>
            {vehicle.transportProvider?.status === 'inactive' && (
              <StatusBadge tone="warning" label="provider inactive" />
            )}
          </dd>
        </div>

        <div>
          <dt className="text-xs font-medium uppercase tracking-wide text-slate-500">Capacity</dt>
          <dd className="mt-0.5 font-medium text-slate-900">
            {formatCapacityDisplay(vehicle.capacityKg)}
          </dd>
        </div>

        <div className="grid gap-3 sm:grid-cols-3">
          <div>
            <dt className="text-xs font-medium uppercase tracking-wide text-slate-500">Make</dt>
            <dd className="mt-0.5 text-slate-900">{vehicle.make || '—'}</dd>
          </div>
          <div>
            <dt className="text-xs font-medium uppercase tracking-wide text-slate-500">Model</dt>
            <dd className="mt-0.5 text-slate-900">{vehicle.model || '—'}</dd>
          </div>
          <div>
            <dt className="text-xs font-medium uppercase tracking-wide text-slate-500">Year</dt>
            <dd className="mt-0.5 text-slate-900">{vehicle.manufactureYear || '—'}</dd>
          </div>
        </div>

        <div>
          <dt className="text-xs font-medium uppercase tracking-wide text-slate-500">Notes</dt>
          <dd className="mt-0.5 whitespace-pre-wrap text-slate-700">
            {vehicle.notes || 'No notes recorded.'}
          </dd>
        </div>
      </dl>
    </aside>
  );
}
