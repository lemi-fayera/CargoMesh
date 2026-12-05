import { useCallback, useEffect, useState } from 'react';
import { Layout } from '../components/Layout.jsx';
import { StatusBadge } from '../components/StatusBadge.jsx';
import { TransportProviderDetailsPanel } from '../components/providers/TransportProviderDetailsPanel.jsx';
import { TransportProviderForm } from '../components/providers/TransportProviderForm.jsx';
import { useAuth } from '../context/AuthContext.jsx';
import {
  createTransportProvider,
  fetchTransportProvider,
  fetchTransportProviders,
  updateTransportProvider,
  updateTransportProviderStatus,
} from '../services/api.js';

const MANAGE_ROLES = new Set([
  'organization_owner',
  'organization_admin',
  'operations_manager',
]);

const PAGE_LIMIT = 10;

export function TransportProvidersPage() {
  const { membership, organization } = useAuth();
  const canManage = MANAGE_ROLES.has(membership?.role);

  const [searchInput, setSearchInput] = useState('');
  const [appliedSearch, setAppliedSearch] = useState('');
  const [statusFilter, setStatusFilter] = useState('all');
  const [page, setPage] = useState(1);

  const [listState, setListState] = useState({
    status: 'loading',
    providers: [],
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

  const [selectedProvider, setSelectedProvider] = useState(null);
  const [isDetailLoading, setIsDetailLoading] = useState(false);

  const [formMode, setFormMode] = useState(null); // null | 'create' | 'edit'
  const [editingProvider, setEditingProvider] = useState(null);
  const [isSubmittingForm, setIsSubmittingForm] = useState(false);
  const [formServerError, setFormServerError] = useState(null);
  const [formServerFieldErrors, setFormServerFieldErrors] = useState([]);
  const [actionError, setActionError] = useState(null);
  const [isUpdatingStatus, setIsUpdatingStatus] = useState(false);

  const loadProviders = useCallback(
    async ({ signal, targetPage = page, search = appliedSearch, status = statusFilter } = {}) => {
      setListState((prev) => ({ ...prev, status: 'loading', error: null }));
      try {
        const data = await fetchTransportProviders(
          { search, status, page: targetPage, limit: PAGE_LIMIT },
          { signal },
        );
        setListState({
          status: 'success',
          providers: data.providers || [],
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
          error: error?.message || 'Failed to load transport providers.',
        }));
      }
    },
    [appliedSearch, page, statusFilter],
  );

  useEffect(() => {
    const controller = new AbortController();
    loadProviders({ signal: controller.signal });
    return () => controller.abort();
  }, [loadProviders]);

  async function handleSelectProvider(provider) {
    setActionError(null);
    setSelectedProvider(provider);
    setIsDetailLoading(true);
    try {
      const data = await fetchTransportProvider(provider.id);
      if (data?.provider) {
        setSelectedProvider(data.provider);
      }
    } catch (error) {
      setActionError(error?.message || 'Unable to load provider details.');
    } finally {
      setIsDetailLoading(false);
    }
  }

  function handleSearchSubmit(event) {
    event.preventDefault();
    setPage(1);
    setAppliedSearch(searchInput.trim());
  }

  function handleStatusFilterChange(nextStatus) {
    setPage(1);
    setStatusFilter(nextStatus);
  }

  function openCreateForm() {
    setFormServerError(null);
    setFormServerFieldErrors([]);
    setEditingProvider(null);
    setFormMode('create');
  }

  function openEditForm(provider) {
    setFormServerError(null);
    setFormServerFieldErrors([]);
    setEditingProvider(provider);
    setFormMode('edit');
  }

  async function handleFormSubmit(payload) {
    setIsSubmittingForm(true);
    setFormServerError(null);
    setFormServerFieldErrors([]);

    try {
      let result;
      if (formMode === 'edit' && editingProvider) {
        result = await updateTransportProvider(editingProvider.id, payload);
      } else {
        result = await createTransportProvider(payload);
      }

      if (result?.provider) {
        setSelectedProvider(result.provider);
      }
      setFormMode(null);
      setEditingProvider(null);
      await loadProviders({ targetPage: formMode === 'create' ? 1 : page });
      if (formMode === 'create') {
        setPage(1);
      }
    } catch (error) {
      setFormServerError(error?.message || 'Unable to save transport provider.');
      if (Array.isArray(error?.details)) {
        setFormServerFieldErrors(error.details.map((item) => item.message));
      }
    } finally {
      setIsSubmittingForm(false);
    }
  }

  async function handleStatusChange(providerId, nextStatus) {
    setActionError(null);
    setIsUpdatingStatus(true);
    try {
      const data = await updateTransportProviderStatus(providerId, nextStatus);
      if (data?.provider) {
        setSelectedProvider(data.provider);
      }
      await loadProviders();
    } catch (error) {
      setActionError(error?.message || 'Unable to update transport provider status.');
    } finally {
      setIsUpdatingStatus(false);
    }
  }

  const hasFilters = Boolean(appliedSearch) || statusFilter !== 'all';

  return (
    <Layout>
      <div className="space-y-6">
        <section className="rounded-xl border border-slate-200 bg-white p-6 shadow-xs">
          <div className="flex flex-col gap-4 sm:flex-row sm:items-center sm:justify-between">
            <div>
              <h1 className="text-2xl font-semibold tracking-tight text-slate-900">
                Transport Providers
              </h1>
              <p className="mt-1 text-sm text-slate-600">
                External carrier directory for{' '}
                <span className="font-medium text-slate-900">{organization?.name}</span>.
              </p>
            </div>

            {canManage ? (
              <button
                type="button"
                onClick={openCreateForm}
                className="inline-flex items-center justify-center rounded-lg bg-slate-900 px-4 py-2 text-sm font-medium text-white transition hover:bg-slate-800"
              >
                Add Transport Provider
              </button>
            ) : (
              <StatusBadge tone="neutral" label="Read-only access" />
            )}
          </div>
        </section>

        {formMode && canManage && (
          <TransportProviderForm
            mode={formMode}
            initialProvider={editingProvider}
            isSubmitting={isSubmittingForm}
            serverError={formServerError}
            serverFieldErrors={formServerFieldErrors}
            onSubmit={handleFormSubmit}
            onCancel={() => {
              setFormMode(null);
              setEditingProvider(null);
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
            aria-labelledby="provider-directory-heading"
            className="space-y-4 rounded-xl border border-slate-200 bg-white p-6 shadow-xs lg:col-span-2"
          >
            <div className="flex flex-col gap-3 sm:flex-row sm:items-end sm:justify-between">
              <form onSubmit={handleSearchSubmit} className="flex flex-1 gap-2">
                <div className="flex-1">
                  <label htmlFor="provider-search" className="sr-only">
                    Search providers by name
                  </label>
                  <input
                    id="provider-search"
                    type="search"
                    value={searchInput}
                    onChange={(event) => setSearchInput(event.target.value)}
                    placeholder="Search providers by name..."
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

              <div>
                <label htmlFor="provider-status-filter" className="sr-only">
                  Filter by status
                </label>
                <select
                  id="provider-status-filter"
                  value={statusFilter}
                  onChange={(event) => handleStatusFilterChange(event.target.value)}
                  className="rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm text-slate-700 focus:border-slate-900 focus:outline-none"
                >
                  <option value="all">All statuses</option>
                  <option value="active">Active</option>
                  <option value="inactive">Inactive</option>
                </select>
              </div>
            </div>

            <h2 id="provider-directory-heading" className="sr-only">
              Provider directory
            </h2>

            {listState.status === 'loading' && (
              <div
                role="status"
                className="rounded-lg border border-slate-200 bg-slate-50 p-4 text-sm text-slate-600"
              >
                Loading transport providers...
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

            {listState.status === 'success' && listState.providers.length === 0 && (
              <div className="rounded-lg border border-dashed border-slate-300 bg-slate-50 p-6 text-center text-sm text-slate-600">
                {hasFilters
                  ? 'No transport providers match your current search or status filter.'
                  : 'No transport providers have been added for this organization yet.'}
              </div>
            )}

            {listState.status === 'success' && listState.providers.length > 0 && (
              <ul className="divide-y divide-slate-200 rounded-lg border border-slate-200">
                {listState.providers.map((provider) => {
                  const isSelected = selectedProvider?.id === provider.id;
                  const isActive = provider.status === 'active';
                  return (
                    <li key={provider.id}>
                      <button
                        type="button"
                        onClick={() => handleSelectProvider(provider)}
                        className={`flex w-full items-start justify-between gap-3 px-4 py-3.5 text-left transition ${
                          isSelected ? 'bg-slate-100' : 'bg-white hover:bg-slate-50'
                        }`}
                      >
                        <div className="min-w-0">
                          <p className="truncate text-sm font-semibold text-slate-900">
                            {provider.name}
                          </p>
                          <p className="mt-0.5 truncate text-xs text-slate-500">
                            {[provider.contactPerson, provider.phone, provider.email]
                              .filter(Boolean)
                              .join(' • ') || 'No contact details recorded'}
                          </p>
                        </div>
                        <StatusBadge
                          tone={isActive ? 'success' : 'warning'}
                          label={provider.status}
                        />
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

          <TransportProviderDetailsPanel
            provider={selectedProvider}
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
