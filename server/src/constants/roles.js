export const ORGANIZATION_ROLES = Object.freeze([
  'organization_owner',
  'organization_admin',
  'operations_manager',
  'dispatcher',
  'viewer',
]);

export const ACCOUNT_STATUSES = Object.freeze(['active', 'suspended', 'pending']);

export const ORGANIZATION_STATUSES = Object.freeze(['active', 'inactive', 'suspended']);

export const MEMBERSHIP_STATUSES = Object.freeze(['active', 'invited', 'suspended']);

export const ROLE_LABELS = Object.freeze({
  organization_owner: 'Organization Owner',
  organization_admin: 'Organization Admin',
  operations_manager: 'Operations Manager',
  dispatcher: 'Dispatcher',
  viewer: 'Viewer',
});

export const PROVIDER_STATUSES = Object.freeze(['active', 'inactive']);

export const PROVIDER_READ_ROLES = ORGANIZATION_ROLES;

export const PROVIDER_MANAGE_ROLES = Object.freeze([
  'organization_owner',
  'organization_admin',
  'operations_manager',
]);

export const VEHICLE_READ_ROLES = PROVIDER_READ_ROLES;

export const VEHICLE_MANAGE_ROLES = PROVIDER_MANAGE_ROLES;

export const DRIVER_READ_ROLES = PROVIDER_READ_ROLES;

export const DRIVER_MANAGE_ROLES = PROVIDER_MANAGE_ROLES;

export const SHIPMENT_READ_ROLES = ORGANIZATION_ROLES;

export const SHIPMENT_MANAGE_ROLES = Object.freeze([
  'organization_owner',
  'organization_admin',
  'operations_manager',
  'dispatcher',
]);

export const ASSIGNMENT_READ_ROLES = ORGANIZATION_ROLES;

export const ASSIGNMENT_MANAGE_ROLES = SHIPMENT_MANAGE_ROLES;

export const QUOTATION_READ_ROLES = ORGANIZATION_ROLES;

export const QUOTATION_MANAGE_ROLES = SHIPMENT_MANAGE_ROLES;

export const DOCUMENT_READ_ROLES = ORGANIZATION_ROLES;

export const DOCUMENT_MANAGE_ROLES = SHIPMENT_MANAGE_ROLES;

export const DASHBOARD_READ_ROLES = ORGANIZATION_ROLES;

export const NOTIFICATION_READ_ROLES = ORGANIZATION_ROLES;

export const ORGANIZATION_SETTINGS_READ_ROLES = ORGANIZATION_ROLES;

export const ORGANIZATION_SETTINGS_MANAGE_ROLES = Object.freeze([
  'organization_owner',
  'organization_admin',
]);

export const ORGANIZATION_TEAM_READ_ROLES = ORGANIZATION_ROLES;

export const ORGANIZATION_TEAM_MANAGE_ROLES = Object.freeze([
  'organization_owner',
  'organization_admin',
]);

export const OWNER_ASSIGNABLE_MEMBER_ROLES = Object.freeze([
  'organization_admin',
  'operations_manager',
  'dispatcher',
  'viewer',
]);

export const ADMIN_ASSIGNABLE_MEMBER_ROLES = Object.freeze([
  'operations_manager',
  'dispatcher',
  'viewer',
]);
