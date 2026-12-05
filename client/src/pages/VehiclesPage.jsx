import { useCallback, useEffect, useState } from 'react';
import { Layout } from '../components/Layout.jsx';
import { StatusBadge } from '../components/StatusBadge.jsx';
import { VehicleDetailsPanel } from '../components/vehicles/VehicleDetailsPanel.jsx';
import { VehicleForm } from '../components/vehicles/VehicleForm.jsx';
import { formatCapacityDisplay, VEHICLE_TYPE_LABELS } from '../constants/vehicles.js';
import { useAuth } from '../context/AuthContext.jsx';
import {
  createVehicle,
  fetchTransportProviders,
  fetchVehicle,
  fetchVehicles,
  updateVehicle,
  updateVehicleStatus,
} from '../services/api.js';

const MANAGE_ROLES = new Set([
  'organization_owner',
  'organization_admin',
  'operations_manager',
]);

const PAGE_LIMIT = 10;

export function VehiclesPage() {
  const { membership, organization } = useAuth();
  const canManage = MANAGE_ROLES.has(membership?.role);

  const [searchInput, setSearchInput] = useState('');
  const [appliedSearch, setAppliedSearch] = useState('');
  const [providerFilter, setProviderFilter] = useState('');
  const [operationalFilter, setOperationalFilter] = useState('all');
  const [availabilityFilter, setAvailabilityFilter] = useState('all');
  const [page, setPage] = useState(1);

  const [providers, setProviders] = useState([]);
  const [listState, setListState] = useState({
    status: 'loading',
    vehicles: [],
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

  const [selectedVehicle, setSelectedVehicle] = useState(null);
  const [isDetailLoading, setIsDetailLoading] = useState(false);

  const [formMode, setFormMode] = useState(null);
  const [editingVehicle, setEditingVehicle] = useState(null);
  const [isSubmittingForm, setIsSubmittingForm] = useState(false);
  const [formServerError, setFormServerError] = useState(null);
  const [formServerFieldErrors, setFormServerFieldErrors] = useState([]);
  const [actionError, setActionError] = useState(null);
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

  const loadVehicles = useCallback(
    async ({
      signal,
      targetPage = page,
      search = appliedSearch,
      providerId = providerFilter,
      operationalStatus = operationalFilter,
      availabilityStatus = availabilityFilter,
    } = {}) => {
      setListState((prev) => ({ ...prev, status: 'loading', error: null }));
      try {
        const data = await fetchVehicles(
          {
            search,
            providerId,
            operationalStatus,
            availabilityStatus,
            page: targetPage,
            limit: PAGE_LIMIT,
          },
          { signal },
        );
        setListState({
          status: 'success',
          vehicles: data.vehicles || [],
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
          error: error?.message || 'Failed to load vehicles.',
        }));
      }
    },
    [appliedSearch, availabilityFilter, operationalFilter, page, providerFilter],
  );

  useEffect(() => {
    const controller = new AbortController();
    loadVehicles({ signal: controller.signal });
    return () => controller.abort();
  }, [loadVehicles]);

  async function handleSelectVehicle(vehicle) {
    setActionError(null);
    setSelectedVehicle(vehicle);
    setIsDetailLoading(true);
    try {
      const data = await fetchVehicle(vehicle.id);
      if (data?.vehicle) {
        setSelectedVehicle(data.vehicle);
      }
    } catch (error) {
      setActionError(error?.message || 'Unable to load vehicle details.');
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
    setEditingVehicle(null);
    setFormMode('create');
  }

  function openEditForm(vehicle) {
    setFormServerError(null);
    setFormServerFieldErrors([]);
    setEditingVehicle(vehicle);
    setFormMode('edit');
  }

  async function handleFormSubmit(payload) {
    setIsSubmittingForm(true);
    setFormServerError(null);
    setFormServerFieldErrors([]);

    try {
      const result =
        formMode === 'edit' && editingVehicle
          ? await updateVehicle(editingVehicle.id, payload)
          : await createVehicle(payload);

      if (result?.vehicle) {
        setSelectedVehicle(result.vehicle);
      }
      setFormMode(null);
      setEditingVehicle(null);
      await loadVehicles({ targetPage: formMode === 'create' ? 1 : page });
      if (formMode === 'create') {
        setPage(1);
      }
    } catch (error) {
      setFormServerError(error?.message || 'Unable to save vehicle.');
      if (Array.isArray(error?.details)) {
        setFormServerFieldErrors(error.details.map((item) => item.message));
      }
    } finally {
      setIsSubmittingForm(false);
    }
  }

  async function handleStatusChange(vehicleId, statusPayload) {
    setActionError(null);
    setIsUpdatingStatus(true);
    try {
      const data = await updateVehicleStatus(vehicleId, statusPayload);
      if (data?.vehicle) {
        setSelectedVehicle(data.vehicle);
      }
      await loadVehicles();
    } catch (error) {
      setActionError(error?.message || 'Unable to update vehicle status.');
    } finally {
      setIsUpdatingStatus(false);
    }
  }

  const hasFilters =
    Boolean(appliedSearch) ||
    Boolean(providerFilter) ||
    operationalFilter !== 'all' ||
    availabilityFilter !== 'all';

  return (
    <Layout>
      <div className="space-y-6">
        <section className="rounded-xl border border-slate-200 bg-white p-6 shadow-xs">
          <div className="flex flex-col gap-4 sm:flex-row sm:items-center sm:justify-between">
            <div>
              <h1 className="text-2xl font-semibold tracking-tight text-slate-900">
                Vehicle &amp; Fleet Directory
              </h1>
              <p className="mt-1 text-sm text-slate-600">
                Manage external carrier vehicles for{' '}
                <span className="font-medium text-slate-900">{organization?.name}</span>.
              </p>
            </div>

            {canManage ? (
              <button
                type="button"
                onClick={openCreateForm}
                className="inline-flex items-center justify-center rounded-lg bg-slate-900 px-4 py-2 text-sm font-medium text-white transition hover:bg-slate-800"
              >
                Register Vehicle
              </button>
            ) : (
              <StatusBadge tone="neutral" label="Read-only access" />
            )}
          </div>
        </section>

        {formMode && canManage && (
          <VehicleForm
            mode={formMode}
            initialVehicle={editingVehicle}
            providers={providers}
            isSubmitting={isSubmittingForm}
            serverError={formServerError}
            serverFieldErrors={formServerFieldErrors}
            onSubmit={handleFormSubmit}
            onCancel={() => {
              setFormMode(null);
              setEditingVehicle(null);
            }}
          />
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
            aria-labelledby="vehicle-directory-heading"
            className="space-y-4 rounded-xl border border-slate-200 bg-white p-6 shadow-xs lg:col-span-2"
          >
            <div className="space-y-3">
              <form onSubmit={handleSearchSubmit} className="flex gap-2">
                <div className="flex-1">
                  <label htmlFor="vehicle-search" className="sr-only">
                    Search by registration number
                  </label>
                  <input
                    id="vehicle-search"
                    type="search"
                    value={searchInput}
                    onChange={(event) => setSearchInput(event.target.value)}
                    placeholder="Search by registration number..."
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

              <div className="grid gap-2 sm:grid-cols-3">
                <div>
                  <label htmlFor="vehicle-provider-filter" className="sr-only">
                    Filter by provider
                  </label>
                  <select
                    id="vehicle-provider-filter"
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
                  <label htmlFor="vehicle-operational-filter" className="sr-only">
                    Filter by operational status
                  </label>
                  <select
                    id="vehicle-operational-filter"
                    value={operationalFilter}
                    onChange={(event) => {
                      setPage(1);
                      setOperationalFilter(event.target.value);
                    }}
                    className="w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm text-slate-700 focus:border-slate-900 focus:outline-none"
                  >
                    <option value="all">All operational statuses</option>
                    <option value="operational">Operational</option>
                    <option value="maintenance">Maintenance</option>
                    <option value="retired">Retired</option>
                  </select>
                </div>

                <div>
                  <label htmlFor="vehicle-availability-filter" className="sr-only">
                    Filter by availability status
                  </label>
                  <select
                    id="vehicle-availability-filter"
                    value={availabilityFilter}
                    onChange={(event) => {
                      setPage(1);
                      setAvailabilityFilter(event.target.value);
                    }}
                    className="w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm text-slate-700 focus:border-slate-900 focus:outline-none"
                  >
                    <option value="all">All availability</option>
                    <option value="available">Available</option>
                    <option value="unavailable">Unavailable</option>
                  </select>
                </div>
              </div>
            </div>

            <h2 id="vehicle-directory-heading" className="sr-only">
              Vehicle directory
            </h2>

            {listState.status === 'loading' && (
              <div
                role="status"
                className="rounded-lg border border-slate-200 bg-slate-50 p-4 text-sm text-slate-600"
              >
                Loading vehicles...
              </div>
            )}

            {listState.status === 'error' && (
              <div
                role="alert"
                className="rounded-lg border border-rose-200 bg-rose-50 p-4 text-sm text-rose-800"
              >
                {listState.error}
              </div>
            )}

            {listState.status === 'success' && listState.vehicles.length === 0 && (
              <div className="rounded-lg border border-dashed border-slate-300 bg-slate-50 p-6 text-center text-sm text-slate-600">
                {hasFilters
                  ? 'No vehicles match your current search or filters.'
                  : 'No vehicles have been registered for this organization yet.'}
              </div>
            )}

            {listState.status === 'success' && listState.vehicles.length > 0 && (
              <ul className="divide-y divide-slate-200 rounded-lg border border-slate-200">
                {listState.vehicles.map((vehicle) => {
                  const isSelected = selectedVehicle?.id === vehicle.id;
                  const opTone =
                    vehicle.operationalStatus === 'operational'
                      ? 'success'
                      : vehicle.operationalStatus === 'maintenance'
                        ? 'warning'
                        : 'error';
                  return (
                    <li key={vehicle.id}>
                      <button
                        type="button"
                        onClick={() => handleSelectVehicle(vehicle)}
                        className={`flex w-full items-start justify-between gap-3 px-4 py-3.5 text-left transition ${
                          isSelected ? 'bg-slate-100' : 'bg-white hover:bg-slate-50'
                        }`}
                      >
                        <div className="min-w-0">
                          <p className="truncate text-sm font-semibold text-slate-900">
                            {vehicle.registrationNumber}
                          </p>
                          <p className="mt-0.5 truncate text-xs text-slate-500">
                            {VEHICLE_TYPE_LABELS[vehicle.vehicleType] || vehicle.vehicleType} &bull;{' '}
                            {formatCapacityDisplay(vehicle.capacityKg)} &bull;{' '}
                            {vehicle.transportProvider?.name || 'Unknown provider'}
                          </p>
                        </div>

                        <div className="flex shrink-0 flex-col items-end gap-1 sm:flex-row sm:items-center">
                          <StatusBadge tone={opTone} label={vehicle.operationalStatus} />
                          <StatusBadge
                            tone={vehicle.availabilityStatus === 'available' ? 'success' : 'warning'}
                            label={vehicle.availabilityStatus}
                          />
                        </div>
                      </button>
                    </li>
                  );
                })}
              </ul>
            )}

            {listState.status === 'success' && listState.pagination.total > 0 && (
              <div className="flex flex-wrap items-center justify-between gap-3 pt-2 text-xs text-slate-600">
                <span>
                  Page {listState.pagination.page} of {listState.pagination.totalPages} (
                  {listState.pagination.total} total)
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

          <VehicleDetailsPanel
            vehicle={selectedVehicle}
            isLoading={isDetailLoading}
            canManage={canManage}
            isUpdatingStatus={isUpdatingStatus}
            onEdit={openEditForm}
            onStatusChange={handleStatusChange}
          />
        </div>
      </div>
    </Layout>
  );
}
