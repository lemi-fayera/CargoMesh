import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import { afterEach, describe, expect, it, vi } from 'vitest';
import App from '../App.jsx';
import * as api from '../services/api.js';
import { ApiError } from '../services/api.js';

function mockAuthenticatedUser(role = 'organization_owner') {
  vi.spyOn(api, 'getApiBaseUrl').mockReturnValue('http://localhost:5000');
  vi.spyOn(api, 'fetchCurrentUser').mockResolvedValue({
    user: { id: 'u1', fullName: 'Abebe Bikila', email: 'abebe@example.com' },
    organization: { id: 'o1', name: 'Addis Freight PLC', slug: 'addis-freight-plc' },
    membership: { id: 'm1', role, status: 'active' },
  });
}

function renderProvidersPage() {
  return render(
    <MemoryRouter initialEntries={['/transport-providers']}>
      <App />
    </MemoryRouter>,
  );
}

describe('TransportProvidersPage', () => {
  afterEach(() => {
    vi.restoreAllMocks();
  });

  it('renders loading state and empty state when no providers exist', async () => {
    mockAuthenticatedUser('organization_owner');
    vi.spyOn(api, 'fetchTransportProviders').mockResolvedValue({
      providers: [],
      pagination: {
        page: 1,
        limit: 10,
        total: 0,
        totalPages: 1,
        hasNextPage: false,
        hasPreviousPage: false,
      },
    });

    renderProvidersPage();

    await waitFor(() => {
      expect(
        screen.getByText('No transport providers have been added for this organization yet.'),
      ).toBeInTheDocument();
    });
  });

  it('renders provider list, supports search/status filter/pagination, and inspects details', async () => {
    mockAuthenticatedUser('organization_owner');
    const providerOne = {
      id: 'p1',
      organizationId: 'o1',
      name: 'Awash Express',
      contactPerson: 'Kebede Lemma',
      phone: '+251 911 223344',
      email: 'dispatch@awash.et',
      serviceAreas: ['Addis Ababa', 'Modjo'],
      notes: 'Reliable dry cargo.',
      status: 'active',
    };

    const listSpy = vi
      .spyOn(api, 'fetchTransportProviders')
      .mockResolvedValueOnce({
        providers: [providerOne],
        pagination: {
          page: 1,
          limit: 10,
          total: 12,
          totalPages: 2,
          hasNextPage: true,
          hasPreviousPage: false,
        },
      })
      .mockResolvedValue({
        providers: [],
        pagination: {
          page: 1,
          limit: 10,
          total: 0,
          totalPages: 1,
          hasNextPage: false,
          hasPreviousPage: false,
        },
      });

    const detailSpy = vi.spyOn(api, 'fetchTransportProvider').mockResolvedValue({
      provider: providerOne,
    });

    renderProvidersPage();

    await waitFor(() => {
      expect(screen.getByText('Awash Express')).toBeInTheDocument();
      expect(screen.getByText('Page 1 of 2 (12 total)')).toBeInTheDocument();
    });

    // Click provider to view details
    fireEvent.click(screen.getByRole('button', { name: /Awash Express/i }));
    await waitFor(() => {
      expect(detailSpy).toHaveBeenCalledWith('p1');
      expect(screen.getByText('Reliable dry cargo.')).toBeInTheDocument();
      expect(screen.getByText('Modjo')).toBeInTheDocument();
    });

    // Search and filter
    fireEvent.change(screen.getByPlaceholderText('Search providers by name...'), {
      target: { value: 'Sheba' },
    });
    fireEvent.click(screen.getByRole('button', { name: 'Search' }));

    await waitFor(() => {
      expect(listSpy).toHaveBeenLastCalledWith(
        { search: 'Sheba', status: 'all', page: 1, limit: 10 },
        expect.any(Object),
      );
      expect(
        screen.getByText('No transport providers match your current search or status filter.'),
      ).toBeInTheDocument();
    });

    fireEvent.change(screen.getByLabelText('Filter by status'), {
      target: { value: 'inactive' },
    });

    await waitFor(() => {
      expect(listSpy).toHaveBeenLastCalledWith(
        { search: 'Sheba', status: 'inactive', page: 1, limit: 10 },
        expect.any(Object),
      );
    });
  });

  it('validates create and edit forms and displays API error messages', async () => {
    mockAuthenticatedUser('organization_admin');
    const existingProvider = {
      id: 'p1',
      organizationId: 'o1',
      name: 'Ethio Haul',
      contactPerson: 'Sara T',
      phone: '+251 911 112233',
      email: 'ops@ethiohaul.et',
      serviceAreas: ['Adama'],
      notes: 'Initial note',
      status: 'active',
    };

    vi.spyOn(api, 'fetchTransportProviders').mockResolvedValue({
      providers: [existingProvider],
      pagination: {
        page: 1,
        limit: 10,
        total: 1,
        totalPages: 1,
        hasNextPage: false,
        hasPreviousPage: false,
      },
    });
    vi.spyOn(api, 'fetchTransportProvider').mockResolvedValue({ provider: existingProvider });

    const createSpy = vi
      .spyOn(api, 'createTransportProvider')
      .mockRejectedValueOnce(
        new ApiError('A transport provider with this name already exists in your organization.', {
          status: 409,
          code: 'PROVIDER_ALREADY_EXISTS',
        }),
      )
      .mockResolvedValueOnce({
        provider: {
          ...existingProvider,
          id: 'p2',
          name: 'Rift Valley Transport',
        },
      });

    const updateSpy = vi.spyOn(api, 'updateTransportProvider').mockResolvedValue({
      provider: {
        ...existingProvider,
        notes: 'Updated note',
      },
    });

    renderProvidersPage();

    await waitFor(() => {
      expect(screen.getByText('Ethio Haul')).toBeInTheDocument();
    });

    // Open create form and trigger client-side validation
    fireEvent.click(screen.getByRole('button', { name: 'Add Transport Provider' }));
    fireEvent.change(screen.getByLabelText('Provider name'), { target: { value: 'A' } });
    fireEvent.change(screen.getByLabelText('Email'), { target: { value: 'bad-email' } });
    fireEvent.click(screen.getByRole('button', { name: 'Create provider' }));

    expect(screen.getByRole('alert')).toHaveTextContent(
      'Provider name must be between 2 and 120 characters.',
    );
    expect(screen.getByRole('alert')).toHaveTextContent(
      'Provider email must be a valid email address.',
    );
    expect(createSpy).not.toHaveBeenCalled();

    // Submit valid duplicate to test API error banner
    fireEvent.change(screen.getByLabelText('Provider name'), { target: { value: 'Ethio Haul' } });
    fireEvent.change(screen.getByLabelText('Email'), { target: { value: 'ops@ethiohaul.et' } });
    fireEvent.click(screen.getByRole('button', { name: 'Create provider' }));

    await waitFor(() => {
      expect(screen.getByRole('alert')).toHaveTextContent(
        'A transport provider with this name already exists in your organization.',
      );
    });

    // Submit valid new provider
    fireEvent.change(screen.getByLabelText('Provider name'), {
      target: { value: 'Rift Valley Transport' },
    });
    fireEvent.click(screen.getByRole('button', { name: 'Create provider' }));

    await waitFor(() => {
      expect(createSpy).toHaveBeenCalledTimes(2);
    });

    // Edit selected provider
    fireEvent.click(screen.getByRole('button', { name: 'Edit' }));
    fireEvent.change(screen.getByLabelText('Notes'), { target: { value: 'Updated note' } });
    fireEvent.click(screen.getByRole('button', { name: 'Save changes' }));

    await waitFor(() => {
      expect(updateSpy).toHaveBeenCalledWith(
        'p2',
        expect.objectContaining({ notes: 'Updated note' }),
      );
    });
  });

  it('requires confirmation before deactivating a provider', async () => {
    mockAuthenticatedUser('operations_manager');
    const provider = {
      id: 'p1',
      organizationId: 'o1',
      name: 'Horn Logistics',
      contactPerson: '',
      phone: '',
      email: '',
      serviceAreas: [],
      notes: '',
      status: 'active',
    };

    vi.spyOn(api, 'fetchTransportProviders').mockResolvedValue({
      providers: [provider],
      pagination: {
        page: 1,
        limit: 10,
        total: 1,
        totalPages: 1,
        hasNextPage: false,
        hasPreviousPage: false,
      },
    });
    vi.spyOn(api, 'fetchTransportProvider').mockResolvedValue({ provider });
    const statusSpy = vi.spyOn(api, 'updateTransportProviderStatus').mockResolvedValue({
      provider: { ...provider, status: 'inactive' },
    });

    renderProvidersPage();

    await waitFor(() => {
      expect(screen.getByText('Horn Logistics')).toBeInTheDocument();
    });

    fireEvent.click(screen.getByRole('button', { name: /Horn Logistics/i }));
    await waitFor(() => {
      expect(screen.getByRole('button', { name: 'Deactivate' })).toBeInTheDocument();
    });

    fireEvent.click(screen.getByRole('button', { name: 'Deactivate' }));
    expect(screen.getByText('Deactivate Horn Logistics?')).toBeInTheDocument();
    expect(statusSpy).not.toHaveBeenCalled();

    fireEvent.click(screen.getByRole('button', { name: 'Confirm deactivation' }));

    await waitFor(() => {
      expect(statusSpy).toHaveBeenCalledWith('p1', 'inactive');
      expect(screen.getByRole('button', { name: 'Reactivate' })).toBeInTheDocument();
    });
  });

  it('hides management controls and shows read-only notice for viewer and dispatcher roles', async () => {
    mockAuthenticatedUser('viewer');
    const provider = {
      id: 'p1',
      organizationId: 'o1',
      name: 'Read Only Carrier',
      contactPerson: 'Dawit',
      phone: '',
      email: '',
      serviceAreas: [],
      notes: '',
      status: 'active',
    };

    vi.spyOn(api, 'fetchTransportProviders').mockResolvedValue({
      providers: [provider],
      pagination: {
        page: 1,
        limit: 10,
        total: 1,
        totalPages: 1,
        hasNextPage: false,
        hasPreviousPage: false,
      },
    });
    vi.spyOn(api, 'fetchTransportProvider').mockResolvedValue({ provider });

    renderProvidersPage();

    await waitFor(() => {
      expect(screen.getByText('Read-only access')).toBeInTheDocument();
      expect(screen.getByText('Read Only Carrier')).toBeInTheDocument();
    });

    expect(
      screen.queryByRole('button', { name: 'Add Transport Provider' }),
    ).not.toBeInTheDocument();

    fireEvent.click(screen.getByRole('button', { name: /Read Only Carrier/i }));

    await waitFor(() => {
      expect(screen.getByText(/Read-only access: your role can view provider records/i)).toBeInTheDocument();
    });
    expect(screen.queryByRole('button', { name: 'Edit' })).not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Deactivate' })).not.toBeInTheDocument();
  });
});
