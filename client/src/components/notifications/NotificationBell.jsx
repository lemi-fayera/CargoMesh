import { useCallback, useEffect, useRef, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import {
  fetchNotifications,
  fetchUnreadNotificationCount,
  markAllNotificationsRead,
  markNotificationRead,
} from '../../services/api.js';

const PAGE_LIMIT = 10;
const PANEL_ID = 'notifications-panel';

function mergeUniqueNotifications(existing, incoming) {
  if (incoming.length === 0) {
    return existing;
  }
  const existingIds = new Set(existing.map((item) => item.id));
  const uniqueIncoming = incoming.filter((item) => !existingIds.has(item.id));
  return uniqueIncoming.length > 0 ? [...existing, ...uniqueIncoming] : existing;
}

function resolveNotificationTargetUrl(notification) {
  if (!notification) {
    return '/shipments';
  }
  if (notification.shipmentId) {
    if (notification.resourceType === 'quotation' && notification.resourceId) {
      return `/shipments?shipmentId=${encodeURIComponent(
        notification.shipmentId,
      )}&quotationId=${encodeURIComponent(notification.resourceId)}`;
    }
    return `/shipments?shipmentId=${encodeURIComponent(notification.shipmentId)}`;
  }
  return '/shipments';
}

export function NotificationBell() {
  const navigate = useNavigate();
  const containerRef = useRef(null);
  const countAbortControllerRef = useRef(null);
  const listAbortControllerRef = useRef(null);
  const latestListRequestIdRef = useRef(0);

  const [isOpen, setIsOpen] = useState(false);
  const [unreadCount, setUnreadCount] = useState(0);
  const [unreadOnly, setUnreadOnly] = useState(false);
  const [notifications, setNotifications] = useState([]);
  const [pagination, setPagination] = useState({
    page: 1,
    limit: PAGE_LIMIT,
    total: 0,
    totalPages: 1,
    hasNextPage: false,
    hasPreviousPage: false,
  });
  const [status, setStatus] = useState('idle'); // 'idle' | 'loading' | 'success' | 'error'
  const [error, setError] = useState(null);
  const [failedAction, setFailedAction] = useState(null); // { type: 'load'|'markOne'|'markAll', ... }
  const [isLoadingMore, setIsLoadingMore] = useState(false);
  const [isMutating, setIsMutating] = useState(false);

  const refreshUnreadCount = useCallback(async () => {
    countAbortControllerRef.current?.abort();
    const controller = new AbortController();
    countAbortControllerRef.current = controller;

    try {
      const data = await fetchUnreadNotificationCount({ signal: controller.signal });
      if (controller.signal.aborted) {
        return;
      }
      if (typeof data?.unreadCount === 'number') {
        setUnreadCount(data.unreadCount);
      }
    } catch {
      // Unread badge refresh runs silently in background; panel open surfaces explicit errors.
    } finally {
      if (countAbortControllerRef.current === controller) {
        countAbortControllerRef.current = null;
      }
    }
  }, []);

  const loadNotifications = useCallback(
    async ({ targetPage = 1, append = false, filterUnreadOnly = unreadOnly } = {}) => {
      listAbortControllerRef.current?.abort();
      const controller = new AbortController();
      listAbortControllerRef.current = controller;
      const requestId = ++latestListRequestIdRef.current;

      if (append) {
        setIsLoadingMore(true);
      } else {
        setIsLoadingMore(false);
        setStatus('loading');
      }
      setError(null);
      setFailedAction(null);

      try {
        const data = await fetchNotifications(
          {
            unreadOnly: filterUnreadOnly,
            page: targetPage,
            limit: PAGE_LIMIT,
          },
          { signal: controller.signal },
        );
        if (controller.signal.aborted || requestId !== latestListRequestIdRef.current) {
          return;
        }
        const incoming = Array.isArray(data?.notifications) ? data.notifications : [];
        setNotifications((prev) => (append ? mergeUniqueNotifications(prev, incoming) : incoming));
        if (data?.pagination) {
          setPagination(data.pagination);
        }
        if (typeof data?.unreadCount === 'number') {
          setUnreadCount(data.unreadCount);
        }
        setStatus('success');
      } catch (err) {
        if (
          err?.name === 'AbortError' ||
          controller.signal.aborted ||
          requestId !== latestListRequestIdRef.current
        ) {
          return;
        }
        setError(err?.message || 'Unable to load notifications.');
        setFailedAction({
          type: 'load',
          targetPage,
          append,
          filterUnreadOnly,
        });
        if (!append) {
          setStatus('error');
        }
      } finally {
        if (requestId === latestListRequestIdRef.current) {
          setIsLoadingMore(false);
        }
        if (listAbortControllerRef.current === controller) {
          listAbortControllerRef.current = null;
        }
      }
    },
    [unreadOnly],
  );

  useEffect(() => {
    refreshUnreadCount();

    function handleFocus() {
      refreshUnreadCount();
    }

    function handleVisibilityChange() {
      if (document.visibilityState === 'visible') {
        refreshUnreadCount();
      }
    }

    window.addEventListener('focus', handleFocus);
    document.addEventListener('visibilitychange', handleVisibilityChange);

    return () => {
      countAbortControllerRef.current?.abort();
      window.removeEventListener('focus', handleFocus);
      document.removeEventListener('visibilitychange', handleVisibilityChange);
    };
  }, [refreshUnreadCount]);

  useEffect(() => {
    if (!isOpen) {
      latestListRequestIdRef.current += 1;
      listAbortControllerRef.current?.abort();
      setIsLoadingMore(false);
      setFailedAction(null);
      setError(null);
      return undefined;
    }

    loadNotifications({ targetPage: 1, append: false, filterUnreadOnly: unreadOnly });

    function handleKeyDown(event) {
      if (event.key === 'Escape') {
        setIsOpen(false);
      }
    }

    function handleClickOutside(event) {
      if (containerRef.current && !containerRef.current.contains(event.target)) {
        setIsOpen(false);
      }
    }

    document.addEventListener('keydown', handleKeyDown);
    document.addEventListener('mousedown', handleClickOutside);

    return () => {
      latestListRequestIdRef.current += 1;
      listAbortControllerRef.current?.abort();
      document.removeEventListener('keydown', handleKeyDown);
      document.removeEventListener('mousedown', handleClickOutside);
    };
  }, [isOpen, unreadOnly, loadNotifications]);

  async function handleMarkAsRead(notificationId) {
    setError(null);
    setFailedAction(null);
    setIsMutating(true);
    try {
      const result = await markNotificationRead(notificationId);
      const updated = result?.notification;
      setNotifications((prev) =>
        unreadOnly
          ? prev.filter((item) => item.id !== notificationId)
          : prev.map((item) =>
              item.id === notificationId
                ? {
                    ...item,
                    readAt: updated?.readAt || new Date().toISOString(),
                    isRead: true,
                  }
                : item,
            ),
      );
      await refreshUnreadCount();
    } catch (err) {
      setError(err?.message || 'Unable to mark notification as read.');
      setFailedAction({ type: 'markOne', notificationId });
    } finally {
      setIsMutating(false);
    }
  }

  async function handleMarkAllRead() {
    setError(null);
    setFailedAction(null);
    setIsMutating(true);
    try {
      const result = await markAllNotificationsRead();
      const nowIso = new Date().toISOString();
      setNotifications((prev) =>
        unreadOnly
          ? []
          : prev.map((item) => ({
              ...item,
              readAt: item.readAt || nowIso,
              isRead: true,
            })),
      );
      setUnreadCount(typeof result?.unreadCount === 'number' ? result.unreadCount : 0);
    } catch (err) {
      setError(err?.message || 'Unable to mark all notifications as read.');
      setFailedAction({ type: 'markAll' });
    } finally {
      setIsMutating(false);
    }
  }

  async function handleRetryFailedAction() {
    if (failedAction?.type === 'markOne') {
      await handleMarkAsRead(failedAction.notificationId);
      return;
    }
    if (failedAction?.type === 'markAll') {
      await handleMarkAllRead();
      return;
    }
    if (failedAction?.type === 'load') {
      await loadNotifications({
        targetPage: failedAction.targetPage,
        append: failedAction.append,
        filterUnreadOnly: failedAction.filterUnreadOnly,
      });
      return;
    }
    await loadNotifications({ targetPage: 1, append: false, filterUnreadOnly: unreadOnly });
  }

  async function handleNavigateNotification(notification) {
    const targetUrl = resolveNotificationTargetUrl(notification);
    if (!notification.isRead) {
      try {
        await markNotificationRead(notification.id);
        setNotifications((prev) =>
          unreadOnly
            ? prev.filter((item) => item.id !== notification.id)
            : prev.map((item) =>
                item.id === notification.id
                  ? { ...item, readAt: new Date().toISOString(), isRead: true }
                  : item,
              ),
        );
        await refreshUnreadCount();
      } catch {
        // Proceed with navigation even if background mark-read fails transiently.
      }
    }
    setIsOpen(false);
    navigate(targetUrl);
  }

  return (
    <div ref={containerRef} className="relative">
      <button
        type="button"
        onClick={() => setIsOpen((prev) => !prev)}
        aria-label="Notifications"
        aria-expanded={isOpen}
        aria-controls={isOpen ? PANEL_ID : undefined}
        className="relative inline-flex items-center justify-center rounded-lg border border-slate-300 bg-white p-2 text-slate-700 transition hover:bg-slate-50 focus:outline-none focus:ring-2 focus:ring-slate-900"
      >
        <svg
          xmlns="http://www.w3.org/2000/svg"
          viewBox="0 0 24 24"
          fill="none"
          stroke="currentColor"
          strokeWidth="1.8"
          className="h-4 w-4"
          aria-hidden="true"
        >
          <path
            strokeLinecap="round"
            strokeLinejoin="round"
            d="M14.857 17.082a23.848 23.848 0 005.454-1.31A8.967 8.967 0 0118 9.75v-.7V9A6 6 0 006 9v.75a8.967 8.967 0 01-2.312 6.022c1.733.64 3.56 1.085 5.455 1.31m5.714 0a24.255 24.255 0 01-5.714 0m5.714 0a3 3 0 11-5.714 0"
          />
        </svg>

        {unreadCount > 0 && (
          <span
            aria-label={`${unreadCount} unread notifications`}
            className="absolute -right-1.5 -top-1.5 inline-flex min-w-[1.15rem] items-center justify-center rounded-full bg-rose-600 px-1 py-0.5 text-[10px] font-bold leading-none text-white"
          >
            {unreadCount > 99 ? '99+' : unreadCount}
          </span>
        )}
      </button>

      {isOpen && (
        <div
          id={PANEL_ID}
          role="region"
          aria-label="Notifications panel"
          className="absolute right-0 z-50 mt-2 w-80 rounded-xl border border-slate-200 bg-white shadow-lg sm:w-96"
        >
          <div className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-200 px-4 py-3">
            <div>
              <h2 className="text-sm font-semibold text-slate-900">Notifications</h2>
              <p className="text-[11px] text-slate-500">{unreadCount} unread</p>
            </div>

            <div className="flex items-center gap-2">
              <button
                type="button"
                onClick={() => setUnreadOnly((prev) => !prev)}
                aria-pressed={unreadOnly}
                className={`rounded-md border px-2 py-1 text-[11px] font-medium transition ${
                  unreadOnly
                    ? 'border-slate-900 bg-slate-900 text-white'
                    : 'border-slate-300 bg-white text-slate-700 hover:bg-slate-50'
                }`}
              >
                Unread only
              </button>
              <button
                type="button"
                onClick={handleMarkAllRead}
                disabled={unreadCount === 0 || isMutating}
                className="rounded-md border border-slate-300 bg-white px-2 py-1 text-[11px] font-medium text-slate-700 hover:bg-slate-50 disabled:cursor-not-allowed disabled:opacity-50"
              >
                Mark all read
              </button>
            </div>
          </div>

          {error && (
            <div
              role="alert"
              className="flex items-center justify-between gap-2 border-b border-rose-200 bg-rose-50 px-4 py-2 text-xs text-rose-800"
            >
              <span>{error}</span>
              <button
                type="button"
                onClick={handleRetryFailedAction}
                disabled={isMutating || status === 'loading' || isLoadingMore}
                className="shrink-0 font-medium underline underline-offset-2 disabled:opacity-50"
              >
                Retry
              </button>
            </div>
          )}

          <div className="max-h-96 overflow-y-auto p-3">
            {status === 'loading' ? (
              <p className="py-6 text-center text-xs text-slate-500">Loading notifications...</p>
            ) : notifications.length === 0 ? (
              <p className="py-6 text-center text-xs text-slate-500">
                {unreadOnly ? 'No unread notifications.' : 'No notifications yet.'}
              </p>
            ) : (
              <ul className="space-y-2">
                {notifications.map((notification) => {
                  const isUnread = !notification.isRead;
                  return (
                    <li
                      key={notification.id}
                      className={`rounded-lg border p-3 text-xs transition ${
                        isUnread
                          ? 'border-sky-200 bg-sky-50/70'
                          : 'border-slate-200 bg-white text-slate-600'
                      }`}
                    >
                      <div className="flex items-start justify-between gap-2">
                        <button
                          type="button"
                          onClick={() => handleNavigateNotification(notification)}
                          className="min-w-0 flex-1 text-left focus:outline-none"
                        >
                          <div className="flex items-center gap-1.5">
                            {isUnread && (
                              <span
                                aria-label="Unread"
                                className="h-2 w-2 shrink-0 rounded-full bg-sky-600"
                              />
                            )}
                            <span
                              className={`truncate ${
                                isUnread
                                  ? 'font-semibold text-slate-900'
                                  : 'font-medium text-slate-700'
                              }`}
                            >
                              {notification.title}
                            </span>
                          </div>
                          <p className="mt-1 text-slate-600">{notification.message}</p>
                          <p className="mt-1 text-[11px] text-slate-500">
                            {notification.createdAt
                              ? new Date(notification.createdAt).toLocaleString()
                              : '—'}
                          </p>
                        </button>

                        {isUnread && (
                          <button
                            type="button"
                            onClick={() => handleMarkAsRead(notification.id)}
                            disabled={isMutating}
                            className="shrink-0 rounded border border-slate-300 bg-white px-2 py-1 text-[11px] font-medium text-slate-700 hover:bg-slate-100 disabled:opacity-50"
                          >
                            Mark read
                          </button>
                        )}
                      </div>
                    </li>
                  );
                })}
              </ul>
            )}

            {pagination.hasNextPage && status !== 'loading' && (
              <div className="mt-3 text-center">
                <button
                  type="button"
                  onClick={() =>
                    loadNotifications({
                      targetPage: pagination.page + 1,
                      append: true,
                    })
                  }
                  disabled={isLoadingMore || status === 'loading'}
                  className="w-full rounded-lg border border-slate-300 bg-white px-3 py-1.5 text-xs font-medium text-slate-700 hover:bg-slate-50 disabled:opacity-60"
                >
                  {isLoadingMore ? 'Loading...' : 'Load older notifications'}
                </button>
              </div>
            )}
          </div>
        </div>
      )}
    </div>
  );
}
