import { fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import { afterEach, describe, expect, it, vi } from 'vitest';
import App from '../App.jsx';
import * as api from '../services/api.js';
import { ApiError } from '../services/api.js';

function mockAuthenticatedUser(role = 'organization_owner', userId = 'u1') {
  vi.spyOn(api, 'getApiBaseUrl').mockReturnValue('http://localhost:5000');
  vi.spyOn(api, 'fetchUnreadNotificationCount').mockResolvedValue({ unreadCount: 0 });
  vi.spyOn(api, 'fetchCurrentUser').mockResolvedValue({
    user: { id: userId, fullName: 'Abebe Bikila', email: 'abebe@example.com' },
    organization: { id: 'o1', name: 'Awash Freight PLC', slug: 'awash-freight-plc', status: 'active' },
    membership: { id: 'm1', role, status: 'active' },
  });
}

function renderOrganizationPage() {
  return render(
    <MemoryRouter initialEntries={['/organization']}>
      <App />
    </MemoryRouter>,
  );
}

describe('OrganizationSettingsPage', () => {
  afterEach(() => {
    vi.restoreAllMocks();
  });

  it('handles loading, API error/retry, and empty team states', async () => {
    mockAuthenticatedUser('organization_owner');

    const orgSpy = vi
      .spyOn(api, 'fetchOrganizationSettings')
      .mockRejectedValueOnce(new ApiError('Organization settings unavailable.', { status: 503 }))
      .mockResolvedValue({
        organization: {
          id: 'o1',
          name: 'Awash Freight PLC',
          slug: 'awash-freight-plc',
          status: 'active',
          createdBy: { id: 'u1', fullName: 'Abebe Bikila' },
          createdAt: '2026-12-01T10:00:00.000Z',
        },
        role: 'organization_owner',
        activeMemberCount: 0,
      });

    const membersSpy = vi
      .spyOn(api, 'fetchOrganizationMembers')
      .mockRejectedValueOnce(new ApiError('Unable to fetch team roster.', { status: 500 }))
      .mockResolvedValue({
        members: [],
        activeOwnerCount: 0,
        pagination: { page: 1, limit: 20, total: 0, totalPages: 1, hasNextPage: false, hasPreviousPage: false },
      });

    renderOrganizationPage();

    await waitFor(() => {
      expect(screen.getByText('Organization settings unavailable.')).toBeInTheDocument();
      expect(screen.getByText('Unable to fetch team roster.')).toBeInTheDocument();
    });

    const retryButtons = screen.getAllByRole('button', { name: 'Retry' });
    fireEvent.click(retryButtons[0]);
    fireEvent.click(retryButtons[1]);

    await waitFor(() => {
      expect(orgSpy).toHaveBeenCalledTimes(2);
      expect(membersSpy).toHaveBeenCalledTimes(2);
      expect(screen.getByText('awash-freight-plc')).toBeInTheDocument();
      expect(
        screen.getByText('No active organization members match the current filter.'),
      ).toBeInTheDocument();
    });
  });

  it('allows owner to edit organization profile with validation, add members, update roles, and remove members with confirmation', async () => {
    mockAuthenticatedUser('organization_owner', 'u1');

    const ownerMember = {
      id: 'm1',
      organizationId: 'o1',
      userId: 'u1',
      role: 'organization_owner',
      status: 'active',
      user: { id: 'u1', fullName: 'Abebe Bikila', email: 'abebe@example.com', accountStatus: 'active' },
      createdAt: '2026-12-01T10:00:00.000Z',
    };
    const dispatcherMember = {
      id: 'm2',
      organizationId: 'o1',
      userId: 'u2',
      role: 'dispatcher',
      status: 'active',
      user: { id: 'u2', fullName: 'Selam Dispatcher', email: 'selam@example.com', accountStatus: 'active' },
      invitedBy: { id: 'u1', fullName: 'Abebe Bikila' },
      createdAt: '2026-12-02T10:00:00.000Z',
    };
    const newlyAddedMember = {
      id: 'm3',
      organizationId: 'o1',
      userId: 'u3',
      role: 'operations_manager',
      status: 'active',
      user: { id: 'u3', fullName: 'Dawit Ops', email: 'dawit@example.com', accountStatus: 'active' },
      invitedBy: { id: 'u1', fullName: 'Abebe Bikila' },
      createdAt: '2026-12-06T12:00:00.000Z',
    };

    vi.spyOn(api, 'fetchOrganizationSettings').mockResolvedValue({
      organization: {
        id: 'o1',
        name: 'Awash Freight PLC',
        slug: 'awash-freight-plc',
        status: 'active',
        createdBy: { id: 'u1', fullName: 'Abebe Bikila' },
        createdAt: '2026-12-01T10:00:00.000Z',
      },
      role: 'organization_owner',
      activeMemberCount: 2,
    });

    const updateOrgSpy = vi
      .spyOn(api, 'updateOrganizationSettings')
      .mockRejectedValueOnce(new ApiError('Server rejected update.', { status: 400 }))
      .mockResolvedValueOnce({
        organization: {
          id: 'o1',
          name: 'Awash Global Logistics',
          slug: 'awash-freight-plc',
          status: 'active',
          createdBy: { id: 'u1', fullName: 'Abebe Bikila' },
          createdAt: '2026-12-01T10:00:00.000Z',
        },
      });

    vi.spyOn(api, 'fetchOrganizationMembers')
      .mockResolvedValueOnce({
        members: [ownerMember, dispatcherMember],
        activeOwnerCount: 1,
        pagination: { page: 1, limit: 20, total: 2, totalPages: 1, hasNextPage: false, hasPreviousPage: false },
      })
      .mockResolvedValueOnce({
        members: [ownerMember, dispatcherMember, newlyAddedMember],
        activeOwnerCount: 1,
        pagination: { page: 1, limit: 20, total: 3, totalPages: 1, hasNextPage: false, hasPreviousPage: false },
      })
      .mockResolvedValueOnce({
        members: [ownerMember, { ...dispatcherMember, role: 'organization_admin' }, newlyAddedMember],
        activeOwnerCount: 1,
        pagination: { page: 1, limit: 20, total: 3, totalPages: 1, hasNextPage: false, hasPreviousPage: false },
      })
      .mockResolvedValueOnce({
        members: [ownerMember, { ...dispatcherMember, role: 'organization_admin' }],
        activeOwnerCount: 1,
        pagination: { page: 1, limit: 20, total: 2, totalPages: 1, hasNextPage: false, hasPreviousPage: false },
      });

    const addMemberSpy = vi
      .spyOn(api, 'addOrganizationMember')
      .mockRejectedValueOnce(new ApiError('No registered user account was found with that email address.', { status: 404 }))
      .mockResolvedValueOnce({ member: newlyAddedMember });

    const updateRoleSpy = vi
      .spyOn(api, 'updateOrganizationMemberRole')
      .mockResolvedValueOnce({ member: { ...dispatcherMember, role: 'organization_admin' } });

    const removeMemberSpy = vi
      .spyOn(api, 'removeOrganizationMember')
      .mockResolvedValueOnce({ member: { ...newlyAddedMember, status: 'suspended' } });

    renderOrganizationPage();

    await waitFor(() => {
      expect(screen.getByText('Selam Dispatcher')).toBeInTheDocument();
    });

    // Owner edit organization name: validation + server error + success update
    fireEvent.click(screen.getByRole('button', { name: 'Edit Profile' }));
    fireEvent.change(screen.getByLabelText('Organization Name *'), { target: { value: 'A' } });
    fireEvent.click(screen.getByRole('button', { name: 'Save Changes' }));
    expect(screen.getByRole('alert')).toHaveTextContent(
      'Organization name must be between 2 and 120 characters.',
    );
    expect(updateOrgSpy).not.toHaveBeenCalled();

    fireEvent.change(screen.getByLabelText('Organization Name *'), {
      target: { value: 'Awash Global Logistics' },
    });
    fireEvent.click(screen.getByRole('button', { name: 'Save Changes' }));
    await waitFor(() => {
      expect(screen.getByRole('alert')).toHaveTextContent('Server rejected update.');
    });

    fireEvent.click(screen.getByRole('button', { name: 'Save Changes' }));
    await waitFor(() => {
      expect(screen.getByText('Organization profile updated.')).toBeInTheDocument();
      expect(screen.getAllByText('Awash Global Logistics').length).toBeGreaterThanOrEqual(2);
    });

    // Add member: client email validation -> API 404 error -> success
    fireEvent.change(screen.getByLabelText('User Email *'), { target: { value: 'bad-email' } });
    fireEvent.click(screen.getByRole('button', { name: 'Add Member' }));
    expect(screen.getByRole('alert')).toHaveTextContent(
      'Enter a valid registered user email address.',
    );

    fireEvent.change(screen.getByLabelText('User Email *'), {
      target: { value: 'dawit@example.com' },
    });
    fireEvent.change(screen.getByLabelText('Role *'), {
      target: { value: 'operations_manager' },
    });
    fireEvent.click(screen.getByRole('button', { name: 'Add Member' }));
    await waitFor(() => {
      expect(screen.getByRole('alert')).toHaveTextContent(
        'No registered user account was found with that email address.',
      );
    });

    fireEvent.click(screen.getByRole('button', { name: 'Add Member' }));
    await waitFor(() => {
      expect(addMemberSpy).toHaveBeenCalledWith({
        email: 'dawit@example.com',
        role: 'operations_manager',
      });
      expect(screen.getByText('Dawit Ops')).toBeInTheDocument();
    });

    // Role update on Selam Dispatcher -> organization_admin
    const selamRoleSelect = screen.getByLabelText('Role for Selam Dispatcher');
    fireEvent.change(selamRoleSelect, { target: { value: 'organization_admin' } });
    const selamRow = selamRoleSelect.closest('li');
    fireEvent.click(within(selamRow).getByRole('button', { name: 'Save Role' }));
    await waitFor(() => {
      expect(updateRoleSpy).toHaveBeenCalledWith('m2', { role: 'organization_admin' });
      expect(
        screen.getByText('Updated Selam Dispatcher role to Organization Admin.'),
      ).toBeInTheDocument();
    });

    // Remove Dawit Ops: cancel first, then confirm remove
    const teamRegion = screen.getByRole('region', { name: 'Team Members' });
    const dawitRow = within(teamRegion).getByText('Dawit Ops').closest('li');
    fireEvent.click(within(dawitRow).getByRole('button', { name: 'Remove' }));
    expect(within(dawitRow).getByText('Remove member?')).toBeInTheDocument();
    fireEvent.click(within(dawitRow).getByRole('button', { name: 'Cancel' }));
    expect(removeMemberSpy).not.toHaveBeenCalled();

    fireEvent.click(within(dawitRow).getByRole('button', { name: 'Remove' }));
    fireEvent.click(within(dawitRow).getByRole('button', { name: 'Confirm Remove' }));
    await waitFor(() => {
      expect(removeMemberSpy).toHaveBeenCalledWith('m3');
      expect(within(teamRegion).queryByText('Dawit Ops')).not.toBeInTheDocument();
    });

    // Owner row shows protected status and no Remove button
    const ownerRow = within(teamRegion).getByText('Abebe Bikila').closest('li');
    expect(within(ownerRow).getByText('Protected owner role')).toBeInTheDocument();
    expect(within(ownerRow).queryByRole('button', { name: 'Remove' })).not.toBeInTheDocument();
  });

  it('enforces admin role-assignment restrictions and read-only view for non-admin operational roles', async () => {
    // 1. Admin permissions: can edit profile & add operational roles, cannot assign/edit admin or owner
    mockAuthenticatedUser('organization_admin', 'u2');

    vi.spyOn(api, 'fetchOrganizationSettings').mockResolvedValue({
      organization: {
        id: 'o1',
        name: 'Awash Freight PLC',
        slug: 'awash-freight-plc',
        status: 'active',
        createdBy: { id: 'u1', fullName: 'Owner User' },
        createdAt: '2026-12-01T10:00:00.000Z',
      },
      role: 'organization_admin',
      activeMemberCount: 3,
    });

    vi.spyOn(api, 'fetchOrganizationMembers').mockResolvedValue({
      members: [
        {
          id: 'm1',
          organizationId: 'o1',
          userId: 'u1',
          role: 'organization_owner',
          status: 'active',
          user: { id: 'u1', fullName: 'Owner User', email: 'owner@example.com', accountStatus: 'active' },
          createdAt: '2026-12-01T10:00:00.000Z',
        },
        {
          id: 'm2',
          organizationId: 'o1',
          userId: 'u2',
          role: 'organization_admin',
          status: 'active',
          user: { id: 'u2', fullName: 'Admin Self', email: 'admin@example.com', accountStatus: 'active' },
          createdAt: '2026-12-02T10:00:00.000Z',
        },
        {
          id: 'm3',
          organizationId: 'o1',
          userId: 'u3',
          role: 'viewer',
          status: 'active',
          user: { id: 'u3', fullName: 'Line Viewer', email: 'viewer@example.com', accountStatus: 'active' },
          createdAt: '2026-12-03T10:00:00.000Z',
        },
      ],
      activeOwnerCount: 1,
      pagination: { page: 1, limit: 20, total: 3, totalPages: 1, hasNextPage: false, hasPreviousPage: false },
    });

    const { unmount } = renderOrganizationPage();

    await waitFor(() => {
      expect(screen.getByText('Line Viewer')).toBeInTheDocument();
      expect(screen.getByText('Admin Self')).toBeInTheDocument();
    });

    const teamRegion = screen.getByRole('region', { name: 'Team Members' });
    expect(within(teamRegion).getByText('Owner User')).toBeInTheDocument();

    const addRoleOptions = Array.from(screen.getByLabelText('Role *').querySelectorAll('option')).map(
      (opt) => opt.value,
    );
    expect(addRoleOptions).toEqual(['operations_manager', 'dispatcher', 'viewer']);
    expect(screen.queryByLabelText('Role for Owner User')).not.toBeInTheDocument();
    expect(screen.queryByLabelText('Role for Admin Self')).not.toBeInTheDocument();
    expect(screen.getByLabelText('Role for Line Viewer')).toBeInTheDocument();
    expect(within(screen.getByText('Admin Self').closest('li')).getByText('Owner-managed role')).toBeInTheDocument();

    unmount();
    vi.restoreAllMocks();

    // 2. Viewer read-only experience
    mockAuthenticatedUser('viewer', 'u3');
    vi.spyOn(api, 'fetchOrganizationSettings').mockResolvedValue({
      organization: {
        id: 'o1',
        name: 'Awash Freight PLC',
        slug: 'awash-freight-plc',
        status: 'active',
        createdBy: { id: 'u1', fullName: 'Owner User' },
        createdAt: '2026-12-01T10:00:00.000Z',
      },
      role: 'viewer',
      activeMemberCount: 1,
    });
    vi.spyOn(api, 'fetchOrganizationMembers').mockResolvedValue({
      members: [
        {
          id: 'm3',
          organizationId: 'o1',
          userId: 'u3',
          role: 'viewer',
          status: 'active',
          user: { id: 'u3', fullName: 'Line Viewer', email: 'viewer@example.com', accountStatus: 'active' },
          createdAt: '2026-12-03T10:00:00.000Z',
        },
      ],
      activeOwnerCount: 1,
      pagination: { page: 1, limit: 20, total: 1, totalPages: 1, hasNextPage: false, hasPreviousPage: false },
    });

    renderOrganizationPage();

    await waitFor(() => {
      expect(screen.getByText('Read-only access')).toBeInTheDocument();
      expect(screen.getByText('Line Viewer')).toBeInTheDocument();
    });
    expect(screen.queryByRole('button', { name: 'Edit Profile' })).not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Add Member' })).not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Remove' })).not.toBeInTheDocument();
  });
});
