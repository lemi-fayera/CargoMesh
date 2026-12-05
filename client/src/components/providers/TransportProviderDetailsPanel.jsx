import { useEffect, useState } from 'react';
import { StatusBadge } from '../StatusBadge.jsx';

export function TransportProviderDetailsPanel({
  provider,
  isLoading = false,
  canManage = false,
  isUpdatingStatus = false,
  onEdit,
  onStatusChange,
}) {
  const [confirmingDeactivate, setConfirmingDeactivate] = useState(false);

  useEffect(() => {
    setConfirmingDeactivate(false);
  }, [provider?.id, provider?.status]);

  if (isLoading) {
    return (
      <aside
        aria-label="Provider details"
        className="rounded-xl border border-slate-200 bg-white p-6 shadow-xs"
      >
        <p role="status" className="text-sm text-slate-600">
          Loading provider details...
        </p>
      </aside>
    );
  }

  if (!provider) {
    return (
      <aside
        aria-label="Provider details"
        className="rounded-xl border border-slate-200 bg-white p-6 shadow-xs"
      >
        <h2 className="text-base font-semibold text-slate-900">Provider Details</h2>
        <p className="mt-2 text-sm text-slate-500">
          Select a transport provider from the directory to inspect contact details, service areas,
          and status.
        </p>
      </aside>
    );
  }

  const isActive = provider.status === 'active';

  return (
    <aside
      aria-labelledby="provider-details-heading"
      className="rounded-xl border border-slate-200 bg-white p-6 shadow-xs"
    >
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <h2 id="provider-details-heading" className="text-lg font-semibold text-slate-900">
            {provider.name}
          </h2>
          <div className="mt-1.5">
            <StatusBadge
              tone={isActive ? 'success' : 'warning'}
              label={isActive ? 'active' : 'inactive'}
            />
          </div>
        </div>

        {canManage && (
          <div className="flex flex-wrap gap-2">
            <button
              type="button"
              onClick={() => onEdit(provider)}
              disabled={isUpdatingStatus}
              className="rounded-lg border border-slate-300 bg-white px-3 py-1.5 text-xs font-medium text-slate-700 hover:bg-slate-50 disabled:opacity-60"
            >
              Edit
            </button>

            {isActive ? (
              <button
                type="button"
                onClick={() => setConfirmingDeactivate(true)}
                disabled={isUpdatingStatus || confirmingDeactivate}
                className="rounded-lg border border-rose-300 bg-white px-3 py-1.5 text-xs font-medium text-rose-700 hover:bg-rose-50 disabled:opacity-60"
              >
                Deactivate
              </button>
            ) : (
              <button
                type="button"
                onClick={() => onStatusChange(provider.id, 'active')}
                disabled={isUpdatingStatus}
                className="rounded-lg border border-emerald-300 bg-white px-3 py-1.5 text-xs font-medium text-emerald-700 hover:bg-emerald-50 disabled:opacity-60"
              >
                {isUpdatingStatus ? 'Updating...' : 'Reactivate'}
              </button>
            )}
          </div>
        )}
      </div>

      {canManage && confirmingDeactivate && isActive && (
        <div
          role="region"
          aria-label="Confirm provider deactivation"
          className="mt-4 rounded-lg border border-amber-200 bg-amber-50 p-4 text-sm text-amber-900"
        >
          <p className="font-medium">Deactivate {provider.name}?</p>
          <p className="mt-1 text-xs text-amber-800">
            Inactive providers remain in your directory for historical traceability, but are marked
            inactive and unavailable for active assignments.
          </p>
          <div className="mt-3 flex gap-2">
            <button
              type="button"
              onClick={async () => {
                await onStatusChange(provider.id, 'inactive');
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
          Read-only access: your role can view provider records, while owners, admins, and
          operations managers can create, edit, or deactivate providers.
        </p>
      )}

      <dl className="mt-5 space-y-3 text-sm">
        <div>
          <dt className="text-xs font-medium uppercase tracking-wide text-slate-500">
            Contact Person
          </dt>
          <dd className="mt-0.5 text-slate-900">{provider.contactPerson || 'Not provided'}</dd>
        </div>

        <div className="grid gap-3 sm:grid-cols-2">
          <div>
            <dt className="text-xs font-medium uppercase tracking-wide text-slate-500">Phone</dt>
            <dd className="mt-0.5 text-slate-900">{provider.phone || 'Not provided'}</dd>
          </div>
          <div>
            <dt className="text-xs font-medium uppercase tracking-wide text-slate-500">Email</dt>
            <dd className="mt-0.5 break-all text-slate-900">
              {provider.email || 'Not provided'}
            </dd>
          </div>
        </div>

        <div>
          <dt className="text-xs font-medium uppercase tracking-wide text-slate-500">
            Service Areas
          </dt>
          <dd className="mt-1.5">
            {provider.serviceAreas && provider.serviceAreas.length > 0 ? (
              <div className="flex flex-wrap gap-1.5">
                {provider.serviceAreas.map((area) => (
                  <span
                    key={area}
                    className="rounded-md border border-slate-200 bg-slate-100 px-2 py-0.5 text-xs text-slate-700"
                  >
                    {area}
                  </span>
                ))}
              </div>
            ) : (
              <span className="text-slate-500">None listed</span>
            )}
          </dd>
        </div>

        <div>
          <dt className="text-xs font-medium uppercase tracking-wide text-slate-500">Notes</dt>
          <dd className="mt-0.5 whitespace-pre-wrap text-slate-700">
            {provider.notes || 'No notes recorded.'}
          </dd>
        </div>
      </dl>
    </aside>
  );
}
