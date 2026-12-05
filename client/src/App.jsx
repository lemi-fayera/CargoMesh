import { useCallback, useEffect, useState } from 'react';
import { Layout } from './components/Layout.jsx';
import { SystemConnectivityCard } from './components/SystemConnectivityCard.jsx';
import { fetchHealthStatus, getApiBaseUrl } from './services/api.js';

const PLANNED_MVP_MODULES = [
  'Organization management',
  'Shipment creation and management',
  'Transport provider records',
  'Vehicle and driver records',
  'Shipment assignments',
  'Shipment status updates',
  'Delivery confirmation and proof of delivery',
  'Shipment history',
];

export default function App() {
  const [state, setState] = useState({
    status: 'loading',
    health: null,
    error: null,
  });

  const apiBaseUrl = getApiBaseUrl();

  const loadHealth = useCallback(async (signal) => {
    setState((prev) => ({ ...prev, status: 'loading', error: null }));
    try {
      const health = await fetchHealthStatus({ signal });
      const isHealthy = health.status === 'ok' && health.database?.status === 'connected';
      setState({
        status: isHealthy ? 'success' : 'degraded',
        health,
        error: null,
      });
    } catch (error) {
      if (error?.name === 'AbortError') {
        return;
      }
      setState({
        status: 'error',
        health: null,
        error: error?.message || 'Failed to check backend health.',
      });
    }
  }, []);

  useEffect(() => {
    const controller = new AbortController();
    loadHealth(controller.signal);
    return () => controller.abort();
  }, [loadHealth]);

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
                Engineering foundation for coordinating B2B freight shipments, transport providers,
                fleet assignments, and proof-of-delivery records.
              </p>
            </div>

            <button
              type="button"
              onClick={() => loadHealth()}
              disabled={state.status === 'loading'}
              className="inline-flex items-center justify-center rounded-lg border border-slate-300 bg-white px-4 py-2 text-sm font-medium text-slate-700 transition hover:bg-slate-50 disabled:cursor-not-allowed disabled:opacity-60"
            >
              {state.status === 'loading' ? 'Checking...' : 'Refresh Status'}
            </button>
          </div>
        </section>

        <SystemConnectivityCard
          apiBaseUrl={apiBaseUrl}
          status={state.status}
          health={state.health}
          error={state.error}
        />

        <section
          aria-labelledby="planned-modules-heading"
          className="rounded-xl border border-slate-200 bg-white p-6 shadow-xs"
        >
          <h2 id="planned-modules-heading" className="text-base font-semibold text-slate-900">
            Initial MVP Scope (Planned)
          </h2>
          <p className="mt-1 text-sm text-slate-600">
            These core coordination modules will be implemented sequentially on top of this
            foundation:
          </p>
          <ul className="mt-4 grid gap-2.5 sm:grid-cols-2">
            {PLANNED_MVP_MODULES.map((item) => (
              <li
                key={item}
                className="flex items-center gap-2.5 rounded-lg border border-slate-200 bg-slate-50 px-3.5 py-2.5 text-sm text-slate-700"
              >
                <span className="h-2 w-2 rounded-full bg-slate-400" aria-hidden="true" />
                <span>{item}</span>
              </li>
            ))}
          </ul>
        </section>
      </div>
    </Layout>
  );
}
