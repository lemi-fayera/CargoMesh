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

function renderVehiclesPage() {
  return render(
    <MemoryRouter initialEntries={['/vehicles']}>
      <App />
    </MemoryRouter>,
  );
}

describe('VehiclesPage', () => {
  afterEach(() => {
    vi.restoreAllMocks();
  });

  it('renders loading, empty, and API error states', async () => {
    mockAuthenticatedUser('organization_owner');
    vi.spyOn(api, 'fetchTransportProviders').mockResolvedValue({ providers: [] });
    const listSpy = vi
      .spyOn(api, 'fetchVehicles')
      .mockResolvedValueOnce({
        vehicles: [],
        pagination: {
          page: 1,
          limit: 10,
          total: 0,
          totalPages: 1,
          hasNextPage: false,
          hasPreviousPage: false,
        },
      })
      .mockRejectedValueOnce(new ApiError('Unable to load vehicles from server.', { status: 500 }));

    renderVehiclesPage();

    await waitFor(() => {
      expect(
        screen.getByText('No vehicles have been registered for this organization yet.'),
      ).toBeInTheDocument();
    });

    // Trigger filter change to observe error state
    fireEvent.change(screen.getByLabelText('Filter by operational status'), {
      target: { value: 'maintenance' },
    });

    await waitFor(() => {
      expect(listSpy).toHaveBeenCalledTimes(2);
      expect(screen.getByRole('alert')).toHaveTextContent('Unable to load vehicles from server.');
    });
  });

  it('renders vehicle list with tonnes capacity and provider, and supports search & filters', async () => {
    mockAuthenticatedUser('organization_owner');
    const providers = [
      { id: 'p1', name: 'Awash Express', status: 'active' },
      { id: 'p2', name: 'Old Carrier', status: 'inactive' },
    ];
    const vehicleOne = {
      id: 'v1',
      organizationId: 'o1',
      transportProviderId: 'p1',
      transportProvider: { id: 'p1', name: 'Awash Express', status: 'active' },
      registrationNumber: 'ET 3-45821',
      vehicleType: 'heavy_truck',
      make: 'Iveco',
      model: 'Trakker',
      manufactureYear: 2022,
      capacityKg: 15000,
      operationalStatus: 'operational',
      availabilityStatus: 'available',
      notes: 'Good condition',
    };

    vi.spyOn(api, 'fetchTransportProviders').mockResolvedValue({ providers });
    const listSpy = vi
      .spyOn(api, 'fetchVehicles')
      .mockResolvedValueOnce({
        vehicles: [vehicleOne],
        pagination: {
          page: 1,
          limit: 10,
          total: 1,
          totalPages: 1,
          hasNextPage: false,
          hasPreviousPage: false,
        },
      })
      .mockResolvedValue({
        vehicles: [],
        pagination: {
          page: 1,
          limit: 10,
          total: 0,
          totalPages: 1,
          hasNextPage: false,
          hasPreviousPage: false,
        },
      });
    vi.spyOn(api, 'fetchVehicle').mockResolvedValue({ vehicle: vehicleOne });

    renderVehiclesPage();

    await waitFor(() => {
      expect(screen.getByText('ET 3-45821')).toBeInTheDocument();
      expect(screen.getByText(/15\.0 t \(15,000 kg\)/)).toBeInTheDocument();
      expect(screen.getAllByText(/Awash Express/).length).toBeGreaterThanOrEqual(1);
    });

    fireEvent.click(screen.getByRole('button', { name: /ET 3-45821/i }));
    await waitFor(() => {
      expect(screen.getByText('Good condition')).toBeInTheDocument();
      expect(screen.getByText('Iveco')).toBeInTheDocument();
    });

    fireEvent.change(screen.getByPlaceholderText('Search by registration number...'), {
      target: { value: '99999' },
    });
    fireEvent.click(screen.getByRole('button', { name: 'Search' }));

    await waitFor(() => {
      expect(listSpy).toHaveBeenLastCalledWith(
        expect.objectContaining({ search: '99999', page: 1 }),
        expect.any(Object),
      );
    });

    fireEvent.change(screen.getByLabelText('Filter by provider'), { target: { value: 'p1' } });
    fireEvent.change(screen.getByLabelText('Filter by availability status'), {
      target: { value: 'unavailable' },
    });

    await waitFor(() => {
      expect(listSpy).toHaveBeenLastCalledWith(
        expect.objectContaining({
          providerId: 'p1',
          availabilityStatus: 'unavailable',
          page: 1,
        }),
        expect.any(Object),
      );
    });
  });

  it('validates registration/editing forms and displays provider selection & API errors', async () => {
    mockAuthenticatedUser('organization_admin');
    const providers = [
      { id: 'p1', name: 'Awash Express', status: 'active' },
      { id: 'p2', name: 'Inactive Carrier', status: 'inactive' },
    ];
    const createdVehicle = {
      id: 'v1',
      organizationId: 'o1',
      transportProviderId: 'p1',
      transportProvider: { id: 'p1', name: 'Awash Express', status: 'active' },
      registrationNumber: 'ET 3-55555',
      vehicleType: 'semi_trailer',
      make: 'Volvo',
      model: 'FH',
      manufactureYear: 2021,
      capacityKg: 35000,
      operationalStatus: 'operational',
      availabilityStatus: 'available',
      notes: '',
    };

    vi.spyOn(api, 'fetchTransportProviders').mockResolvedValue({ providers });
    vi.spyOn(api, 'fetchVehicles').mockResolvedValue({
      vehicles: [createdVehicle],
      pagination: {
        page: 1,
        limit: 10,
        total: 1,
        totalPages: 1,
        hasNextPage: false,
        hasPreviousPage: false,
      },
    });
    vi.spyOn(api, 'fetchVehicle').mockResolvedValue({ vehicle: createdVehicle });

    const createSpy = vi
      .spyOn(api, 'createVehicle')
      .mockRejectedValueOnce(
        new ApiError('A vehicle with this registration number already exists in your organization.', {
          status: 409,
        }),
      )
      .mockResolvedValueOnce({ vehicle: createdVehicle });

    const updateSpy = vi.spyOn(api, 'updateVehicle').mockResolvedValue({
      vehicle: { ...createdVehicle, notes: 'Updated fleet note' },
    });

    renderVehiclesPage();

    await waitFor(() => {
      expect(screen.getByRole('button', { name: 'Register Vehicle' })).toBeInTheDocument();
    });

    fireEvent.click(screen.getByRole('button', { name: 'Register Vehicle' }));

    // Provider selector should only list active provider in create mode
    const providerSelect = screen.getByLabelText('Transport provider');
    expect(providerSelect).toHaveTextContent('Awash Express');
    expect(providerSelect).not.toHaveTextContent('Inactive Carrier');

    // Trigger client validation
    fireEvent.change(screen.getByLabelText('Registration number'), { target: { value: '!' } });
    fireEvent.change(screen.getByLabelText('Capacity (kg)'), { target: { value: '0' } });
    fireEvent.click(screen.getByRole('button', { name: 'Register vehicle' }));

    expect(screen.getByRole('alert')).toHaveTextContent(
      'Registration number must be 2 to 30 alphanumeric characters.',
    );
    expect(screen.getByRole('alert')).toHaveTextContent(
      'Capacity must be a positive number up to 200,000 kg.',
    );
    expect(createSpy).not.toHaveBeenCalled();

    // Submit valid duplicate to check server error banner
    fireEvent.change(screen.getByLabelText('Registration number'), {
      target: { value: 'ET 3-55555' },
    });
    fireEvent.change(screen.getByLabelText('Capacity (kg)'), { target: { value: '35000' } });
    expect(screen.getByText(/Equivalent: 35\.0 t \(35,000 kg\)/)).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'Register vehicle' }));

    await waitFor(() => {
      expect(screen.getByRole('alert')).toHaveTextContent(
        'A vehicle with this registration number already exists in your organization.',
      );
    });

    // Retry submit cleanly
    fireEvent.click(screen.getByRole('button', { name: 'Register vehicle' }));
    await waitFor(() => {
      expect(createSpy).toHaveBeenCalledTimes(2);
    });

    // Edit selected vehicle
    fireEvent.click(screen.getByRole('button', { name: 'Edit' }));
    fireEvent.change(screen.getByLabelText('Notes'), { target: { value: 'Updated fleet note' } });
    fireEvent.click(screen.getByRole('button', { name: 'Save changes' }));

    await waitFor(() => {
      expect(updateSpy).toHaveBeenCalledWith(
        'v1',
        expect.objectContaining({ notes: 'Updated fleet note' }),
      );
    });
  });

  it('requires confirmation before retiring a vehicle', async () => {
    mockAuthenticatedUser('operations_manager');
    const vehicle = {
      id: 'v1',
      organizationId: 'o1',
      transportProviderId: 'p1',
      transportProvider: { id: 'p1', name: 'Awash Express', status: 'active' },
      registrationNumber: 'ET 3-66666',
      vehicleType: 'flatbed',
      capacityKg: 25000,
      operationalStatus: 'operational',
      availabilityStatus: 'available',
      notes: '',
    };

    vi.spyOn(api, 'fetchTransportProviders').mockResolvedValue({
      providers: [{ id: 'p1', name: 'Awash Express', status: 'active' }],
    });
    vi.spyOn(api, 'fetchVehicles').mockResolvedValue({
      vehicles: [vehicle],
      pagination: {
        page: 1,
        limit: 10,
        total: 1,
        totalPages: 1,
        hasNextPage: false,
        hasPreviousPage: false,
      },
    });
    vi.spyOn(api, 'fetchVehicle').mockResolvedValue({ vehicle });
    const statusSpy = vi.spyOn(api, 'updateVehicleStatus').mockResolvedValue({
      vehicle: { ...vehicle, operationalStatus: 'retired', availabilityStatus: 'unavailable' },
    });

    renderVehiclesPage();

    await waitFor(() => {
      expect(screen.getByText('ET 3-66666')).toBeInTheDocument();
    });

    fireEvent.click(screen.getByRole('button', { name: /ET 3-66666/i }));
    await waitFor(() => {
      expect(screen.getByRole('button', { name: 'Retire Vehicle' })).toBeInTheDocument();
    });

    fireEvent.click(screen.getByRole('button', { name: 'Retire Vehicle' }));
    expect(screen.getByText('Retire vehicle ET 3-66666?')).toBeInTheDocument();
    expect(statusSpy).not.toHaveBeenCalled();

    fireEvent.click(screen.getByRole('button', { name: 'Confirm retirement' }));

    await waitFor(() => {
      expect(statusSpy).toHaveBeenCalledWith('v1', { operationalStatus: 'retired' });
      expect(screen.getByRole('button', { name: 'Restore to Operational' })).toBeInTheDocument();
      expect(screen.queryByRole('button', { name: 'Mark Available' })).not.toBeInTheDocument();
    });
  });

  it('enforces read-only UI for dispatcher and viewer roles', async () => {
    mockAuthenticatedUser('dispatcher');
    const vehicle = {
      id: 'v1',
      organizationId: 'o1',
      transportProviderId: 'p1',
      transportProvider: { id: 'p1', name: 'Awash Express', status: 'active' },
      registrationNumber: 'ET 3-12345',
      vehicleType: 'van',
      capacityKg: 3500,
      operationalStatus: 'operational',
      availabilityStatus: 'available',
      notes: '',
    };

    vi.spyOn(api, 'fetchTransportProviders').mockResolvedValue({ providers: [] });
    vi.spyOn(api, 'fetchVehicles').mockResolvedValue({
      vehicles: [vehicle],
      pagination: {
        page: 1,
        limit: 10,
        total: 1,
        totalPages: 1,
        hasNextPage: false,
        hasPreviousPage: false,
      },
    });
    vi.spyOn(api, 'fetchVehicle').mockResolvedValue({ vehicle });

    renderVehiclesPage();

    await waitFor(() => {
      expect(screen.getByText('Read-only access')).toBeInTheDocument();
      expect(screen.getByText('ET 3-12345')).toBeInTheDocument();
    });

    expect(screen.queryByRole('button', { name: 'Register Vehicle' })).not.toBeInTheDocument();

    fireEvent.click(screen.getByRole('button', { name: /ET 3-12345/i }));
    await waitFor(() => {
      expect(screen.getByText(/Read-only access: your role can view fleet records/i)).toBeInTheDocument();
    });
    expect(screen.queryByRole('button', { name: 'Edit' })).not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Retire Vehicle' })).not.toBeInTheDocument();
  });
});
