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

function renderShipmentsPage() {
  return render(
    <MemoryRouter initialEntries={['/shipments']}>
      <App />
    </MemoryRouter>,
  );
}

describe('ShipmentsPage', () => {
  afterEach(() => {
    vi.restoreAllMocks();
  });

  it('renders loading, empty, and API error states', async () => {
    mockAuthenticatedUser('organization_owner');
    const listSpy = vi
      .spyOn(api, 'fetchShipments')
      .mockResolvedValueOnce({
        shipments: [],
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
        new ApiError('Unable to load shipments from server.', { status: 500 }),
      );

    renderShipmentsPage();

    await waitFor(() => {
      expect(
        screen.getByText('Create your first shipment to coordinate freight movement.'),
      ).toBeInTheDocument();
    });

    fireEvent.change(screen.getByLabelText('Filter by status'), {
      target: { value: 'pending' },
    });

    await waitFor(() => {
      expect(listSpy).toHaveBeenCalledTimes(2);
      expect(screen.getByRole('alert')).toHaveTextContent('Unable to load shipments from server.');
    });
  });

  it('renders directory with kg/tonnes display, search, route/status/cargo filters, and pagination', async () => {
    mockAuthenticatedUser('dispatcher');
    const shipmentOne = {
      id: 's1',
      organizationId: 'o1',
      shipmentNumber: 'SHP-2026-00001',
      description: 'Export Coffee Containers',
      cargoType: 'palletized',
      weightKg: 12500,
      origin: { address: 'Bole Cargo 4', city: 'Addis Ababa', region: 'Addis Ababa' },
      destination: { address: 'Port Gate 7', city: 'Djibouti City', region: '' },
      pickupDate: '2026-12-10',
      expectedDeliveryDate: '2026-12-14',
      status: 'draft',
      notes: 'Moisture protected',
    };
    const shipmentPageTwo = {
      ...shipmentOne,
      id: 's2',
      shipmentNumber: 'SHP-2026-00002',
      description: 'Medical Cold Storage Lot',
      cargoType: 'cold_chain',
      weightKg: 4200,
    };

    const listSpy = vi
      .spyOn(api, 'fetchShipments')
      .mockResolvedValueOnce({
        shipments: [shipmentOne],
        pagination: {
          page: 1,
          limit: 10,
          total: 12,
          totalPages: 2,
          hasNextPage: true,
          hasPreviousPage: false,
        },
      })
      .mockResolvedValueOnce({
        shipments: [shipmentPageTwo],
        pagination: {
          page: 2,
          limit: 10,
          total: 12,
          totalPages: 2,
          hasNextPage: false,
          hasPreviousPage: true,
        },
      })
      .mockResolvedValueOnce({
        shipments: [shipmentOne],
        pagination: {
          page: 1,
          limit: 10,
          total: 1,
          totalPages: 1,
          hasNextPage: false,
          hasPreviousPage: false,
        },
      });

    renderShipmentsPage();

    await waitFor(() => {
      expect(screen.getByText('SHP-2026-00001')).toBeInTheDocument();
      expect(screen.getByText('Export Coffee Containers')).toBeInTheDocument();
      expect(screen.getByText(/12\.5 t \(12,500 kg\)/)).toBeInTheDocument();
    });

    // Pagination Next -> page 2
    fireEvent.click(screen.getByRole('button', { name: 'Next' }));
    await waitFor(() => {
      expect(listSpy).toHaveBeenLastCalledWith(
        expect.objectContaining({ page: 2 }),
        expect.any(Object),
      );
      expect(screen.getByText('SHP-2026-00002')).toBeInTheDocument();
    });

    // Apply search + origin/destination city filters
    fireEvent.change(
      screen.getByLabelText('Search shipments by number or cargo description'),
      { target: { value: 'Coffee' } },
    );
    fireEvent.change(screen.getByLabelText('Filter by origin city'), {
      target: { value: 'Addis Ababa' },
    });
    fireEvent.change(screen.getByLabelText('Filter by destination city'), {
      target: { value: 'Djibouti City' },
    });
    fireEvent.submit(
      screen.getByLabelText('Search shipments by number or cargo description').closest('form'),
    );

    await waitFor(() => {
      expect(listSpy).toHaveBeenLastCalledWith(
        expect.objectContaining({
          search: 'Coffee',
          originCity: 'Addis Ababa',
          destinationCity: 'Djibouti City',
          page: 1,
        }),
        expect.any(Object),
      );
    });
  });

  it('allows dispatcher to create, edit, submit to pending, and cancel a shipment while locking cancelled shipments', async () => {
    mockAuthenticatedUser('dispatcher');
    const createdShipment = {
      id: 's10',
      organizationId: 'o1',
      shipmentNumber: 'SHP-2026-00010',
      description: 'Industrial Grain Bags',
      cargoType: 'bulk_dry',
      weightKg: 25000,
      origin: { address: 'Silo Terminal 1', city: 'Adama', region: 'Oromia' },
      destination: { address: 'Dry Port Yard', city: 'Modjo', region: 'Oromia' },
      pickupDate: '2026-12-10',
      expectedDeliveryDate: '2026-12-12',
      status: 'draft',
      notes: '',
    };
    const updatedShipment = { ...createdShipment, notes: 'Priority dock access' };
    const pendingShipment = { ...updatedShipment, status: 'pending' };
    const cancelledShipment = { ...pendingShipment, status: 'cancelled' };

    vi.spyOn(api, 'fetchShipments')
      .mockResolvedValueOnce({
        shipments: [],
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
        shipments: [createdShipment],
        pagination: {
          page: 1,
          limit: 10,
          total: 1,
          totalPages: 1,
          hasNextPage: false,
          hasPreviousPage: false,
        },
      })
      .mockResolvedValueOnce({
        shipments: [updatedShipment],
        pagination: {
          page: 1,
          limit: 10,
          total: 1,
          totalPages: 1,
          hasNextPage: false,
          hasPreviousPage: false,
        },
      })
      .mockResolvedValueOnce({
        shipments: [pendingShipment],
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
        shipments: [cancelledShipment],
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
      .spyOn(api, 'createShipment')
      .mockResolvedValueOnce({ shipment: createdShipment });
    const updateSpy = vi
      .spyOn(api, 'updateShipment')
      .mockResolvedValueOnce({ shipment: updatedShipment });
    const statusSpy = vi
      .spyOn(api, 'updateShipmentStatus')
      .mockResolvedValueOnce({ shipment: pendingShipment })
      .mockResolvedValueOnce({ shipment: cancelledShipment });

    renderShipmentsPage();

    await waitFor(() => {
      expect(screen.getByRole('button', { name: 'Create Shipment' })).toBeInTheDocument();
    });

    fireEvent.click(screen.getByRole('button', { name: 'Create Shipment' }));

    // Client-side validation catches empty form and bad date ordering
    fireEvent.submit(screen.getByLabelText('Cargo Description *').closest('form'));
    await waitFor(() => {
      expect(screen.getByRole('alert')).toHaveTextContent('Please fix the following fields:');
    });
    expect(createSpy).not.toHaveBeenCalled();

    // Fill valid shipment data and verify tonnes conversion preview
    fireEvent.change(screen.getByLabelText('Cargo Description *'), {
      target: { value: 'Industrial Grain Bags' },
    });
    fireEvent.change(screen.getByLabelText('Cargo Type *'), {
      target: { value: 'bulk_dry' },
    });
    fireEvent.change(screen.getByLabelText('Cargo Weight (kg) *'), {
      target: { value: '25000' },
    });
    expect(
      screen.getByText('Converted display: 25.0 t (25,000 kg)'),
    ).toBeInTheDocument();

    fireEvent.change(screen.getByLabelText('Street / Facility Address *'), {
      target: { value: 'Silo Terminal 1' },
    });
    fireEvent.change(screen.getByLabelText('Origin City *'), {
      target: { value: 'Adama' },
    });
    fireEvent.change(screen.getByLabelText('Origin Region / State (Optional)'), {
      target: { value: 'Oromia' },
    });
    fireEvent.change(screen.getByLabelText('Destination Address *'), {
      target: { value: 'Dry Port Yard' },
    });
    fireEvent.change(screen.getByLabelText('Destination City *'), {
      target: { value: 'Modjo' },
    });
    fireEvent.change(screen.getByLabelText('Destination Region / State (Optional)'), {
      target: { value: 'Oromia' },
    });
    fireEvent.change(screen.getByLabelText('Pickup Date *'), {
      target: { value: '2026-12-10' },
    });
    fireEvent.change(screen.getByLabelText('Expected Delivery Date *'), {
      target: { value: '2026-12-12' },
    });

    fireEvent.click(screen.getByRole('button', { name: 'Save as Draft' }));

    await waitFor(() => {
      expect(createSpy).toHaveBeenCalledWith(
        expect.objectContaining({
          description: 'Industrial Grain Bags',
          cargoType: 'bulk_dry',
          weightKg: 25000,
          pickupDate: '2026-12-10',
          expectedDeliveryDate: '2026-12-12',
        }),
      );
      expect(
        screen.getByText('Shipment SHP-2026-00010 created as draft.'),
      ).toBeInTheDocument();
    });

    // Edit draft shipment
    fireEvent.click(screen.getByRole('button', { name: 'Edit' }));
    fireEvent.change(screen.getByLabelText('Handling Notes'), {
      target: { value: 'Priority dock access' },
    });
    fireEvent.click(screen.getByRole('button', { name: 'Save Changes' }));

    await waitFor(() => {
      expect(updateSpy).toHaveBeenCalledWith(
        's10',
        expect.objectContaining({ notes: 'Priority dock access' }),
      );
      expect(screen.getByText('Shipment updated successfully.')).toBeInTheDocument();
    });

    // Submit draft -> pending
    fireEvent.click(screen.getByRole('button', { name: 'Submit to Pending' }));
    await waitFor(() => {
      expect(statusSpy).toHaveBeenCalledWith('s10', { status: 'pending' });
      expect(screen.getByText('Shipment submitted to pending.')).toBeInTheDocument();
      expect(screen.getByRole('button', { name: 'Cancel Shipment' })).toBeEnabled();
    });

    // Cancel pending shipment with confirmation
    fireEvent.click(screen.getByRole('button', { name: 'Cancel Shipment' }));
    expect(screen.getByText('Cancel shipment SHP-2026-00010?')).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'Confirm cancellation' }));

    await waitFor(() => {
      expect(statusSpy).toHaveBeenCalledWith('s10', { status: 'cancelled' });
      expect(
        screen.getByText(/Cancelled shipments are permanently closed and cannot be edited or transitioned\./),
      ).toBeInTheDocument();
    });
    expect(screen.queryByRole('button', { name: 'Edit' })).not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Submit to Pending' })).not.toBeInTheDocument();
  });

  it('enforces read-only mode exclusively for viewer role', async () => {
    mockAuthenticatedUser('viewer');
    const shipment = {
      id: 's-ro',
      organizationId: 'o1',
      shipmentNumber: 'SHP-2026-00077',
      description: 'Read Only Freight Lot',
      cargoType: 'general_freight',
      weightKg: 3500,
      origin: { address: 'Warehouse A', city: 'Addis Ababa', region: '' },
      destination: { address: 'Warehouse B', city: 'Hawassa', region: '' },
      pickupDate: '2026-12-10',
      expectedDeliveryDate: '2026-12-13',
      status: 'draft',
      notes: '',
    };

    vi.spyOn(api, 'fetchShipments').mockResolvedValue({
      shipments: [shipment],
      pagination: {
        page: 1,
        limit: 10,
        total: 1,
        totalPages: 1,
        hasNextPage: false,
        hasPreviousPage: false,
      },
    });
    vi.spyOn(api, 'fetchShipment').mockResolvedValue({ shipment });

    renderShipmentsPage();

    await waitFor(() => {
      expect(screen.getByText('SHP-2026-00077')).toBeInTheDocument();
    });

    expect(screen.queryByRole('button', { name: 'Create Shipment' })).not.toBeInTheDocument();
    expect(screen.getByText('Read-only access')).toBeInTheDocument();

    fireEvent.click(screen.getByText('Read Only Freight Lot'));
    await waitFor(() => {
      expect(
        screen.getByText(/Read-only access: viewers can inspect shipments/i),
      ).toBeInTheDocument();
    });
    expect(screen.queryByRole('button', { name: 'Edit' })).not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Submit to Pending' })).not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Cancel Shipment' })).not.toBeInTheDocument();
  });

  it('displays assignment history inside the shipment details panel', async () => {
    mockAuthenticatedUser('dispatcher');
    const shipment = {
      id: 's-hist',
      organizationId: 'o1',
      shipmentNumber: 'SHP-2026-00088',
      description: 'Assigned Freight Lot',
      cargoType: 'palletized',
      weightKg: 15000,
      origin: { address: 'Hub 1', city: 'Addis Ababa', region: '' },
      destination: { address: 'Port Gate 2', city: 'Djibouti City', region: '' },
      pickupDate: '2026-12-10',
      expectedDeliveryDate: '2026-12-14',
      status: 'pending',
      notes: '',
    };

    vi.spyOn(api, 'fetchShipments').mockResolvedValue({
      shipments: [shipment],
      pagination: {
        page: 1,
        limit: 10,
        total: 1,
        totalPages: 1,
        hasNextPage: false,
        hasPreviousPage: false,
      },
    });
    vi.spyOn(api, 'fetchShipment').mockResolvedValue({ shipment });
    vi.spyOn(api, 'fetchShipmentAssignments').mockResolvedValue({
      shipment,
      assignments: [
        {
          id: 'a-hist-1',
          status: 'cancelled',
          transportProvider: { id: 'p1', name: 'Awash Express', status: 'active' },
          vehicle: { id: 'v1', registrationNumber: 'ET-3-10001' },
          driver: { id: 'd1', fullName: 'Kebede Alemu' },
          cancellationReason: 'Switched carrier',
        },
      ],
    });

    renderShipmentsPage();

    await waitFor(() => {
      expect(screen.getByText('Assigned Freight Lot')).toBeInTheDocument();
    });

    fireEvent.click(screen.getByText('Assigned Freight Lot'));

    await waitFor(() => {
      expect(screen.getByText('Assignment History (1)')).toBeInTheDocument();
      expect(screen.getByText('Awash Express')).toBeInTheDocument();
      expect(screen.getByText(/ET-3-10001/)).toBeInTheDocument();
      expect(screen.getByText(/Kebede Alemu/)).toBeInTheDocument();
      expect(screen.getByText('Reason: Switched carrier')).toBeInTheDocument();
    });
  });

  it('supports execution timeline, pickup, in-transit, delivery confirmation with validation, and event history', async () => {
    mockAuthenticatedUser('dispatcher');
    const baseShipment = {
      id: 's-exec',
      organizationId: 'o1',
      shipmentNumber: 'SHP-2026-00099',
      description: 'Operational Execution Lot',
      cargoType: 'palletized',
      weightKg: 14000,
      origin: { address: 'Bole Hub', city: 'Addis Ababa', region: '' },
      destination: { address: 'Port Gate', city: 'Djibouti City', region: '' },
      pickupDate: '2026-12-10',
      expectedDeliveryDate: '2026-12-14',
      status: 'assigned',
      notes: '',
    };
    const pickedUpShipment = {
      ...baseShipment,
      status: 'picked_up',
      pickupConfirmedAt: '2026-12-10T08:00:00.000Z',
    };
    const inTransitShipment = {
      ...pickedUpShipment,
      status: 'in_transit',
      inTransitAt: '2026-12-10T09:00:00.000Z',
    };
    const deliveredShipment = {
      ...inTransitShipment,
      status: 'delivered',
      deliveredAt: '2026-12-14T15:00:00.000Z',
      receiverName: 'Solomon Desta',
      deliveryNotes: 'Received intact',
    };

    const activeAssignment = {
      id: 'a-exec',
      status: 'active',
      transportProvider: { id: 'p1', name: 'Awash Express', status: 'active' },
      vehicle: { id: 'v1', registrationNumber: 'ET-3-90001' },
      driver: { id: 'd1', fullName: 'Dawit Mekonnen', phone: '+251911888888' },
    };

    const eventCreated = {
      id: 'e1',
      eventType: 'assignment_created',
      newStatus: 'assigned',
      description: 'Shipment SHP-2026-00099 assigned to Awash Express.',
      occurredAt: '2026-12-09T10:00:00.000Z',
      recordedBy: { id: 'u1', fullName: 'Ops Manager' },
      metadata: {},
    };
    const eventDelivered = {
      id: 'e2',
      eventType: 'delivery_confirmed',
      newStatus: 'delivered',
      description: 'Delivery confirmed for SHP-2026-00099 to receiver Solomon Desta.',
      occurredAt: '2026-12-14T15:00:00.000Z',
      recordedBy: { id: 'u1', fullName: 'Abebe Bikila' },
      metadata: { receiverName: 'Solomon Desta', deliveryNotes: 'Received intact' },
    };

    vi.spyOn(api, 'fetchShipments')
      .mockResolvedValueOnce({
        shipments: [baseShipment],
        pagination: { page: 1, limit: 10, total: 1, totalPages: 1, hasNextPage: false, hasPreviousPage: false },
      })
      .mockResolvedValueOnce({
        shipments: [pickedUpShipment],
        pagination: { page: 1, limit: 10, total: 1, totalPages: 1, hasNextPage: false, hasPreviousPage: false },
      })
      .mockResolvedValueOnce({
        shipments: [inTransitShipment],
        pagination: { page: 1, limit: 10, total: 1, totalPages: 1, hasNextPage: false, hasPreviousPage: false },
      })
      .mockResolvedValue({
        shipments: [deliveredShipment],
        pagination: { page: 1, limit: 10, total: 1, totalPages: 1, hasNextPage: false, hasPreviousPage: false },
      });

    vi.spyOn(api, 'fetchShipment')
      .mockResolvedValueOnce({ shipment: baseShipment })
      .mockResolvedValueOnce({ shipment: pickedUpShipment })
      .mockResolvedValueOnce({ shipment: inTransitShipment })
      .mockResolvedValue({ shipment: deliveredShipment });

    vi.spyOn(api, 'fetchShipmentAssignments').mockResolvedValue({
      assignments: [activeAssignment],
    });

    vi.spyOn(api, 'fetchShipmentEvents')
      .mockResolvedValueOnce({ events: [eventCreated] })
      .mockResolvedValueOnce({ events: [eventCreated] })
      .mockResolvedValueOnce({ events: [eventCreated] })
      .mockResolvedValue({ events: [eventCreated, eventDelivered] });

    const pickupSpy = vi
      .spyOn(api, 'confirmShipmentPickup')
      .mockResolvedValueOnce({ shipment: pickedUpShipment });
    const transitSpy = vi
      .spyOn(api, 'markShipmentInTransit')
      .mockResolvedValueOnce({ shipment: inTransitShipment });
    const deliverSpy = vi
      .spyOn(api, 'confirmShipmentDelivery')
      .mockResolvedValueOnce({ shipment: deliveredShipment });

    renderShipmentsPage();

    await waitFor(() => {
      expect(screen.getByText('Operational Execution Lot')).toBeInTheDocument();
    });

    fireEvent.click(screen.getByText('Operational Execution Lot'));

    await waitFor(() => {
      expect(screen.getByText('Active Transport Assignment')).toBeInTheDocument();
      expect(screen.getAllByText(/Dawit Mekonnen/).length).toBeGreaterThanOrEqual(1);
      expect(screen.getByText('Event History (1)')).toBeInTheDocument();
      expect(screen.getByRole('button', { name: 'Confirm Pickup' })).toBeEnabled();
    });

    // Step 1: Confirm Pickup
    fireEvent.click(screen.getByRole('button', { name: 'Confirm Pickup' }));
    fireEvent.change(screen.getByLabelText('Pickup Notes (Optional)'), {
      target: { value: 'Seal #A99 verified' },
    });
    fireEvent.click(screen.getByRole('button', { name: 'Submit Pickup Confirmation' }));

    await waitFor(() => {
      expect(pickupSpy).toHaveBeenCalledWith('s-exec', {
        driverConfirmed: true,
        notes: 'Seal #A99 verified',
      });
      expect(screen.getByText('Cargo pickup confirmed.')).toBeInTheDocument();
      expect(screen.getByRole('button', { name: 'Mark In Transit' })).toBeEnabled();
    });

    // Step 2: Mark In Transit
    fireEvent.click(screen.getByRole('button', { name: 'Mark In Transit' }));
    fireEvent.change(screen.getByLabelText('Operational Notes (Optional)'), {
      target: { value: 'Departed Addis hub' },
    });
    fireEvent.click(screen.getByRole('button', { name: 'Confirm In Transit' }));

    await waitFor(() => {
      expect(transitSpy).toHaveBeenCalledWith('s-exec', { notes: 'Departed Addis hub' });
      expect(screen.getByText('Shipment marked in transit.')).toBeInTheDocument();
      expect(screen.getByRole('button', { name: 'Confirm Delivery' })).toBeEnabled();
    });

    // Step 3: Delivery validation -> irreversible confirmation -> complete
    fireEvent.click(screen.getByRole('button', { name: 'Confirm Delivery' }));
    fireEvent.click(screen.getByRole('button', { name: 'Review & Confirm Delivery' }));
    await waitFor(() => {
      expect(screen.getByRole('alert')).toHaveTextContent(
        'Receiver name is required (2 to 150 characters) to confirm delivery.',
      );
    });
    expect(deliverSpy).not.toHaveBeenCalled();

    fireEvent.change(screen.getByLabelText('Receiver Name *'), {
      target: { value: 'Solomon Desta' },
    });
    fireEvent.change(screen.getByLabelText('Delivery Notes (Optional)'), {
      target: { value: 'Received intact' },
    });
    fireEvent.click(screen.getByRole('button', { name: 'Review & Confirm Delivery' }));
    expect(
      screen.getByText('Finalize delivery of SHP-2026-00099 to Solomon Desta?'),
    ).toBeInTheDocument();

    fireEvent.click(screen.getByRole('button', { name: 'Finalize Delivery' }));

    await waitFor(() => {
      expect(deliverSpy).toHaveBeenCalledWith('s-exec', {
        receiverName: 'Solomon Desta',
        deliveryNotes: 'Received intact',
      });
      expect(screen.getByText('Delivery Completed')).toBeInTheDocument();
      expect(screen.getByText('Event History (2)')).toBeInTheDocument();
    });
  });

  it('hides execution controls and shows event history for read-only viewer role', async () => {
    mockAuthenticatedUser('viewer');
    const assignedShipment = {
      id: 's-view-exec',
      organizationId: 'o1',
      shipmentNumber: 'SHP-2026-00105',
      description: 'Viewer Assigned Shipment',
      cargoType: 'general_freight',
      weightKg: 6000,
      origin: { address: 'Hub A', city: 'Addis Ababa', region: '' },
      destination: { address: 'Hub B', city: 'Hawassa', region: '' },
      pickupDate: '2026-12-10',
      expectedDeliveryDate: '2026-12-12',
      status: 'assigned',
      notes: '',
    };

    vi.spyOn(api, 'fetchShipments').mockResolvedValue({
      shipments: [assignedShipment],
      pagination: { page: 1, limit: 10, total: 1, totalPages: 1, hasNextPage: false, hasPreviousPage: false },
    });
    vi.spyOn(api, 'fetchShipment').mockResolvedValue({ shipment: assignedShipment });
    vi.spyOn(api, 'fetchShipmentAssignments').mockResolvedValue({ assignments: [] });
    vi.spyOn(api, 'fetchShipmentEvents').mockResolvedValue({
      events: [
        {
          id: 'ev-ro',
          eventType: 'assignment_created',
          newStatus: 'assigned',
          description: 'Assigned to carrier',
          occurredAt: '2026-12-09T10:00:00.000Z',
          recordedBy: { id: 'u2', fullName: 'Dispatch Lead' },
          metadata: {},
        },
      ],
    });

    renderShipmentsPage();

    await waitFor(() => {
      expect(screen.getByText('Viewer Assigned Shipment')).toBeInTheDocument();
    });

    fireEvent.click(screen.getByText('Viewer Assigned Shipment'));

    await waitFor(() => {
      expect(screen.getByText('Event History (1)')).toBeInTheDocument();
      expect(screen.getByText('Assigned to carrier')).toBeInTheDocument();
    });
    expect(screen.queryByRole('button', { name: 'Confirm Pickup' })).not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Mark In Transit' })).not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Confirm Delivery' })).not.toBeInTheDocument();
  });

  it('manages quotation creation, validation, comparison filters, and lifecycle actions', async () => {
    mockAuthenticatedUser('organization_owner');
    const pendingShipment = {
      id: 's-q1',
      organizationId: 'o1',
      shipmentNumber: 'SHP-2026-00201',
      description: 'Coffee Beans Export',
      cargoType: 'general_freight',
      weightKg: 9000,
      origin: { address: 'Bole Hub', city: 'Addis Ababa', region: '' },
      destination: { address: 'Dry Port', city: 'Modjo', region: '' },
      pickupDate: '2026-12-10',
      expectedDeliveryDate: '2026-12-12',
      status: 'pending',
      notes: '',
    };
    const draftQuote = {
      id: 'q-draft',
      shipmentId: 's-q1',
      transportProviderId: 'p1',
      transportProvider: { id: 'p1', name: 'Awash Freight', status: 'active' },
      quotedAmount: 145050,
      currency: 'ETB',
      estimatedTransitDays: 4,
      validUntil: '2099-01-15',
      terms: 'Net 15',
      notes: '',
      status: 'draft',
      isExpired: false,
    };
    const submittedQuote = {
      id: 'q-sub',
      shipmentId: 's-q1',
      transportProviderId: 'p2',
      transportProvider: { id: 'p2', name: 'Abay Logistics', status: 'active' },
      quotedAmount: 92000,
      currency: 'USD',
      estimatedTransitDays: 3,
      validUntil: '2099-01-20',
      terms: '',
      notes: '',
      status: 'submitted',
      isExpired: false,
    };
    const expiredQuote = {
      id: 'q-exp',
      shipmentId: 's-q1',
      transportProviderId: 'p3',
      transportProvider: { id: 'p3', name: 'Sheba Transport', status: 'active' },
      quotedAmount: 80000,
      currency: 'ETB',
      estimatedTransitDays: 5,
      validUntil: '2020-01-01',
      terms: '',
      notes: '',
      status: 'expired',
      isExpired: true,
    };

    vi.spyOn(api, 'fetchTransportProviders').mockResolvedValue({
      providers: [
        { id: 'p1', name: 'Awash Freight', status: 'active' },
        { id: 'p2', name: 'Abay Logistics', status: 'active' },
      ],
    });
    vi.spyOn(api, 'fetchShipments').mockResolvedValue({
      shipments: [pendingShipment],
      pagination: { page: 1, limit: 10, total: 1, totalPages: 1, hasNextPage: false, hasPreviousPage: false },
    });
    vi.spyOn(api, 'fetchShipment').mockResolvedValue({ shipment: pendingShipment });
    vi.spyOn(api, 'fetchShipmentAssignments').mockResolvedValue({ assignments: [] });
    vi.spyOn(api, 'fetchShipmentEvents').mockResolvedValue({ events: [] });
    const listQuotationsSpy = vi
      .spyOn(api, 'fetchShipmentQuotations')
      .mockResolvedValue({ quotations: [draftQuote, submittedQuote, expiredQuote] });
    const createQuotationSpy = vi
      .spyOn(api, 'createShipmentQuotation')
      .mockResolvedValue({ quotation: draftQuote });
    const submitQuotationSpy = vi
      .spyOn(api, 'submitQuotation')
      .mockResolvedValue({ quotation: { ...draftQuote, status: 'submitted' } });
    const selectQuotationSpy = vi
      .spyOn(api, 'selectQuotation')
      .mockResolvedValue({ quotation: { ...submittedQuote, status: 'selected' } });

    renderShipmentsPage();

    await waitFor(() => {
      expect(screen.getByText('Coffee Beans Export')).toBeInTheDocument();
    });

    fireEvent.click(screen.getByText('Coffee Beans Export'));

    await waitFor(() => {
      expect(screen.getByText('Transport Quotations (3)')).toBeInTheDocument();
      expect(screen.getByText(/1,450\.50 ETB/)).toBeInTheDocument();
      expect(screen.getByText(/920\.00 USD/)).toBeInTheDocument();
      expect(screen.getByText('Expired — unavailable for submission or selection.')).toBeInTheDocument();
    });

    fireEvent.click(screen.getByRole('button', { name: 'New Quotation' }));
    fireEvent.change(screen.getByLabelText(/Quoted Amount/), {
      target: { value: '12.345' },
    });
    fireEvent.change(screen.getByLabelText('Estimated Transit Days *'), {
      target: { value: '4' },
    });
    fireEvent.change(screen.getByLabelText('Valid Until *'), {
      target: { value: '2099-01-15' },
    });
    fireEvent.click(screen.getByRole('button', { name: 'Save Draft Quotation' }));

    await waitFor(() => {
      expect(
        screen.getByText(
          'Enter a valid positive quoted amount with up to 2 decimal places (e.g. 1450.50).',
        ),
      ).toBeInTheDocument();
    });
    expect(createQuotationSpy).not.toHaveBeenCalled();

    fireEvent.change(screen.getByLabelText(/Quoted Amount/), {
      target: { value: '1450.50' },
    });
    fireEvent.change(screen.getByLabelText('Commercial Terms (Optional)'), {
      target: { value: 'Net 15' },
    });
    fireEvent.click(screen.getByRole('button', { name: 'Save Draft Quotation' }));

    await waitFor(() => {
      expect(createQuotationSpy).toHaveBeenCalledWith('s-q1', {
        transportProvider: 'p1',
        quotedAmount: 145050,
        currency: 'ETB',
        estimatedTransitDays: 4,
        validUntil: '2099-01-15',
        terms: 'Net 15',
        notes: '',
      });
    });

    fireEvent.change(screen.getByLabelText('Compare and sort quotations'), {
      target: { value: 'amount_asc' },
    });
    await waitFor(() => {
      expect(listQuotationsSpy).toHaveBeenCalledWith(
        's-q1',
        expect.objectContaining({ sortBy: 'amount_asc' }),
      );
    });

    fireEvent.click(screen.getByRole('button', { name: 'Submit' }));
    await waitFor(() => {
      expect(submitQuotationSpy).toHaveBeenCalledWith('q-draft');
    });

    fireEvent.click(screen.getByRole('button', { name: 'Select' }));
    expect(
      screen.getByText(/Select quotation from Abay Logistics \(920\.00 USD\)\?/),
    ).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'Confirm select' }));

    await waitFor(() => {
      expect(selectQuotationSpy).toHaveBeenCalledWith('q-sub');
    });
  });

  it('keeps quotations read-only for viewer role', async () => {
    mockAuthenticatedUser('viewer');
    const shipment = {
      id: 's-q-ro',
      organizationId: 'o1',
      shipmentNumber: 'SHP-2026-00299',
      description: 'Viewer Quoted Shipment',
      cargoType: 'general_freight',
      weightKg: 3500,
      origin: { address: 'Hub A', city: 'Addis Ababa', region: '' },
      destination: { address: 'Hub B', city: 'Hawassa', region: '' },
      pickupDate: '2026-12-10',
      expectedDeliveryDate: '2026-12-12',
      status: 'pending',
      notes: '',
    };

    vi.spyOn(api, 'fetchTransportProviders').mockResolvedValue({ providers: [] });
    vi.spyOn(api, 'fetchShipments').mockResolvedValue({
      shipments: [shipment],
      pagination: { page: 1, limit: 10, total: 1, totalPages: 1, hasNextPage: false, hasPreviousPage: false },
    });
    vi.spyOn(api, 'fetchShipment').mockResolvedValue({ shipment });
    vi.spyOn(api, 'fetchShipmentAssignments').mockResolvedValue({ assignments: [] });
    vi.spyOn(api, 'fetchShipmentEvents').mockResolvedValue({ events: [] });
    vi.spyOn(api, 'fetchShipmentQuotations').mockResolvedValue({
      quotations: [
        {
          id: 'q-ro-1',
          shipmentId: 's-q-ro',
          transportProviderId: 'p1',
          transportProvider: { id: 'p1', name: 'Awash Freight', status: 'active' },
          quotedAmount: 200000,
          currency: 'ETB',
          estimatedTransitDays: 2,
          validUntil: '2099-01-15',
          terms: '',
          notes: '',
          status: 'submitted',
          isExpired: false,
        },
      ],
    });

    renderShipmentsPage();

    await waitFor(() => {
      expect(screen.getByText('Viewer Quoted Shipment')).toBeInTheDocument();
    });

    fireEvent.click(screen.getByText('Viewer Quoted Shipment'));

    await waitFor(() => {
      expect(screen.getByText('Transport Quotations (1)')).toBeInTheDocument();
      expect(screen.getByText('Awash Freight')).toBeInTheDocument();
    });
    expect(screen.queryByRole('button', { name: 'New Quotation' })).not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Select' })).not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Reject' })).not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Withdraw' })).not.toBeInTheDocument();
  });

  it('validates, uploads, lists, and securely downloads shipment documents for delivered/in_transit shipments', async () => {
    mockAuthenticatedUser('dispatcher');
    const deliveredShipment = {
      id: 's-doc-1',
      organizationId: 'o1',
      shipmentNumber: 'SHP-2026-00301',
      description: 'Delivered POD Shipment',
      cargoType: 'general_freight',
      weightKg: 4200,
      origin: { address: 'Hub A', city: 'Addis Ababa', region: '' },
      destination: { address: 'Hub B', city: 'Modjo', region: '' },
      pickupDate: '2026-12-10',
      expectedDeliveryDate: '2026-12-12',
      status: 'delivered',
      notes: '',
    };
    const uploadedDoc = {
      id: 'doc-1',
      shipmentId: 's-doc-1',
      documentType: 'proof_of_delivery',
      originalFilename: 'pod-signed.pdf',
      mimeType: 'application/pdf',
      sizeBytes: 2048,
      description: 'Signed by receiver',
      uploadedBy: { id: 'u1', fullName: 'Abebe Bikila' },
      uploadedAt: '2026-12-12T10:00:00.000Z',
    };

    vi.spyOn(api, 'fetchTransportProviders').mockResolvedValue({ providers: [] });
    vi.spyOn(api, 'fetchShipments').mockResolvedValue({
      shipments: [deliveredShipment],
      pagination: { page: 1, limit: 10, total: 1, totalPages: 1, hasNextPage: false, hasPreviousPage: false },
    });
    vi.spyOn(api, 'fetchShipment').mockResolvedValue({ shipment: deliveredShipment });
    vi.spyOn(api, 'fetchShipmentAssignments').mockResolvedValue({ assignments: [] });
    vi.spyOn(api, 'fetchShipmentEvents').mockResolvedValue({ events: [] });
    vi.spyOn(api, 'fetchShipmentQuotations').mockResolvedValue({ quotations: [] });
    const listDocsSpy = vi
      .spyOn(api, 'fetchShipmentDocuments')
      .mockResolvedValueOnce({ documents: [] })
      .mockResolvedValue({ documents: [uploadedDoc] });
    const uploadDocSpy = vi
      .spyOn(api, 'uploadShipmentDocument')
      .mockResolvedValueOnce({ document: uploadedDoc });
    const downloadDocSpy = vi
      .spyOn(api, 'downloadShipmentDocument')
      .mockResolvedValueOnce({
        blob: new Blob(['%PDF'], { type: 'application/pdf' }),
        filename: 'pod-signed.pdf',
        contentType: 'application/pdf',
      });

    if (typeof URL.createObjectURL !== 'function') {
      URL.createObjectURL = vi.fn(() => 'blob:mock-url');
    } else {
      vi.spyOn(URL, 'createObjectURL').mockReturnValue('blob:mock-url');
    }
    if (typeof URL.revokeObjectURL !== 'function') {
      URL.revokeObjectURL = vi.fn();
    } else {
      vi.spyOn(URL, 'revokeObjectURL').mockImplementation(() => {});
    }

    renderShipmentsPage();

    await waitFor(() => {
      expect(screen.getByText('Delivered POD Shipment')).toBeInTheDocument();
    });

    fireEvent.click(screen.getByText('Delivered POD Shipment'));

    await waitFor(() => {
      expect(screen.getByText('Shipment Documents (0)')).toBeInTheDocument();
      expect(screen.getByText('No documents attached to this shipment yet.')).toBeInTheDocument();
    });

    fireEvent.click(screen.getByRole('button', { name: 'Upload Document' }));

    // Client-side validation rejects unsupported extension (.exe)
    const unsupportedFile = new File(['MZ'], 'virus.exe', { type: 'application/x-msdownload' });
    fireEvent.change(screen.getByLabelText(/Document File/), {
      target: { files: [unsupportedFile] },
    });
    expect(
      screen.getByText('Unsupported file type. Only PDF, JPEG, and PNG files are allowed.'),
    ).toBeInTheDocument();

    // Valid PDF upload succeeds
    const validPdf = new File(['%PDF-1.4 mock %%EOF'], 'pod-signed.pdf', {
      type: 'application/pdf',
    });
    fireEvent.change(screen.getByLabelText(/Document File/), {
      target: { files: [validPdf] },
    });
    fireEvent.change(screen.getByLabelText('Description (Optional)'), {
      target: { value: 'Signed by receiver' },
    });
    fireEvent.click(screen.getByRole('button', { name: 'Submit Document' }));

    await waitFor(() => {
      expect(uploadDocSpy).toHaveBeenCalledWith('s-doc-1', {
        file: validPdf,
        documentType: 'proof_of_delivery',
        description: 'Signed by receiver',
      });
      expect(listDocsSpy).toHaveBeenCalledTimes(2);
      expect(screen.getByText('Shipment Documents (1)')).toBeInTheDocument();
      expect(screen.getByText('pod-signed.pdf')).toBeInTheDocument();
      expect(screen.getByText('Signed by receiver')).toBeInTheDocument();
    });

    // Download button triggers authenticated download handler
    fireEvent.click(screen.getByRole('button', { name: 'Download' }));
    await waitFor(() => {
      expect(downloadDocSpy).toHaveBeenCalledWith('doc-1', {
        fallbackFilename: 'pod-signed.pdf',
      });
    });
  });

  it('keeps shipment documents read-only and hides upload controls for viewer role', async () => {
    mockAuthenticatedUser('viewer');
    const inTransitShipment = {
      id: 's-doc-ro',
      organizationId: 'o1',
      shipmentNumber: 'SHP-2026-00302',
      description: 'Viewer Document Shipment',
      cargoType: 'general_freight',
      weightKg: 2500,
      origin: { address: 'Hub A', city: 'Addis Ababa', region: '' },
      destination: { address: 'Hub B', city: 'Adama', region: '' },
      pickupDate: '2026-12-10',
      expectedDeliveryDate: '2026-12-12',
      status: 'in_transit',
      notes: '',
    };

    vi.spyOn(api, 'fetchTransportProviders').mockResolvedValue({ providers: [] });
    vi.spyOn(api, 'fetchShipments').mockResolvedValue({
      shipments: [inTransitShipment],
      pagination: { page: 1, limit: 10, total: 1, totalPages: 1, hasNextPage: false, hasPreviousPage: false },
    });
    vi.spyOn(api, 'fetchShipment').mockResolvedValue({ shipment: inTransitShipment });
    vi.spyOn(api, 'fetchShipmentAssignments').mockResolvedValue({ assignments: [] });
    vi.spyOn(api, 'fetchShipmentEvents').mockResolvedValue({ events: [] });
    vi.spyOn(api, 'fetchShipmentQuotations').mockResolvedValue({ quotations: [] });
    vi.spyOn(api, 'fetchShipmentDocuments').mockResolvedValue({
      documents: [
        {
          id: 'doc-ro-1',
          shipmentId: 's-doc-ro',
          documentType: 'cargo_photo',
          originalFilename: 'sealed-cargo.jpg',
          mimeType: 'image/jpeg',
          sizeBytes: 4096,
          description: '',
          uploadedBy: { id: 'u2', fullName: 'Dispatch Lead' },
          uploadedAt: '2026-12-10T09:00:00.000Z',
        },
      ],
    });

    renderShipmentsPage();

    await waitFor(() => {
      expect(screen.getByText('Viewer Document Shipment')).toBeInTheDocument();
    });

    fireEvent.click(screen.getByText('Viewer Document Shipment'));

    await waitFor(() => {
      expect(screen.getByText('Shipment Documents (1)')).toBeInTheDocument();
      expect(screen.getByText('sealed-cargo.jpg')).toBeInTheDocument();
      expect(screen.getByRole('button', { name: 'Download' })).toBeInTheDocument();
    });
    expect(screen.queryByRole('button', { name: 'Upload Document' })).not.toBeInTheDocument();
  });

  it('scrolls to quotations heading after cold deep-link navigation once shipment DOM is rendered', async () => {
    mockAuthenticatedUser('organization_owner');
    const originalScrollIntoView = HTMLElement.prototype.scrollIntoView;
    let scrolledElementId = null;
    const scrollIntoViewMock = vi.fn(function onScrollIntoView() {
      scrolledElementId = this?.id || null;
    });
    HTMLElement.prototype.scrollIntoView = scrollIntoViewMock;

    try {
      const targetShipment = {
        id: 's-cold-1',
        shipmentNumber: 'SHP-COLD-1',
        description: 'Cold Deep Link Cargo',
        cargoType: 'general_freight',
        weightKg: 3500,
        status: 'pending',
        origin: { address: 'Hub A', city: 'Addis Ababa', region: '' },
        destination: { address: 'Hub B', city: 'Modjo', region: '' },
        pickupDate: '2099-01-10',
        expectedDeliveryDate: '2099-01-12',
      };

      let resolveShipmentDetail;
      vi.spyOn(api, 'fetchTransportProviders').mockResolvedValue({ providers: [] });
      vi.spyOn(api, 'fetchShipments').mockResolvedValue({
        shipments: [targetShipment],
        pagination: { page: 1, limit: 10, total: 1, totalPages: 1, hasNextPage: false, hasPreviousPage: false },
      });
      const fetchShipmentSpy = vi.spyOn(api, 'fetchShipment').mockImplementation(
        () =>
          new Promise((resolve) => {
            resolveShipmentDetail = resolve;
          }),
      );
      vi.spyOn(api, 'fetchShipmentAssignments').mockResolvedValue({ assignments: [] });
      vi.spyOn(api, 'fetchShipmentEvents').mockResolvedValue({ events: [] });
      vi.spyOn(api, 'fetchShipmentQuotations').mockResolvedValue({
        quotations: [
          {
            id: 'q-cold-1',
            shipmentId: 's-cold-1',
            transportProviderId: 'p1',
            transportProvider: { id: 'p1', name: 'Awash Freight', status: 'active' },
            quotedAmount: 120000,
            currency: 'ETB',
            estimatedTransitDays: 2,
            validUntil: '2099-02-01',
            status: 'submitted',
          },
        ],
      });
      vi.spyOn(api, 'fetchShipmentDocuments').mockResolvedValue({ documents: [] });

      render(
        <MemoryRouter initialEntries={['/shipments?shipmentId=s-cold-1&quotationId=q-cold-1']}>
          <App />
        </MemoryRouter>,
      );

      await waitFor(() => {
        expect(fetchShipmentSpy).toHaveBeenCalledWith('s-cold-1');
      });
      expect(screen.queryByRole('heading', { name: /Transport Quotations/i })).not.toBeInTheDocument();
      expect(scrollIntoViewMock).not.toHaveBeenCalled();

      resolveShipmentDetail({ shipment: targetShipment });

      await waitFor(() => {
        expect(screen.getByRole('heading', { name: 'Transport Quotations (1)' })).toBeInTheDocument();
        expect(scrollIntoViewMock).toHaveBeenCalledTimes(1);
      });
      expect(scrolledElementId).toBe('shipment-quotations-heading');
    } finally {
      HTMLElement.prototype.scrollIntoView = originalScrollIntoView;
    }
  });
});
