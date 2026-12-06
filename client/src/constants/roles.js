export const ORGANIZATION_ROLE_OPTIONS = [
  { value: 'organization_owner', label: 'Organization Owner' },
  { value: 'organization_admin', label: 'Organization Admin' },
  { value: 'operations_manager', label: 'Operations Manager' },
  { value: 'dispatcher', label: 'Dispatcher' },
  { value: 'viewer', label: 'Viewer' },
];

export const ORGANIZATION_ROLE_LABELS = {
  organization_owner: 'Organization Owner',
  organization_admin: 'Organization Admin',
  operations_manager: 'Operations Manager',
  dispatcher: 'Dispatcher',
  viewer: 'Viewer',
};

export const ORGANIZATION_ROLE_TONES = {
  organization_owner: 'success',
  organization_admin: 'warning',
  operations_manager: 'neutral',
  dispatcher: 'neutral',
  viewer: 'neutral',
};

const OWNER_ASSIGNABLE_ROLES = [
  'organization_admin',
  'operations_manager',
  'dispatcher',
  'viewer',
];

const ADMIN_ASSIGNABLE_ROLES = ['operations_manager', 'dispatcher', 'viewer'];

export function canManageOrganizationSettings(role) {
  return role === 'organization_owner' || role === 'organization_admin';
}

export function canManageTeamMembers(role) {
  return role === 'organization_owner' || role === 'organization_admin';
}

export function getAssignableRolesForActor(actorRole) {
  if (actorRole === 'organization_owner') {
    return OWNER_ASSIGNABLE_ROLES.map((value) => ({
      value,
      label: ORGANIZATION_ROLE_LABELS[value],
    }));
  }
  if (actorRole === 'organization_admin') {
    return ADMIN_ASSIGNABLE_ROLES.map((value) => ({
      value,
      label: ORGANIZATION_ROLE_LABELS[value],
    }));
  }
  return [];
}

export function canActorEditMemberRole(actorRole, targetMember) {
  if (!canManageTeamMembers(actorRole) || !targetMember) {
    return false;
  }
  if (targetMember.role === 'organization_owner') {
    return false;
  }
  if (actorRole === 'organization_admin' && targetMember.role === 'organization_admin') {
    return false;
  }
  return true;
}

export function canActorRemoveMember(actorRole, targetMember, actorUserId) {
  if (!canManageTeamMembers(actorRole) || !targetMember) {
    return false;
  }
  if (targetMember.role === 'organization_owner') {
    return false;
  }
  if (actorUserId && String(targetMember.userId) === String(actorUserId)) {
    return false;
  }
  if (actorRole === 'organization_admin' && targetMember.role === 'organization_admin') {
    return false;
  }
  return true;
}
