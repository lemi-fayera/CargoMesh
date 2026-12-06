import { useEffect, useState } from 'react';
import {
  canActorEditMemberRole,
  canActorRemoveMember,
  canManageTeamMembers,
  getAssignableRolesForActor,
  ORGANIZATION_ROLE_LABELS,
  ORGANIZATION_ROLE_OPTIONS,
  ORGANIZATION_ROLE_TONES,
} from '../../constants/roles.js';
import { StatusBadge } from '../StatusBadge.jsx';

const SIMPLE_EMAIL_REGEX = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

export function TeamMembersSection({
  members = [],
  pagination = { page: 1, totalPages: 1, total: 0, hasNextPage: false, hasPreviousPage: false },
  activeOwnerCount = 1,
  actorRole,
  actorUserId,
  status = 'loading',
  loadError = null,
  searchInput,
  roleFilter,
  onSearchInputChange,
  onSearchSubmit,
  onRoleFilterChange,
  onPageChange,
  onRetry,
  onAddMember,
  onUpdateMemberRole,
  onRemoveMember,
}) {
  const canManageTeam = canManageTeamMembers(actorRole);
  const assignableRoles = getAssignableRolesForActor(actorRole);
  const defaultAddRole = assignableRoles[assignableRoles.length - 1]?.value || 'viewer';

  const [emailInput, setEmailInput] = useState('');
  const [roleInput, setRoleInput] = useState(defaultAddRole);
  const [addValidationError, setAddValidationError] = useState(null);
  const [addServerError, setAddServerError] = useState(null);
  const [isAdding, setIsAdding] = useState(false);

  const [roleDrafts, setRoleDrafts] = useState({});
  const [mutatingMembershipId, setMutatingMembershipId] = useState(null);
  const [confirmingRemoveId, setConfirmingRemoveId] = useState(null);
  const [actionSuccess, setActionSuccess] = useState(null);
  const [actionError, setActionError] = useState(null);

  useEffect(() => {
    setRoleInput((prev) =>
      assignableRoles.some((option) => option.value === prev) ? prev : defaultAddRole,
    );
  }, [actorRole, defaultAddRole, assignableRoles]);

  useEffect(() => {
    const nextDrafts = {};
    for (const member of members) {
      nextDrafts[member.id] = member.role;
    }
    setRoleDrafts(nextDrafts);
    setConfirmingRemoveId((prev) =>
      prev && members.some((member) => member.id === prev) ? prev : null,
    );
  }, [members]);

  async function handleAddSubmit(event) {
    event.preventDefault();
    setAddValidationError(null);
    setAddServerError(null);
    setActionSuccess(null);
    setActionError(null);

    const normalizedEmail = emailInput.trim().toLowerCase();
    if (!normalizedEmail || !SIMPLE_EMAIL_REGEX.test(normalizedEmail)) {
      setAddValidationError('Enter a valid registered user email address.');
      return;
    }

    setIsAdding(true);
    try {
      const added = await onAddMember({ email: normalizedEmail, role: roleInput });
      setEmailInput('');
      setRoleInput(defaultAddRole);
      setActionSuccess(
        `Added ${added?.user?.fullName || normalizedEmail} as ${
          ORGANIZATION_ROLE_LABELS[roleInput] || roleInput
        }.`,
      );
    } catch (error) {
      setAddServerError(error?.message || 'Unable to add team member.');
    } finally {
      setIsAdding(false);
    }
  }

  async function handleSaveRole(member) {
    const nextRole = roleDrafts[member.id] || member.role;
    if (nextRole === member.role) {
      return;
    }
    setActionError(null);
    setActionSuccess(null);
    setMutatingMembershipId(member.id);
    try {
      await onUpdateMemberRole(member.id, { role: nextRole });
      setActionSuccess(
        `Updated ${member.user?.fullName || 'member'} role to ${
          ORGANIZATION_ROLE_LABELS[nextRole] || nextRole
        }.`,
      );
    } catch (error) {
      setRoleDrafts((prev) => ({ ...prev, [member.id]: member.role }));
      setActionError(error?.message || 'Unable to update member role.');
    } finally {
      setMutatingMembershipId(null);
    }
  }

  async function handleConfirmRemove(member) {
    setActionError(null);
    setActionSuccess(null);
    setMutatingMembershipId(member.id);
    try {
      await onRemoveMember(member.id);
      setConfirmingRemoveId(null);
      setActionSuccess(`Removed ${member.user?.fullName || 'member'} from the organization.`);
    } catch (error) {
      setActionError(error?.message || 'Unable to remove team member.');
    } finally {
      setMutatingMembershipId(null);
    }
  }

  return (
    <section
      aria-labelledby="team-members-heading"
      className="space-y-5 rounded-xl border border-slate-200 bg-white p-6 shadow-xs"
    >
      <div className="flex flex-col gap-2 sm:flex-row sm:items-center sm:justify-between">
        <div>
          <h2 id="team-members-heading" className="text-lg font-semibold text-slate-900">
            Team Members
          </h2>
          <p className="text-xs text-slate-600">
            Active members with access to this organization. Ownership transfer is disabled; the last
            active organization owner is protected.
          </p>
        </div>
        <span className="text-xs font-medium text-slate-500">
          {pagination.total} member{pagination.total === 1 ? '' : 's'} &bull; {activeOwnerCount}{' '}
          active owner{activeOwnerCount === 1 ? '' : 's'}
        </span>
      </div>

      {canManageTeam && (
        <form
          onSubmit={handleAddSubmit}
          noValidate
          className="space-y-3 rounded-lg border border-slate-200 bg-slate-50 p-4"
        >
          <div className="flex flex-wrap items-baseline justify-between gap-2">
            <h3 className="text-sm font-semibold text-slate-900">Add Existing Registered User</h3>
            <span className="text-[11px] text-slate-500">
              {actorRole === 'organization_owner'
                ? 'Owners can assign Admin, Operations Manager, Dispatcher, or Viewer.'
                : 'Admins can assign Operations Manager, Dispatcher, or Viewer.'}
            </span>
          </div>

          {(addValidationError || addServerError) && (
            <div
              role="alert"
              className="rounded-lg border border-rose-200 bg-rose-50 px-3 py-2 text-xs text-rose-800"
            >
              {addValidationError || addServerError}
            </div>
          )}

          <div className="grid gap-3 sm:grid-cols-12">
            <div className="sm:col-span-6">
              <label htmlFor="add-member-email" className="block text-xs font-medium text-slate-700">
                User Email *
              </label>
              <input
                id="add-member-email"
                type="email"
                value={emailInput}
                onChange={(event) => setEmailInput(event.target.value)}
                disabled={isAdding}
                placeholder="colleague@example.com"
                className="mt-1 w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm text-slate-900 focus:border-slate-900 focus:outline-none"
              />
            </div>

            <div className="sm:col-span-4">
              <label htmlFor="add-member-role" className="block text-xs font-medium text-slate-700">
                Role *
              </label>
              <select
                id="add-member-role"
                value={roleInput}
                onChange={(event) => setRoleInput(event.target.value)}
                disabled={isAdding}
                className="mt-1 w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm text-slate-900 focus:border-slate-900 focus:outline-none"
              >
                {assignableRoles.map((option) => (
                  <option key={option.value} value={option.value}>
                    {option.label}
                  </option>
                ))}
              </select>
            </div>

            <div className="flex items-end sm:col-span-2">
              <button
                type="submit"
                disabled={isAdding}
                className="w-full rounded-lg bg-slate-900 px-3 py-2 text-sm font-medium text-white transition hover:bg-slate-800 disabled:cursor-not-allowed disabled:opacity-60"
              >
                {isAdding ? 'Adding...' : 'Add Member'}
              </button>
            </div>
          </div>
        </form>
      )}

      {actionSuccess && (
        <div
          role="status"
          className="rounded-lg border border-emerald-200 bg-emerald-50 px-4 py-2.5 text-sm text-emerald-900"
        >
          {actionSuccess}
        </div>
      )}

      {actionError && (
        <div
          role="alert"
          className="rounded-lg border border-rose-200 bg-rose-50 px-4 py-2.5 text-sm text-rose-800"
        >
          {actionError}
        </div>
      )}

      <div className="flex flex-col gap-3 sm:flex-row">
        <form onSubmit={onSearchSubmit} className="flex flex-1 gap-2">
          <div className="flex-1">
            <label htmlFor="member-search" className="sr-only">
              Search team members by name or email
            </label>
            <input
              id="member-search"
              type="search"
              value={searchInput}
              onChange={(event) => onSearchInputChange(event.target.value)}
              placeholder="Search team members by name or email..."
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
          <label htmlFor="member-role-filter" className="sr-only">
            Filter members by role
          </label>
          <select
            id="member-role-filter"
            value={roleFilter}
            onChange={(event) => onRoleFilterChange(event.target.value)}
            className="w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm text-slate-700 focus:border-slate-900 focus:outline-none sm:w-52"
          >
            <option value="all">All Roles</option>
            {ORGANIZATION_ROLE_OPTIONS.map((option) => (
              <option key={option.value} value={option.value}>
                {option.label}
              </option>
            ))}
          </select>
        </div>
      </div>

      {status === 'loading' ? (
        <p role="status" className="py-6 text-center text-sm text-slate-600">
          Loading team members...
        </p>
      ) : status === 'error' ? (
        <div
          role="alert"
          className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-rose-200 bg-rose-50 px-4 py-3 text-sm text-rose-800"
        >
          <span>{loadError || 'Unable to load team members.'}</span>
          <button
            type="button"
            onClick={onRetry}
            className="font-medium underline underline-offset-2"
          >
            Retry
          </button>
        </div>
      ) : members.length === 0 ? (
        <p className="rounded-lg border border-dashed border-slate-300 px-4 py-8 text-center text-sm text-slate-500">
          No active organization members match the current filter.
        </p>
      ) : (
        <ul className="divide-y divide-slate-200 rounded-lg border border-slate-200">
          {members.map((member) => {
            const isSelf = actorUserId && String(member.userId) === String(actorUserId);
            const canEditRole = canActorEditMemberRole(actorRole, member);
            const canRemove = canActorRemoveMember(actorRole, member, actorUserId);
            const isRowMutating = mutatingMembershipId === member.id;
            const draftRole = roleDrafts[member.id] || member.role;
            const isOwnerRow = member.role === 'organization_owner';

            return (
              <li
                key={member.id}
                className="flex flex-col gap-3 p-4 sm:flex-row sm:items-center sm:justify-between"
              >
                <div className="min-w-0 space-y-1">
                  <div className="flex flex-wrap items-center gap-2">
                    <span className="truncate text-sm font-semibold text-slate-900">
                      {member.user?.fullName || 'Unknown User'}
                    </span>
                    {isSelf && <StatusBadge tone="neutral" label="You" />}
                    <StatusBadge
                      tone={ORGANIZATION_ROLE_TONES[member.role] || 'neutral'}
                      label={ORGANIZATION_ROLE_LABELS[member.role] || member.role}
                    />
                  </div>
                  <p className="truncate text-xs text-slate-600">{member.user?.email || '—'}</p>
                  <p className="text-[11px] text-slate-500">
                    Joined {member.createdAt ? new Date(member.createdAt).toLocaleDateString() : '—'}
                    {member.invitedBy?.fullName ? ` • Added by ${member.invitedBy.fullName}` : ''}
                  </p>
                </div>

                <div className="flex flex-wrap items-center gap-2">
                  {canEditRole ? (
                    <>
                      <label htmlFor={`role-select-${member.id}`} className="sr-only">
                        Role for {member.user?.fullName || member.user?.email}
                      </label>
                      <select
                        id={`role-select-${member.id}`}
                        aria-label={`Role for ${member.user?.fullName || member.user?.email}`}
                        value={draftRole}
                        onChange={(event) =>
                          setRoleDrafts((prev) => ({
                            ...prev,
                            [member.id]: event.target.value,
                          }))
                        }
                        disabled={isRowMutating}
                        className="rounded-lg border border-slate-300 bg-white px-2.5 py-1.5 text-xs text-slate-900 focus:border-slate-900 focus:outline-none"
                      >
                        {assignableRoles.map((option) => (
                          <option key={option.value} value={option.value}>
                            {option.label}
                          </option>
                        ))}
                      </select>
                      <button
                        type="button"
                        onClick={() => handleSaveRole(member)}
                        disabled={isRowMutating || draftRole === member.role}
                        className="rounded-lg border border-slate-300 bg-white px-2.5 py-1.5 text-xs font-medium text-slate-700 hover:bg-slate-50 disabled:cursor-not-allowed disabled:opacity-50"
                      >
                        {isRowMutating ? 'Saving...' : 'Save Role'}
                      </button>
                    </>
                  ) : canManageTeam ? (
                    <span className="text-xs text-slate-500">
                      {isOwnerRow ? 'Protected owner role' : 'Owner-managed role'}
                    </span>
                  ) : null}

                  {canRemove &&
                    (confirmingRemoveId === member.id ? (
                      <div
                        role="region"
                        aria-label={`Confirm removal of ${member.user?.fullName || 'member'}`}
                        className="flex items-center gap-1.5 rounded-lg border border-rose-200 bg-rose-50 px-2.5 py-1"
                      >
                        <span className="text-xs font-medium text-rose-800">Remove member?</span>
                        <button
                          type="button"
                          onClick={() => handleConfirmRemove(member)}
                          disabled={isRowMutating}
                          className="rounded bg-rose-700 px-2 py-1 text-xs font-medium text-white hover:bg-rose-800 disabled:opacity-60"
                        >
                          Confirm Remove
                        </button>
                        <button
                          type="button"
                          onClick={() => setConfirmingRemoveId(null)}
                          disabled={isRowMutating}
                          className="rounded border border-slate-300 bg-white px-2 py-1 text-xs font-medium text-slate-700 hover:bg-slate-50"
                        >
                          Cancel
                        </button>
                      </div>
                    ) : (
                      <button
                        type="button"
                        onClick={() => setConfirmingRemoveId(member.id)}
                        disabled={isRowMutating}
                        className="rounded-lg border border-rose-200 bg-white px-2.5 py-1.5 text-xs font-medium text-rose-700 hover:bg-rose-50 disabled:opacity-50"
                      >
                        Remove
                      </button>
                    ))}
                </div>
              </li>
            );
          })}
        </ul>
      )}

      {pagination && pagination.totalPages > 1 && (
        <div className="flex items-center justify-between pt-1 text-xs text-slate-600">
          <span>
            Page {pagination.page} of {pagination.totalPages}
          </span>
          <div className="flex gap-2">
            <button
              type="button"
              onClick={() => onPageChange(Math.max(1, pagination.page - 1))}
              disabled={!pagination.hasPreviousPage}
              className="rounded-lg border border-slate-300 bg-white px-3 py-1.5 font-medium text-slate-700 hover:bg-slate-50 disabled:cursor-not-allowed disabled:opacity-50"
            >
              Previous
            </button>
            <button
              type="button"
              onClick={() => onPageChange(pagination.page + 1)}
              disabled={!pagination.hasNextPage}
              className="rounded-lg border border-slate-300 bg-white px-3 py-1.5 font-medium text-slate-700 hover:bg-slate-50 disabled:cursor-not-allowed disabled:opacity-50"
            >
              Next
            </button>
          </div>
        </div>
      )}
    </section>
  );
}
