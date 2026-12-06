import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { MemoryRouter, Route, Routes, useLocation } from 'react-router-dom';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { NotificationBell } from './NotificationBell.jsx';
import * as api from '../../services/api.js';
import { ApiError } from '../../services/api.js';

function LocationDisplay() {
  const location = useLocation();
  return <div data-testid="current-route">{`${location.pathname}${location.search}`}</div>;
}

function renderBell(initialEntries = ['/dashboard']) {
  return render(
    <MemoryRouter initialEntries={initialEntries}>
      <NotificationBell />
      <Routes>
        <Route path="*" element={<LocationDisplay />} />
      </Routes>
    </MemoryRouter>,
  );
}

describe('NotificationBell', () => {
  afterEach(() => {
    vi.restoreAllMocks();
  });

  it('displays unread badge, loading, empty, and error/retry states', async () => {
    vi.spyOn(api, 'fetchUnreadNotificationCount').mockResolvedValue({ unreadCount: 3 });

    let resolveSecondFetch;
    const listSpy = vi
      .spyOn(api, 'fetchNotifications')
      .mockRejectedValueOnce(new ApiError('Notification service unreachable.', { status: 503 }))
      .mockImplementationOnce(
        () =>
          new Promise((resolve) => {
            resolveSecondFetch = resolve;
          }),
      );

    renderBell();

    await waitFor(() => {
      expect(screen.getByLabelText('3 unread notifications')).toHaveTextContent('3');
    });

    fireEvent.click(screen.getByRole('button', { name: 'Notifications' }));

    await waitFor(() => {
      expect(screen.getByRole('alert')).toHaveTextContent('Notification service unreachable.');
    });

    fireEvent.click(screen.getByRole('button', { name: 'Retry' }));
    expect(screen.getByText('Loading notifications...')).toBeInTheDocument();

    resolveSecondFetch({
      notifications: [],
      unreadCount: 0,
      pagination: { page: 1, limit: 10, total: 0, totalPages: 1, hasNextPage: false },
    });

    await waitFor(() => {
      expect(listSpy).toHaveBeenCalledTimes(2);
      expect(screen.getByText('No notifications yet.')).toBeInTheDocument();
      expect(screen.queryByLabelText(/unread notifications/i)).not.toBeInTheDocument();
    });
  });

  it('renders notifications, supports single read, mark all read, error handling, pagination, and deep-link navigation', async () => {
    const countSpy = vi
      .spyOn(api, 'fetchUnreadNotificationCount')
      .mockResolvedValueOnce({ unreadCount: 2 })
      .mockResolvedValueOnce({ unreadCount: 1 })
      .mockResolvedValue({ unreadCount: 0 });

    const n1 = {
      id: 'n1',
      type: 'delivery_confirmed',
      title: 'Delivered: SHP-001',
      message: 'Delivery confirmed for SHP-001.',
      resourceType: 'shipment',
      resourceId: 's1',
      shipmentId: 's1',
      isRead: false,
      readAt: null,
      createdAt: '2026-12-05T12:00:00.000Z',
    };
    const n2 = {
      id: 'n2',
      type: 'quotation_selected',
      title: 'Quotation Selected: SHP-002',
      message: 'Quotation from Awash Freight was selected.',
      resourceType: 'quotation',
      resourceId: 'q2',
      shipmentId: 's2',
      isRead: false,
      readAt: null,
      createdAt: '2026-12-05T11:30:00.000Z',
    };
    const n3 = {
      id: 'n3',
      type: 'shipment_submitted',
      title: 'Shipment SHP-003 Submitted',
      message: 'Older notification.',
      resourceType: 'shipment',
      resourceId: 's3',
      shipmentId: 's3',
      isRead: true,
      readAt: '2026-12-05T10:00:00.000Z',
      createdAt: '2026-12-05T09:00:00.000Z',
    };

    const listSpy = vi
      .spyOn(api, 'fetchNotifications')
      .mockResolvedValueOnce({
        notifications: [n1, n2],
        unreadCount: 2,
        pagination: { page: 1, limit: 10, total: 3, totalPages: 2, hasNextPage: true },
      })
      .mockResolvedValueOnce({
        notifications: [n3],
        unreadCount: 1,
        pagination: { page: 2, limit: 10, total: 3, totalPages: 2, hasNextPage: false },
      });

    const markOneSpy = vi
      .spyOn(api, 'markNotificationRead')
      .mockRejectedValueOnce(new ApiError('Temporary read failure.', { status: 500 }))
      .mockResolvedValue({ notification: { ...n1, isRead: true, readAt: '2026-12-05T12:05:00.000Z' } });

    const markAllSpy = vi
      .spyOn(api, 'markAllNotificationsRead')
      .mockResolvedValue({ updatedCount: 1, unreadCount: 0 });

    renderBell();

    await waitFor(() => {
      expect(screen.getByLabelText('2 unread notifications')).toBeInTheDocument();
    });

    fireEvent.click(screen.getByRole('button', { name: 'Notifications' }));

    await waitFor(() => {
      expect(screen.getByText('Delivered: SHP-001')).toBeInTheDocument();
      expect(screen.getByText('Quotation Selected: SHP-002')).toBeInTheDocument();
    });

    // Load older notifications pagination
    fireEvent.click(screen.getByRole('button', { name: 'Load older notifications' }));
    await waitFor(() => {
      expect(listSpy).toHaveBeenLastCalledWith(
        expect.objectContaining({ page: 2 }),
        expect.anything(),
      );
      expect(screen.getByText('Shipment SHP-003 Submitted')).toBeInTheDocument();
    });

    // API error shown cleanly on single mark-read failure
    const markReadButtons = screen.getAllByRole('button', { name: 'Mark read' });
    fireEvent.click(markReadButtons[0]);
    await waitFor(() => {
      expect(screen.getByRole('alert')).toHaveTextContent('Temporary read failure.');
    });

    // Second attempt succeeds and refreshes unread count (n2 remains unread -> count 1)
    fireEvent.click(screen.getAllByRole('button', { name: 'Mark read' })[0]);
    await waitFor(() => {
      expect(markOneSpy).toHaveBeenCalledTimes(2);
      expect(countSpy).toHaveBeenCalledTimes(2);
      expect(screen.getByText('1 unread')).toBeInTheDocument();
    });

    // Navigate by clicking quotation notification n2 -> marks read & navigates to shipment + quotationId
    fireEvent.click(screen.getByText('Quotation Selected: SHP-002'));
    await waitFor(() => {
      expect(screen.getByTestId('current-route')).toHaveTextContent(
        '/shipments?shipmentId=s2&quotationId=q2',
      );
    });

    // Reopen panel with a fresh unread notification to test Mark all read + Unread only toggle
    listSpy.mockResolvedValueOnce({
      notifications: [{ ...n1, id: 'n4', isRead: false, readAt: null }, n3],
      unreadCount: 1,
      pagination: { page: 1, limit: 10, total: 2, totalPages: 1, hasNextPage: false },
    });
    fireEvent.click(screen.getByRole('button', { name: 'Notifications' }));
    await waitFor(() => {
      expect(screen.getByRole('button', { name: 'Mark all read' })).toBeEnabled();
    });
    fireEvent.click(screen.getByRole('button', { name: 'Mark all read' }));
    await waitFor(() => {
      expect(markAllSpy).toHaveBeenCalledTimes(1);
      expect(screen.getByText('0 unread')).toBeInTheDocument();
    });
  });

  it('uses valid disclosure ARIA semantics and retries failed mark-one and mark-all mutations', async () => {
    vi.spyOn(api, 'fetchUnreadNotificationCount')
      .mockResolvedValueOnce({ unreadCount: 2 })
      .mockResolvedValue({ unreadCount: 1 });

    const n1 = {
      id: 'n-retry-1',
      type: 'shipment_submitted',
      title: 'Retry Notice 1',
      message: 'Submitted shipment.',
      resourceType: 'shipment',
      resourceId: 's1',
      shipmentId: 's1',
      isRead: false,
      readAt: null,
      createdAt: '2026-12-06T10:00:00.000Z',
    };
    const n2 = {
      id: 'n-retry-2',
      type: 'delivery_confirmed',
      title: 'Retry Notice 2',
      message: 'Delivered shipment.',
      resourceType: 'shipment',
      resourceId: 's2',
      shipmentId: 's2',
      isRead: false,
      readAt: null,
      createdAt: '2026-12-06T11:00:00.000Z',
    };

    const listSpy = vi.spyOn(api, 'fetchNotifications').mockResolvedValue({
      notifications: [n2, n1],
      unreadCount: 2,
      pagination: { page: 1, limit: 10, total: 2, totalPages: 1, hasNextPage: false },
    });

    const markOneSpy = vi
      .spyOn(api, 'markNotificationRead')
      .mockRejectedValueOnce(new ApiError('Single read timed out.', { status: 503 }))
      .mockResolvedValueOnce({ notification: { ...n2, isRead: true, readAt: '2026-12-06T11:05:00.000Z' } });

    const markAllSpy = vi
      .spyOn(api, 'markAllNotificationsRead')
      .mockRejectedValueOnce(new ApiError('Mark-all failed transiently.', { status: 503 }))
      .mockResolvedValueOnce({ updatedCount: 1, unreadCount: 0 });

    renderBell();

    const toggleButton = screen.getByRole('button', { name: 'Notifications' });
    expect(toggleButton).not.toHaveAttribute('aria-haspopup');
    expect(toggleButton).toHaveAttribute('aria-expanded', 'false');
    expect(toggleButton).not.toHaveAttribute('aria-controls');

    fireEvent.click(toggleButton);

    await waitFor(() => {
      expect(screen.getByText('Retry Notice 2')).toBeInTheDocument();
    });
    expect(toggleButton).toHaveAttribute('aria-expanded', 'true');
    expect(toggleButton).toHaveAttribute('aria-controls', 'notifications-panel');
    expect(screen.getByRole('region', { name: 'Notifications panel' })).toHaveAttribute(
      'id',
      'notifications-panel',
    );
    expect(listSpy).toHaveBeenCalledTimes(1);

    // Fail single mark-read -> click Retry -> must retry markNotificationRead (not fetchNotifications)
    fireEvent.click(screen.getAllByRole('button', { name: 'Mark read' })[0]);
    await waitFor(() => {
      expect(screen.getByRole('alert')).toHaveTextContent('Single read timed out.');
    });

    fireEvent.click(screen.getByRole('button', { name: 'Retry' }));
    await waitFor(() => {
      expect(markOneSpy).toHaveBeenCalledTimes(2);
      expect(markOneSpy).toHaveBeenLastCalledWith('n-retry-2');
      expect(screen.queryByRole('alert')).not.toBeInTheDocument();
    });
    expect(listSpy).toHaveBeenCalledTimes(1);

    // Fail Mark all read -> click Retry -> must retry markAllNotificationsRead (not fetchNotifications)
    fireEvent.click(screen.getByRole('button', { name: 'Mark all read' }));
    await waitFor(() => {
      expect(screen.getByRole('alert')).toHaveTextContent('Mark-all failed transiently.');
    });

    fireEvent.click(screen.getByRole('button', { name: 'Retry' }));
    await waitFor(() => {
      expect(markAllSpy).toHaveBeenCalledTimes(2);
      expect(screen.queryByRole('alert')).not.toBeInTheDocument();
      expect(screen.getByText('0 unread')).toBeInTheDocument();
    });
    expect(listSpy).toHaveBeenCalledTimes(1);
  });

  it('prevents stale pagination responses from appending after unread filter changes and avoids duplicates', async () => {
    vi.spyOn(api, 'fetchUnreadNotificationCount').mockResolvedValue({ unreadCount: 1 });

    const page1Item = {
      id: 'n-page-1',
      type: 'shipment_submitted',
      title: 'Page 1 Item',
      message: 'Already read.',
      resourceType: 'shipment',
      resourceId: 's1',
      shipmentId: 's1',
      isRead: true,
      readAt: '2026-12-06T09:00:00.000Z',
      createdAt: '2026-12-06T09:00:00.000Z',
    };
    const unreadItem = {
      id: 'n-unread-only',
      type: 'delivery_confirmed',
      title: 'Fresh Unread Item',
      message: 'Should remain.',
      resourceType: 'shipment',
      resourceId: 's2',
      shipmentId: 's2',
      isRead: false,
      readAt: null,
      createdAt: '2026-12-06T12:00:00.000Z',
    };
    const staleOlderItem = {
      id: 'n-stale-page-2',
      type: 'assignment_created',
      title: 'Stale Older Item',
      message: 'Should be discarded.',
      resourceType: 'shipment',
      resourceId: 's3',
      shipmentId: 's3',
      isRead: true,
      readAt: '2026-12-06T08:00:00.000Z',
      createdAt: '2026-12-06T08:00:00.000Z',
    };

    let resolvePage2;
    vi.spyOn(api, 'fetchNotifications')
      .mockResolvedValueOnce({
        notifications: [page1Item],
        unreadCount: 1,
        pagination: { page: 1, limit: 10, total: 2, totalPages: 2, hasNextPage: true },
      })
      .mockImplementationOnce(
        () =>
          new Promise((resolve) => {
            resolvePage2 = resolve;
          }),
      )
      .mockResolvedValueOnce({
        notifications: [unreadItem],
        unreadCount: 1,
        pagination: { page: 1, limit: 10, total: 1, totalPages: 1, hasNextPage: false },
      });

    renderBell();
    fireEvent.click(screen.getByRole('button', { name: 'Notifications' }));

    await waitFor(() => {
      expect(screen.getByText('Page 1 Item')).toBeInTheDocument();
    });

    // Start page 2 pagination request, then switch to Unread only before page 2 resolves
    fireEvent.click(screen.getByRole('button', { name: 'Load older notifications' }));
    fireEvent.click(screen.getByRole('button', { name: 'Unread only' }));

    await waitFor(() => {
      expect(screen.getByText('Fresh Unread Item')).toBeInTheDocument();
    });

    // Resolve delayed page 2 response with both a duplicate ID and a stale item
    resolvePage2({
      notifications: [unreadItem, staleOlderItem],
      unreadCount: 1,
      pagination: { page: 2, limit: 10, total: 2, totalPages: 2, hasNextPage: false },
    });

    await waitFor(() => {
      expect(screen.getByText('Fresh Unread Item')).toBeInTheDocument();
    });
    expect(screen.queryByText('Stale Older Item')).not.toBeInTheDocument();
    expect(screen.getAllByText('Fresh Unread Item')).toHaveLength(1);
  });

  it('refreshes unread count on window focus and document visibility and cleans up listeners on unmount', async () => {
    const countSpy = vi
      .spyOn(api, 'fetchUnreadNotificationCount')
      .mockResolvedValueOnce({ unreadCount: 1 })
      .mockResolvedValueOnce({ unreadCount: 4 })
      .mockResolvedValueOnce({ unreadCount: 7 });

    const { unmount } = renderBell();

    await waitFor(() => {
      expect(screen.getByLabelText('1 unread notifications')).toHaveTextContent('1');
    });

    fireEvent.focus(window);
    await waitFor(() => {
      expect(screen.getByLabelText('4 unread notifications')).toHaveTextContent('4');
    });

    const originalVisibilityDescriptor = Object.getOwnPropertyDescriptor(
      document,
      'visibilityState',
    );
    try {
      Object.defineProperty(document, 'visibilityState', {
        configurable: true,
        get: () => 'hidden',
      });
      document.dispatchEvent(new Event('visibilitychange'));
      expect(countSpy).toHaveBeenCalledTimes(2);

      Object.defineProperty(document, 'visibilityState', {
        configurable: true,
        get: () => 'visible',
      });
      document.dispatchEvent(new Event('visibilitychange'));
      await waitFor(() => {
        expect(screen.getByLabelText('7 unread notifications')).toHaveTextContent('7');
      });
      expect(countSpy).toHaveBeenCalledTimes(3);

      unmount();
      fireEvent.focus(window);
      document.dispatchEvent(new Event('visibilitychange'));
      expect(countSpy).toHaveBeenCalledTimes(3);
    } finally {
      if (originalVisibilityDescriptor) {
        Object.defineProperty(document, 'visibilityState', originalVisibilityDescriptor);
      } else {
        delete document.visibilityState;
      }
    }
  });
});
