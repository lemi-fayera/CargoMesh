import { useCallback, useEffect, useState } from 'react';
import { Layout } from '../components/Layout.jsx';
import { StatusBadge } from '../components/StatusBadge.jsx';
import { AssignmentDetailsPanel } from '../components/assignments/AssignmentDetailsPanel.jsx';
import { AssignmentForm } from '../components/assignments/AssignmentForm.jsx';
import { useAuth } from '../context/AuthContext.jsx';
import {
  cancelAssignment,
  createAssignment,
  fetchAssignment,
  fetchAssignments,
  fetchDrivers,
  fetchShipmentQuotations,
  fetchShipments,
  fetchTransportProviders,
  fetchVehicles,
} from '../services/api.js';

const MANAGE_ROLES = new Set([
  'organization_owner',
  'organization_admin',
  'operations_manager',
  'dispatcher',
]);

const PAGE_LIMIT = 10;

export function AssignmentsPage() {
  const { membership, organization } = useAuth();
  const canManage = MANAGE_ROLES.has(membership?.role);

  const [shipmentFilter, setShipmentFilter] = useState('');
  const [providerFilter, setProviderFilter] = useState('');
  const [vehicleFilter, setVehicleFilter] = useState('');
  const [driverFilter, setDriverFilter] = useState('');
  const [statusFilter, setStatusFilter] = useState('all');
  const [page, setPage] = useState(1);

  const [referenceData, setReferenceData] = useState({
    pendingShipments: [],
    allShipments: [],
    providers: [],
    vehicles: [],
    drivers: [],
    activeAssignments: [],
    selectedQuotationsByShipment: {},
  });

  const [listState, setListState] = useState({
    status: 'loading',
    assignments: [],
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

  const [selectedAssignment, setSelectedAssignment] = useState(null);
  const [isDetailLoading, setIsDetailLoading] = useState(false);

  const [isFormOpen, setIsFormOpen] = useState(false);
  const [isSubmittingForm, setIsSubmittingForm] = useState(false);
  const [formServerError, setFormServerError] = useState(null);
  const [formServerFieldErrors, setFormServerFieldErrors] = useState([]);
  const [actionError, setActionError] = useState(null);
  const [actionSuccess, setActionSuccess] = useState(null);
  const [isCancelling, setIsCancelling] = useState(false);

  const loadReferenceOptions = useCallback(async (signal) => {
    try {
      const [shipmentsRes, providersRes, vehiclesRes, driversRes, activeAsgRes] =
        await Promise.all([
          fetchShipments({ status: 'all', page: 1, limit: 50 }, { signal }),
          fetchTransportProviders({ status: 'all', page: 1, limit: 50 }, { signal }),
          fetchVehicles({ page: 1, limit: 50 }, { signal }),
          fetchDrivers({ status: 'all', page: 1, limit: 50 }, { signal }),
          fetchAssignments({ status: 'active', page: 1, limit: 50 }, { signal }),
        ]);

      const allShipments = shipmentsRes?.shipments || [];
      const pendingShipments = allShipments.filter((s) => s.status === 'pending');

      setReferenceData({
        pendingShipments,
        allShipments,
        providers: providersRes?.providers || [],
        vehicles: vehiclesRes?.vehicles || [],
        drivers: driversRes?.drivers || [],
        activeAssignments: activeAsgRes?.assignments || [],
        selectedQuotationsByShipment: {},
      });

      if (pendingShipments.length > 0) {
        Promise.all(
          pendingShipments.map(async (shipment) => {
            try {
              const res = await fetchShipmentQuotations(
                shipment.id,
                { status: 'selected', limit: 1 },
                { signal },
              );
              return [shipment.id, res?.quotations?.[0] || null];
            } catch {
              return [shipment.id, null];
            }
          }),
        ).then((selectedQuotationEntries) => {
          if (signal?.aborted) {
            return;
          }
          const selectedQuotationsByShipment = Object.fromEntries(
            selectedQuotationEntries.filter(([, quotation]) => Boolean(quotation)),
          );
          if (Object.keys(selectedQuotationsByShipment).length > 0) {
            setReferenceData((prev) => ({
              ...prev,
              selectedQuotationsByShipment,
            }));
          }
        });
      }
    } catch (error) {
      if (error?.name !== 'AbortError') {
        setActionError(error?.message || 'Unable to load assignment reference options.');
      }
    }
  }, []);

  useEffect(() => {
    const controller = new AbortController();
    loadReferenceOptions(controller.signal);
    return () => controller.abort();
  }, [loadReferenceOptions]);

  const loadAssignments = useCallback(
    async ({
      signal,
      targetPage = page,
      shipmentId = shipmentFilter,
      providerId = providerFilter,
      vehicleId = vehicleFilter,
      driverId = driverFilter,
      status = statusFilter,
    } = {}) => {
      setListState((prev) => ({ ...prev, status: 'loading', error: null }));
      try {
        const data = await fetchAssignments(
          {
            shipmentId,
            providerId,
            vehicleId,
            driverId,
            status,
            page: targetPage,
            limit: PAGE_LIMIT,
          },
          { signal },
        );
        setListState({
          status: 'success',
          assignments: data.assignments || [],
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
          error: error?.message || 'Failed to load assignments.',
        }));
      }
    },
    [driverFilter, page, providerFilter, shipmentFilter, statusFilter, vehicleFilter],
  );

  useEffect(() => {
    const controller = new AbortController();
    loadAssignments({ signal: controller.signal });
    return () => controller.abort();
  }, [loadAssignments]);

  async function handleSelectAssignment(assignment) {
    setActionError(null);
    setActionSuccess(null);
    setSelectedAssignment(assignment);
    setIsDetailLoading(true);
    try {
      const data = await fetchAssignment(assignment.id);
      if (data?.assignment) {
        setSelectedAssignment(data.assignment);
      }
    } catch (error) {
      setActionError(error?.message || 'Unable to load assignment details.');
    } finally {
      setIsDetailLoading(false);
    }
  }

  async function handleCreateAssignment(payload) {
    setIsSubmittingForm(true);
    setFormServerError(null);
    setFormServerFieldErrors([]);
    setActionSuccess(null);

    try {
      const result = await createAssignment(payload);
      if (result?.assignment) {
        setSelectedAssignment(result.assignment);
      }
      setActionSuccess('Transport assignment created.');
      setIsFormOpen(false);
      setPage(1);
      await Promise.all([loadAssignments({ targetPage: 1 }), loadReferenceOptions()]);
    } catch (error) {
      setFormServerError(error?.message || 'Unable to create assignment.');
      if (Array.isArray(error?.details)) {
        setFormServerFieldErrors(error.details.map((item) => item.message));
      }
    } finally {
      setIsSubmittingForm(false);
    }
  }

  async function handleCancelAssignment(assignmentId, payload) {
    setActionError(null);
    setActionSuccess(null);
    setIsCancelling(true);
    try {
      const data = await cancelAssignment(assignmentId, payload);
      if (data?.assignment) {
        setSelectedAssignment(data.assignment);
      }
      setActionSuccess('Assignment cancelled.');
      await Promise.all([loadAssignments(), loadReferenceOptions()]);
    } catch (error) {
      setActionError(error?.message || 'Unable to cancel assignment.');
    } finally {
      setIsCancelling(false);
    }
  }

  const hasFilters =
    Boolean(shipmentFilter) ||
    Boolean(providerFilter) ||
    Boolean(vehicleFilter) ||
    Boolean(driverFilter) ||
    statusFilter !== 'all';

  return (
    <Layout>
      <div className="space-y-6">
        <section className="rounded-xl border border-slate-200 bg-white p-6 shadow-xs">
          <div className="flex flex-col gap-4 sm:flex-row sm:items-center sm:justify-between">
            <div>
              <h1 className="text-2xl font-semibold tracking-tight text-slate-900">
                Transport Assignments
              </h1>
              <p className="mt-1 text-sm text-slate-600">
                Assign pending shipments to transport providers, vehicles, and drivers for{' '}
                <span className="font-medium text-slate-900">{organization?.name}</span>.
              </p>
            </div>

            {canManage ? (
              <button
                type="button"
                onClick={() => {
                  setFormServerError(null);
                  setFormServerFieldErrors([]);
                  setActionSuccess(null);
                  setIsFormOpen(true);
                }}
                className="inline-flex items-center justify-center rounded-lg bg-slate-900 px-4 py-2 text-sm font-medium text-white transition hover:bg-slate-800"
              >
                New Assignment
              </button>
            ) : (
              <StatusBadge tone="neutral" label="Read-only access" />
            )}
          </div>
        </section>

        {isFormOpen && canManage && (
          <AssignmentForm
            pendingShipments={referenceData.pendingShipments}
            providers={referenceData.providers}
            vehicles={referenceData.vehicles}
            drivers={referenceData.drivers}
            activeAssignments={referenceData.activeAssignments}
            selectedQuotationsByShipment={referenceData.selectedQuotationsByShipment}
            isSubmitting={isSubmittingForm}
            serverError={formServerError}
            serverFieldErrors={formServerFieldErrors}
            onSubmit={handleCreateAssignment}
            onCancel={() => setIsFormOpen(false)}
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
            aria-labelledby="assignment-directory-heading"
            className="space-y-4 rounded-xl border border-slate-200 bg-white p-6 shadow-xs lg:col-span-2"
          >
            <div className="grid gap-2 sm:grid-cols-3">
              <div>
                <label htmlFor="assignment-status-filter" className="sr-only">
                  Filter by status
                </label>
                <select
                  id="assignment-status-filter"
                  value={statusFilter}
                  onChange={(event) => {
                    setPage(1);
                    setStatusFilter(event.target.value);
                  }}
                  className="w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm text-slate-700 focus:border-slate-900 focus:outline-none"
                >
                  <option value="all">All statuses</option>
                  <option value="active">Active</option>
                  <option value="cancelled">Cancelled</option>
                </select>
              </div>

              <div>
                <label htmlFor="assignment-provider-filter" className="sr-only">
                  Filter by provider
                </label>
                <select
                  id="assignment-provider-filter"
                  value={providerFilter}
                  onChange={(event) => {
                    setPage(1);
                    setProviderFilter(event.target.value);
                  }}
                  className="w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm text-slate-700 focus:border-slate-900 focus:outline-none"
                >
                  <option value="">All providers</option>
                  {referenceData.providers.map((provider) => (
                    <option key={provider.id} value={provider.id}>
                      {provider.name}
                    </option>
                  ))}
                </select>
              </div>

              <div>
                <label htmlFor="assignment-shipment-filter" className="sr-only">
                  Filter by shipment
                </label>
                <select
                  id="assignment-shipment-filter"
                  value={shipmentFilter}
                  onChange={(event) => {
                    setPage(1);
                    setShipmentFilter(event.target.value);
                  }}
                  className="w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm text-slate-700 focus:border-slate-900 focus:outline-none"
                >
                  <option value="">All shipments</option>
                  {referenceData.allShipments.map((shipment) => (
                    <option key={shipment.id} value={shipment.id}>
                      {shipment.shipmentNumber}
                    </option>
                  ))}
                </select>
              </div>

              <div>
                <label htmlFor="assignment-vehicle-filter" className="sr-only">
                  Filter by vehicle
                </label>
                <select
                  id="assignment-vehicle-filter"
                  value={vehicleFilter}
                  onChange={(event) => {
                    setPage(1);
                    setVehicleFilter(event.target.value);
                  }}
                  className="w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm text-slate-700 focus:border-slate-900 focus:outline-none"
                >
                  <option value="">All vehicles</option>
                  {referenceData.vehicles.map((vehicle) => (
                    <option key={vehicle.id} value={vehicle.id}>
                      {vehicle.registrationNumber}
                    </option>
                  ))}
                </select>
              </div>

              <div>
                <label htmlFor="assignment-driver-filter" className="sr-only">
                  Filter by driver
                </label>
                <select
                  id="assignment-driver-filter"
                  value={driverFilter}
                  onChange={(event) => {
                    setPage(1);
                    setDriverFilter(event.target.value);
                  }}
                  className="w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm text-slate-700 focus:border-slate-900 focus:outline-none"
                >
                  <option value="">All drivers</option>
                  {referenceData.drivers.map((driver) => (
                    <option key={driver.id} value={driver.id}>
                      {driver.fullName}
                    </option>
                  ))}
                </select>
              </div>
            </div>

            <div className="flex items-center justify-between">
              <h2
                id="assignment-directory-heading"
                className="text-sm font-semibold text-slate-900"
              >
                Assignments ({listState.pagination?.total ?? 0})
              </h2>
              {hasFilters && (
                <button
                  type="button"
                  onClick={() => {
                    setShipmentFilter('');
                    setProviderFilter('');
                    setVehicleFilter('');
                    setDriverFilter('');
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
                Loading assignments...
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

            {listState.status === 'success' && listState.assignments.length === 0 && (
              <div className="rounded-lg border border-dashed border-slate-300 bg-slate-50 px-4 py-8 text-center">
                <p className="text-sm font-medium text-slate-700">No assignments found.</p>
                <p className="mt-1 text-xs text-slate-500">
                  {hasFilters
                    ? 'Try adjusting your filter selections.'
                    : canManage
                      ? 'Create a transport assignment to match a pending shipment with a vehicle and driver.'
                      : 'No transport assignments have been recorded for this organization yet.'}
                </p>
              </div>
            )}

            {listState.status === 'success' && listState.assignments.length > 0 && (
              <ul className="divide-y divide-slate-200 rounded-lg border border-slate-200">
                {listState.assignments.map((assignment) => {
                  const isSelected = selectedAssignment?.id === assignment.id;
                  return (
                    <li key={assignment.id}>
                      <button
                        type="button"
                        onClick={() => handleSelectAssignment(assignment)}
                        aria-current={isSelected ? 'true' : undefined}
                        className={`flex w-full flex-col gap-2 px-4 py-3 text-left transition sm:flex-row sm:items-center sm:justify-between ${
                          isSelected ? 'bg-slate-100' : 'bg-white hover:bg-slate-50'
                        }`}
                      >
                        <div className="min-w-0">
                          <div className="flex flex-wrap items-center gap-2">
                            <span className="font-mono text-xs font-semibold text-slate-700">
                              {assignment.shipment?.shipmentNumber}
                            </span>
                            <span className="truncate text-sm font-semibold text-slate-900">
                              {assignment.shipment?.description}
                            </span>
                          </div>
                          <p className="truncate text-xs text-slate-500">
                            {assignment.transportProvider?.name} &bull; Vehicle{' '}
                            {assignment.vehicle?.registrationNumber} &bull; Driver{' '}
                            {assignment.driver?.fullName}
                          </p>
                        </div>

                        <div className="flex shrink-0 items-center gap-2">
                          <StatusBadge
                            tone={assignment.status === 'active' ? 'success' : 'neutral'}
                            label={assignment.status}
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
            <AssignmentDetailsPanel
              assignment={selectedAssignment}
              isLoading={isDetailLoading}
              canManage={canManage}
              isCancelling={isCancelling}
              onCancelAssignment={handleCancelAssignment}
            />
          </div>
        </div>
      </div>
    </Layout>
  );
}
