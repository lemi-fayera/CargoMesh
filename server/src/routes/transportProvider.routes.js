import { Router } from 'express';
import { PROVIDER_MANAGE_ROLES, PROVIDER_READ_ROLES } from '../constants/roles.js';
import {
  createProvider,
  getProvider,
  listProviders,
  updateProvider,
  updateProviderStatus,
} from '../controllers/transportProvider.controller.js';
import { listProviderDriversHandler } from '../controllers/driver.controller.js';
import { listProviderVehiclesHandler } from '../controllers/vehicle.controller.js';
import {
  requireAuth,
  requireOrganizationMembership,
  requireOrganizationRole,
} from '../middleware/auth.js';
import { requireCsrf } from '../middleware/csrf.js';

const transportProviderRouter = Router();

transportProviderRouter.use(requireAuth, requireOrganizationMembership);

transportProviderRouter.get(
  '/',
  requireOrganizationRole(...PROVIDER_READ_ROLES),
  listProviders,
);

transportProviderRouter.get(
  '/:providerId',
  requireOrganizationRole(...PROVIDER_READ_ROLES),
  getProvider,
);

transportProviderRouter.get(
  '/:providerId/vehicles',
  requireOrganizationRole(...PROVIDER_READ_ROLES),
  listProviderVehiclesHandler,
);

transportProviderRouter.get(
  '/:providerId/drivers',
  requireOrganizationRole(...PROVIDER_READ_ROLES),
  listProviderDriversHandler,
);

transportProviderRouter.post(
  '/',
  requireCsrf,
  requireOrganizationRole(...PROVIDER_MANAGE_ROLES),
  createProvider,
);

transportProviderRouter.patch(
  '/:providerId',
  requireCsrf,
  requireOrganizationRole(...PROVIDER_MANAGE_ROLES),
  updateProvider,
);

transportProviderRouter.patch(
  '/:providerId/status',
  requireCsrf,
  requireOrganizationRole(...PROVIDER_MANAGE_ROLES),
  updateProviderStatus,
);

export default transportProviderRouter;
