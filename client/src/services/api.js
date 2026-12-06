const MUTATING_METHODS = new Set(['POST', 'PUT', 'PATCH', 'DELETE']);

let inMemoryCsrfToken = null;

/**
 * Structured API error for HTTP, network, and configuration failures.
 */
export class ApiError extends Error {
  constructor(message, { status = null, code = 'API_ERROR', details = null, data = null } = {}) {
    super(message);
    this.name = 'ApiError';
    this.status = status;
    this.code = code;
    this.details = details;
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

export function setCsrfToken(token) {
  inMemoryCsrfToken = typeof token === 'string' && token.length > 0 ? token : null;
}

export function getCsrfToken() {
  return inMemoryCsrfToken;
}

export function clearCsrfToken() {
  inMemoryCsrfToken = null;
}

async function performFetch(url, { method, body, headers, signal, timeoutMs }) {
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

  const isFormData = typeof FormData !== 'undefined' && body instanceof FormData;
  const serializedBody =
    body === undefined ? undefined : isFormData ? body : JSON.stringify(body);

  try {
    return await fetch(url, {
      method,
      credentials: 'include',
      headers: {
        Accept: 'application/json',
        ...(body !== undefined && !isFormData ? { 'Content-Type': 'application/json' } : {}),
        ...headers,
      },
      body: serializedBody,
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
}

/**
 * Fetch a fresh synchronizer CSRF token bound to the current session cookie.
 */
export async function fetchCsrfToken({ signal, timeoutMs = 10000, baseUrl = getApiBaseUrl() } = {}) {
  const result = await apiRequest('/api/v1/auth/csrf-token', {
    method: 'GET',
    signal,
    timeoutMs,
    baseUrl,
  });

  const token = result.data?.csrfToken;
  if (typeof token !== 'string' || !token) {
    throw new ApiError('API did not return a valid CSRF token.', {
      status: result.status,
      code: 'INVALID_CSRF_RESPONSE',
    });
  }

  setCsrfToken(token);
  return token;
}

/**
 * Perform a JSON REST request against the CargoMesh API with credentials and CSRF handling.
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
    _retriedCsrf = false,
  } = {},
) {
  if (!baseUrl) {
    throw new ApiError('API base URL is not configured (VITE_API_BASE_URL).', {
      code: 'API_BASE_URL_MISSING',
    });
  }

  const normalizedMethod = method.toUpperCase();
  const normalizedPath = path.startsWith('/') ? path : `/${path}`;
  const url = `${baseUrl}${normalizedPath}`;

  const requestHeaders = { ...headers };
  if (MUTATING_METHODS.has(normalizedMethod)) {
    let token = getCsrfToken();
    if (!token) {
      token = await fetchCsrfToken({ signal, timeoutMs, baseUrl });
    }
    requestHeaders['X-CSRF-Token'] = token;
  }

  const response = await performFetch(url, {
    method: normalizedMethod,
    body,
    headers: requestHeaders,
    signal,
    timeoutMs,
  });

  let payload = null;
  const contentType = response.headers.get('content-type') || '';
  if (contentType.includes('application/json')) {
    try {
      payload = await response.json();
    } catch {
      payload = null;
    }
  }

  if (typeof payload?.csrfToken === 'string' && payload.csrfToken) {
    setCsrfToken(payload.csrfToken);
  }

  if (
    response.status === 403 &&
    payload?.error?.code === 'INVALID_CSRF_TOKEN' &&
    MUTATING_METHODS.has(normalizedMethod) &&
    !_retriedCsrf
  ) {
    clearCsrfToken();
    await fetchCsrfToken({ signal, timeoutMs, baseUrl });
    return apiRequest(path, {
      method: normalizedMethod,
      body,
      headers,
      signal,
      timeoutMs,
      baseUrl,
      allowStatuses,
      _retriedCsrf: true,
    });
  }

  if (!response.ok && !allowStatuses.includes(response.status)) {
    const message =
      payload?.error?.message || `API request failed with status ${response.status}.`;
    const code = payload?.error?.code || 'HTTP_ERROR';
    const details = Array.isArray(payload?.error?.details) ? payload.error.details : null;
    throw new ApiError(message, { status: response.status, code, details, data: payload });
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

export async function registerAccount(payload, options = {}) {
  const result = await apiRequest('/api/v1/auth/register', {
    ...options,
    method: 'POST',
    body: payload,
  });
  return result.data;
}

export async function loginAccount(payload, options = {}) {
  const result = await apiRequest('/api/v1/auth/login', {
    ...options,
    method: 'POST',
    body: payload,
  });
  return result.data;
}

export async function logoutAccount(options = {}) {
  try {
    const result = await apiRequest('/api/v1/auth/logout', {
      ...options,
      method: 'POST',
    });
    return result.data;
  } finally {
    clearCsrfToken();
  }
}

export async function fetchCurrentUser(options = {}) {
  const result = await apiRequest('/api/v1/auth/me', {
    ...options,
    method: 'GET',
  });
  return result.data;
}

export async function fetchCurrentOrganization(options = {}) {
  const result = await apiRequest('/api/v1/organizations/current', {
    ...options,
    method: 'GET',
  });
  return result.data;
}

export async function fetchTransportProviders(
  { search = '', status = 'all', page = 1, limit = 10 } = {},
  options = {},
) {
  const params = new URLSearchParams();
  if (typeof search === 'string' && search.trim()) {
    params.set('search', search.trim());
  }
  if (status && status !== 'all') {
    params.set('status', status);
  }
  params.set('page', String(page));
  params.set('limit', String(limit));

  const query = params.toString();
  const result = await apiRequest(`/api/v1/transport-providers?${query}`, {
    ...options,
    method: 'GET',
  });
  return result.data;
}

export async function fetchTransportProvider(providerId, options = {}) {
  const result = await apiRequest(`/api/v1/transport-providers/${encodeURIComponent(providerId)}`, {
    ...options,
    method: 'GET',
  });
  return result.data;
}

export async function createTransportProvider(payload, options = {}) {
  const result = await apiRequest('/api/v1/transport-providers', {
    ...options,
    method: 'POST',
    body: payload,
  });
  return result.data;
}

export async function updateTransportProvider(providerId, payload, options = {}) {
  const result = await apiRequest(`/api/v1/transport-providers/${encodeURIComponent(providerId)}`, {
    ...options,
    method: 'PATCH',
    body: payload,
  });
  return result.data;
}

export async function updateTransportProviderStatus(providerId, status, options = {}) {
  const result = await apiRequest(
    `/api/v1/transport-providers/${encodeURIComponent(providerId)}/status`,
    {
      ...options,
      method: 'PATCH',
      body: { status },
    },
  );
  return result.data;
}

export async function fetchVehicles(
  {
    search = '',
    providerId = '',
    operationalStatus = 'all',
    availabilityStatus = 'all',
    page = 1,
    limit = 10,
  } = {},
  options = {},
) {
  const params = new URLSearchParams();
  if (typeof search === 'string' && search.trim()) {
    params.set('search', search.trim());
  }
  if (typeof providerId === 'string' && providerId.trim()) {
    params.set('providerId', providerId.trim());
  }
  if (operationalStatus && operationalStatus !== 'all') {
    params.set('operationalStatus', operationalStatus);
  }
  if (availabilityStatus && availabilityStatus !== 'all') {
    params.set('availabilityStatus', availabilityStatus);
  }
  params.set('page', String(page));
  params.set('limit', String(limit));

  const result = await apiRequest(`/api/v1/vehicles?${params.toString()}`, {
    ...options,
    method: 'GET',
  });
  return result.data;
}

export async function fetchProviderVehicles(
  providerId,
  { search = '', operationalStatus = 'all', availabilityStatus = 'all', page = 1, limit = 10 } = {},
  options = {},
) {
  const params = new URLSearchParams();
  if (typeof search === 'string' && search.trim()) {
    params.set('search', search.trim());
  }
  if (operationalStatus && operationalStatus !== 'all') {
    params.set('operationalStatus', operationalStatus);
  }
  if (availabilityStatus && availabilityStatus !== 'all') {
    params.set('availabilityStatus', availabilityStatus);
  }
  params.set('page', String(page));
  params.set('limit', String(limit));

  const result = await apiRequest(
    `/api/v1/transport-providers/${encodeURIComponent(providerId)}/vehicles?${params.toString()}`,
    {
      ...options,
      method: 'GET',
    },
  );
  return result.data;
}

export async function fetchVehicle(vehicleId, options = {}) {
  const result = await apiRequest(`/api/v1/vehicles/${encodeURIComponent(vehicleId)}`, {
    ...options,
    method: 'GET',
  });
  return result.data;
}

export async function createVehicle(payload, options = {}) {
  const result = await apiRequest('/api/v1/vehicles', {
    ...options,
    method: 'POST',
    body: payload,
  });
  return result.data;
}

export async function updateVehicle(vehicleId, payload, options = {}) {
  const result = await apiRequest(`/api/v1/vehicles/${encodeURIComponent(vehicleId)}`, {
    ...options,
    method: 'PATCH',
    body: payload,
  });
  return result.data;
}

export async function updateVehicleStatus(vehicleId, payload, options = {}) {
  const result = await apiRequest(`/api/v1/vehicles/${encodeURIComponent(vehicleId)}/status`, {
    ...options,
    method: 'PATCH',
    body: payload,
  });
  return result.data;
}

export async function fetchDrivers(
  { search = '', providerId = '', status = 'all', page = 1, limit = 10 } = {},
  options = {},
) {
  const params = new URLSearchParams();
  if (typeof search === 'string' && search.trim()) {
    params.set('search', search.trim());
  }
  if (typeof providerId === 'string' && providerId.trim()) {
    params.set('providerId', providerId.trim());
  }
  if (status && status !== 'all') {
    params.set('status', status);
  }
  params.set('page', String(page));
  params.set('limit', String(limit));

  const result = await apiRequest(`/api/v1/drivers?${params.toString()}`, {
    ...options,
    method: 'GET',
  });
  return result.data;
}

export async function fetchProviderDrivers(
  providerId,
  { search = '', status = 'all', page = 1, limit = 10 } = {},
  options = {},
) {
  const params = new URLSearchParams();
  if (typeof search === 'string' && search.trim()) {
    params.set('search', search.trim());
  }
  if (status && status !== 'all') {
    params.set('status', status);
  }
  params.set('page', String(page));
  params.set('limit', String(limit));

  const result = await apiRequest(
    `/api/v1/transport-providers/${encodeURIComponent(providerId)}/drivers?${params.toString()}`,
    {
      ...options,
      method: 'GET',
    },
  );
  return result.data;
}

export async function fetchDriver(driverId, options = {}) {
  const result = await apiRequest(`/api/v1/drivers/${encodeURIComponent(driverId)}`, {
    ...options,
    method: 'GET',
  });
  return result.data;
}

export async function createDriver(payload, options = {}) {
  const result = await apiRequest('/api/v1/drivers', {
    ...options,
    method: 'POST',
    body: payload,
  });
  return result.data;
}

export async function updateDriver(driverId, payload, options = {}) {
  const result = await apiRequest(`/api/v1/drivers/${encodeURIComponent(driverId)}`, {
    ...options,
    method: 'PATCH',
    body: payload,
  });
  return result.data;
}

export async function updateDriverStatus(driverId, payload, options = {}) {
  const result = await apiRequest(`/api/v1/drivers/${encodeURIComponent(driverId)}/status`, {
    ...options,
    method: 'PATCH',
    body: payload,
  });
  return result.data;
}

export async function fetchShipments(
  {
    search = '',
    status = 'all',
    cargoType = 'all',
    originCity = '',
    destinationCity = '',
    page = 1,
    limit = 10,
  } = {},
  options = {},
) {
  const params = new URLSearchParams();
  if (typeof search === 'string' && search.trim()) {
    params.set('search', search.trim());
  }
  if (status && status !== 'all') {
    params.set('status', status);
  }
  if (cargoType && cargoType !== 'all') {
    params.set('cargoType', cargoType);
  }
  if (typeof originCity === 'string' && originCity.trim()) {
    params.set('originCity', originCity.trim());
  }
  if (typeof destinationCity === 'string' && destinationCity.trim()) {
    params.set('destinationCity', destinationCity.trim());
  }
  params.set('page', String(page));
  params.set('limit', String(limit));

  const result = await apiRequest(`/api/v1/shipments?${params.toString()}`, {
    ...options,
    method: 'GET',
  });
  return result.data;
}

export async function fetchShipment(shipmentId, options = {}) {
  const result = await apiRequest(`/api/v1/shipments/${encodeURIComponent(shipmentId)}`, {
    ...options,
    method: 'GET',
  });
  return result.data;
}

export async function createShipment(payload, options = {}) {
  const result = await apiRequest('/api/v1/shipments', {
    ...options,
    method: 'POST',
    body: payload,
  });
  return result.data;
}

export async function updateShipment(shipmentId, payload, options = {}) {
  const result = await apiRequest(`/api/v1/shipments/${encodeURIComponent(shipmentId)}`, {
    ...options,
    method: 'PATCH',
    body: payload,
  });
  return result.data;
}

export async function updateShipmentStatus(shipmentId, payload, options = {}) {
  const result = await apiRequest(
    `/api/v1/shipments/${encodeURIComponent(shipmentId)}/status`,
    {
      ...options,
      method: 'PATCH',
      body: payload,
    },
  );
  return result.data;
}

export async function fetchAssignments(
  {
    shipmentId = '',
    providerId = '',
    vehicleId = '',
    driverId = '',
    status = 'all',
    page = 1,
    limit = 10,
  } = {},
  options = {},
) {
  const params = new URLSearchParams();
  if (typeof shipmentId === 'string' && shipmentId.trim()) {
    params.set('shipmentId', shipmentId.trim());
  }
  if (typeof providerId === 'string' && providerId.trim()) {
    params.set('providerId', providerId.trim());
  }
  if (typeof vehicleId === 'string' && vehicleId.trim()) {
    params.set('vehicleId', vehicleId.trim());
  }
  if (typeof driverId === 'string' && driverId.trim()) {
    params.set('driverId', driverId.trim());
  }
  if (status && status !== 'all') {
    params.set('status', status);
  }
  params.set('page', String(page));
  params.set('limit', String(limit));

  const result = await apiRequest(`/api/v1/assignments?${params.toString()}`, {
    ...options,
    method: 'GET',
  });
  return result.data;
}

export async function fetchShipmentAssignments(
  shipmentId,
  { page = 1, limit = 20 } = {},
  options = {},
) {
  const params = new URLSearchParams();
  params.set('page', String(page));
  params.set('limit', String(limit));

  const result = await apiRequest(
    `/api/v1/shipments/${encodeURIComponent(shipmentId)}/assignments?${params.toString()}`,
    {
      ...options,
      method: 'GET',
    },
  );
  return result.data;
}

export async function fetchAssignment(assignmentId, options = {}) {
  const result = await apiRequest(`/api/v1/assignments/${encodeURIComponent(assignmentId)}`, {
    ...options,
    method: 'GET',
  });
  return result.data;
}

export async function createAssignment(payload, options = {}) {
  const result = await apiRequest('/api/v1/assignments', {
    ...options,
    method: 'POST',
    body: payload,
  });
  return result.data;
}

export async function cancelAssignment(assignmentId, payload = {}, options = {}) {
  const result = await apiRequest(
    `/api/v1/assignments/${encodeURIComponent(assignmentId)}/cancel`,
    {
      ...options,
      method: 'POST',
      body: payload,
    },
  );
  return result.data;
}

export async function fetchShipmentEvents(
  shipmentId,
  { page = 1, limit = 50 } = {},
  options = {},
) {
  const params = new URLSearchParams();
  params.set('page', String(page));
  params.set('limit', String(limit));

  const result = await apiRequest(
    `/api/v1/shipments/${encodeURIComponent(shipmentId)}/events?${params.toString()}`,
    {
      ...options,
      method: 'GET',
    },
  );
  return result.data;
}

export async function confirmShipmentPickup(shipmentId, payload = {}, options = {}) {
  const result = await apiRequest(
    `/api/v1/shipments/${encodeURIComponent(shipmentId)}/pickup`,
    {
      ...options,
      method: 'POST',
      body: payload,
    },
  );
  return result.data;
}

export async function markShipmentInTransit(shipmentId, payload = {}, options = {}) {
  const result = await apiRequest(
    `/api/v1/shipments/${encodeURIComponent(shipmentId)}/in-transit`,
    {
      ...options,
      method: 'POST',
      body: payload,
    },
  );
  return result.data;
}

export async function confirmShipmentDelivery(shipmentId, payload, options = {}) {
  const result = await apiRequest(
    `/api/v1/shipments/${encodeURIComponent(shipmentId)}/deliver`,
    {
      ...options,
      method: 'POST',
      body: payload,
    },
  );
  return result.data;
}

export async function fetchShipmentQuotations(
  shipmentId,
  { providerId = '', status = 'all', currency = 'all', sortBy = 'newest', page = 1, limit = 20 } = {},
  options = {},
) {
  const params = new URLSearchParams();
  if (typeof providerId === 'string' && providerId.trim()) {
    params.set('providerId', providerId.trim());
  }
  if (status && status !== 'all') {
    params.set('status', status);
  }
  if (currency && currency !== 'all') {
    params.set('currency', currency);
  }
  if (sortBy && sortBy !== 'newest') {
    params.set('sortBy', sortBy);
  }
  params.set('page', String(page));
  params.set('limit', String(limit));

  const result = await apiRequest(
    `/api/v1/shipments/${encodeURIComponent(shipmentId)}/quotations?${params.toString()}`,
    {
      ...options,
      method: 'GET',
    },
  );
  return result.data;
}

export async function createShipmentQuotation(shipmentId, payload, options = {}) {
  const result = await apiRequest(
    `/api/v1/shipments/${encodeURIComponent(shipmentId)}/quotations`,
    {
      ...options,
      method: 'POST',
      body: payload,
    },
  );
  return result.data;
}

export async function fetchQuotation(quotationId, options = {}) {
  const result = await apiRequest(`/api/v1/quotations/${encodeURIComponent(quotationId)}`, {
    ...options,
    method: 'GET',
  });
  return result.data;
}

export async function updateQuotation(quotationId, payload, options = {}) {
  const result = await apiRequest(`/api/v1/quotations/${encodeURIComponent(quotationId)}`, {
    ...options,
    method: 'PATCH',
    body: payload,
  });
  return result.data;
}

export async function submitQuotation(quotationId, options = {}) {
  const result = await apiRequest(
    `/api/v1/quotations/${encodeURIComponent(quotationId)}/submit`,
    {
      ...options,
      method: 'POST',
      body: {},
    },
  );
  return result.data;
}

export async function selectQuotation(quotationId, options = {}) {
  const result = await apiRequest(
    `/api/v1/quotations/${encodeURIComponent(quotationId)}/select`,
    {
      ...options,
      method: 'POST',
      body: {},
    },
  );
  return result.data;
}

export async function rejectQuotation(quotationId, options = {}) {
  const result = await apiRequest(
    `/api/v1/quotations/${encodeURIComponent(quotationId)}/reject`,
    {
      ...options,
      method: 'POST',
      body: {},
    },
  );
  return result.data;
}

export async function withdrawQuotation(quotationId, options = {}) {
  const result = await apiRequest(
    `/api/v1/quotations/${encodeURIComponent(quotationId)}/withdraw`,
    {
      ...options,
      method: 'POST',
      body: {},
    },
  );
  return result.data;
}

export async function fetchShipmentDocuments(
  shipmentId,
  { documentType, page = 1, limit = 20 } = {},
  options = {},
) {
  const params = new URLSearchParams();
  if (documentType && documentType !== 'all') {
    params.set('documentType', documentType);
  }
  if (page) {
    params.set('page', String(page));
  }
  if (limit) {
    params.set('limit', String(limit));
  }
  const qs = params.toString();
  const suffix = qs ? `?${qs}` : '';
  const result = await apiRequest(
    `/api/v1/shipments/${encodeURIComponent(shipmentId)}/documents${suffix}`,
    {
      ...options,
      method: 'GET',
    },
  );
  return result.data;
}

export async function uploadShipmentDocument(
  shipmentId,
  { file, documentType, description = '' },
  options = {},
) {
  const formData = new FormData();
  formData.append('documentType', documentType);
  if (description) {
    formData.append('description', description);
  }
  formData.append('file', file);

  const result = await apiRequest(
    `/api/v1/shipments/${encodeURIComponent(shipmentId)}/documents`,
    {
      timeoutMs: 30000,
      ...options,
      method: 'POST',
      body: formData,
    },
  );
  return result.data;
}

function parseFilenameFromContentDisposition(headerValue, fallbackFilename) {
  if (typeof headerValue !== 'string' || !headerValue) {
    return fallbackFilename || 'document';
  }
  const utfMatch = headerValue.match(/filename\*=UTF-8''([^;]+)/i);
  if (utfMatch?.[1]) {
    try {
      return decodeURIComponent(utfMatch[1].trim());
    } catch {
      // Fall through to plain filename
    }
  }
  const basicMatch = headerValue.match(/filename="([^"]+)"/i);
  if (basicMatch?.[1]) {
    return basicMatch[1].trim();
  }
  return fallbackFilename || 'document';
}

export async function downloadShipmentDocument(
  documentId,
  { fallbackFilename = 'document', signal, timeoutMs = 30000, baseUrl = getApiBaseUrl() } = {},
) {
  if (!baseUrl) {
    throw new ApiError('API base URL is not configured (VITE_API_BASE_URL).', {
      code: 'API_BASE_URL_MISSING',
    });
  }

  const url = `${baseUrl}/api/v1/documents/${encodeURIComponent(documentId)}/download`;
  const response = await performFetch(url, {
    method: 'GET',
    headers: {
      Accept: 'application/pdf, image/jpeg, image/png, application/json',
    },
    signal,
    timeoutMs,
  });

  if (!response.ok) {
    let payload = null;
    const contentType = response.headers.get('content-type') || '';
    if (contentType.includes('application/json')) {
      try {
        payload = await response.json();
      } catch {
        payload = null;
      }
    }
    throw new ApiError(
      payload?.error?.message || `Unable to download document (status ${response.status}).`,
      {
        status: response.status,
        code: payload?.error?.code || 'DOCUMENT_DOWNLOAD_FAILED',
        details: Array.isArray(payload?.error?.details) ? payload.error.details : null,
        data: payload,
      },
    );
  }

  const blob = await response.blob();
  const filename = parseFilenameFromContentDisposition(
    response.headers.get('content-disposition'),
    fallbackFilename,
  );

  return {
    blob,
    filename,
    contentType: response.headers.get('content-type') || blob.type || 'application/octet-stream',
  };
}

export async function fetchDashboardOverview(options = {}) {
  const result = await apiRequest('/api/v1/dashboard/overview', {
    ...options,
    method: 'GET',
  });
  return result.data;
}

export async function fetchNotifications(
  { unreadOnly = false, page = 1, limit = 10 } = {},
  options = {},
) {
  const params = new URLSearchParams();
  if (unreadOnly) {
    params.set('unreadOnly', 'true');
  }
  if (page) {
    params.set('page', String(page));
  }
  if (limit) {
    params.set('limit', String(limit));
  }
  const qs = params.toString();
  const suffix = qs ? `?${qs}` : '';
  const result = await apiRequest(`/api/v1/notifications${suffix}`, {
    ...options,
    method: 'GET',
  });
  return result.data;
}

export async function fetchUnreadNotificationCount(options = {}) {
  const result = await apiRequest('/api/v1/notifications/unread-count', {
    ...options,
    method: 'GET',
  });
  return result.data;
}

export async function markNotificationRead(notificationId, options = {}) {
  const result = await apiRequest(
    `/api/v1/notifications/${encodeURIComponent(notificationId)}/read`,
    {
      ...options,
      method: 'PATCH',
      body: {},
    },
  );
  return result.data;
}

export async function markAllNotificationsRead(options = {}) {
  const result = await apiRequest('/api/v1/notifications/read-all', {
    ...options,
    method: 'PATCH',
    body: {},
  });
  return result.data;
}

export async function fetchOrganizationSettings(options = {}) {
  const result = await apiRequest('/api/v1/organization', {
    ...options,
    method: 'GET',
  });
  return result.data;
}

export async function updateOrganizationSettings(payload, options = {}) {
  const result = await apiRequest('/api/v1/organization', {
    ...options,
    method: 'PATCH',
    body: payload,
  });
  return result.data;
}

export async function fetchOrganizationMembers(
  { search = '', role = '', page = 1, limit = 20 } = {},
  options = {},
) {
  const params = new URLSearchParams();
  if (search) {
    params.set('search', search);
  }
  if (role && role !== 'all') {
    params.set('role', role);
  }
  if (page) {
    params.set('page', String(page));
  }
  if (limit) {
    params.set('limit', String(limit));
  }
  const qs = params.toString();
  const suffix = qs ? `?${qs}` : '';
  const result = await apiRequest(`/api/v1/organization/members${suffix}`, {
    ...options,
    method: 'GET',
  });
  return result.data;
}

export async function addOrganizationMember(payload, options = {}) {
  const result = await apiRequest('/api/v1/organization/members', {
    ...options,
    method: 'POST',
    body: payload,
  });
  return result.data;
}

export async function updateOrganizationMemberRole(membershipId, payload, options = {}) {
  const result = await apiRequest(
    `/api/v1/organization/members/${encodeURIComponent(membershipId)}`,
    {
      ...options,
      method: 'PATCH',
      body: payload,
    },
  );
  return result.data;
}

export async function removeOrganizationMember(membershipId, options = {}) {
  const result = await apiRequest(
    `/api/v1/organization/members/${encodeURIComponent(membershipId)}`,
    {
      ...options,
      method: 'DELETE',
    },
  );
  return result.data;
}
