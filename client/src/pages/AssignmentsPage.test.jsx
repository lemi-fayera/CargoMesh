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

function renderAssignmentsPage() {
  return render(
    <MemoryRouter initialEntries={['/assignments']}>
      <App />
    </MemoryRouter>,
  );
}

describe('AssignmentsPage', () => {
  afterEach(() => {
    vi.restoreAllMocks();
  });

  it('renders loading, empty, and API error states', async () => {
    mockAuthenticatedUser('dispatcher');
    vi.spyOn(api, 'fetchShipments').mockResolvedValue({ shipments: [] });
    vi.spyOn(api, 'fetchTransportProviders').mockResolvedValue({ providers: [] });
    vi.spyOn(api, 'fetchVehicles').mockResolvedValue({ vehicles: [] });
    vi.spyOn(api, 'fetchDrivers').mockResolvedValue({ drivers: [] });

    const listSpy = vi
      .spyOn(api, 'fetchAssignments')
      .mockResolvedValueOnce({ assignments: [] }) // referenceData activeAssignments
      .mockResolvedValueOnce({
        assignments: [],
        pagination: {
          page: 1,
          limit: 10,
          total: 0,
          totalPages: 1,
          hasNextPage: false,
          hasPreviousPage: false,
        },
      })
      .mockRejectedValueOnce(
        new ApiError('Unable to load assignments from server.', { status: 500 }),
      );

    renderAssignmentsPage();

    await waitFor(() => {
      expect(
        screen.getByText(
          'Create a transport assignment to match a pending shipment with a vehicle and driver.',
        ),
      ).toBeInTheDocument();
    });

    fireEvent.change(screen.getByLabelText('Filter by status'), {
      target: { value: 'cancelled' },
    });

    await waitFor(() => {
      expect(listSpy).toHaveBeenCalledTimes(3);
      expect(screen.getByRole('alert')).toHaveTextContent(
        'Unable to load assignments from server.',
      );
    });
  });

  it('filters vehicles and drivers by selected provider, excludes ineligible assets, resets on provider change, creates and cancels assignments', async () => {
    mockAuthenticatedUser('dispatcher');

    const shipments = [
      {
        id: 's-pending',
        shipmentNumber: 'SHP-2026-00010',
        description: 'Coffee Export Containers',
        weightKg: 15000,
        origin: { city: 'Addis Ababa' },
        destination: { city: 'Djibouti City' },
        pickupDate: '2026-12-10',
        status: 'pending',
      },
      {
        id: 's-draft',
        shipmentNumber: 'SHP-2026-00011',
        description: 'Draft Hidden Shipment',
        weightKg: 5000,
        origin: { city: 'Adama' },
        destination: { city: 'Modjo' },
        pickupDate: '2026-12-11',
        status: 'draft',
      },
    ];
    const providers = [
      { id: 'p1', name: 'Awash Express', status: 'active' },
      { id: 'p2', name: 'Nile Logistics', status: 'active' },
      { id: 'p3', name: 'Inactive Carrier', status: 'inactive' },
    ];
    const vehicles = [
      {
        id: 'v1',
        transportProviderId: 'p1',
        registrationNumber: 'ET-3-10001',
        vehicleType: 'heavy_truck',
        capacityKg: 20000,
        operationalStatus: 'operational',
        availabilityStatus: 'available',
      },
      {
        id: 'v1-maint',
        transportProviderId: 'p1',
        registrationNumber: 'ET-3-MAINT',
        vehicleType: 'heavy_truck',
        capacityKg: 20000,
        operationalStatus: 'maintenance',
        availabilityStatus: 'unavailable',
      },
      {
        id: 'v2',
        transportProviderId: 'p2',
        registrationNumber: 'ET-3-20002',
        vehicleType: 'semi_trailer',
        capacityKg: 30000,
        operationalStatus: 'operational',
        availabilityStatus: 'available',
      },
    ];
    const drivers = [
      {
        id: 'd1',
        transportProviderId: 'p1',
        fullName: 'Abebe Bikila',
        phone: '+251911000001',
        licenseNumber: 'LIC-01',
        licenseClass: 'CE',
        licenseExpiryDate: '2030-01-01',
        isLicenseExpired: false,
        status: 'active',
      },
      {
        id: 'd1-expired',
        transportProviderId: 'p1',
        fullName: 'Expired Licence Driver',
        phone: '+251911000002',
        licenseNumber: 'LIC-EXP',
        licenseClass: 'CE',
        licenseExpiryDate: '2020-01-01',
        isLicenseExpired: true,
        status: 'active',
      },
      {
        id: 'd2',
        transportProviderId: 'p2',
        fullName: 'Kebede Alemu',
        phone: '+251911000003',
        licenseNumber: 'LIC-02',
        licenseClass: 'CE',
        licenseExpiryDate: '2030-05-01',
        isLicenseExpired: false,
        status: 'active',
      },
    ];

    const createdAssignment = {
      id: 'a1',
      organizationId: 'o1',
      shipmentId: 's-pending',
      transportProviderId: 'p1',
      vehicleId: 'v1',
      driverId: 'd1',
      status: 'active',
      assignedAt: '2026-12-05T12:00:00.000Z',
      cancelledAt: null,
      cancellationReason: '',
      shipment: {
        id: 's-pending',
        shipmentNumber: 'SHP-2026-00010',
        description: 'Coffee Export Containers',
        weightKg: 15000,
        origin: { city: 'Addis Ababa' },
        destination: { city: 'Djibouti City' },
        pickupDate: '2026-12-10',
        status: 'pending',
      },
      transportProvider: { id: 'p1', name: 'Awash Express', status: 'active' },
      vehicle: {
        id: 'v1',
        registrationNumber: 'ET-3-10001',
        vehicleType: 'heavy_truck',
        capacityKg: 20000,
        operationalStatus: 'operational',
        availabilityStatus: 'unavailable',
      },
      driver: {
        id: 'd1',
        fullName: 'Abebe Bikila',
        phone: '+251911000001',
        licenseNumber: 'LIC-01',
        licenseClass: 'CE',
      },
    };
    const cancelledAssignment = {
      ...createdAssignment,
      status: 'cancelled',
      cancelledAt: '2026-12-05T13:00:00.000Z',
      cancellationReason: 'Replaced by another truck',
    };

    vi.spyOn(api, 'fetchShipments').mockResolvedValue({ shipments });
    vi.spyOn(api, 'fetchTransportProviders').mockResolvedValue({ providers });
    vi.spyOn(api, 'fetchVehicles').mockResolvedValue({ vehicles });
    vi.spyOn(api, 'fetchDrivers').mockResolvedValue({ drivers });
    vi.spyOn(api, 'fetchAssignments')
      .mockResolvedValueOnce({ assignments: [] }) // activeAssignments initial
      .mockResolvedValueOnce({
        assignments: [],
        pagination: {
          page: 1,
          limit: 10,
          total: 0,
          totalPages: 1,
          hasNextPage: false,
          hasPreviousPage: false,
        },
      })
      .mockResolvedValueOnce({
        assignments: [createdAssignment],
        pagination: {
          page: 1,
          limit: 10,
          total: 1,
          totalPages: 1,
          hasNextPage: false,
          hasPreviousPage: false,
        },
      })
      .mockResolvedValueOnce({ assignments: [createdAssignment] })
      .mockResolvedValue({
        assignments: [cancelledAssignment],
        pagination: {
          page: 1,
          limit: 10,
          total: 1,
          totalPages: 1,
          hasNextPage: false,
          hasPreviousPage: false,
        },
      });

    const createSpy = vi
      .spyOn(api, 'createAssignment')
      .mockResolvedValueOnce({ assignment: createdAssignment });
    const cancelSpy = vi
      .spyOn(api, 'cancelAssignment')
      .mockResolvedValueOnce({ assignment: cancelledAssignment });

    renderAssignmentsPage();

    await waitFor(() => {
      expect(screen.getByRole('button', { name: 'New Assignment' })).toBeInTheDocument();
    });

    fireEvent.click(screen.getByRole('button', { name: 'New Assignment' }));

    // Client-side validation catches empty form submission
    fireEvent.submit(screen.getByLabelText('Pending Shipment *').closest('form'));
    await waitFor(() => {
      expect(screen.getByRole('alert')).toHaveTextContent('Please fix the following fields:');
    });
    expect(createSpy).not.toHaveBeenCalled();

    // Verify draft shipment and inactive provider are excluded from assignment dropdowns
    const shipmentSelect = screen.getByLabelText('Pending Shipment *');
    expect(shipmentSelect.textContent).toContain('SHP-2026-00010');
    expect(shipmentSelect.textContent).not.toContain('SHP-2026-00011');

    const providerSelect = screen.getByLabelText('Transport Provider *');
    expect(providerSelect.textContent).not.toContain('Inactive Carrier');

    // Select p2 first and select v2 & d2, then switch to p1 and confirm vehicle & driver reset!
    fireEvent.change(shipmentSelect, { target: { value: 's-pending' } });
    fireEvent.change(providerSelect, { target: { value: 'p2' } });
    fireEvent.change(screen.getByLabelText('Vehicle *'), { target: { value: 'v2' } });
    fireEvent.change(screen.getByLabelText('Driver *'), { target: { value: 'd2' } });
    expect(screen.getByLabelText('Vehicle *').value).toBe('v2');
    expect(screen.getByLabelText('Driver *').value).toBe('d2');

    // Switch provider to p1 -> vehicle & driver must reset cleanly, and ineligible assets excluded
    fireEvent.change(providerSelect, { target: { value: 'p1' } });
    expect(screen.getByLabelText('Vehicle *').value).toBe('');
    expect(screen.getByLabelText('Driver *').value).toBe('');
    expect(screen.getByLabelText('Vehicle *').textContent).toContain('ET-3-10001');
    expect(screen.getByLabelText('Vehicle *').textContent).not.toContain('ET-3-MAINT');
    expect(screen.getByLabelText('Driver *').textContent).toContain('Abebe Bikila');
    expect(screen.getByLabelText('Driver *').textContent).not.toContain('Expired Licence Driver');

    fireEvent.change(screen.getByLabelText('Vehicle *'), { target: { value: 'v1' } });
    fireEvent.change(screen.getByLabelText('Driver *'), { target: { value: 'd1' } });
    fireEvent.click(screen.getByRole('button', { name: 'Assign Transport' }));

    await waitFor(() => {
      expect(createSpy).toHaveBeenCalledWith({
        shipment: 's-pending',
        transportProvider: 'p1',
        vehicle: 'v1',
        driver: 'd1',
      });
      expect(screen.getByText('Transport assignment created.')).toBeInTheDocument();
    });

    // Cancel assignment with confirmation & reason
    fireEvent.click(screen.getByRole('button', { name: 'Cancel Assignment' }));
    expect(screen.getByText('Cancel assignment for SHP-2026-00010?')).toBeInTheDocument();
    fireEvent.change(screen.getByLabelText('Cancellation Reason (Optional)'), {
      target: { value: 'Replaced by another truck' },
    });
    fireEvent.click(screen.getByRole('button', { name: 'Confirm cancellation' }));

    await waitFor(() => {
      expect(cancelSpy).toHaveBeenCalledWith('a1', {
        cancellationReason: 'Replaced by another truck',
      });
      expect(screen.getByText('Assignment cancelled.')).toBeInTheDocument();
      expect(screen.getByText('Reason: Replaced by another truck')).toBeInTheDocument();
    });
  });

  it('enforces read-only mode for viewer role', async () => {
    mockAuthenticatedUser('viewer');
    const assignment = {
      id: 'a-ro',
      status: 'active',
      assignedAt: '2026-12-05T12:00:00.000Z',
      shipment: {
        id: 's1',
        shipmentNumber: 'SHP-2026-00001',
        description: 'View Only Cargo',
        weightKg: 10000,
        origin: { city: 'Addis Ababa' },
        destination: { city: 'Adama' },
        pickupDate: '2026-12-10',
      },
      transportProvider: { id: 'p1', name: 'Awash Express', status: 'active' },
      vehicle: {
        id: 'v1',
        registrationNumber: 'ET-3-10001',
        vehicleType: 'heavy_truck',
        capacityKg: 20000,
        operationalStatus: 'operational',
        availabilityStatus: 'unavailable',
      },
      driver: {
        id: 'd1',
        fullName: 'Abebe Bikila',
        phone: '+251911000001',
        licenseNumber: 'LIC-01',
        licenseClass: 'CE',
      },
    };

    vi.spyOn(api, 'fetchShipments').mockResolvedValue({ shipments: [] });
    vi.spyOn(api, 'fetchTransportProviders').mockResolvedValue({ providers: [] });
    vi.spyOn(api, 'fetchVehicles').mockResolvedValue({ vehicles: [] });
    vi.spyOn(api, 'fetchDrivers').mockResolvedValue({ drivers: [] });
    vi.spyOn(api, 'fetchAssignments')
      .mockResolvedValueOnce({ assignments: [assignment] })
      .mockResolvedValue({
        assignments: [assignment],
        pagination: {
          page: 1,
          limit: 10,
          total: 1,
          totalPages: 1,
          hasNextPage: false,
          hasPreviousPage: false,
        },
      });
    vi.spyOn(api, 'fetchAssignment').mockResolvedValue({ assignment });

    renderAssignmentsPage();

    await waitFor(() => {
      expect(screen.getByText('SHP-2026-00001')).toBeInTheDocument();
    });

    expect(screen.queryByRole('button', { name: 'New Assignment' })).not.toBeInTheDocument();
    expect(screen.getByText('Read-only access')).toBeInTheDocument();

    fireEvent.click(screen.getByText('View Only Cargo'));
    await waitFor(() => {
      expect(
        screen.getByText(/Read-only access: viewers can inspect assignments/i),
      ).toBeInTheDocument();
    });
    expect(screen.queryByRole('button', { name: 'Cancel Assignment' })).not.toBeInTheDocument();
  });

  it('locks provider to selected quotation on assignment form and displays quotation details', async () => {
    mockAuthenticatedUser('dispatcher');
    const pendingShipment = {
      id: 's-quoted',
      shipmentNumber: 'SHP-2026-00401',
      description: 'Quoted Medical Cargo',
      weightKg: 4500,
      status: 'pending',
      origin: { city: 'Addis Ababa' },
      destination: { city: 'Bahir Dar' },
      pickupDate: '2026-12-10',
    };
    const selectedQuote = {
      id: 'q-sel-1',
      shipmentId: 's-quoted',
      transportProviderId: 'p1',
      transportProvider: { id: 'p1', name: 'Awash Express', status: 'active' },
      quotedAmount: 145050,
      currency: 'ETB',
      estimatedTransitDays: 4,
      validUntil: '2099-01-15',
      status: 'selected',
    };
    const existingAssignment = {
      id: 'a-quoted',
      status: 'active',
      assignedAt: '2026-12-05T12:00:00.000Z',
      shipment: {
        id: 's-hist',
        shipmentNumber: 'SHP-2026-00400',
        description: 'Assigned With Quotation',
        weightKg: 5000,
        origin: { city: 'Addis Ababa' },
        destination: { city: 'Hawassa' },
        pickupDate: '2026-12-09',
      },
      transportProvider: { id: 'p1', name: 'Awash Express', status: 'active' },
      vehicle: {
        id: 'v1',
        registrationNumber: 'ET-3-20001',
        vehicleType: 'heavy_truck',
        capacityKg: 20000,
        operationalStatus: 'operational',
        availabilityStatus: 'unavailable',
      },
      driver: {
        id: 'd1',
        fullName: 'Abebe Bikila',
        phone: '+251911000001',
        licenseNumber: 'LIC-01',
        licenseClass: 'CE',
      },
      selectedQuotation: selectedQuote,
    };

    vi.spyOn(api, 'fetchShipments').mockResolvedValue({ shipments: [pendingShipment] });
    vi.spyOn(api, 'fetchShipmentQuotations').mockResolvedValue({ quotations: [selectedQuote] });
    vi.spyOn(api, 'fetchTransportProviders').mockResolvedValue({
      providers: [
        { id: 'p1', name: 'Awash Express', status: 'active' },
        { id: 'p2', name: 'Abay Logistics', status: 'active' },
      ],
    });
    vi.spyOn(api, 'fetchVehicles').mockResolvedValue({
      vehicles: [
        {
          id: 'v2',
          transportProviderId: 'p1',
          registrationNumber: 'ET-3-20002',
          vehicleType: 'heavy_truck',
          capacityKg: 18000,
          operationalStatus: 'operational',
          availabilityStatus: 'available',
        },
      ],
    });
    vi.spyOn(api, 'fetchDrivers').mockResolvedValue({
      drivers: [
        {
          id: 'd2',
          transportProviderId: 'p1',
          fullName: 'Kenenisa Bekele',
          licenseNumber: 'LIC-99',
          licenseClass: 'CE',
          licenseExpiryDate: '2099-01-01',
          status: 'active',
          isLicenseExpired: false,
        },
      ],
    });
    vi.spyOn(api, 'fetchAssignments')
      .mockResolvedValueOnce({ assignments: [] })
      .mockResolvedValue({
        assignments: [existingAssignment],
        pagination: {
          page: 1,
          limit: 10,
          total: 1,
          totalPages: 1,
          hasNextPage: false,
          hasPreviousPage: false,
        },
      });
    vi.spyOn(api, 'fetchAssignment').mockResolvedValue({ assignment: existingAssignment });

    renderAssignmentsPage();

    await waitFor(() => {
      expect(screen.getByText('Assigned With Quotation')).toBeInTheDocument();
    });

    fireEvent.click(screen.getByRole('button', { name: 'New Assignment' }));
    await waitFor(() => {
      expect(screen.getByLabelText('Pending Shipment *').textContent).toContain('SHP-2026-00401');
    });
    fireEvent.change(screen.getByLabelText('Pending Shipment *'), {
      target: { value: 's-quoted' },
    });

    await waitFor(() => {
      expect(
        screen.getByText(
          /Selected Quotation: Awash Express — 1,450\.50 ETB, 4 day\(s\)\. Provider is locked to this quotation\./,
        ),
      ).toBeInTheDocument();
      const providerSelect = screen.getByLabelText('Transport Provider *');
      expect(providerSelect).toHaveValue('p1');
      expect(providerSelect).toBeDisabled();
    });

    fireEvent.click(screen.getByText('Assigned With Quotation'));

    await waitFor(() => {
      expect(screen.getByText('Selected Quotation')).toBeInTheDocument();
      expect(screen.getByText('1,450.50 ETB')).toBeInTheDocument();
      expect(screen.getByText(/Transit: 4 day\(s\)/)).toBeInTheDocument();
    });
  });
});
