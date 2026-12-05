import { Link } from 'react-router-dom';
import { SHIPMENT_STATUS_LABELS, SHIPMENT_STATUS_TONES } from '../../constants/shipments.js';
import { StatusBadge } from '../StatusBadge.jsx';

const STATUS_BAR_CLASSES = {
  draft: 'bg-slate-400',
  pending: 'bg-amber-400',
  assigned: 'bg-sky-500',
  picked_up: 'bg-indigo-500',
  in_transit: 'bg-blue-600',
  delivered: 'bg-emerald-600',
  cancelled: 'bg-rose-500',
};

const SEVERITY_STYLES = {
  high: { tone: 'error', label: 'Overdue' },
  medium: { tone: 'warning', label: 'Awaiting Pickup' },
  low: { tone: 'neutral', label: 'Pending Dispatch' },
};

function LoadingSkeleton() {
  return (
    <div aria-busy="true" aria-label="Loading operations overview" className="space-y-6">
      <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
        {[1, 2, 3, 4].map((idx) => (
          <div
            key={idx}
            className="h-24 animate-pulse rounded-xl border border-slate-200 bg-white p-4 shadow-xs"
          >
            <div className="h-3 w-24 rounded bg-slate-200" />
            <div className="mt-4 h-7 w-14 rounded bg-slate-200" />
          </div>
        ))}
      </div>
      <div className="grid gap-6 lg:grid-cols-3">
        <div className="h-56 animate-pulse rounded-xl border border-slate-200 bg-white p-6 shadow-xs lg:col-span-2" />
        <div className="h-56 animate-pulse rounded-xl border border-slate-200 bg-white p-6 shadow-xs" />
      </div>
    </div>
  );
}

export function OperationsOverviewSection({ status, overview, error, onRetry }) {
  if (status === 'loading') {
    return <LoadingSkeleton />;
  }

  if (status === 'error') {
    return (
      <section
        role="alert"
        className="rounded-xl border border-rose-200 bg-rose-50 p-6 text-sm text-rose-900 shadow-xs"
      >
        <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
          <div>
            <h2 className="font-semibold">Unable to load operations dashboard</h2>
            <p className="mt-1 text-xs text-rose-800">
              {error || 'Failed to fetch live operational metrics.'}
            </p>
          </div>
          <button
            type="button"
            onClick={onRetry}
            className="inline-flex shrink-0 items-center justify-center rounded-lg border border-rose-300 bg-white px-3.5 py-2 text-xs font-medium text-rose-800 hover:bg-rose-100"
          >
            Retry Overview
          </button>
        </div>
      </section>
    );
  }

  if (!overview) {
    return null;
  }

  const shipmentCounts = overview.shipmentCounts || {};
  const fleetCounts = overview.fleetCounts || {};
  const statusDistribution = overview.statusDistribution || [];
  const attentionItems = overview.attentionItems || [];
  const recentActivity = overview.recentActivity || [];

  const kpiCards = [
    { key: 'total', label: 'Total Shipments', value: shipmentCounts.total ?? 0, accent: 'text-slate-900' },
    { key: 'draft', label: 'Draft', value: shipmentCounts.draft ?? 0, accent: 'text-slate-700' },
    { key: 'pending', label: 'Pending', value: shipmentCounts.pending ?? 0, accent: 'text-amber-700' },
    { key: 'assigned', label: 'Assigned', value: shipmentCounts.assigned ?? 0, accent: 'text-sky-700' },
    { key: 'picked_up', label: 'Picked Up', value: shipmentCounts.picked_up ?? 0, accent: 'text-indigo-700' },
    { key: 'in_transit', label: 'In Transit', value: shipmentCounts.in_transit ?? 0, accent: 'text-blue-700' },
    { key: 'delivered', label: 'Delivered', value: shipmentCounts.delivered ?? 0, accent: 'text-emerald-700' },
    { key: 'cancelled', label: 'Cancelled', value: shipmentCounts.cancelled ?? 0, accent: 'text-rose-700' },
  ];

  return (
    <div className="space-y-6">
      {/* Shipment KPIs */}
      <section aria-labelledby="shipment-kpis-heading" className="space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div>
            <h2 id="shipment-kpis-heading" className="text-base font-semibold text-slate-900">
              Shipment KPIs
            </h2>
            <p className="text-xs text-slate-500">
              Organization-wide totals computed across all shipment records (UTC calendar-date
              deadlines)
              {overview.generatedAt
                ? ` • Updated ${new Date(overview.generatedAt).toLocaleString()}`
                : ''}
            </p>
          </div>
          <div className="flex items-center gap-2">
            {(shipmentCounts.overdue ?? 0) > 0 && (
              <StatusBadge
                tone="error"
                label={`${shipmentCounts.overdue} Overdue Shipment${
                  shipmentCounts.overdue === 1 ? '' : 's'
                }`}
              />
            )}
            <Link
              to="/shipments"
              className="text-xs font-medium text-slate-700 underline underline-offset-2 hover:text-slate-900"
            >
              View all shipments
            </Link>
          </div>
        </div>

        <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
          {kpiCards.map((card) => (
            <div
              key={card.key}
              className="rounded-xl border border-slate-200 bg-white p-4 shadow-xs"
            >
              <p className="text-xs font-medium uppercase tracking-wide text-slate-500">
                {card.label}
              </p>
              <p className={`mt-2 text-2xl font-semibold tabular-nums ${card.accent}`}>
                {card.value}
              </p>
            </div>
          ))}
        </div>
      </section>

      {/* Status Distribution Visualization & Fleet Overview */}
      <div className="grid gap-6 lg:grid-cols-3">
        <section
          aria-labelledby="status-distribution-heading"
          className="rounded-xl border border-slate-200 bg-white p-6 shadow-xs lg:col-span-2"
        >
          <div className="flex items-center justify-between gap-2">
            <h2
              id="status-distribution-heading"
              className="text-base font-semibold text-slate-900"
            >
              Shipment Lifecycle Distribution
            </h2>
            <span className="text-xs text-slate-500">
              {shipmentCounts.total ?? 0} total
            </span>
          </div>

          {(shipmentCounts.total ?? 0) === 0 ? (
            <div className="mt-4 rounded-lg border border-dashed border-slate-300 bg-slate-50 p-6 text-center text-xs text-slate-600">
              No shipments recorded yet to visualize lifecycle distribution.
            </div>
          ) : (
            <div className="mt-4 space-y-4">
              <div
                aria-label="Shipment lifecycle proportional chart"
                className="flex h-3.5 w-full overflow-hidden rounded-full bg-slate-100"
              >
                {statusDistribution
                  .filter((item) => item.count > 0)
                  .map((item) => (
                    <div
                      key={item.status}
                      title={`${SHIPMENT_STATUS_LABELS[item.status] || item.status}: ${item.count} (${item.percentage}%)`}
                      style={{ width: `${Math.max(item.percentage, 2)}%` }}
                      className={STATUS_BAR_CLASSES[item.status] || 'bg-slate-400'}
                    />
                  ))}
              </div>

              <ul className="space-y-2.5">
                {statusDistribution.map((item) => (
                  <li key={item.status} className="space-y-1 text-xs">
                    <div className="flex items-center justify-between gap-2">
                      <span className="font-medium text-slate-700">
                        {SHIPMENT_STATUS_LABELS[item.status] || item.status}
                      </span>
                      <span className="tabular-nums text-slate-600">
                        {item.count} ({item.percentage}%)
                      </span>
                    </div>
                    <div className="h-2 w-full overflow-hidden rounded-full bg-slate-100">
                      <div
                        style={{ width: `${item.percentage}%` }}
                        className={`h-full rounded-full ${
                          STATUS_BAR_CLASSES[item.status] || 'bg-slate-400'
                        }`}
                      />
                    </div>
                  </li>
                ))}
              </ul>
            </div>
          )}
        </section>

        <section
          aria-labelledby="fleet-overview-heading"
          className="rounded-xl border border-slate-200 bg-white p-6 shadow-xs"
        >
          <div className="flex items-center justify-between gap-2">
            <h2 id="fleet-overview-heading" className="text-base font-semibold text-slate-900">
              Fleet Overview
            </h2>
            <Link
              to="/vehicles"
              className="text-xs font-medium text-slate-700 underline underline-offset-2 hover:text-slate-900"
            >
              Manage Fleet
            </Link>
          </div>

          {(fleetCounts.total ?? 0) === 0 ? (
            <div className="mt-4 rounded-lg border border-dashed border-slate-300 bg-slate-50 p-6 text-center text-xs text-slate-600">
              No vehicles registered in this organization yet.
            </div>
          ) : (
            <dl className="mt-4 space-y-2.5 text-sm">
              <div className="flex items-center justify-between rounded-lg border border-slate-200 bg-slate-50 px-3.5 py-2.5">
                <dt className="font-medium text-slate-700">Total Vehicles</dt>
                <dd className="font-semibold tabular-nums text-slate-900">
                  {fleetCounts.total ?? 0}
                </dd>
              </div>
              <div className="flex items-center justify-between rounded-lg border border-emerald-200 bg-emerald-50 px-3.5 py-2">
                <dt className="text-xs font-medium text-emerald-900">Available</dt>
                <dd className="font-semibold tabular-nums text-emerald-900">
                  {fleetCounts.available ?? 0}
                </dd>
              </div>
              <div className="flex items-center justify-between rounded-lg border border-sky-200 bg-sky-50 px-3.5 py-2">
                <dt className="text-xs font-medium text-sky-900">Unavailable (Assigned / Held)</dt>
                <dd className="font-semibold tabular-nums text-sky-900">
                  {fleetCounts.unavailable ?? 0}
                </dd>
              </div>
              <div className="flex items-center justify-between rounded-lg border border-amber-200 bg-amber-50 px-3.5 py-2">
                <dt className="text-xs font-medium text-amber-900">Under Maintenance</dt>
                <dd className="font-semibold tabular-nums text-amber-900">
                  {fleetCounts.maintenance ?? 0}
                </dd>
              </div>
              <div className="flex items-center justify-between rounded-lg border border-slate-200 bg-slate-100 px-3.5 py-2">
                <dt className="text-xs font-medium text-slate-700">Retired</dt>
                <dd className="font-semibold tabular-nums text-slate-800">
                  {fleetCounts.retired ?? 0}
                </dd>
              </div>
            </dl>
          )}
        </section>
      </div>

      {/* Attention Queue & Recent Activity */}
      <div className="grid gap-6 lg:grid-cols-2">
        <section
          aria-labelledby="attention-queue-heading"
          className="rounded-xl border border-slate-200 bg-white p-6 shadow-xs"
        >
          <div className="flex flex-wrap items-center justify-between gap-2">
            <h2 id="attention-queue-heading" className="text-base font-semibold text-slate-900">
              Operational Attention Queue ({attentionItems.length})
            </h2>
            <Link
              to="/assignments"
              className="text-xs font-medium text-slate-700 underline underline-offset-2 hover:text-slate-900"
            >
              Dispatch Assignments
            </Link>
          </div>

          {attentionItems.length === 0 ? (
            <div className="mt-4 rounded-lg border border-dashed border-slate-300 bg-slate-50 p-6 text-center text-xs text-slate-600">
              No shipments currently require immediate operational attention.
            </div>
          ) : (
            <ul className="mt-4 space-y-2.5">
              {attentionItems.map((item) => {
                const severityMeta = SEVERITY_STYLES[item.severity] || SEVERITY_STYLES.low;
                return (
                  <li
                    key={item.shipmentId}
                    className="rounded-lg border border-slate-200 bg-slate-50 p-3 text-xs"
                  >
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <div className="flex flex-wrap items-center gap-2">
                        <span className="font-mono font-semibold text-slate-900">
                          {item.shipmentNumber}
                        </span>
                        <StatusBadge
                          tone={SHIPMENT_STATUS_TONES[item.status] || 'neutral'}
                          label={SHIPMENT_STATUS_LABELS[item.status] || item.status}
                        />
                        <StatusBadge tone={severityMeta.tone} label={severityMeta.label} />
                      </div>
                      <Link
                        to={`/shipments?shipmentId=${encodeURIComponent(item.shipmentId)}`}
                        className="font-medium text-slate-900 underline underline-offset-2 hover:text-slate-700"
                      >
                        Inspect Shipment
                      </Link>
                    </div>
                    <p className="mt-1.5 font-medium text-slate-800">{item.attentionReason}</p>
                    <p className="mt-0.5 text-slate-600">
                      {item.originCity} &rarr; {item.destinationCity}
                      {item.expectedDeliveryDate
                        ? ` • Expected delivery: ${item.expectedDeliveryDate}`
                        : ''}
                    </p>
                  </li>
                );
              })}
            </ul>
          )}
        </section>

        <section
          aria-labelledby="recent-activity-heading"
          className="rounded-xl border border-slate-200 bg-white p-6 shadow-xs"
        >
          <div className="flex items-center justify-between gap-2">
            <h2 id="recent-activity-heading" className="text-base font-semibold text-slate-900">
              Recent Activity ({recentActivity.length})
            </h2>
            <Link
              to="/shipments"
              className="text-xs font-medium text-slate-700 underline underline-offset-2 hover:text-slate-900"
            >
              Shipment Logs
            </Link>
          </div>

          {recentActivity.length === 0 ? (
            <div className="mt-4 rounded-lg border border-dashed border-slate-300 bg-slate-50 p-6 text-center text-xs text-slate-600">
              No operational events recorded yet.
            </div>
          ) : (
            <ul className="mt-4 space-y-2.5">
              {recentActivity.map((event) => (
                <li
                  key={event.id}
                  className="rounded-lg border border-slate-200 bg-slate-50 px-3 py-2.5 text-xs"
                >
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <span className="font-semibold text-slate-900">
                      {event.shipmentNumber && event.shipmentId ? (
                        <Link
                          to={`/shipments?shipmentId=${encodeURIComponent(event.shipmentId)}`}
                          className="font-mono underline underline-offset-2 hover:text-slate-700"
                        >
                          {event.shipmentNumber}
                        </Link>
                      ) : (
                        'Shipment Event'
                      )}
                    </span>
                    <span className="text-slate-500">
                      {event.occurredAt ? new Date(event.occurredAt).toLocaleString() : '—'}
                    </span>
                  </div>
                  <p className="mt-1 text-slate-700">{event.description}</p>
                  {event.actorName && (
                    <p className="mt-0.5 text-[11px] text-slate-500">By {event.actorName}</p>
                  )}
                </li>
              ))}
            </ul>
          )}
        </section>
      </div>
    </div>
  );
}
