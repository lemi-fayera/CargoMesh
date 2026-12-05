import { fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import { afterEach, describe, expect, it, vi } from 'vitest';
import App from '../App.jsx';
import * as api from '../services/api.js';
import { ApiError } from '../services/api.js';

function mockAuthenticatedUser(role = 'organization_owner') {
  vi.spyOn(api, 'getApiBaseUrl').mockReturnValue('http://localhost:5000');
  vi.spyOn(api, 'fetchCurrentUser').mockResolvedValue({
    user: { id: 'u1', fullName: 'Abebe Bikila', email: 'abebe@example.com' },
    organization: { id: 'o1', name: 'Addis Freight PLC', slug: 'addis-freight-plc' },
    membership: { id: 'm1', role, status: 'active' },
  });
  vi.spyOn(api, 'fetchHealthStatus').mockResolvedValue({
    status: 'ok',
    service: 'cargomesh-api',
    database: { status: 'connected' },
    timestamp: '2026-12-05T12:00:00.000Z',
  });
}

function renderDashboard() {
  return render(
    <MemoryRouter initialEntries={['/dashboard']}>
      <App />
    </MemoryRouter>,
  );
}

describe('DashboardPage (Operations Dashboard)', () => {
  afterEach(() => {
    vi.restoreAllMocks();
  });

  it('shows loading skeleton, handles API errors with retry, and renders empty organization states', async () => {
    mockAuthenticatedUser('operations_manager');

    let resolveEmptyOverview;
    const overviewSpy = vi
      .spyOn(api, 'fetchDashboardOverview')
      .mockRejectedValueOnce(
        new ApiError('Dashboard service unavailable.', { status: 503, code: 'SERVICE_UNAVAILABLE' }),
      )
      .mockImplementationOnce(
        () =>
          new Promise((resolve) => {
            resolveEmptyOverview = resolve;
          }),
      );

    renderDashboard();

    await waitFor(() => {
      expect(screen.getByText('Unable to load operations dashboard')).toBeInTheDocument();
      expect(screen.getByText('Dashboard service unavailable.')).toBeInTheDocument();
    });

    fireEvent.click(screen.getByRole('button', { name: 'Retry Overview' }));
    expect(screen.getByLabelText('Loading operations overview')).toBeInTheDocument();

    resolveEmptyOverview({
      generatedAt: '2026-12-05T12:05:00.000Z',
      shipmentCounts: {
        total: 0,
        draft: 0,
        pending: 0,
        assigned: 0,
        picked_up: 0,
        in_transit: 0,
        delivered: 0,
        cancelled: 0,
        overdue: 0,
      },
      fleetCounts: {
        total: 0,
        available: 0,
        unavailable: 0,
        maintenance: 0,
        retired: 0,
      },
      statusDistribution: [],
      attentionItems: [],
      recentActivity: [],
    });

    await waitFor(() => {
      expect(overviewSpy).toHaveBeenCalledTimes(2);
      expect(
        screen.getByText('No shipments recorded yet to visualize lifecycle distribution.'),
      ).toBeInTheDocument();
      expect(
        screen.getByText('No vehicles registered in this organization yet.'),
      ).toBeInTheDocument();
      expect(
        screen.getByText('No shipments currently require immediate operational attention.'),
      ).toBeInTheDocument();
      expect(screen.getByText('No operational events recorded yet.')).toBeInTheDocument();
    });
  });

  it('renders live shipment KPIs, status visualization, attention queue, fleet overview, activity feed, and viewer access', async () => {
    mockAuthenticatedUser('viewer');

    vi.spyOn(api, 'fetchDashboardOverview').mockResolvedValue({
      generatedAt: '2026-12-05T12:15:00.000Z',
      shipmentCounts: {
        total: 25,
        draft: 2,
        pending: 4,
        assigned: 3,
        picked_up: 1,
        in_transit: 5,
        delivered: 8,
        cancelled: 2,
        overdue: 2,
      },
      fleetCounts: {
        total: 12,
        available: 6,
        unavailable: 3,
        maintenance: 2,
        retired: 1,
      },
      statusDistribution: [
        { status: 'draft', count: 2, percentage: 8 },
        { status: 'pending', count: 4, percentage: 16 },
        { status: 'assigned', count: 3, percentage: 12 },
        { status: 'picked_up', count: 1, percentage: 4 },
        { status: 'in_transit', count: 5, percentage: 20 },
        { status: 'delivered', count: 8, percentage: 32 },
        { status: 'cancelled', count: 2, percentage: 8 },
      ],
      attentionItems: [
        {
          shipmentId: 's-overdue-1',
          shipmentNumber: 'SHP-2026-00044',
          description: 'Medical Cold Chain',
          originCity: 'Addis Ababa',
          destinationCity: 'Hawassa',
          status: 'in_transit',
          expectedDeliveryDate: '2026-12-03',
          attentionType: 'overdue_delivery',
          attentionReason: 'Shipment past expected delivery date',
          severity: 'high',
        },
        {
          shipmentId: 's-assigned-2',
          shipmentNumber: 'SHP-2026-00051',
          description: 'Dry Cargo',
          originCity: 'Adama',
          destinationCity: 'Dire Dawa',
          status: 'assigned',
          expectedDeliveryDate: '2026-12-08',
          attentionType: 'awaiting_pickup',
          attentionReason: 'Assigned and awaiting cargo pickup confirmation',
          severity: 'medium',
        },
      ],
      recentActivity: [
        {
          id: 'ev-1',
          shipmentId: 's-overdue-1',
          shipmentNumber: 'SHP-2026-00044',
          eventType: 'in_transit_marked',
          description: 'Shipment SHP-2026-00044 marked in transit.',
          actorName: 'Dispatch Lead',
          occurredAt: '2026-12-05T11:30:00.000Z',
        },
      ],
    });

    renderDashboard();

    await waitFor(() => {
      expect(screen.getByRole('heading', { name: 'Shipment KPIs' })).toBeInTheDocument();
      expect(screen.getByText('2 Overdue Shipments')).toBeInTheDocument();
    });

    // KPI section counts
    const kpiSection = screen.getByRole('region', { name: 'Shipment KPIs' });
    expect(within(kpiSection).getByText('25')).toBeInTheDocument();
    expect(within(kpiSection).getByText('8')).toBeInTheDocument();

    // Status distribution chart
    expect(screen.getByLabelText('Shipment lifecycle proportional chart')).toBeInTheDocument();
    expect(screen.getByText('8 (32%)')).toBeInTheDocument();

    // Fleet overview counts
    const fleetSection = screen.getByRole('region', { name: 'Fleet Overview' });
    expect(within(fleetSection).getByText('12')).toBeInTheDocument();
    expect(within(fleetSection).getByText('Under Maintenance')).toBeInTheDocument();
    expect(within(fleetSection).getByRole('link', { name: 'Manage Fleet' })).toHaveAttribute(
      'href',
      '/vehicles',
    );

    // Attention queue items + detail link
    const attentionSection = screen.getByRole('region', { name: /Operational Attention Queue/ });
    expect(within(attentionSection).getByText('SHP-2026-00044')).toBeInTheDocument();
    expect(
      within(attentionSection).getByText('Shipment past expected delivery date'),
    ).toBeInTheDocument();
    expect(
      within(attentionSection).getByText(/Expected delivery: 2026-12-03/),
    ).toBeInTheDocument();
    const inspectLinks = within(attentionSection).getAllByRole('link', {
      name: 'Inspect Shipment',
    });
    expect(inspectLinks[0]).toHaveAttribute('href', '/shipments?shipmentId=s-overdue-1');

    // Recent activity feed
    const activitySection = screen.getByRole('region', { name: /Recent Activity/ });
    expect(
      within(activitySection).getByText('Shipment SHP-2026-00044 marked in transit.'),
    ).toBeInTheDocument();
    expect(within(activitySection).getByText('By Dispatch Lead')).toBeInTheDocument();

    // Navigation links & viewer badge
    expect(screen.getByText('Viewer')).toBeInTheDocument();
    expect(screen.getByRole('link', { name: 'Dispatch Assignments' })).toHaveAttribute(
      'href',
      '/assignments',
    );
  });
});
