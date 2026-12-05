import { Router } from 'express';
import { VEHICLE_MANAGE_ROLES, VEHICLE_READ_ROLES } from '../constants/roles.js';
import {
  createVehicleHandler,
  getVehicleHandler,
  listVehiclesHandler,
  updateVehicleHandler,
  updateVehicleStatusHandler,
} from '../controllers/vehicle.controller.js';
import {
  requireAuth,
  requireOrganizationMembership,
  requireOrganizationRole,
} from '../middleware/auth.js';
import { requireCsrf } from '../middleware/csrf.js';

const vehicleRouter = Router();

vehicleRouter.use(requireAuth, requireOrganizationMembership);

vehicleRouter.get('/', requireOrganizationRole(...VEHICLE_READ_ROLES), listVehiclesHandler);

vehicleRouter.get(
  '/:vehicleId',
  requireOrganizationRole(...VEHICLE_READ_ROLES),
  getVehicleHandler,
);

vehicleRouter.post(
  '/',
  requireCsrf,
  requireOrganizationRole(...VEHICLE_MANAGE_ROLES),
  createVehicleHandler,
);

vehicleRouter.patch(
  '/:vehicleId',
  requireCsrf,
  requireOrganizationRole(...VEHICLE_MANAGE_ROLES),
  updateVehicleHandler,
);

vehicleRouter.patch(
  '/:vehicleId/status',
  requireCsrf,
  requireOrganizationRole(...VEHICLE_MANAGE_ROLES),
  updateVehicleStatusHandler,
);

export default vehicleRouter;
