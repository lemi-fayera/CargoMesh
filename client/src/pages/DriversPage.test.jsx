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

function renderDriversPage() {
  return render(
    <MemoryRouter initialEntries={['/drivers']}>
      <App />
    </MemoryRouter>,
  );
}

describe('DriversPage', () => {
  afterEach(() => {
    vi.restoreAllMocks();
  });

  it('renders loading, empty, and API error states', async () => {
    mockAuthenticatedUser('organization_owner');
    vi.spyOn(api, 'fetchTransportProviders').mockResolvedValue({ providers: [] });
    const listSpy = vi
      .spyOn(api, 'fetchDrivers')
      .mockResolvedValueOnce({
        drivers: [],
        pagination: {
          page: 1,
          limit: 10,
          total: 0,
          totalPages: 1,
          hasNextPage: false,
          hasPreviousPage: false,
        },
      })
      .mockRejectedValueOnce(new ApiError('Unable to load drivers from server.', { status: 500 }));

    renderDriversPage();

    await waitFor(() => {
      expect(
        screen.getByText('Register your first driver to coordinate freight dispatch.'),
      ).toBeInTheDocument();
    });

    fireEvent.change(screen.getByLabelText('Filter by status'), {
      target: { value: 'inactive' },
    });

    await waitFor(() => {
      expect(listSpy).toHaveBeenCalledTimes(2);
      expect(screen.getByRole('alert')).toHaveTextContent('Unable to load drivers from server.');
    });
  });

  it('renders driver directory with expired-licence indicators, search, filters, and pagination', async () => {
    mockAuthenticatedUser('organization_owner');
    const providers = [
      { id: 'p1', name: 'Awash Express', status: 'active' },
      { id: 'p2', name: 'Blue Nile Haulage', status: 'active' },
    ];
    const driverExpired = {
      id: 'd1',
      organizationId: 'o1',
      transportProviderId: 'p1',
      transportProvider: { id: 'p1', name: 'Awash Express', status: 'active' },
      fullName: 'Dawit Tadesse',
      phone: '+251911223344',
      email: 'dawit@awashexpress.com',
      licenseNumber: 'ET-DL-4455',
      licenseClass: 'Heavy CE',
      licenseExpiryDate: '2021-03-10',
      isLicenseExpired: true,
      notes: 'Long-haul corridor',
      status: 'active',
    };
    const driverPageTwo = {
      ...driverExpired,
      id: 'd2',
      fullName: 'Kebede Alemu',
      licenseNumber: 'ET-DL-8899',
      licenseExpiryDate: '2029-12-01',
      isLicenseExpired: false,
    };

    vi.spyOn(api, 'fetchTransportProviders').mockResolvedValue({ providers });
    const listSpy = vi
      .spyOn(api, 'fetchDrivers')
      .mockResolvedValueOnce({
        drivers: [driverExpired],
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
        drivers: [driverPageTwo],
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
        drivers: [driverExpired],
        pagination: {
          page: 1,
          limit: 10,
          total: 1,
          totalPages: 1,
          hasNextPage: false,
          hasPreviousPage: false,
        },
      });

    vi.spyOn(api, 'fetchDriver').mockResolvedValue({ driver: driverExpired });

    renderDriversPage();

    await waitFor(() => {
      expect(screen.getByText('Dawit Tadesse')).toBeInTheDocument();
      expect(screen.getByText('Expired licence')).toBeInTheDocument();
    });

    // Pagination Next -> Page 2
    fireEvent.click(screen.getByRole('button', { name: 'Next' }));
    await waitFor(() => {
      expect(listSpy).toHaveBeenLastCalledWith(
        expect.objectContaining({ page: 2 }),
        expect.any(Object),
      );
      expect(screen.getByText('Kebede Alemu')).toBeInTheDocument();
    });

    // Search submit resets page to 1 and queries backend
    fireEvent.change(
      screen.getByLabelText('Search drivers by name, licence number, phone, or email'),
      { target: { value: '4455' } },
    );
    fireEvent.submit(
      screen
        .getByLabelText('Search drivers by name, licence number, phone, or email')
        .closest('form'),
    );

    await waitFor(() => {
      expect(listSpy).toHaveBeenLastCalledWith(
        expect.objectContaining({ search: '4455', page: 1 }),
        expect.any(Object),
      );
    });

    // Selecting expired-licence driver opens explicit warning in details panel
    fireEvent.click(screen.getByText('Dawit Tadesse'));
    await waitFor(() => {
      expect(screen.getByText('Licence expired on 2021-03-10')).toBeInTheDocument();
    });
  });

  it('validates driver registration form, surfaces server duplicate errors, edits safely, and confirms deactivation', async () => {
    mockAuthenticatedUser('operations_manager');
    const providers = [
      { id: 'p1', name: 'Awash Express', status: 'active' },
      { id: 'p2', name: 'Retired Carrier', status: 'inactive' },
    ];
    const createdDriver = {
      id: 'd10',
      organizationId: 'o1',
      transportProviderId: 'p2',
      transportProvider: { id: 'p2', name: 'Retired Carrier', status: 'inactive' },
      fullName: 'Selamawit Bekele',
      phone: '+251 911 554433',
      email: 'selam@carrier.io',
      licenseNumber: 'ETH-7721',
      licenseClass: 'Heavy CE',
      licenseExpiryDate: '2029-11-20',
      isLicenseExpired: false,
      notes: '',
      status: 'active',
    };

    vi.spyOn(api, 'fetchTransportProviders').mockResolvedValue({ providers });
    vi.spyOn(api, 'fetchDrivers')
      .mockResolvedValueOnce({
        drivers: [],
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
        drivers: [createdDriver],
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
        drivers: [{ ...createdDriver, notes: 'Updated route note' }],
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
        drivers: [{ ...createdDriver, status: 'inactive' }],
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
      .spyOn(api, 'createDriver')
      .mockRejectedValueOnce(
        new ApiError('A driver with this licence number already exists in your organization.', {
          status: 409,
          code: 'DRIVER_LICENSE_ALREADY_EXISTS',
        }),
      )
      .mockResolvedValueOnce({ driver: createdDriver });

    const updateSpy = vi
      .spyOn(api, 'updateDriver')
      .mockResolvedValueOnce({ driver: { ...createdDriver, notes: 'Updated route note' } });

    const statusSpy = vi
      .spyOn(api, 'updateDriverStatus')
      .mockResolvedValueOnce({ driver: { ...createdDriver, status: 'inactive' } })
      .mockResolvedValueOnce({ driver: { ...createdDriver, status: 'active' } });

    renderDriversPage();

    await waitFor(() => {
      expect(screen.getByRole('button', { name: 'Register Driver' })).toBeInTheDocument();
    });

    fireEvent.click(screen.getByRole('button', { name: 'Register Driver' }));

    // Client-side validation catches empty form submission
    fireEvent.submit(screen.getByLabelText('Full Name *').closest('form'));
    await waitFor(() => {
      expect(screen.getByRole('alert')).toHaveTextContent('Please fix the following fields:');
    });
    expect(createSpy).not.toHaveBeenCalled();

    // Fill valid fields -> triggers server 409 conflict first, then succeeds on retry
    fireEvent.change(screen.getByLabelText('Full Name *'), {
      target: { value: 'Selamawit Bekele' },
    });
    fireEvent.change(screen.getByLabelText('Phone Number *'), {
      target: { value: '+251 911 554433' },
    });
    fireEvent.change(screen.getByLabelText('Email Address'), {
      target: { value: 'selam@carrier.io' },
    });
    fireEvent.change(screen.getByLabelText('Licence Number *'), {
      target: { value: 'eth-7721' },
    });
    fireEvent.change(screen.getByLabelText('Licence Class *'), {
      target: { value: 'Heavy CE' },
    });
    fireEvent.change(screen.getByLabelText('Licence Expiry Date *'), {
      target: { value: '2029-11-20' },
    });

    fireEvent.submit(screen.getByLabelText('Full Name *').closest('form'));
    await waitFor(() => {
      expect(screen.getByRole('alert')).toHaveTextContent(
        'A driver with this licence number already exists in your organization.',
      );
    });

    fireEvent.submit(screen.getByLabelText('Full Name *').closest('form'));
    await waitFor(() => {
      expect(screen.getByText('Driver registered successfully.')).toBeInTheDocument();
    });

    // Editing a driver belonging to an inactive provider keeps provider unchanged cleanly
    fireEvent.click(screen.getByRole('button', { name: 'Edit' }));
    fireEvent.change(screen.getByLabelText('Notes'), { target: { value: 'Updated route note' } });
    fireEvent.click(screen.getByRole('button', { name: 'Save Changes' }));

    await waitFor(() => {
      expect(updateSpy).toHaveBeenCalledWith(
        'd10',
        expect.not.objectContaining({ transportProvider: expect.anything() }),
      );
      expect(screen.getByText('Driver record updated.')).toBeInTheDocument();
    });

    // Deactivation uses confirmation region before calling API
    fireEvent.click(screen.getByRole('button', { name: 'Deactivate' }));
    expect(screen.getByText('Deactivate driver Selamawit Bekele?')).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'Confirm deactivation' }));

    await waitFor(() => {
      expect(statusSpy).toHaveBeenCalledWith('d10', { status: 'inactive' });
      expect(screen.getByText('Driver deactivated.')).toBeInTheDocument();
    });
  });

  it('enforces read-only experience for viewer and dispatcher roles', async () => {
    for (const role of ['viewer', 'dispatcher']) {
      vi.restoreAllMocks();
      mockAuthenticatedUser(role);
      const driver = {
        id: 'd-ro',
        organizationId: 'o1',
        transportProviderId: 'p1',
        transportProvider: { id: 'p1', name: 'Awash Express', status: 'active' },
        fullName: 'Read Only Driver',
        phone: '+251911000001',
        email: '',
        licenseNumber: 'RO-1234',
        licenseClass: 'CE',
        licenseExpiryDate: '2029-10-01',
        isLicenseExpired: false,
        notes: '',
        status: 'active',
      };

      vi.spyOn(api, 'fetchTransportProviders').mockResolvedValue({ providers: [] });
      vi.spyOn(api, 'fetchDrivers').mockResolvedValue({
        drivers: [driver],
        pagination: {
          page: 1,
          limit: 10,
          total: 1,
          totalPages: 1,
          hasNextPage: false,
          hasPreviousPage: false,
        },
      });
      vi.spyOn(api, 'fetchDriver').mockResolvedValue({ driver });

      const { unmount } = renderDriversPage();

      await waitFor(() => {
        expect(screen.getByText('Read Only Driver')).toBeInTheDocument();
      });

      expect(screen.queryByRole('button', { name: 'Register Driver' })).not.toBeInTheDocument();
      expect(screen.getByText('Read-only access')).toBeInTheDocument();

      fireEvent.click(screen.getByText('Read Only Driver'));
      await waitFor(() => {
        expect(
          screen.getByText(/Read-only access: your role can view driver records/i),
        ).toBeInTheDocument();
      });
      expect(screen.queryByRole('button', { name: 'Edit' })).not.toBeInTheDocument();
      expect(screen.queryByRole('button', { name: 'Deactivate' })).not.toBeInTheDocument();

      unmount();
    }
  });
});
