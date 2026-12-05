import { useCallback, useEffect, useState } from 'react';
import { Layout } from '../components/Layout.jsx';
import { StatusBadge } from '../components/StatusBadge.jsx';
import { DriverDetailsPanel } from '../components/drivers/DriverDetailsPanel.jsx';
import { DriverForm } from '../components/drivers/DriverForm.jsx';
import { useAuth } from '../context/AuthContext.jsx';
import {
  createDriver,
  fetchDriver,
  fetchDrivers,
  fetchTransportProviders,
  updateDriver,
  updateDriverStatus,
} from '../services/api.js';

const MANAGE_ROLES = new Set([
  'organization_owner',
  'organization_admin',
  'operations_manager',
]);

const PAGE_LIMIT = 10;

export function DriversPage() {
  const { membership, organization } = useAuth();
  const canManage = MANAGE_ROLES.has(membership?.role);

  const [searchInput, setSearchInput] = useState('');
  const [appliedSearch, setAppliedSearch] = useState('');
  const [providerFilter, setProviderFilter] = useState('');
  const [statusFilter, setStatusFilter] = useState('all');
  const [page, setPage] = useState(1);

  const [providers, setProviders] = useState([]);
  const [listState, setListState] = useState({
    status: 'loading',
    drivers: [],
    pagination: {
      page: 1,
      limit: PAGE_LIMIT,
      total: 0,
      totalPages: 1,
      hasNextPage: false,
      hasPreviousPage: false,
    },
    error: null,
  });

  const [selectedDriver, setSelectedDriver] = useState(null);
  const [isDetailLoading, setIsDetailLoading] = useState(false);

  const [formMode, setFormMode] = useState(null);
  const [editingDriver, setEditingDriver] = useState(null);
  const [isSubmittingForm, setIsSubmittingForm] = useState(false);
  const [formServerError, setFormServerError] = useState(null);
  const [formServerFieldErrors, setFormServerFieldErrors] = useState([]);
  const [actionError, setActionError] = useState(null);
  const [actionSuccess, setActionSuccess] = useState(null);
  const [isUpdatingStatus, setIsUpdatingStatus] = useState(false);

  useEffect(() => {
    const controller = new AbortController();
    fetchTransportProviders({ status: 'all', page: 1, limit: 50 }, { signal: controller.signal })
      .then((data) => {
        setProviders(data?.providers || []);
      })
      .catch((error) => {
        if (error?.name !== 'AbortError') {
          setActionError(error?.message || 'Unable to load transport providers list.');
        }
      });
    return () => controller.abort();
  }, []);

  const loadDrivers = useCallback(
    async ({
      signal,
      targetPage = page,
      search = appliedSearch,
      providerId = providerFilter,
      status = statusFilter,
    } = {}) => {
      setListState((prev) => ({ ...prev, status: 'loading', error: null }));
      try {
        const data = await fetchDrivers(
          {
            search,
            providerId,
            status,
            page: targetPage,
            limit: PAGE_LIMIT,
          },
          { signal },
        );
        setListState({
          status: 'success',
          drivers: data.drivers || [],
          pagination: data.pagination,
          error: null,
        });
      } catch (error) {
        if (error?.name === 'AbortError') {
          return;
        }
        setListState((prev) => ({
          ...prev,
          status: 'error',
          error: error?.message || 'Failed to load drivers.',
        }));
      }
    },
    [appliedSearch, page, providerFilter, statusFilter],
  );

  useEffect(() => {
    const controller = new AbortController();
    loadDrivers({ signal: controller.signal });
    return () => controller.abort();
  }, [loadDrivers]);

  async function handleSelectDriver(driver) {
    setActionError(null);
    setActionSuccess(null);
    setSelectedDriver(driver);
    setIsDetailLoading(true);
    try {
      const data = await fetchDriver(driver.id);
      if (data?.driver) {
        setSelectedDriver(data.driver);
      }
    } catch (error) {
      setActionError(error?.message || 'Unable to load driver details.');
    } finally {
      setIsDetailLoading(false);
    }
  }

  function handleSearchSubmit(event) {
    event.preventDefault();
    setPage(1);
    setAppliedSearch(searchInput.trim());
  }

  function openCreateForm() {
    setFormServerError(null);
    setFormServerFieldErrors([]);
    setActionSuccess(null);
    setEditingDriver(null);
    setFormMode('create');
  }

  function openEditForm(driver) {
    setFormServerError(null);
    setFormServerFieldErrors([]);
    setActionSuccess(null);
    setEditingDriver(driver);
    setFormMode('edit');
  }

  async function handleFormSubmit(payload) {
    setIsSubmittingForm(true);
    setFormServerError(null);
    setFormServerFieldErrors([]);
    setActionSuccess(null);

    try {
      const result =
        formMode === 'edit' && editingDriver
          ? await updateDriver(editingDriver.id, payload)
          : await createDriver(payload);

      if (result?.driver) {
        setSelectedDriver(result.driver);
      }
      setActionSuccess(
        formMode === 'edit' ? 'Driver record updated.' : 'Driver registered successfully.',
      );
      setFormMode(null);
      setEditingDriver(null);
      await loadDrivers({ targetPage: formMode === 'create' ? 1 : page });
      if (formMode === 'create') {
        setPage(1);
      }
    } catch (error) {
      setFormServerError(error?.message || 'Unable to save driver.');
      if (Array.isArray(error?.details)) {
        setFormServerFieldErrors(error.details.map((item) => item.message));
      }
    } finally {
      setIsSubmittingForm(false);
    }
  }

  async function handleStatusChange(driverId, nextStatus) {
    setActionError(null);
    setActionSuccess(null);
    setIsUpdatingStatus(true);
    try {
      const data = await updateDriverStatus(driverId, { status: nextStatus });
      if (data?.driver) {
        setSelectedDriver(data.driver);
      }
      setActionSuccess(
        nextStatus === 'inactive' ? 'Driver deactivated.' : 'Driver reactivated.',
      );
      await loadDrivers();
    } catch (error) {
      setActionError(error?.message || 'Unable to update driver status.');
    } finally {
      setIsUpdatingStatus(false);
    }
  }

  const hasFilters = Boolean(appliedSearch) || Boolean(providerFilter) || statusFilter !== 'all';

  return (
    <Layout>
      <div className="space-y-6">
        <section className="rounded-xl border border-slate-200 bg-white p-6 shadow-xs">
          <div className="flex flex-col gap-4 sm:flex-row sm:items-center sm:justify-between">
            <div>
              <h1 className="text-2xl font-semibold tracking-tight text-slate-900">
                Driver Directory
              </h1>
              <p className="mt-1 text-sm text-slate-600">
                Manage transport provider drivers and licence records for{' '}
                <span className="font-medium text-slate-900">{organization?.name}</span>.
              </p>
            </div>

            {canManage ? (
              <button
                type="button"
                onClick={openCreateForm}
                className="inline-flex items-center justify-center rounded-lg bg-slate-900 px-4 py-2 text-sm font-medium text-white transition hover:bg-slate-800"
              >
                Register Driver
              </button>
            ) : (
              <StatusBadge tone="neutral" label="Read-only access" />
            )}
          </div>
        </section>

        {formMode && canManage && (
          <DriverForm
            mode={formMode}
            initialDriver={editingDriver}
            providers={providers}
            isSubmitting={isSubmittingForm}
            serverError={formServerError}
            serverFieldErrors={formServerFieldErrors}
            onSubmit={handleFormSubmit}
            onCancel={() => {
              setFormMode(null);
              setEditingDriver(null);
            }}
          />
        )}

        {actionSuccess && (
          <div
            role="status"
            className="rounded-lg border border-emerald-200 bg-emerald-50 px-4 py-3 text-sm text-emerald-900"
          >
            {actionSuccess}
          </div>
        )}

        {actionError && (
          <div
            role="alert"
            className="rounded-lg border border-rose-200 bg-rose-50 px-4 py-3 text-sm text-rose-800"
          >
            {actionError}
          </div>
        )}

        <div className="grid gap-6 lg:grid-cols-3">
          <section
            aria-labelledby="driver-directory-heading"
            className="space-y-4 rounded-xl border border-slate-200 bg-white p-6 shadow-xs lg:col-span-2"
          >
            <div className="space-y-3">
              <form onSubmit={handleSearchSubmit} className="flex gap-2">
                <div className="flex-1">
                  <label htmlFor="driver-search" className="sr-only">
                    Search drivers by name, licence number, phone, or email
                  </label>
                  <input
                    id="driver-search"
                    type="search"
                    value={searchInput}
                    onChange={(event) => setSearchInput(event.target.value)}
                    placeholder="Search by name, licence number, phone, or email..."
                    className="w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm text-slate-900 focus:border-slate-900 focus:outline-none"
                  />
                </div>
                <button
                  type="submit"
                  className="rounded-lg border border-slate-300 bg-white px-3.5 py-2 text-sm font-medium text-slate-700 hover:bg-slate-50"
                >
                  Search
                </button>
              </form>

              <div className="grid gap-2 sm:grid-cols-2">
                <div>
                  <label htmlFor="driver-provider-filter" className="sr-only">
                    Filter by provider
                  </label>
                  <select
                    id="driver-provider-filter"
                    value={providerFilter}
                    onChange={(event) => {
                      setPage(1);
                      setProviderFilter(event.target.value);
                    }}
                    className="w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm text-slate-700 focus:border-slate-900 focus:outline-none"
                  >
                    <option value="">All providers</option>
                    {providers.map((provider) => (
                      <option key={provider.id} value={provider.id}>
                        {provider.name}
                      </option>
                    ))}
                  </select>
                </div>

                <div>
                  <label htmlFor="driver-status-filter" className="sr-only">
                    Filter by status
                  </label>
                  <select
                    id="driver-status-filter"
                    value={statusFilter}
                    onChange={(event) => {
                      setPage(1);
                      setStatusFilter(event.target.value);
                    }}
                    className="w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm text-slate-700 focus:border-slate-900 focus:outline-none"
                  >
                    <option value="all">All statuses</option>
                    <option value="active">Active</option>
                    <option value="inactive">Inactive</option>
                  </select>
                </div>
              </div>
            </div>

            <div className="flex items-center justify-between">
              <h2 id="driver-directory-heading" className="text-sm font-semibold text-slate-900">
                Drivers ({listState.pagination?.total ?? 0})
              </h2>
              {hasFilters && (
                <button
                  type="button"
                  onClick={() => {
                    setSearchInput('');
                    setAppliedSearch('');
                    setProviderFilter('');
                    setStatusFilter('all');
                    setPage(1);
                  }}
                  className="text-xs font-medium text-slate-600 underline hover:text-slate-900"
                >
                  Clear filters
                </button>
              )}
            </div>

            {listState.status === 'loading' && (
              <p role="status" className="py-6 text-sm text-slate-600">
                Loading drivers...
              </p>
            )}

            {listState.status === 'error' && (
              <div
                role="alert"
                className="rounded-lg border border-rose-200 bg-rose-50 px-4 py-3 text-sm text-rose-800"
              >
                {listState.error}
              </div>
            )}

            {listState.status === 'success' && listState.drivers.length === 0 && (
              <div className="rounded-lg border border-dashed border-slate-300 bg-slate-50 px-4 py-8 text-center">
                <p className="text-sm font-medium text-slate-700">No drivers found.</p>
                <p className="mt-1 text-xs text-slate-500">
                  {hasFilters
                    ? 'Try adjusting your search term or filter criteria.'
                    : canManage
                      ? 'Register your first driver to coordinate freight dispatch.'
                      : 'No drivers have been added for this organization yet.'}
                </p>
              </div>
            )}

            {listState.status === 'success' && listState.drivers.length > 0 && (
              <ul className="divide-y divide-slate-200 rounded-lg border border-slate-200">
                {listState.drivers.map((driver) => {
                  const isSelected = selectedDriver?.id === driver.id;
                  return (
                    <li key={driver.id}>
                      <button
                        type="button"
                        onClick={() => handleSelectDriver(driver)}
                        aria-current={isSelected ? 'true' : undefined}
                        className={`flex w-full flex-col gap-2 px-4 py-3 text-left transition sm:flex-row sm:items-center sm:justify-between ${
                          isSelected ? 'bg-slate-100' : 'bg-white hover:bg-slate-50'
                        }`}
                      >
                        <div className="min-w-0">
                          <p className="truncate text-sm font-semibold text-slate-900">
                            {driver.fullName}
                          </p>
                          <p className="truncate text-xs text-slate-500">
                            {driver.transportProvider?.name || 'Unknown provider'} &bull; Licence{' '}
                            {driver.licenseNumber} ({driver.licenseClass}) &bull; Expires{' '}
                            {driver.licenseExpiryDate}
                          </p>
                        </div>

                        <div className="flex shrink-0 flex-wrap items-center gap-2">
                          {driver.isLicenseExpired && (
                            <StatusBadge tone="error" label="Expired licence" />
                          )}
                          <StatusBadge
                            tone={driver.status === 'active' ? 'success' : 'neutral'}
                            label={driver.status}
                          />
                        </div>
                      </button>
                    </li>
                  );
                })}
              </ul>
            )}

            {listState.pagination && listState.pagination.totalPages > 1 && (
              <div className="flex items-center justify-between pt-2 text-xs text-slate-600">
                <span>
                  Page {listState.pagination.page} of {listState.pagination.totalPages}
                </span>
                <div className="flex gap-2">
                  <button
                    type="button"
                    onClick={() => setPage((prev) => Math.max(1, prev - 1))}
                    disabled={!listState.pagination.hasPreviousPage}
                    className="rounded-lg border border-slate-300 bg-white px-3 py-1.5 font-medium text-slate-700 hover:bg-slate-50 disabled:cursor-not-allowed disabled:opacity-50"
                  >
                    Previous
                  </button>
                  <button
                    type="button"
                    onClick={() => setPage((prev) => prev + 1)}
                    disabled={!listState.pagination.hasNextPage}
                    className="rounded-lg border border-slate-300 bg-white px-3 py-1.5 font-medium text-slate-700 hover:bg-slate-50 disabled:cursor-not-allowed disabled:opacity-50"
                  >
                    Next
                  </button>
                </div>
              </div>
            )}
          </section>

          <div>
            <DriverDetailsPanel
              driver={selectedDriver}
              isLoading={isDetailLoading}
              canManage={canManage}
              isUpdatingStatus={isUpdatingStatus}
              onEdit={openEditForm}
              onStatusChange={handleStatusChange}
            />
          </div>
        </div>
      </div>
    </Layout>
  );
}
