/**
 * Structured API error for HTTP, network, and configuration failures.
 */
export class ApiError extends Error {
  constructor(message, { status = null, code = 'API_ERROR', data = null } = {}) {
    super(message);
    this.name = 'ApiError';
    this.status = status;
    this.code = code;
    this.data = data;
  }
}

/**
 * Resolve and normalize the configured API base URL from Vite environment configuration.
 */
export function getApiBaseUrl(env = import.meta.env) {
  const raw = typeof env?.VITE_API_BASE_URL === 'string' ? env.VITE_API_BASE_URL.trim() : '';
  return raw.replace(/\/+$/, '');
}

/**
 * Perform a JSON REST request against the CargoMesh API.
 */
export async function apiRequest(
  path,
  {
    method = 'GET',
    body,
    headers = {},
    signal,
    timeoutMs = 10000,
    baseUrl = getApiBaseUrl(),
    allowStatuses = [],
  } = {},
) {
  if (!baseUrl) {
    throw new ApiError('API base URL is not configured (VITE_API_BASE_URL).', {
      code: 'API_BASE_URL_MISSING',
    });
  }

  const normalizedPath = path.startsWith('/') ? path : `/${path}`;
  const url = `${baseUrl}${normalizedPath}`;

  const controller = new AbortController();
  let timedOut = false;

  const onCallerAbort = () => {
    controller.abort(signal?.reason);
  };

  if (signal) {
    if (signal.aborted) {
      controller.abort(signal.reason);
    } else {
      signal.addEventListener('abort', onCallerAbort, { once: true });
    }
  }

  const timeoutId =
    Number.isFinite(timeoutMs) && timeoutMs > 0
      ? setTimeout(() => {
          timedOut = true;
          controller.abort();
        }, timeoutMs)
      : null;

  let response;
  try {
    response = await fetch(url, {
      method,
      headers: {
        Accept: 'application/json',
        ...(body !== undefined ? { 'Content-Type': 'application/json' } : {}),
        ...headers,
      },
      body: body !== undefined ? JSON.stringify(body) : undefined,
      signal: controller.signal,
    });
  } catch (error) {
    if (timedOut) {
      throw new ApiError('Request to the CargoMesh API timed out.', {
        code: 'REQUEST_TIMEOUT',
      });
    }
    if (error?.name === 'AbortError') {
      throw error;
    }
    throw new ApiError('Unable to reach the CargoMesh API server.', {
      code: 'NETWORK_ERROR',
    });
  } finally {
    if (timeoutId !== null) {
      clearTimeout(timeoutId);
    }
    if (signal) {
      signal.removeEventListener('abort', onCallerAbort);
    }
  }

  let payload = null;
  const contentType = response.headers.get('content-type') || '';
  if (contentType.includes('application/json')) {
    try {
      payload = await response.json();
    } catch {
      payload = null;
    }
  }

  if (!response.ok && !allowStatuses.includes(response.status)) {
    const message =
      payload?.error?.message || `API request failed with status ${response.status}.`;
    const code = payload?.error?.code || 'HTTP_ERROR';
    throw new ApiError(message, { status: response.status, code, data: payload });
  }

  return {
    status: response.status,
    ok: response.ok,
    data: payload,
  };
}

/**
 * Fetch backend API and database health status.
 * Accepts 503 degraded payloads so the UI can display explicit database disconnection status.
 */
export async function fetchHealthStatus({ signal, timeoutMs, baseUrl } = {}) {
  const result = await apiRequest('/api/v1/health', {
    signal,
    timeoutMs,
    baseUrl,
    allowStatuses: [503],
  });

  if (
    !result.data ||
    typeof result.data.status !== 'string' ||
    typeof result.data?.database?.status !== 'string'
  ) {
    throw new ApiError('Unexpected health response format from API.', {
      status: result.status,
      code: 'INVALID_HEALTH_PAYLOAD',
    });
  }

  return result.data;
}
