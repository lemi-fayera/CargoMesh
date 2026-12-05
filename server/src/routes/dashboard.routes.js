import { Router } from 'express';
import { DASHBOARD_READ_ROLES } from '../constants/roles.js';
import { getDashboardOverviewHandler } from '../controllers/dashboard.controller.js';
import {
  requireAuth,
  requireOrganizationMembership,
  requireOrganizationRole,
} from '../middleware/auth.js';

const dashboardRouter = Router();

dashboardRouter.use(requireAuth, requireOrganizationMembership);

dashboardRouter.get(
  '/overview',
  requireOrganizationRole(...DASHBOARD_READ_ROLES),
  getDashboardOverviewHandler,
);

export default dashboardRouter;
