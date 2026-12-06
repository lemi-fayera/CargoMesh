import { Router } from 'express';
import { createAuthRouter } from './auth.routes.js';
import healthRouter from './health.routes.js';
import organizationRouter from './organization.routes.js';
import transportProviderRouter from './transportProvider.routes.js';
import vehicleRouter from './vehicle.routes.js';
import assignmentRouter from './assignment.routes.js';
import dashboardRouter from './dashboard.routes.js';
import documentRouter from './document.routes.js';
import driverRouter from './driver.routes.js';
import notificationRouter from './notification.routes.js';
import quotationRouter from './quotation.routes.js';
import shipmentRouter from './shipment.routes.js';

export function createApiV1Router({
  bcryptWorkFactor,
  nodeEnv = 'development',
  enableRateLimiting = true,
} = {}) {
  const apiV1Router = Router();

  apiV1Router.use('/health', healthRouter);
  apiV1Router.use(
    '/auth',
    createAuthRouter({ bcryptWorkFactor, nodeEnv, enableRateLimiting }),
  );
  apiV1Router.use('/organizations', organizationRouter);
  apiV1Router.use('/organization', organizationRouter);
  apiV1Router.use('/transport-providers', transportProviderRouter);
  apiV1Router.use('/vehicles', vehicleRouter);
  apiV1Router.use('/drivers', driverRouter);
  apiV1Router.use('/shipments', shipmentRouter);
  apiV1Router.use('/assignments', assignmentRouter);
  apiV1Router.use('/quotations', quotationRouter);
  apiV1Router.use('/documents', documentRouter);
  apiV1Router.use('/dashboard', dashboardRouter);
  apiV1Router.use('/notifications', notificationRouter);

  return apiV1Router;
}
