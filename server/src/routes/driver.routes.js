import { Router } from 'express';
import { DRIVER_MANAGE_ROLES, DRIVER_READ_ROLES } from '../constants/roles.js';
import {
  createDriverHandler,
  getDriverHandler,
  listDriversHandler,
  updateDriverHandler,
  updateDriverStatusHandler,
} from '../controllers/driver.controller.js';
import {
  requireAuth,
  requireOrganizationMembership,
  requireOrganizationRole,
} from '../middleware/auth.js';
import { requireCsrf } from '../middleware/csrf.js';

const driverRouter = Router();

driverRouter.use(requireAuth, requireOrganizationMembership);

driverRouter.get('/', requireOrganizationRole(...DRIVER_READ_ROLES), listDriversHandler);

driverRouter.get(
  '/:driverId',
  requireOrganizationRole(...DRIVER_READ_ROLES),
  getDriverHandler,
);

driverRouter.post(
  '/',
  requireCsrf,
  requireOrganizationRole(...DRIVER_MANAGE_ROLES),
  createDriverHandler,
);

driverRouter.patch(
  '/:driverId',
  requireCsrf,
  requireOrganizationRole(...DRIVER_MANAGE_ROLES),
  updateDriverHandler,
);

driverRouter.patch(
  '/:driverId/status',
  requireCsrf,
  requireOrganizationRole(...DRIVER_MANAGE_ROLES),
  updateDriverStatusHandler,
);

export default driverRouter;
