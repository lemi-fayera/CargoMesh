import { afterEach, describe, expect, it, vi } from 'vitest';
import {
  addOrganizationMember,
  ApiError,
  apiRequest,
  clearCsrfToken,
  cancelAssignment,
  confirmShipmentDelivery,
  confirmShipmentPickup,
  createAssignment,
  createDriver,
  createShipment,
  createShipmentQuotation,
  createTransportProvider,
  createVehicle,
  downloadShipmentDocument,
  fetchDashboardOverview,
  fetchDrivers,
  fetchHealthStatus,
  fetchNotifications,
  fetchOrganizationMembers,
  fetchOrganizationSettings,
  fetchProviderDrivers,
  fetchProviderVehicles,
  fetchQuotation,
  fetchShipmentAssignments,
  fetchShipmentDocuments,
  fetchShipmentEvents,
  fetchShipmentQuotations,
  fetchAssignments,
  fetchShipments,
  fetchTransportProviders,
  fetchUnreadNotificationCount,
  fetchVehicles,
  getApiBaseUrl,
  getCsrfToken,
  loginAccount,
  logoutAccount,
  markAllNotificationsRead,
  markNotificationRead,
  markShipmentInTransit,
  rejectQuotation,
  removeOrganizationMember,
  selectQuotation,
  setCsrfToken,
  submitQuotation,
  updateDriverStatus,
  updateOrganizationMemberRole,
  updateOrganizationSettings,
  updateQuotation,
  updateShipmentStatus,
  updateTransportProviderStatus,
  updateVehicleStatus,
  uploadShipmentDocument,
  withdrawQuotation,
} from './api.js';

describe('api service', () => {
  afterEach(() => {
    clearCsrfToken();
    vi.unstubAllGlobals();
    vi.useRealTimers();
  });

  it('normalizes trailing slashes in VITE_API_BASE_URL', () => {
    expect(getApiBaseUrl({ VITE_API_BASE_URL: 'http://localhost:5000///' })).toBe(
      'http://localhost:5000',
    );
    expect(getApiBaseUrl({})).toBe('');
  });

  it('throws ApiError when API base URL is missing', async () => {
    await expect(fetchHealthStatus({ baseUrl: '' })).rejects.toMatchObject({
      name: 'ApiError',
      code: 'API_BASE_URL_MISSING',
    });
  });

  it('includes credentials and returns parsed health payload for 200 and 503 responses', async () => {
    const payload = {
      status: 'degraded',
      service: 'cargomesh-api',
      database: { status: 'disconnected' },
      timestamp: '2026-12-05T11:30:00.000Z',
    };

    const fetchMock = vi.fn().mockResolvedValue({
      ok: false,
      status: 503,
      headers: { get: () => 'application/json' },
      json: async () => payload,
    });
    vi.stubGlobal('fetch', fetchMock);

    const result = await fetchHealthStatus({ baseUrl: 'http://localhost:5000' });
    expect(result).toEqual(payload);
    expect(fetchMock.mock.calls[0][1].credentials).toBe('include');
  });

  it('automatically fetches CSRF token for mutating requests and updates stored token on login', async () => {
    const fetchMock = vi
      .fn()
      .mockResolvedValueOnce({
        ok: true,
        status: 200,
        headers: { get: () => 'application/json' },
        json: async () => ({ csrfToken: 'initial-csrf-token' }),
      })
      .mockResolvedValueOnce({
        ok: true,
        status: 200,
        headers: { get: () => 'application/json' },
        json: async () => ({
          user: { id: 'u1', fullName: 'Abebe', email: 'abebe@example.com' },
          organization: { id: 'o1', name: 'Addis Freight' },
          membership: { role: 'organization_owner' },
          csrfToken: 'rotated-csrf-token',
        }),
      });
    vi.stubGlobal('fetch', fetchMock);

    await loginAccount(
      { email: 'abebe@example.com', password: 'password-123456' },
      { baseUrl: 'http://localhost:5000' },
    );

    expect(fetchMock).toHaveBeenCalledTimes(2);
    expect(fetchMock.mock.calls[0][0]).toBe('http://localhost:5000/api/v1/auth/csrf-token');
    expect(fetchMock.mock.calls[1][1].headers['X-CSRF-Token']).toBe('initial-csrf-token');
    expect(fetchMock.mock.calls[1][1].credentials).toBe('include');
    expect(getCsrfToken()).toBe('rotated-csrf-token');
  });

  it('clears CSRF token after logoutAccount', async () => {
    setCsrfToken('active-csrf-token');
    vi.stubGlobal(
      'fetch',
      vi.fn().mockResolvedValue({
        ok: true,
        status: 200,
        headers: { get: () => 'application/json' },
        json: async () => ({ message: 'Logged out successfully.' }),
      }),
    );

    await logoutAccount({ baseUrl: 'http://localhost:5000' });
    expect(getCsrfToken()).toBeNull();
  });

  it('throws structured ApiError for non-OK HTTP JSON error responses', async () => {
    vi.stubGlobal(
      'fetch',
      vi.fn().mockResolvedValue({
        ok: false,
        status: 404,
        headers: { get: () => 'application/json' },
        json: async () => ({
          error: {
            code: 'NOT_FOUND',
            message: 'The requested resource was not found.',
          },
        }),
      }),
    );

    await expect(
      apiRequest('/api/v1/missing', { baseUrl: 'http://localhost:5000' }),
    ).rejects.toMatchObject({
      name: 'ApiError',
      status: 404,
      code: 'NOT_FOUND',
      message: 'The requested resource was not found.',
    });
  });

  it('throws ApiError with NETWORK_ERROR when fetch rejects', async () => {
    vi.stubGlobal('fetch', vi.fn().mockRejectedValue(new TypeError('Failed to fetch')));

    await expect(
      fetchHealthStatus({ baseUrl: 'http://localhost:5000' }),
    ).rejects.toMatchObject({
      name: 'ApiError',
      code: 'NETWORK_ERROR',
    });
  });

  it('throws ApiError with INVALID_HEALTH_PAYLOAD when database status is missing', async () => {
    vi.stubGlobal(
      'fetch',
      vi.fn().mockResolvedValue({
        ok: true,
        status: 200,
        headers: { get: () => 'application/json' },
        json: async () => ({ status: 'ok' }),
      }),
    );

    await expect(
      fetchHealthStatus({ baseUrl: 'http://localhost:5000' }),
    ).rejects.toMatchObject({
      name: 'ApiError',
      code: 'INVALID_HEALTH_PAYLOAD',
    });
  });

  it('throws ApiError with REQUEST_TIMEOUT when request exceeds timeoutMs', async () => {
    vi.useFakeTimers();
    vi.stubGlobal(
      'fetch',
      vi.fn((_url, { signal }) => {
        return new Promise((_resolve, reject) => {
          signal.addEventListener('abort', () => {
            const abortErr = new Error('Aborted');
            abortErr.name = 'AbortError';
            reject(abortErr);
          });
        });
      }),
    );

    const pending = fetchHealthStatus({ baseUrl: 'http://localhost:5000', timeoutMs: 250 });
    const assertion = expect(pending).rejects.toMatchObject({
      name: 'ApiError',
      code: 'REQUEST_TIMEOUT',
    });
    await vi.advanceTimersByTimeAsync(250);
    await assertion;
  });

  it('builds transport provider list query parameters and sends CSRF headers on create/status mutations', async () => {
    setCsrfToken('provider-csrf-token');
    const fetchMock = vi
      .fn()
      .mockResolvedValueOnce({
        ok: true,
        status: 200,
        headers: { get: () => 'application/json' },
        json: async () => ({ providers: [], pagination: { page: 2, limit: 10, total: 0, totalPages: 1 } }),
      })
      .mockResolvedValueOnce({
        ok: true,
        status: 201,
        headers: { get: () => 'application/json' },
        json: async () => ({ provider: { id: 'p1', name: 'Awash Express' } }),
      })
      .mockResolvedValueOnce({
        ok: true,
        status: 200,
        headers: { get: () => 'application/json' },
        json: async () => ({ provider: { id: 'p1', status: 'inactive' } }),
      });

    vi.stubGlobal('fetch', fetchMock);

    await fetchTransportProviders(
      { search: 'Awash', status: 'active', page: 2, limit: 10 },
      { baseUrl: 'http://localhost:5000' },
    );
    expect(fetchMock.mock.calls[0][0]).toBe(
      'http://localhost:5000/api/v1/transport-providers?search=Awash&status=active&page=2&limit=10',
    );

    await createTransportProvider({ name: 'Awash Express' }, { baseUrl: 'http://localhost:5000' });
    expect(fetchMock.mock.calls[1][1].method).toBe('POST');
    expect(fetchMock.mock.calls[1][1].headers['X-CSRF-Token']).toBe('provider-csrf-token');

    await updateTransportProviderStatus('p1', 'inactive', { baseUrl: 'http://localhost:5000' });
    expect(fetchMock.mock.calls[2][0]).toBe(
      'http://localhost:5000/api/v1/transport-providers/p1/status',
    );
    expect(fetchMock.mock.calls[2][1].method).toBe('PATCH');
    expect(fetchMock.mock.calls[2][1].body).toBe(JSON.stringify({ status: 'inactive' }));
  });

  it('builds vehicle query parameters and sends CSRF headers on vehicle create/status mutations', async () => {
    setCsrfToken('vehicle-csrf-token');
    const fetchMock = vi
      .fn()
      .mockResolvedValueOnce({
        ok: true,
        status: 200,
        headers: { get: () => 'application/json' },
        json: async () => ({ vehicles: [], pagination: { page: 1, limit: 10, total: 0, totalPages: 1 } }),
      })
      .mockResolvedValueOnce({
        ok: true,
        status: 200,
        headers: { get: () => 'application/json' },
        json: async () => ({ vehicles: [], pagination: { page: 1, limit: 10, total: 0, totalPages: 1 } }),
      })
      .mockResolvedValueOnce({
        ok: true,
        status: 201,
        headers: { get: () => 'application/json' },
        json: async () => ({ vehicle: { id: 'v1', registrationNumber: 'ET 3-45821' } }),
      })
      .mockResolvedValueOnce({
        ok: true,
        status: 200,
        headers: { get: () => 'application/json' },
        json: async () => ({ vehicle: { id: 'v1', operationalStatus: 'retired' } }),
      });

    vi.stubGlobal('fetch', fetchMock);

    await fetchVehicles(
      {
        search: 'ET 3',
        providerId: 'p1',
        operationalStatus: 'operational',
        availabilityStatus: 'available',
        page: 1,
        limit: 10,
      },
      { baseUrl: 'http://localhost:5000' },
    );
    expect(fetchMock.mock.calls[0][0]).toBe(
      'http://localhost:5000/api/v1/vehicles?search=ET+3&providerId=p1&operationalStatus=operational&availabilityStatus=available&page=1&limit=10',
    );

    await fetchProviderVehicles('p1', { page: 1, limit: 10 }, { baseUrl: 'http://localhost:5000' });
    expect(fetchMock.mock.calls[1][0]).toBe(
      'http://localhost:5000/api/v1/transport-providers/p1/vehicles?page=1&limit=10',
    );

    await createVehicle(
      {
        transportProvider: 'p1',
        registrationNumber: 'ET 3-45821',
        vehicleType: 'heavy_truck',
        capacityKg: 15000,
      },
      { baseUrl: 'http://localhost:5000' },
    );
    expect(fetchMock.mock.calls[2][1].method).toBe('POST');
    expect(fetchMock.mock.calls[2][1].headers['X-CSRF-Token']).toBe('vehicle-csrf-token');

    await updateVehicleStatus('v1', { operationalStatus: 'retired' }, { baseUrl: 'http://localhost:5000' });
    expect(fetchMock.mock.calls[3][0]).toBe(
      'http://localhost:5000/api/v1/vehicles/v1/status',
    );
    expect(fetchMock.mock.calls[3][1].method).toBe('PATCH');
  });

  it('builds driver query parameters and sends CSRF headers on driver create/status mutations', async () => {
    setCsrfToken('driver-csrf-token');
    const fetchMock = vi
      .fn()
      .mockResolvedValueOnce({
        ok: true,
        status: 200,
        headers: { get: () => 'application/json' },
        json: async () => ({ drivers: [], pagination: { page: 1, limit: 10, total: 0, totalPages: 1 } }),
      })
      .mockResolvedValueOnce({
        ok: true,
        status: 200,
        headers: { get: () => 'application/json' },
        json: async () => ({ drivers: [], pagination: { page: 1, limit: 10, total: 0, totalPages: 1 } }),
      })
      .mockResolvedValueOnce({
        ok: true,
        status: 201,
        headers: { get: () => 'application/json' },
        json: async () => ({ driver: { id: 'd1', fullName: 'Abebe Bikila' } }),
      })
      .mockResolvedValueOnce({
        ok: true,
        status: 200,
        headers: { get: () => 'application/json' },
        json: async () => ({ driver: { id: 'd1', status: 'inactive' } }),
      });

    vi.stubGlobal('fetch', fetchMock);

    await fetchDrivers(
      {
        search: 'Abebe',
        providerId: 'p1',
        status: 'active',
        page: 1,
        limit: 10,
      },
      { baseUrl: 'http://localhost:5000' },
    );
    expect(fetchMock.mock.calls[0][0]).toBe(
      'http://localhost:5000/api/v1/drivers?search=Abebe&providerId=p1&status=active&page=1&limit=10',
    );

    await fetchProviderDrivers('p1', { status: 'inactive', page: 1, limit: 10 }, { baseUrl: 'http://localhost:5000' });
    expect(fetchMock.mock.calls[1][0]).toBe(
      'http://localhost:5000/api/v1/transport-providers/p1/drivers?status=inactive&page=1&limit=10',
    );

    await createDriver(
      {
        transportProvider: 'p1',
        fullName: 'Abebe Bikila',
        phone: '+251911223344',
        licenseNumber: 'ET-DL-1234',
        licenseClass: 'CE',
        licenseExpiryDate: '2029-12-31',
      },
      { baseUrl: 'http://localhost:5000' },
    );
    expect(fetchMock.mock.calls[2][1].method).toBe('POST');
    expect(fetchMock.mock.calls[2][1].headers['X-CSRF-Token']).toBe('driver-csrf-token');

    await updateDriverStatus('d1', { status: 'inactive' }, { baseUrl: 'http://localhost:5000' });
    expect(fetchMock.mock.calls[3][0]).toBe(
      'http://localhost:5000/api/v1/drivers/d1/status',
    );
    expect(fetchMock.mock.calls[3][1].method).toBe('PATCH');
    expect(fetchMock.mock.calls[3][1].body).toBe(JSON.stringify({ status: 'inactive' }));
  });

  it('builds shipment query parameters and sends CSRF headers on shipment create/status mutations', async () => {
    setCsrfToken('shipment-csrf-token');
    const fetchMock = vi
      .fn()
      .mockResolvedValueOnce({
        ok: true,
        status: 200,
        headers: { get: () => 'application/json' },
        json: async () => ({ shipments: [], pagination: { page: 1, limit: 10, total: 0, totalPages: 1 } }),
      })
      .mockResolvedValueOnce({
        ok: true,
        status: 201,
        headers: { get: () => 'application/json' },
        json: async () => ({ shipment: { id: 's1', shipmentNumber: 'SHP-2026-00001' } }),
      })
      .mockResolvedValueOnce({
        ok: true,
        status: 200,
        headers: { get: () => 'application/json' },
        json: async () => ({ shipment: { id: 's1', status: 'pending' } }),
      });

    vi.stubGlobal('fetch', fetchMock);

    await fetchShipments(
      {
        search: 'Coffee',
        status: 'draft',
        cargoType: 'palletized',
        originCity: 'Addis Ababa',
        destinationCity: 'Djibouti City',
        page: 2,
        limit: 10,
      },
      { baseUrl: 'http://localhost:5000' },
    );
    expect(fetchMock.mock.calls[0][0]).toBe(
      'http://localhost:5000/api/v1/shipments?search=Coffee&status=draft&cargoType=palletized&originCity=Addis+Ababa&destinationCity=Djibouti+City&page=2&limit=10',
    );

    await createShipment(
      {
        description: 'Coffee Beans',
        cargoType: 'palletized',
        weightKg: 12500,
      },
      { baseUrl: 'http://localhost:5000' },
    );
    expect(fetchMock.mock.calls[1][1].method).toBe('POST');
    expect(fetchMock.mock.calls[1][1].headers['X-CSRF-Token']).toBe('shipment-csrf-token');

    await updateShipmentStatus('s1', { status: 'pending' }, { baseUrl: 'http://localhost:5000' });
    expect(fetchMock.mock.calls[2][0]).toBe(
      'http://localhost:5000/api/v1/shipments/s1/status',
    );
    expect(fetchMock.mock.calls[2][1].method).toBe('PATCH');
    expect(fetchMock.mock.calls[2][1].body).toBe(JSON.stringify({ status: 'pending' }));
  });

  it('builds assignment query parameters and sends CSRF headers on assignment create/cancel mutations', async () => {
    setCsrfToken('assignment-csrf-token');
    const fetchMock = vi
      .fn()
      .mockResolvedValueOnce({
        ok: true,
        status: 200,
        headers: { get: () => 'application/json' },
        json: async () => ({ assignments: [], pagination: { page: 1, limit: 10, total: 0, totalPages: 1 } }),
      })
      .mockResolvedValueOnce({
        ok: true,
        status: 200,
        headers: { get: () => 'application/json' },
        json: async () => ({ assignments: [], pagination: { page: 1, limit: 20, total: 0, totalPages: 1 } }),
      })
      .mockResolvedValueOnce({
        ok: true,
        status: 201,
        headers: { get: () => 'application/json' },
        json: async () => ({ assignment: { id: 'a1', status: 'active' } }),
      })
      .mockResolvedValueOnce({
        ok: true,
        status: 200,
        headers: { get: () => 'application/json' },
        json: async () => ({ assignment: { id: 'a1', status: 'cancelled' } }),
      });

    vi.stubGlobal('fetch', fetchMock);

    await fetchAssignments(
      {
        shipmentId: 's1',
        providerId: 'p1',
        vehicleId: 'v1',
        driverId: 'd1',
        status: 'active',
        page: 1,
        limit: 10,
      },
      { baseUrl: 'http://localhost:5000' },
    );
    expect(fetchMock.mock.calls[0][0]).toBe(
      'http://localhost:5000/api/v1/assignments?shipmentId=s1&providerId=p1&vehicleId=v1&driverId=d1&status=active&page=1&limit=10',
    );

    await fetchShipmentAssignments('s1', { page: 1, limit: 20 }, { baseUrl: 'http://localhost:5000' });
    expect(fetchMock.mock.calls[1][0]).toBe(
      'http://localhost:5000/api/v1/shipments/s1/assignments?page=1&limit=20',
    );

    await createAssignment(
      { shipment: 's1', transportProvider: 'p1', vehicle: 'v1', driver: 'd1' },
      { baseUrl: 'http://localhost:5000' },
    );
    expect(fetchMock.mock.calls[2][1].method).toBe('POST');
    expect(fetchMock.mock.calls[2][1].headers['X-CSRF-Token']).toBe('assignment-csrf-token');

    await cancelAssignment(
      'a1',
      { cancellationReason: 'Switched truck' },
      { baseUrl: 'http://localhost:5000' },
    );
    expect(fetchMock.mock.calls[3][0]).toBe(
      'http://localhost:5000/api/v1/assignments/a1/cancel',
    );
    expect(fetchMock.mock.calls[3][1].method).toBe('POST');
    expect(fetchMock.mock.calls[3][1].headers['X-CSRF-Token']).toBe('assignment-csrf-token');
  });

  it('calls shipment execution and event history endpoints with CSRF protection', async () => {
    setCsrfToken('exec-csrf-token');
    const fetchMock = vi
      .fn()
      .mockResolvedValueOnce({
        ok: true,
        status: 200,
        headers: { get: () => 'application/json' },
        json: async () => ({ events: [], pagination: { page: 1, limit: 50, total: 0, totalPages: 1 } }),
      })
      .mockResolvedValueOnce({
        ok: true,
        status: 200,
        headers: { get: () => 'application/json' },
        json: async () => ({ shipment: { id: 's1', status: 'picked_up' } }),
      })
      .mockResolvedValueOnce({
        ok: true,
        status: 200,
        headers: { get: () => 'application/json' },
        json: async () => ({ shipment: { id: 's1', status: 'in_transit' } }),
      })
      .mockResolvedValueOnce({
        ok: true,
        status: 200,
        headers: { get: () => 'application/json' },
        json: async () => ({ shipment: { id: 's1', status: 'delivered' } }),
      });

    vi.stubGlobal('fetch', fetchMock);

    await fetchShipmentEvents('s1', { page: 1, limit: 50 }, { baseUrl: 'http://localhost:5000' });
    expect(fetchMock.mock.calls[0][0]).toBe(
      'http://localhost:5000/api/v1/shipments/s1/events?page=1&limit=50',
    );

    await confirmShipmentPickup('s1', { driverConfirmed: true, notes: 'Loaded' }, { baseUrl: 'http://localhost:5000' });
    expect(fetchMock.mock.calls[1][0]).toBe('http://localhost:5000/api/v1/shipments/s1/pickup');
    expect(fetchMock.mock.calls[1][1].method).toBe('POST');
    expect(fetchMock.mock.calls[1][1].headers['X-CSRF-Token']).toBe('exec-csrf-token');

    await markShipmentInTransit('s1', { notes: 'Highway corridor' }, { baseUrl: 'http://localhost:5000' });
    expect(fetchMock.mock.calls[2][0]).toBe('http://localhost:5000/api/v1/shipments/s1/in-transit');
    expect(fetchMock.mock.calls[2][1].method).toBe('POST');

    await confirmShipmentDelivery('s1', { receiverName: 'Solomon Desta' }, { baseUrl: 'http://localhost:5000' });
    expect(fetchMock.mock.calls[3][0]).toBe('http://localhost:5000/api/v1/shipments/s1/deliver');
    expect(fetchMock.mock.calls[3][1].method).toBe('POST');
  });

  it('calls shipment quotation endpoints with query params and CSRF protection', async () => {
    setCsrfToken('quote-csrf-token');
    const jsonOk = (body) => ({
      ok: true,
      status: 200,
      headers: { get: () => 'application/json' },
      json: async () => body,
    });
    const fetchMock = vi
      .fn()
      .mockResolvedValueOnce(jsonOk({ quotations: [], pagination: { page: 1, limit: 25, total: 0, totalPages: 1 } }))
      .mockResolvedValueOnce({ ...jsonOk({ quotation: { id: 'q1' } }), status: 201 })
      .mockResolvedValueOnce(jsonOk({ quotation: { id: 'q1' } }))
      .mockResolvedValueOnce(jsonOk({ quotation: { id: 'q1', quotedAmount: 150000 } }))
      .mockResolvedValueOnce(jsonOk({ quotation: { id: 'q1', status: 'submitted' } }))
      .mockResolvedValueOnce(jsonOk({ quotation: { id: 'q1', status: 'selected' } }))
      .mockResolvedValueOnce(jsonOk({ quotation: { id: 'q1', status: 'rejected' } }))
      .mockResolvedValueOnce(jsonOk({ quotation: { id: 'q1', status: 'withdrawn' } }));

    vi.stubGlobal('fetch', fetchMock);
    const opts = { baseUrl: 'http://localhost:5000' };

    await fetchShipmentQuotations(
      's1',
      { providerId: 'p1', status: 'submitted', currency: 'ETB', sortBy: 'amount_asc', page: 1, limit: 25 },
      opts,
    );
    expect(fetchMock.mock.calls[0][0]).toBe(
      'http://localhost:5000/api/v1/shipments/s1/quotations?providerId=p1&status=submitted&currency=ETB&sortBy=amount_asc&page=1&limit=25',
    );

    await createShipmentQuotation(
      's1',
      {
        transportProvider: 'p1',
        quotedAmount: 145050,
        currency: 'ETB',
        estimatedTransitDays: 3,
        validUntil: '2099-01-15',
      },
      opts,
    );
    expect(fetchMock.mock.calls[1][0]).toBe('http://localhost:5000/api/v1/shipments/s1/quotations');
    expect(fetchMock.mock.calls[1][1].method).toBe('POST');
    expect(fetchMock.mock.calls[1][1].headers['X-CSRF-Token']).toBe('quote-csrf-token');

    await fetchQuotation('q1', opts);
    expect(fetchMock.mock.calls[2][0]).toBe('http://localhost:5000/api/v1/quotations/q1');

    await updateQuotation('q1', { quotedAmount: 150000 }, opts);
    expect(fetchMock.mock.calls[3][0]).toBe('http://localhost:5000/api/v1/quotations/q1');
    expect(fetchMock.mock.calls[3][1].method).toBe('PATCH');
    expect(fetchMock.mock.calls[3][1].headers['X-CSRF-Token']).toBe('quote-csrf-token');

    await submitQuotation('q1', opts);
    expect(fetchMock.mock.calls[4][0]).toBe('http://localhost:5000/api/v1/quotations/q1/submit');
    expect(fetchMock.mock.calls[4][1].method).toBe('POST');

    await selectQuotation('q1', opts);
    expect(fetchMock.mock.calls[5][0]).toBe('http://localhost:5000/api/v1/quotations/q1/select');
    expect(fetchMock.mock.calls[5][1].method).toBe('POST');

    await rejectQuotation('q1', opts);
    expect(fetchMock.mock.calls[6][0]).toBe('http://localhost:5000/api/v1/quotations/q1/reject');
    expect(fetchMock.mock.calls[6][1].method).toBe('POST');

    await withdrawQuotation('q1', opts);
    expect(fetchMock.mock.calls[7][0]).toBe('http://localhost:5000/api/v1/quotations/q1/withdraw');
    expect(fetchMock.mock.calls[7][1].method).toBe('POST');
  });

  it('calls shipment document list, multipart upload with CSRF, and authenticated download endpoints', async () => {
    setCsrfToken('doc-csrf-token');
    const sampleBlob = new Blob(['%PDF-1.4 mock %%EOF'], { type: 'application/pdf' });
    const fetchMock = vi
      .fn()
      .mockResolvedValueOnce({
        ok: true,
        status: 200,
        headers: { get: () => 'application/json' },
        json: async () => ({ documents: [], pagination: { page: 1, limit: 20, total: 0, totalPages: 1 } }),
      })
      .mockResolvedValueOnce({
        ok: true,
        status: 201,
        headers: { get: () => 'application/json' },
        json: async () => ({ document: { id: 'd1', originalFilename: 'pod.pdf' } }),
      })
      .mockResolvedValueOnce({
        ok: true,
        status: 200,
        headers: {
          get: (headerName) => {
            if (headerName.toLowerCase() === 'content-disposition') {
              return 'attachment; filename="pod.pdf"; filename*=UTF-8\'\'pod.pdf';
            }
            if (headerName.toLowerCase() === 'content-type') {
              return 'application/pdf';
            }
            return null;
          },
        },
        blob: async () => sampleBlob,
      });

    vi.stubGlobal('fetch', fetchMock);
    const opts = { baseUrl: 'http://localhost:5000' };

    await fetchShipmentDocuments('s1', { documentType: 'proof_of_delivery', page: 1, limit: 20 }, opts);
    expect(fetchMock.mock.calls[0][0]).toBe(
      'http://localhost:5000/api/v1/shipments/s1/documents?documentType=proof_of_delivery&page=1&limit=20',
    );

    const file = new File([sampleBlob], 'pod.pdf', { type: 'application/pdf' });
    await uploadShipmentDocument(
      's1',
      { file, documentType: 'proof_of_delivery', description: 'Signed POD' },
      opts,
    );
    expect(fetchMock.mock.calls[1][0]).toBe('http://localhost:5000/api/v1/shipments/s1/documents');
    expect(fetchMock.mock.calls[1][1].method).toBe('POST');
    expect(fetchMock.mock.calls[1][1].headers['X-CSRF-Token']).toBe('doc-csrf-token');
    expect(fetchMock.mock.calls[1][1].headers['Content-Type']).toBeUndefined();
    expect(fetchMock.mock.calls[1][1].body).toBeInstanceOf(FormData);

    const downloaded = await downloadShipmentDocument('d1', opts);
    expect(fetchMock.mock.calls[2][0]).toBe('http://localhost:5000/api/v1/documents/d1/download');
    expect(downloaded.filename).toBe('pod.pdf');
    expect(downloaded.contentType).toBe('application/pdf');
    expect(downloaded.blob).toBe(sampleBlob);
  });

  it('fetches organization operations dashboard overview with credentials', async () => {
    const overviewPayload = {
      generatedAt: '2026-12-05T12:00:00.000Z',
      shipmentCounts: { total: 5, draft: 1, pending: 1, assigned: 1, picked_up: 0, in_transit: 1, delivered: 1, cancelled: 0, overdue: 0 },
      fleetCounts: { total: 3, available: 2, unavailable: 1, maintenance: 0, retired: 0 },
      statusDistribution: [],
      attentionItems: [],
      recentActivity: [],
    };
    const fetchMock = vi.fn().mockResolvedValueOnce({
      ok: true,
      status: 200,
      headers: { get: () => 'application/json' },
      json: async () => overviewPayload,
    });
    vi.stubGlobal('fetch', fetchMock);

    const data = await fetchDashboardOverview({ baseUrl: 'http://localhost:5000' });
    expect(fetchMock.mock.calls[0][0]).toBe('http://localhost:5000/api/v1/dashboard/overview');
    expect(fetchMock.mock.calls[0][1].credentials).toBe('include');
    expect(data).toEqual(overviewPayload);
  });

  it('calls notification listing, unread count, single read, and mark-all-read endpoints with CSRF', async () => {
    setCsrfToken('notif-csrf-token');
    const jsonOk = (body) => ({
      ok: true,
      status: 200,
      headers: { get: () => 'application/json' },
      json: async () => body,
    });
    const fetchMock = vi
      .fn()
      .mockResolvedValueOnce(jsonOk({ notifications: [], unreadCount: 2, pagination: { page: 1, limit: 10, total: 0, totalPages: 1 } }))
      .mockResolvedValueOnce(jsonOk({ unreadCount: 2 }))
      .mockResolvedValueOnce(jsonOk({ notification: { id: 'n1', isRead: true } }))
      .mockResolvedValueOnce(jsonOk({ updatedCount: 2, unreadCount: 0 }));
    vi.stubGlobal('fetch', fetchMock);
    const opts = { baseUrl: 'http://localhost:5000' };

    await fetchNotifications({ unreadOnly: true, page: 2, limit: 15 }, opts);
    expect(fetchMock.mock.calls[0][0]).toBe(
      'http://localhost:5000/api/v1/notifications?unreadOnly=true&page=2&limit=15',
    );

    await fetchUnreadNotificationCount(opts);
    expect(fetchMock.mock.calls[1][0]).toBe(
      'http://localhost:5000/api/v1/notifications/unread-count',
    );

    await markNotificationRead('n1', opts);
    expect(fetchMock.mock.calls[2][0]).toBe('http://localhost:5000/api/v1/notifications/n1/read');
    expect(fetchMock.mock.calls[2][1].method).toBe('PATCH');
    expect(fetchMock.mock.calls[2][1].headers['X-CSRF-Token']).toBe('notif-csrf-token');

    await markAllNotificationsRead(opts);
    expect(fetchMock.mock.calls[3][0]).toBe('http://localhost:5000/api/v1/notifications/read-all');
    expect(fetchMock.mock.calls[3][1].method).toBe('PATCH');
    expect(fetchMock.mock.calls[3][1].headers['X-CSRF-Token']).toBe('notif-csrf-token');
  });

  it('calls organization settings and team member endpoints with CSRF protection', async () => {
    setCsrfToken('org-csrf-token');
    const jsonOk = (body, status = 200) => ({
      ok: true,
      status,
      headers: { get: () => 'application/json' },
      json: async () => body,
    });
    const fetchMock = vi
      .fn()
      .mockResolvedValueOnce(jsonOk({ organization: { id: 'o1', name: 'Awash Freight' } }))
      .mockResolvedValueOnce(jsonOk({ organization: { id: 'o1', name: 'Awash Logistics' } }))
      .mockResolvedValueOnce(jsonOk({ members: [], pagination: { page: 1, limit: 20, total: 0, totalPages: 1 } }))
      .mockResolvedValueOnce(jsonOk({ member: { id: 'm2', role: 'dispatcher' } }, 201))
      .mockResolvedValueOnce(jsonOk({ member: { id: 'm2', role: 'operations_manager' } }))
      .mockResolvedValueOnce(jsonOk({ member: { id: 'm2', status: 'suspended' } }));
    vi.stubGlobal('fetch', fetchMock);
    const opts = { baseUrl: 'http://localhost:5000' };

    await fetchOrganizationSettings(opts);
    expect(fetchMock.mock.calls[0][0]).toBe('http://localhost:5000/api/v1/organization');

    await updateOrganizationSettings({ name: 'Awash Logistics' }, opts);
    expect(fetchMock.mock.calls[1][0]).toBe('http://localhost:5000/api/v1/organization');
    expect(fetchMock.mock.calls[1][1].method).toBe('PATCH');
    expect(fetchMock.mock.calls[1][1].headers['X-CSRF-Token']).toBe('org-csrf-token');

    await fetchOrganizationMembers({ search: 'abebe', role: 'dispatcher', page: 2, limit: 10 }, opts);
    expect(fetchMock.mock.calls[2][0]).toBe(
      'http://localhost:5000/api/v1/organization/members?search=abebe&role=dispatcher&page=2&limit=10',
    );

    await addOrganizationMember({ email: 'new@example.com', role: 'dispatcher' }, opts);
    expect(fetchMock.mock.calls[3][0]).toBe('http://localhost:5000/api/v1/organization/members');
    expect(fetchMock.mock.calls[3][1].method).toBe('POST');
    expect(fetchMock.mock.calls[3][1].headers['X-CSRF-Token']).toBe('org-csrf-token');

    await updateOrganizationMemberRole('m2', { role: 'operations_manager' }, opts);
    expect(fetchMock.mock.calls[4][0]).toBe('http://localhost:5000/api/v1/organization/members/m2');
    expect(fetchMock.mock.calls[4][1].method).toBe('PATCH');

    await removeOrganizationMember('m2', opts);
    expect(fetchMock.mock.calls[5][0]).toBe('http://localhost:5000/api/v1/organization/members/m2');
    expect(fetchMock.mock.calls[5][1].method).toBe('DELETE');
  });
});
