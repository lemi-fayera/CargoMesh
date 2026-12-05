import { useEffect, useState } from 'react';
import { StatusBadge } from '../StatusBadge.jsx';

const STATUS_TONES = {
  active: 'success',
  inactive: 'neutral',
};

export function DriverDetailsPanel({
  driver,
  isLoading = false,
  canManage = false,
  isUpdatingStatus = false,
  onEdit,
  onStatusChange,
}) {
  const [confirmingDeactivate, setConfirmingDeactivate] = useState(false);

  useEffect(() => {
    setConfirmingDeactivate(false);
  }, [driver?.id, driver?.status]);

  if (isLoading) {
    return (
      <aside
        aria-label="Driver details"
        className="rounded-xl border border-slate-200 bg-white p-6 shadow-xs"
      >
        <p role="status" className="text-sm text-slate-600">
          Loading driver details...
        </p>
      </aside>
    );
  }

  if (!driver) {
    return (
      <aside
        aria-label="Driver details"
        className="rounded-xl border border-slate-200 bg-white p-6 shadow-xs"
      >
        <h2 className="text-base font-semibold text-slate-900">Driver Details</h2>
        <p className="mt-2 text-sm text-slate-500">
          Select a driver from the directory to review licence credentials, contact details,
          transport provider affiliation, and status controls.
        </p>
      </aside>
    );
  }

  const isActive = driver.status === 'active';

  return (
    <aside
      aria-labelledby="driver-details-heading"
      className="rounded-xl border border-slate-200 bg-white p-6 shadow-xs"
    >
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <h2 id="driver-details-heading" className="text-lg font-semibold text-slate-900">
            {driver.fullName}
          </h2>
          <p className="text-xs text-slate-500">
            Licence {driver.licenseNumber} &bull; {driver.licenseClass}
          </p>
          <div className="mt-2 flex flex-wrap gap-1.5">
            <StatusBadge
              tone={STATUS_TONES[driver.status] || 'neutral'}
              label={driver.status}
            />
            {driver.isLicenseExpired && <StatusBadge tone="error" label="Expired licence" />}
          </div>
        </div>

        {canManage && (
          <div className="flex flex-wrap gap-2">
            <button
              type="button"
              onClick={() => onEdit(driver)}
              disabled={isUpdatingStatus}
              className="rounded-lg border border-slate-300 bg-white px-3 py-1.5 text-xs font-medium text-slate-700 hover:bg-slate-50 disabled:opacity-60"
            >
              Edit
            </button>

            {isActive ? (
              <button
                type="button"
                onClick={() => setConfirmingDeactivate(true)}
                disabled={isUpdatingStatus}
                className="rounded-lg border border-rose-300 bg-white px-3 py-1.5 text-xs font-medium text-rose-700 hover:bg-rose-50 disabled:opacity-60"
              >
                Deactivate
              </button>
            ) : (
              <button
                type="button"
                onClick={() => onStatusChange(driver.id, 'active')}
                disabled={isUpdatingStatus}
                className="rounded-lg bg-emerald-700 px-3 py-1.5 text-xs font-medium text-white hover:bg-emerald-800 disabled:opacity-60"
              >
                {isUpdatingStatus ? 'Updating...' : 'Reactivate'}
              </button>
            )}
          </div>
        )}
      </div>

      {driver.isLicenseExpired && (
        <div
          role="alert"
          className="mt-4 rounded-lg border border-amber-200 bg-amber-50 px-4 py-3 text-xs text-amber-900"
        >
          <p className="font-semibold">Licence expired on {driver.licenseExpiryDate}</p>
          <p className="mt-0.5 text-amber-800">
            This driver remains in the directory for audit visibility, but cannot be assigned to
            shipments until a renewed expiry date is recorded.
          </p>
        </div>
      )}

      {confirmingDeactivate && canManage && (
        <div
          role="region"
          aria-label="Confirm driver deactivation"
          className="mt-4 rounded-lg border border-rose-200 bg-rose-50 p-4 text-sm text-rose-900"
        >
          <p className="font-medium">Deactivate driver {driver.fullName}?</p>
          <p className="mt-1 text-xs text-rose-800">
            Inactive drivers remain readable for historical records, but cannot be assigned to new
            shipments unless reactivated.
          </p>
          <div className="mt-3 flex gap-2">
            <button
              type="button"
              onClick={async () => {
                await onStatusChange(driver.id, 'inactive');
                setConfirmingDeactivate(false);
              }}
              disabled={isUpdatingStatus}
              className="rounded-lg bg-rose-700 px-3 py-1.5 text-xs font-medium text-white hover:bg-rose-800 disabled:opacity-60"
            >
              {isUpdatingStatus ? 'Deactivating...' : 'Confirm deactivation'}
            </button>
            <button
              type="button"
              onClick={() => setConfirmingDeactivate(false)}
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
          Read-only access: your role can view driver records, while owners, admins, and operations
          managers can register, edit, or update driver statuses.
        </p>
      )}

      <dl className="mt-5 space-y-3 text-sm">
        <div>
          <dt className="text-xs font-medium uppercase tracking-wide text-slate-500">
            Transport Provider
          </dt>
          <dd className="mt-0.5 flex flex-wrap items-center gap-2 text-slate-900">
            <span>{driver.transportProvider?.name || 'Unknown provider'}</span>
            {driver.transportProvider?.status === 'inactive' && (
              <StatusBadge tone="warning" label="provider inactive" />
            )}
          </dd>
        </div>

        <div className="grid gap-3 sm:grid-cols-2">
          <div>
            <dt className="text-xs font-medium uppercase tracking-wide text-slate-500">Phone</dt>
            <dd className="mt-0.5 text-slate-900">{driver.phone}</dd>
          </div>
          <div>
            <dt className="text-xs font-medium uppercase tracking-wide text-slate-500">Email</dt>
            <dd className="mt-0.5 break-all text-slate-900">{driver.email || '—'}</dd>
          </div>
        </div>

        <div className="grid gap-3 sm:grid-cols-2">
          <div>
            <dt className="text-xs font-medium uppercase tracking-wide text-slate-500">
              Licence Number
            </dt>
            <dd className="mt-0.5 font-medium text-slate-900">{driver.licenseNumber}</dd>
          </div>
          <div>
            <dt className="text-xs font-medium uppercase tracking-wide text-slate-500">
              Licence Class
            </dt>
            <dd className="mt-0.5 text-slate-900">{driver.licenseClass}</dd>
          </div>
        </div>

        <div>
          <dt className="text-xs font-medium uppercase tracking-wide text-slate-500">
            Licence Expiry Date
          </dt>
          <dd className="mt-0.5 text-slate-900">
            {driver.licenseExpiryDate}{' '}
            {driver.isLicenseExpired ? '(Expired)' : '(Valid)'}
          </dd>
        </div>

        <div>
          <dt className="text-xs font-medium uppercase tracking-wide text-slate-500">Notes</dt>
          <dd className="mt-0.5 whitespace-pre-wrap text-slate-700">
            {driver.notes || 'No notes recorded.'}
          </dd>
        </div>
      </dl>
    </aside>
  );
}
