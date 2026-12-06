import { Router } from 'express';
import {
  ORGANIZATION_SETTINGS_MANAGE_ROLES,
  ORGANIZATION_SETTINGS_READ_ROLES,
  ORGANIZATION_TEAM_MANAGE_ROLES,
  ORGANIZATION_TEAM_READ_ROLES,
} from '../constants/roles.js';
import {
  addOrganizationMemberHandler,
  getCurrentOrganization,
  getOrganizationHandler,
  listOrganizationMembersHandler,
  removeOrganizationMemberHandler,
  updateOrganizationHandler,
  updateOrganizationMemberRoleHandler,
} from '../controllers/organization.controller.js';
import {
  requireAuth,
  requireOrganizationMembership,
  requireOrganizationRole,
} from '../middleware/auth.js';
import { requireCsrf } from '../middleware/csrf.js';

const organizationRouter = Router();

organizationRouter.use(requireAuth, requireOrganizationMembership);

organizationRouter.get('/current', getCurrentOrganization);

organizationRouter.get(
  '/',
  requireOrganizationRole(...ORGANIZATION_SETTINGS_READ_ROLES),
  getOrganizationHandler,
);
organizationRouter.patch(
  '/',
  requireCsrf,
  requireOrganizationRole(...ORGANIZATION_SETTINGS_MANAGE_ROLES),
  updateOrganizationHandler,
);

organizationRouter.get(
  '/members',
  requireOrganizationRole(...ORGANIZATION_TEAM_READ_ROLES),
  listOrganizationMembersHandler,
);
organizationRouter.post(
  '/members',
  requireCsrf,
  requireOrganizationRole(...ORGANIZATION_TEAM_MANAGE_ROLES),
  addOrganizationMemberHandler,
);
organizationRouter.patch(
  '/members/:membershipId',
  requireCsrf,
  requireOrganizationRole(...ORGANIZATION_TEAM_MANAGE_ROLES),
  updateOrganizationMemberRoleHandler,
);
organizationRouter.delete(
  '/members/:membershipId',
  requireCsrf,
  requireOrganizationRole(...ORGANIZATION_TEAM_MANAGE_ROLES),
  removeOrganizationMemberHandler,
);

export default organizationRouter;
