import { useCallback, useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { Layout } from '../components/Layout.jsx';
import { StatusBadge } from '../components/StatusBadge.jsx';
import { SystemConnectivityCard } from '../components/SystemConnectivityCard.jsx';
import { OperationsOverviewSection } from '../components/dashboard/OperationsOverviewSection.jsx';
import { useAuth } from '../context/AuthContext.jsx';
import { fetchDashboardOverview, fetchHealthStatus, getApiBaseUrl } from '../services/api.js';

const ROLE_DISPLAY_NAMES = {
  organization_owner: 'Organization Owner',
  organization_admin: 'Organization Admin',
  operations_manager: 'Operations Manager',
  dispatcher: 'Dispatcher',
  viewer: 'Viewer',
};

export function DashboardPage() {
  const { user, organization, membership } = useAuth();
  const [healthState, setHealthState] = useState({
    status: 'loading',
    health: null,
    error: null,
  });
  const [overviewState, setOverviewState] = useState({
    status: 'loading',
    overview: null,
    error: null,
  });

  const apiBaseUrl = getApiBaseUrl();

  const loadHealth = useCallback(async (signal) => {
    setHealthState((prev) => ({ ...prev, status: 'loading', error: null }));
    try {
      const health = await fetchHealthStatus({ signal });
      const isHealthy = health.status === 'ok' && health.database?.status === 'connected';
      setHealthState({
        status: isHealthy ? 'success' : 'degraded',
        health,
        error: null,
      });
    } catch (error) {
      if (error?.name === 'AbortError') {
        return;
      }
      setHealthState({
        status: 'error',
        health: null,
        error: error?.message || 'Failed to check backend health.',
      });
    }
  }, []);

  const loadOverview = useCallback(async (signal) => {
    setOverviewState((prev) => ({ ...prev, status: 'loading', error: null }));
    try {
      const overview = await fetchDashboardOverview({ signal });
      setOverviewState({
        status: 'success',
        overview,
        error: null,
      });
    } catch (error) {
      if (error?.name === 'AbortError') {
        return;
      }
      setOverviewState({
        status: 'error',
        overview: null,
        error: error?.message || 'Unable to load operations dashboard.',
      });
    }
  }, []);

  useEffect(() => {
    const controller = new AbortController();
    loadHealth(controller.signal);
    loadOverview(controller.signal);
    return () => controller.abort();
  }, [loadHealth, loadOverview]);

  const roleLabel = ROLE_DISPLAY_NAMES[membership?.role] || membership?.role || 'Member';

  return (
    <Layout>
      <div className="space-y-6">
        <section className="rounded-xl border border-slate-200 bg-white p-6 shadow-xs">
          <div className="flex flex-col gap-4 sm:flex-row sm:items-start sm:justify-between">
            <div className="space-y-2">
              <h1 className="text-2xl font-semibold tracking-tight text-slate-900">
                CargoMesh Workspace
              </h1>
              <p className="max-w-2xl text-sm leading-relaxed text-slate-600">
                Authenticated organization workspace for coordinating B2B freight shipments,
                transport providers, fleet assignments, and proof-of-delivery records.
              </p>
            </div>

            <div className="flex flex-wrap gap-2">
              <Link
                to="/transport-providers"
                className="inline-flex items-center justify-center rounded-lg bg-slate-900 px-4 py-2 text-sm font-medium text-white transition hover:bg-slate-800"
              >
                Transport Providers
              </Link>
              <Link
                to="/vehicles"
                className="inline-flex items-center justify-center rounded-lg border border-slate-300 bg-white px-4 py-2 text-sm font-medium text-slate-700 transition hover:bg-slate-50"
              >
                Vehicles
              </Link>
              <Link
                to="/drivers"
                className="inline-flex items-center justify-center rounded-lg border border-slate-300 bg-white px-4 py-2 text-sm font-medium text-slate-700 transition hover:bg-slate-50"
              >
                Drivers
              </Link>
              <Link
                to="/shipments"
                className="inline-flex items-center justify-center rounded-lg border border-slate-300 bg-white px-4 py-2 text-sm font-medium text-slate-700 transition hover:bg-slate-50"
              >
                Shipments
              </Link>
              <Link
                to="/assignments"
                className="inline-flex items-center justify-center rounded-lg border border-slate-300 bg-white px-4 py-2 text-sm font-medium text-slate-700 transition hover:bg-slate-50"
              >
                Assignments
              </Link>
              <button
                type="button"
                onClick={() => {
                  loadHealth();
                  loadOverview();
                }}
                disabled={healthState.status === 'loading' || overviewState.status === 'loading'}
                className="inline-flex items-center justify-center rounded-lg border border-slate-300 bg-white px-4 py-2 text-sm font-medium text-slate-700 transition hover:bg-slate-50 disabled:cursor-not-allowed disabled:opacity-60"
              >
                {healthState.status === 'loading' || overviewState.status === 'loading'
                  ? 'Refreshing...'
                  : 'Refresh Overview'}
              </button>
            </div>
          </div>
        </section>

        <OperationsOverviewSection
          status={overviewState.status}
          overview={overviewState.overview}
          error={overviewState.error}
          onRetry={() => loadOverview()}
        />

        <section
          aria-labelledby="account-organization-heading"
          className="rounded-xl border border-slate-200 bg-white p-6 shadow-xs"
        >
          <h2 id="account-organization-heading" className="text-base font-semibold text-slate-900">
            Account &amp; Organization
          </h2>
          <div className="mt-4 grid gap-4 sm:grid-cols-3">
            <div className="rounded-lg border border-slate-200 bg-slate-50 p-4">
              <p className="text-xs font-medium uppercase tracking-wide text-slate-500">User</p>
              <p className="mt-1.5 text-sm font-semibold text-slate-900">{user?.fullName}</p>
              <p className="text-xs text-slate-600">{user?.email}</p>
            </div>

            <div className="rounded-lg border border-slate-200 bg-slate-50 p-4">
              <p className="text-xs font-medium uppercase tracking-wide text-slate-500">
                Organization
              </p>
              <p className="mt-1.5 text-sm font-semibold text-slate-900">{organization?.name}</p>
              <p className="text-xs text-slate-600">{organization?.slug}</p>
            </div>

            <div className="rounded-lg border border-slate-200 bg-slate-50 p-4">
              <p className="text-xs font-medium uppercase tracking-wide text-slate-500">
                Membership Role
              </p>
              <div className="mt-2 flex flex-wrap items-center gap-2">
                <StatusBadge tone="success" label={roleLabel} />
                <span className="text-xs font-mono text-slate-500">{membership?.role}</span>
              </div>
            </div>
          </div>
        </section>

        <SystemConnectivityCard
          apiBaseUrl={apiBaseUrl}
          status={healthState.status}
          health={healthState.health}
          error={healthState.error}
        />
      </div>
    </Layout>
  );
}
