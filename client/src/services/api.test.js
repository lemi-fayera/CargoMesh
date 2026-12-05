import { afterEach, describe, expect, it, vi } from 'vitest';
import { ApiError, apiRequest, fetchHealthStatus, getApiBaseUrl } from './api.js';

describe('api service', () => {
  afterEach(() => {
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

  it('returns parsed health payload for 200 and 503 responses', async () => {
    const payload = {
      status: 'degraded',
      service: 'cargomesh-api',
      database: { status: 'disconnected' },
      timestamp: '2026-12-05T11:30:00.000Z',
    };

    vi.stubGlobal(
      'fetch',
      vi.fn().mockResolvedValue({
        ok: false,
        status: 503,
        headers: { get: () => 'application/json' },
        json: async () => payload,
      }),
    );

    const result = await fetchHealthStatus({ baseUrl: 'http://localhost:5000' });
    expect(result).toEqual(payload);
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
});
