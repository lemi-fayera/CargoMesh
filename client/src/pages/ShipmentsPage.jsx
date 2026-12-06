import { useCallback, useEffect, useRef, useState } from 'react';
import { useSearchParams } from 'react-router-dom';
import { Layout } from '../components/Layout.jsx';
import { StatusBadge } from '../components/StatusBadge.jsx';
import { ShipmentDetailsPanel } from '../components/shipments/ShipmentDetailsPanel.jsx';
import { ShipmentForm } from '../components/shipments/ShipmentForm.jsx';
import {
  formatWeightDisplay,
  SHIPMENT_CARGO_TYPE_LABELS,
  SHIPMENT_CARGO_TYPE_OPTIONS,
  SHIPMENT_STATUS_LABELS,
  SHIPMENT_STATUS_TONES,
} from '../constants/shipments.js';
import { useAuth } from '../context/AuthContext.jsx';
import {
  confirmShipmentDelivery,
  confirmShipmentPickup,
  createShipment,
  createShipmentQuotation,
  downloadShipmentDocument,
  fetchShipment,
  fetchShipmentAssignments,
  fetchShipmentDocuments,
  fetchShipmentEvents,
  fetchShipmentQuotations,
  fetchShipments,
  fetchTransportProviders,
  markShipmentInTransit,
  rejectQuotation,
  selectQuotation,
  submitQuotation,
  updateQuotation,
  updateShipment,
  updateShipmentStatus,
  uploadShipmentDocument,
  withdrawQuotation,
} from '../services/api.js';

const MANAGE_ROLES = new Set([
  'organization_owner',
  'organization_admin',
  'operations_manager',
  'dispatcher',
]);

const PAGE_LIMIT = 10;

export function ShipmentsPage() {
  const { membership, organization } = useAuth();
  const [searchParams] = useSearchParams();
  const requestedShipmentId = searchParams.get('shipmentId');
  const requestedQuotationId = searchParams.get('quotationId');
  const canManage = MANAGE_ROLES.has(membership?.role);

  const [searchInput, setSearchInput] = useState('');
  const [appliedSearch, setAppliedSearch] = useState('');
  const [originCityInput, setOriginCityInput] = useState('');
  const [appliedOriginCity, setAppliedOriginCity] = useState('');
  const [destinationCityInput, setDestinationCityInput] = useState('');
  const [appliedDestinationCity, setAppliedDestinationCity] = useState('');
  const [statusFilter, setStatusFilter] = useState('all');
  const [cargoTypeFilter, setCargoTypeFilter] = useState('all');
  const [page, setPage] = useState(1);

  const [listState, setListState] = useState({
    status: 'loading',
    shipments: [],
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

  const [selectedShipment, setSelectedShipment] = useState(null);
  const [shipmentAssignments, setShipmentAssignments] = useState([]);
  const [shipmentEvents, setShipmentEvents] = useState([]);
  const [shipmentQuotations, setShipmentQuotations] = useState([]);
  const [shipmentDocuments, setShipmentDocuments] = useState([]);
  const [providers, setProviders] = useState([]);
  const [quotationFilters, setQuotationFilters] = useState({
    status: 'all',
    currency: 'all',
    sortBy: 'newest',
  });
  const [isLoadingAssignments, setIsLoadingAssignments] = useState(false);
  const [isLoadingEvents, setIsLoadingEvents] = useState(false);
  const [isLoadingQuotations, setIsLoadingQuotations] = useState(false);
  const [isLoadingDocuments, setIsLoadingDocuments] = useState(false);
  const [isMutatingQuotation, setIsMutatingQuotation] = useState(false);
  const [isUploadingDocument, setIsUploadingDocument] = useState(false);
  const [downloadingDocumentId, setDownloadingDocumentId] = useState(null);
  const [isDetailLoading, setIsDetailLoading] = useState(false);

  const [formMode, setFormMode] = useState(null);
  const [editingShipment, setEditingShipment] = useState(null);
  const [isSubmittingForm, setIsSubmittingForm] = useState(false);
  const [formServerError, setFormServerError] = useState(null);
  const [formServerFieldErrors, setFormServerFieldErrors] = useState([]);
  const [actionError, setActionError] = useState(null);
  const [actionSuccess, setActionSuccess] = useState(null);
  const [isUpdatingStatus, setIsUpdatingStatus] = useState(false);

  const loadShipments = useCallback(
    async ({
      signal,
      targetPage = page,
      search = appliedSearch,
      status = statusFilter,
      cargoType = cargoTypeFilter,
      originCity = appliedOriginCity,
      destinationCity = appliedDestinationCity,
    } = {}) => {
      setListState((prev) => ({ ...prev, status: 'loading', error: null }));
      try {
        const data = await fetchShipments(
          {
            search,
            status,
            cargoType,
            originCity,
            destinationCity,
            page: targetPage,
            limit: PAGE_LIMIT,
          },
          { signal },
        );
        setListState({
          status: 'success',
          shipments: data.shipments || [],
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
          error: error?.message || 'Failed to load shipments.',
        }));
      }
    },
    [
      appliedDestinationCity,
      appliedOriginCity,
      appliedSearch,
      cargoTypeFilter,
      page,
      statusFilter,
    ],
  );

  useEffect(() => {
    const controller = new AbortController();
    loadShipments({ signal: controller.signal });
    return () => controller.abort();
  }, [loadShipments]);

  useEffect(() => {
    const controller = new AbortController();
    fetchTransportProviders({ status: 'active', page: 1, limit: 100 }, { signal: controller.signal })
      .then((data) => {
        setProviders(data?.providers || []);
      })
      .catch(() => {});
    return () => controller.abort();
  }, []);

  const pendingDeepLinkLoadRef = useRef(false);
  const lastScrolledTargetRef = useRef(null);

  useEffect(() => {
    if (!requestedShipmentId) {
      pendingDeepLinkLoadRef.current = false;
      return undefined;
    }
    let isCancelled = false;
    pendingDeepLinkLoadRef.current = true;
    setIsDetailLoading(true);
    loadSelectedShipmentContext(requestedShipmentId)
      .catch((error) => {
        if (!isCancelled) {
          setActionError(error?.message || 'Unable to load requested shipment details.');
        }
      })
      .finally(() => {
        if (!isCancelled) {
          pendingDeepLinkLoadRef.current = false;
          setIsDetailLoading(false);
        }
      });
    return () => {
      isCancelled = true;
    };
    // Only auto-open on URL shipmentId change cleanly without overriding manual user selections
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [requestedShipmentId]);

  useEffect(() => {
    if (!requestedShipmentId || !requestedQuotationId) {
      lastScrolledTargetRef.current = null;
      return;
    }
    if (
      pendingDeepLinkLoadRef.current ||
      isDetailLoading ||
      selectedShipment?.id !== requestedShipmentId
    ) {
      return;
    }
    const scrollKey = `${requestedShipmentId}:${requestedQuotationId}`;
    if (lastScrolledTargetRef.current === scrollKey) {
      return;
    }
    const quotationsHeading = document.getElementById('shipment-quotations-heading');
    if (quotationsHeading) {
      quotationsHeading.scrollIntoView?.();
      lastScrolledTargetRef.current = scrollKey;
    }
  }, [requestedShipmentId, requestedQuotationId, isDetailLoading, selectedShipment?.id]);

  const loadShipmentQuotations = useCallback(async (shipmentId, filters) => {
    setIsLoadingQuotations(true);
    try {
      const data = await fetchShipmentQuotations(shipmentId, filters).catch(() => ({
        quotations: [],
      }));
      setShipmentQuotations(data?.quotations || []);
    } finally {
      setIsLoadingQuotations(false);
    }
  }, []);

  const loadShipmentDocuments = useCallback(async (shipmentId) => {
    setIsLoadingDocuments(true);
    try {
      const data = await fetchShipmentDocuments(shipmentId).catch(() => ({
        documents: [],
      }));
      setShipmentDocuments(data?.documents || []);
    } finally {
      setIsLoadingDocuments(false);
    }
  }, []);

  const loadSelectedShipmentContext = useCallback(
    async (shipmentId, filters = quotationFilters) => {
      setIsLoadingAssignments(true);
      setIsLoadingEvents(true);
      setIsLoadingQuotations(true);
      setIsLoadingDocuments(true);
      try {
        const [detailData, historyData, eventsData, quotationsData, documentsData] =
          await Promise.all([
            fetchShipment(shipmentId),
            fetchShipmentAssignments(shipmentId).catch(() => ({ assignments: [] })),
            fetchShipmentEvents(shipmentId).catch(() => ({ events: [] })),
            fetchShipmentQuotations(shipmentId, filters).catch(() => ({ quotations: [] })),
            fetchShipmentDocuments(shipmentId).catch(() => ({ documents: [] })),
          ]);
        if (detailData?.shipment) {
          setSelectedShipment(detailData.shipment);
        }
        setShipmentAssignments(historyData?.assignments || []);
        setShipmentEvents(eventsData?.events || []);
        setShipmentQuotations(quotationsData?.quotations || []);
        setShipmentDocuments(documentsData?.documents || []);
      } finally {
        setIsLoadingAssignments(false);
        setIsLoadingEvents(false);
        setIsLoadingQuotations(false);
        setIsLoadingDocuments(false);
      }
    },
    [quotationFilters],
  );

  async function handleSelectShipment(shipment) {
    const resetFilters = { status: 'all', currency: 'all', sortBy: 'newest' };
    setActionError(null);
    setActionSuccess(null);
    setSelectedShipment(shipment);
    setShipmentAssignments([]);
    setShipmentEvents([]);
    setShipmentQuotations([]);
    setShipmentDocuments([]);
    setQuotationFilters(resetFilters);
    setIsDetailLoading(true);
    try {
      await loadSelectedShipmentContext(shipment.id, resetFilters);
    } catch (error) {
      setActionError(error?.message || 'Unable to load shipment details.');
    } finally {
      setIsDetailLoading(false);
    }
  }

  function handleFilterFormSubmit(event) {
    event.preventDefault();
    setPage(1);
    setAppliedSearch(searchInput.trim());
    setAppliedOriginCity(originCityInput.trim());
    setAppliedDestinationCity(destinationCityInput.trim());
  }

  function openCreateForm() {
    setFormServerError(null);
    setFormServerFieldErrors([]);
    setActionSuccess(null);
    setEditingShipment(null);
    setFormMode('create');
  }

  function openEditForm(shipment) {
    setFormServerError(null);
    setFormServerFieldErrors([]);
    setActionSuccess(null);
    setEditingShipment(shipment);
    setFormMode('edit');
  }

  async function handleFormSubmit(payload) {
    setIsSubmittingForm(true);
    setFormServerError(null);
    setFormServerFieldErrors([]);
    setActionSuccess(null);

    try {
      const result =
        formMode === 'edit' && editingShipment
          ? await updateShipment(editingShipment.id, payload)
          : await createShipment(payload);

      if (result?.shipment) {
        setSelectedShipment(result.shipment);
      }
      setActionSuccess(
        formMode === 'edit'
          ? 'Shipment updated successfully.'
          : `Shipment ${result?.shipment?.shipmentNumber || ''} created as draft.`.trim(),
      );
      setFormMode(null);
      setEditingShipment(null);
      await loadShipments({ targetPage: formMode === 'create' ? 1 : page });
      if (formMode === 'create') {
        setPage(1);
      }
    } catch (error) {
      setFormServerError(error?.message || 'Unable to save shipment.');
      if (Array.isArray(error?.details)) {
        setFormServerFieldErrors(error.details.map((item) => item.message));
      }
    } finally {
      setIsSubmittingForm(false);
    }
  }

  async function handleStatusChange(shipmentId, nextStatus) {
    setActionError(null);
    setActionSuccess(null);
    setIsUpdatingStatus(true);
    try {
      const data = await updateShipmentStatus(shipmentId, { status: nextStatus });
      if (data?.shipment) {
        setSelectedShipment(data.shipment);
      }
      setActionSuccess(
        nextStatus === 'pending'
          ? 'Shipment submitted to pending.'
          : 'Shipment cancelled.',
      );
      await Promise.all([
        loadShipments(),
        fetchShipmentEvents(shipmentId)
          .then((res) => setShipmentEvents(res?.events || []))
          .catch(() => {}),
      ]);
    } catch (error) {
      setActionError(error?.message || 'Unable to update shipment status.');
    } finally {
      setIsUpdatingStatus(false);
    }
  }

  async function runExecutionStep(actionFn, shipmentId, payload, successMessage, fallbackError) {
    setActionError(null);
    setActionSuccess(null);
    setIsUpdatingStatus(true);
    try {
      const data = await actionFn(shipmentId, payload);
      if (data?.shipment) {
        setSelectedShipment(data.shipment);
      }
      setActionSuccess(successMessage);
      await Promise.all([loadShipments(), loadSelectedShipmentContext(shipmentId).catch(() => {})]);
    } catch (error) {
      setActionError(error?.message || fallbackError);
    } finally {
      setIsUpdatingStatus(false);
    }
  }

  function handleConfirmPickup(shipmentId, payload) {
    return runExecutionStep(
      confirmShipmentPickup,
      shipmentId,
      payload,
      'Cargo pickup confirmed.',
      'Unable to confirm cargo pickup.',
    );
  }

  function handleMarkInTransit(shipmentId, payload) {
    return runExecutionStep(
      markShipmentInTransit,
      shipmentId,
      payload,
      'Shipment marked in transit.',
      'Unable to mark shipment in transit.',
    );
  }

  function handleConfirmDelivery(shipmentId, payload) {
    return runExecutionStep(
      confirmShipmentDelivery,
      shipmentId,
      payload,
      'Delivery confirmed and shipment completed.',
      'Unable to confirm shipment delivery.',
    );
  }

  async function handleQuotationFiltersChange(nextFilters) {
    setQuotationFilters(nextFilters);
    if (!selectedShipment?.id) {
      return;
    }
    await loadShipmentQuotations(selectedShipment.id, nextFilters);
  }

  async function handleCreateQuotation(shipmentId, payload) {
    setActionError(null);
    setActionSuccess(null);
    setIsMutatingQuotation(true);
    try {
      await createShipmentQuotation(shipmentId, payload);
      setActionSuccess('Quotation created as draft.');
      await loadShipmentQuotations(shipmentId, quotationFilters);
    } catch (error) {
      setActionError(error?.message || 'Unable to create quotation.');
      throw error;
    } finally {
      setIsMutatingQuotation(false);
    }
  }

  async function handleUpdateQuotation(quotationId, payload) {
    setActionError(null);
    setActionSuccess(null);
    setIsMutatingQuotation(true);
    try {
      await updateQuotation(quotationId, payload);
      setActionSuccess('Quotation updated.');
      if (selectedShipment?.id) {
        await loadShipmentQuotations(selectedShipment.id, quotationFilters);
      }
    } catch (error) {
      setActionError(error?.message || 'Unable to update quotation.');
      throw error;
    } finally {
      setIsMutatingQuotation(false);
    }
  }

  async function runQuotationAction(actionFn, quotationId, successMessage, fallbackError) {
    setActionError(null);
    setActionSuccess(null);
    setIsMutatingQuotation(true);
    try {
      await actionFn(quotationId);
      setActionSuccess(successMessage);
      if (selectedShipment?.id) {
        await loadShipmentQuotations(selectedShipment.id, quotationFilters);
      }
    } catch (error) {
      setActionError(error?.message || fallbackError);
    } finally {
      setIsMutatingQuotation(false);
    }
  }

  function handleSubmitQuotation(quotationId) {
    return runQuotationAction(
      submitQuotation,
      quotationId,
      'Quotation submitted for selection.',
      'Unable to submit quotation.',
    );
  }

  function handleSelectQuotation(quotationId) {
    return runQuotationAction(
      selectQuotation,
      quotationId,
      'Quotation selected for this shipment.',
      'Unable to select quotation.',
    );
  }

  function handleRejectQuotation(quotationId) {
    return runQuotationAction(
      rejectQuotation,
      quotationId,
      'Quotation rejected.',
      'Unable to reject quotation.',
    );
  }

  function handleWithdrawQuotation(quotationId) {
    return runQuotationAction(
      withdrawQuotation,
      quotationId,
      'Quotation withdrawn.',
      'Unable to withdraw quotation.',
    );
  }

  async function handleUploadDocument(shipmentId, payload) {
    setActionError(null);
    setActionSuccess(null);
    setIsUploadingDocument(true);
    try {
      const result = await uploadShipmentDocument(shipmentId, payload);
      setActionSuccess(
        `Uploaded document "${result?.document?.originalFilename || 'document'}" successfully.`,
      );
      await loadShipmentDocuments(shipmentId);
    } catch (error) {
      setActionError(error?.message || 'Unable to upload shipment document.');
      throw error;
    } finally {
      setIsUploadingDocument(false);
    }
  }

  async function handleDownloadDocument(doc) {
    setActionError(null);
    setDownloadingDocumentId(doc.id);
    try {
      const { blob, filename } = await downloadShipmentDocument(doc.id, {
        fallbackFilename: doc.originalFilename,
      });
      if (typeof URL.createObjectURL === 'function') {
        const objectUrl = URL.createObjectURL(blob);
        try {
          const anchor = document.createElement('a');
          anchor.href = objectUrl;
          anchor.download = filename || doc.originalFilename || 'document';
          anchor.rel = 'noopener noreferrer';
          document.body.appendChild(anchor);
          anchor.click();
          anchor.remove();
        } finally {
          URL.revokeObjectURL(objectUrl);
        }
      }
    } catch (error) {
      setActionError(error?.message || 'Unable to download shipment document.');
    } finally {
      setDownloadingDocumentId(null);
    }
  }

  const hasFilters =
    Boolean(appliedSearch) ||
    Boolean(appliedOriginCity) ||
    Boolean(appliedDestinationCity) ||
    statusFilter !== 'all' ||
    cargoTypeFilter !== 'all';

  return (
    <Layout>
      <div className="space-y-6">
        <section className="rounded-xl border border-slate-200 bg-white p-6 shadow-xs">
          <div className="flex flex-col gap-4 sm:flex-row sm:items-center sm:justify-between">
            <div>
              <h1 className="text-2xl font-semibold tracking-tight text-slate-900">
                Shipment Directory
              </h1>
              <p className="mt-1 text-sm text-slate-600">
                Create, review, and manage freight shipments for{' '}
                <span className="font-medium text-slate-900">{organization?.name}</span>.
              </p>
            </div>

            {canManage ? (
              <button
                type="button"
                onClick={openCreateForm}
                className="inline-flex items-center justify-center rounded-lg bg-slate-900 px-4 py-2 text-sm font-medium text-white transition hover:bg-slate-800"
              >
                Create Shipment
              </button>
            ) : (
              <StatusBadge tone="neutral" label="Read-only access" />
            )}
          </div>
        </section>

        {formMode && canManage && (
          <ShipmentForm
            mode={formMode}
            initialShipment={editingShipment}
            isSubmitting={isSubmittingForm}
            serverError={formServerError}
            serverFieldErrors={formServerFieldErrors}
            onSubmit={handleFormSubmit}
            onCancel={() => {
              setFormMode(null);
              setEditingShipment(null);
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
            aria-labelledby="shipment-directory-heading"
            className="space-y-4 rounded-xl border border-slate-200 bg-white p-6 shadow-xs lg:col-span-2"
          >
            <div className="space-y-3">
              <form onSubmit={handleFilterFormSubmit} className="space-y-2">
                <div className="flex gap-2">
                  <div className="flex-1">
                    <label htmlFor="shipment-search" className="sr-only">
                      Search shipments by number or cargo description
                    </label>
                    <input
                      id="shipment-search"
                      type="search"
                      value={searchInput}
                      onChange={(event) => setSearchInput(event.target.value)}
                      placeholder="Search by shipment number or cargo description..."
                      className="w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm text-slate-900 focus:border-slate-900 focus:outline-none"
                    />
                  </div>
                  <button
                    type="submit"
                    className="rounded-lg border border-slate-300 bg-white px-3.5 py-2 text-sm font-medium text-slate-700 hover:bg-slate-50"
                  >
                    Search
                  </button>
                </div>

                <div className="grid gap-2 sm:grid-cols-2">
                  <div>
                    <label htmlFor="shipment-origin-city-filter" className="sr-only">
                      Filter by origin city
                    </label>
                    <input
                      id="shipment-origin-city-filter"
                      type="text"
                      value={originCityInput}
                      onChange={(event) => setOriginCityInput(event.target.value)}
                      placeholder="Filter by origin city..."
                      className="w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm text-slate-900 focus:border-slate-900 focus:outline-none"
                    />
                  </div>
                  <div>
                    <label htmlFor="shipment-destination-city-filter" className="sr-only">
                      Filter by destination city
                    </label>
                    <input
                      id="shipment-destination-city-filter"
                      type="text"
                      value={destinationCityInput}
                      onChange={(event) => setDestinationCityInput(event.target.value)}
                      placeholder="Filter by destination city..."
                      className="w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm text-slate-900 focus:border-slate-900 focus:outline-none"
                    />
                  </div>
                </div>
              </form>

              <div className="grid gap-2 sm:grid-cols-2">
                <div>
                  <label htmlFor="shipment-status-filter" className="sr-only">
                    Filter by status
                  </label>
                  <select
                    id="shipment-status-filter"
                    value={statusFilter}
                    onChange={(event) => {
                      setPage(1);
                      setStatusFilter(event.target.value);
                    }}
                    className="w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm text-slate-700 focus:border-slate-900 focus:outline-none"
                  >
                    <option value="all">All statuses</option>
                    <option value="draft">Draft</option>
                    <option value="pending">Pending</option>
                    <option value="assigned">Assigned</option>
                    <option value="picked_up">Picked Up</option>
                    <option value="in_transit">In Transit</option>
                    <option value="delivered">Delivered</option>
                    <option value="cancelled">Cancelled</option>
                  </select>
                </div>

                <div>
                  <label htmlFor="shipment-cargo-type-filter" className="sr-only">
                    Filter by cargo type
                  </label>
                  <select
                    id="shipment-cargo-type-filter"
                    value={cargoTypeFilter}
                    onChange={(event) => {
                      setPage(1);
                      setCargoTypeFilter(event.target.value);
                    }}
                    className="w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm text-slate-700 focus:border-slate-900 focus:outline-none"
                  >
                    <option value="all">All cargo types</option>
                    {SHIPMENT_CARGO_TYPE_OPTIONS.map((option) => (
                      <option key={option.value} value={option.value}>
                        {option.label}
                      </option>
                    ))}
                  </select>
                </div>
              </div>
            </div>

            <div className="flex items-center justify-between">
              <h2 id="shipment-directory-heading" className="text-sm font-semibold text-slate-900">
                Shipments ({listState.pagination?.total ?? 0})
              </h2>
              {hasFilters && (
                <button
                  type="button"
                  onClick={() => {
                    setSearchInput('');
                    setAppliedSearch('');
                    setOriginCityInput('');
                    setAppliedOriginCity('');
                    setDestinationCityInput('');
                    setAppliedDestinationCity('');
                    setStatusFilter('all');
                    setCargoTypeFilter('all');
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
                Loading shipments...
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

            {listState.status === 'success' && listState.shipments.length === 0 && (
              <div className="rounded-lg border border-dashed border-slate-300 bg-slate-50 px-4 py-8 text-center">
                <p className="text-sm font-medium text-slate-700">No shipments found.</p>
                <p className="mt-1 text-xs text-slate-500">
                  {hasFilters
                    ? 'Try adjusting your search query or route/status filters.'
                    : canManage
                      ? 'Create your first shipment to coordinate freight movement.'
                      : 'No shipments have been created for this organization yet.'}
                </p>
              </div>
            )}

            {listState.status === 'success' && listState.shipments.length > 0 && (
              <ul className="divide-y divide-slate-200 rounded-lg border border-slate-200">
                {listState.shipments.map((shipment) => {
                  const isSelected = selectedShipment?.id === shipment.id;
                  return (
                    <li key={shipment.id}>
                      <button
                        type="button"
                        onClick={() => handleSelectShipment(shipment)}
                        aria-current={isSelected ? 'true' : undefined}
                        className={`flex w-full flex-col gap-2 px-4 py-3 text-left transition sm:flex-row sm:items-center sm:justify-between ${
                          isSelected ? 'bg-slate-100' : 'bg-white hover:bg-slate-50'
                        }`}
                      >
                        <div className="min-w-0">
                          <div className="flex flex-wrap items-center gap-2">
                            <span className="font-mono text-xs font-semibold text-slate-700">
                              {shipment.shipmentNumber}
                            </span>
                            <span className="truncate text-sm font-semibold text-slate-900">
                              {shipment.description}
                            </span>
                          </div>
                          <p className="truncate text-xs text-slate-500">
                            {shipment.origin?.city} &rarr; {shipment.destination?.city} &bull;{' '}
                            {SHIPMENT_CARGO_TYPE_LABELS[shipment.cargoType] || shipment.cargoType}{' '}
                            &bull; {formatWeightDisplay(shipment.weightKg)} &bull; Pickup{' '}
                            {shipment.pickupDate}
                          </p>
                        </div>

                        <div className="flex shrink-0 items-center gap-2">
                          <StatusBadge
                            tone={SHIPMENT_STATUS_TONES[shipment.status] || 'neutral'}
                            label={SHIPMENT_STATUS_LABELS[shipment.status] || shipment.status}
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
            <ShipmentDetailsPanel
              shipment={selectedShipment}
              assignments={shipmentAssignments}
              events={shipmentEvents}
              quotations={shipmentQuotations}
              documents={shipmentDocuments}
              providers={providers}
              quotationFilters={quotationFilters}
              isLoadingAssignments={isLoadingAssignments}
              isLoadingEvents={isLoadingEvents}
              isLoadingQuotations={isLoadingQuotations}
              isLoadingDocuments={isLoadingDocuments}
              isLoading={isDetailLoading}
              canManage={canManage}
              isUpdatingStatus={isUpdatingStatus}
              isMutatingQuotation={isMutatingQuotation}
              isUploadingDocument={isUploadingDocument}
              downloadingDocumentId={downloadingDocumentId}
              onEdit={openEditForm}
              onStatusChange={handleStatusChange}
              onConfirmPickup={handleConfirmPickup}
              onMarkInTransit={handleMarkInTransit}
              onConfirmDelivery={handleConfirmDelivery}
              onQuotationFiltersChange={handleQuotationFiltersChange}
              onCreateQuotation={handleCreateQuotation}
              onUpdateQuotation={handleUpdateQuotation}
              onSubmitQuotation={handleSubmitQuotation}
              onSelectQuotation={handleSelectQuotation}
              onRejectQuotation={handleRejectQuotation}
              onWithdrawQuotation={handleWithdrawQuotation}
              onUploadDocument={handleUploadDocument}
              onDownloadDocument={handleDownloadDocument}
            />
          </div>
        </div>
      </div>
    </Layout>
  );
}
