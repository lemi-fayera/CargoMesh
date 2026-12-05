import { StatusBadge } from './StatusBadge.jsx';

export function SystemConnectivityCard({ apiBaseUrl, status, health, error }) {
  const dbStatus = health?.database?.status;
  const isDegraded =
    status === 'degraded' ||
    (Boolean(health) && (health.status !== 'ok' || dbStatus !== 'connected'));

  const apiTone =
    status === 'loading'
      ? 'neutral'
      : status === 'error'
        ? 'error'
        : health?.status === 'ok'
          ? 'success'
          : 'warning';

  const dbTone =
    status === 'loading'
      ? 'neutral'
      : status === 'error'
        ? 'error'
        : dbStatus === 'connected'
          ? 'success'
          : 'warning';

  return (
    <section
      aria-labelledby="system-connectivity-heading"
      className="rounded-xl border border-slate-200 bg-white p-6 shadow-xs"
    >
      <div className="mb-4 flex flex-wrap items-center justify-between gap-2">
        <div>
          <h2 id="system-connectivity-heading" className="text-base font-semibold text-slate-900">
            System Connectivity
          </h2>
          <p className="text-xs text-slate-500">
            Endpoint:{' '}
            <code className="rounded bg-slate-100 px-1.5 py-0.5 text-slate-700">
              {apiBaseUrl ? `${apiBaseUrl}/api/v1/health` : 'VITE_API_BASE_URL not configured'}
            </code>
          </p>
        </div>
      </div>

      {status === 'loading' && (
        <div
          role="status"
          className="rounded-lg border border-slate-200 bg-slate-50 p-4 text-sm text-slate-600"
        >
          Checking API and database connectivity...
        </div>
      )}

      {status === 'error' && (
        <div
          role="alert"
          className="rounded-lg border border-rose-200 bg-rose-50 p-4 text-sm text-rose-800"
        >
          <p className="font-medium">Connection check failed</p>
          <p className="mt-1 text-rose-700">{error}</p>
        </div>
      )}

      {(status === 'success' || status === 'degraded') && health && (
        <div className="space-y-4">
          {isDegraded && (
            <div
              role="status"
              className="rounded-lg border border-amber-200 bg-amber-50 p-4 text-sm text-amber-900"
            >
              <p className="font-medium">Service degraded</p>
              <p className="mt-1 text-amber-800">
                The API is reachable, but the database connection is currently {dbStatus || 'unavailable'}.
              </p>
            </div>
          )}

          <div className="grid gap-4 sm:grid-cols-3">
            <div className="rounded-lg border border-slate-200 bg-slate-50 p-4">
              <p className="text-xs font-medium uppercase tracking-wide text-slate-500">
                API Status
              </p>
              <div className="mt-2">
                <StatusBadge tone={apiTone} label={health.status} />
              </div>
            </div>

            <div className="rounded-lg border border-slate-200 bg-slate-50 p-4">
              <p className="text-xs font-medium uppercase tracking-wide text-slate-500">
                Database Status
              </p>
              <div className="mt-2">
                <StatusBadge tone={dbTone} label={dbStatus || 'unknown'} />
              </div>
            </div>

            <div className="rounded-lg border border-slate-200 bg-slate-50 p-4">
              <p className="text-xs font-medium uppercase tracking-wide text-slate-500">
                Server Timestamp
              </p>
              <p className="mt-2 truncate text-xs font-mono text-slate-700">
                {health.timestamp}
              </p>
            </div>
          </div>
        </div>
      )}
    </section>
  );
}
