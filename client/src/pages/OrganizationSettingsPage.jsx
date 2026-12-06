import { useCallback, useEffect, useState } from 'react';
import { Layout } from '../components/Layout.jsx';
import { OrganizationProfileCard } from '../components/organization/OrganizationProfileCard.jsx';
import { TeamMembersSection } from '../components/organization/TeamMembersSection.jsx';
import { useAuth } from '../context/AuthContext.jsx';
import {
  addOrganizationMember,
  fetchOrganizationMembers,
  fetchOrganizationSettings,
  removeOrganizationMember,
  updateOrganizationMemberRole,
  updateOrganizationSettings,
} from '../services/api.js';

const PAGE_LIMIT = 20;

export function OrganizationSettingsPage() {
  const { user, membership, organization: authOrg, updateOrganization } = useAuth();
  const actorRole = membership?.role;

  const [orgState, setOrgState] = useState({
    status: 'loading',
    organization: authOrg || null,
    activeMemberCount: 0,
    error: null,
  });

  const [searchInput, setSearchInput] = useState('');
  const [appliedSearch, setAppliedSearch] = useState('');
  const [roleFilter, setRoleFilter] = useState('all');
  const [page, setPage] = useState(1);

  const [teamState, setTeamState] = useState({
    status: 'loading',
    members: [],
    activeOwnerCount: 1,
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

  const loadOrganization = useCallback(async (signal, { silent = false } = {}) => {
    if (!silent) {
      setOrgState((prev) => ({ ...prev, status: 'loading', error: null }));
    }
    try {
      const data = await fetchOrganizationSettings({ signal });
      setOrgState({
        status: 'success',
        organization: data?.organization || null,
        activeMemberCount: data?.activeMemberCount ?? 0,
        error: null,
      });
      if (data?.organization) {
        updateOrganization(data.organization);
      }
    } catch (error) {
      if (error?.name === 'AbortError') {
        return;
      }
      if (!silent) {
        setOrgState((prev) => ({
          ...prev,
          status: 'error',
          error: error?.message || 'Unable to load organization details.',
        }));
      }
    }
  }, [updateOrganization]);

  const loadMembers = useCallback(
    async ({ signal, targetPage = page, search = appliedSearch, role = roleFilter } = {}) => {
      setTeamState((prev) => ({ ...prev, status: 'loading', error: null }));
      try {
        const data = await fetchOrganizationMembers(
          {
            search,
            role,
            page: targetPage,
            limit: PAGE_LIMIT,
          },
          { signal },
        );
        setTeamState({
          status: 'success',
          members: Array.isArray(data?.members) ? data.members : [],
          activeOwnerCount: data?.activeOwnerCount ?? 1,
          pagination: data?.pagination || {
            page: targetPage,
            limit: PAGE_LIMIT,
            total: 0,
            totalPages: 1,
            hasNextPage: false,
            hasPreviousPage: false,
          },
          error: null,
        });
      } catch (error) {
        if (error?.name === 'AbortError') {
          return;
        }
        setTeamState((prev) => ({
          ...prev,
          status: 'error',
          error: error?.message || 'Unable to load team members.',
        }));
      }
    },
    [appliedSearch, page, roleFilter],
  );

  useEffect(() => {
    const controller = new AbortController();
    loadOrganization(controller.signal);
    return () => controller.abort();
  }, [loadOrganization]);

  useEffect(() => {
    const controller = new AbortController();
    loadMembers({ signal: controller.signal });
    return () => controller.abort();
  }, [loadMembers]);

  async function handleSaveProfile(payload) {
    const data = await updateOrganizationSettings(payload);
    if (data?.organization) {
      setOrgState((prev) => ({
        ...prev,
        organization: data.organization,
      }));
      updateOrganization(data.organization);
    }
    return data;
  }

  async function handleAddMember(payload) {
    const data = await addOrganizationMember(payload);
    setPage(1);
    await Promise.all([
      loadMembers({ targetPage: 1 }),
      loadOrganization(undefined, { silent: true }),
    ]);
    return data?.member;
  }

  async function handleUpdateMemberRole(membershipId, payload) {
    const data = await updateOrganizationMemberRole(membershipId, payload);
    await loadMembers();
    return data?.member;
  }

  async function handleRemoveMember(membershipId) {
    const data = await removeOrganizationMember(membershipId);
    await Promise.all([
      loadMembers(),
      loadOrganization(undefined, { silent: true }),
    ]);
    return data?.member;
  }

  function handleSearchSubmit(event) {
    event.preventDefault();
    setPage(1);
    setAppliedSearch(searchInput.trim());
  }

  return (
    <Layout>
      <div className="space-y-6">
        <OrganizationProfileCard
          organization={orgState.organization}
          activeMemberCount={orgState.activeMemberCount}
          actorRole={actorRole}
          status={orgState.status}
          loadError={orgState.error}
          onRetry={() => loadOrganization()}
          onSaveProfile={handleSaveProfile}
        />

        <TeamMembersSection
          members={teamState.members}
          pagination={teamState.pagination}
          activeOwnerCount={teamState.activeOwnerCount}
          actorRole={actorRole}
          actorUserId={user?.id}
          status={teamState.status}
          loadError={teamState.error}
          searchInput={searchInput}
          roleFilter={roleFilter}
          onSearchInputChange={setSearchInput}
          onSearchSubmit={handleSearchSubmit}
          onRoleFilterChange={(nextRole) => {
            setPage(1);
            setRoleFilter(nextRole);
          }}
          onPageChange={setPage}
          onRetry={() => loadMembers()}
          onAddMember={handleAddMember}
          onUpdateMemberRole={handleUpdateMemberRole}
          onRemoveMember={handleRemoveMember}
        />
      </div>
    </Layout>
  );
}
