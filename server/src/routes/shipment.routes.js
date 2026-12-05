import { Router } from 'express';
import {
  DOCUMENT_MANAGE_ROLES,
  DOCUMENT_READ_ROLES,
  QUOTATION_MANAGE_ROLES,
  QUOTATION_READ_ROLES,
  SHIPMENT_MANAGE_ROLES,
  SHIPMENT_READ_ROLES,
} from '../constants/roles.js';
import { listShipmentAssignmentsHandler } from '../controllers/assignment.controller.js';
import {
  listShipmentDocumentsHandler,
  uploadShipmentDocumentHandler,
} from '../controllers/document.controller.js';
import {
  createShipmentQuotationHandler,
  listShipmentQuotationsHandler,
} from '../controllers/quotation.controller.js';
import {
  confirmDeliveryHandler,
  confirmPickupHandler,
  createShipmentHandler,
  getShipmentHandler,
  listShipmentEventsHandler,
  listShipmentsHandler,
  markInTransitHandler,
  updateShipmentHandler,
  updateShipmentStatusHandler,
} from '../controllers/shipment.controller.js';
import {
  requireAuth,
  requireOrganizationMembership,
  requireOrganizationRole,
} from '../middleware/auth.js';
import { requireCsrf } from '../middleware/csrf.js';
import { parseSingleDocumentUpload } from '../middleware/upload.js';

const shipmentRouter = Router();

shipmentRouter.use(requireAuth, requireOrganizationMembership);

shipmentRouter.get('/', requireOrganizationRole(...SHIPMENT_READ_ROLES), listShipmentsHandler);

shipmentRouter.get(
  '/:shipmentId',
  requireOrganizationRole(...SHIPMENT_READ_ROLES),
  getShipmentHandler,
);

shipmentRouter.get(
  '/:shipmentId/assignments',
  requireOrganizationRole(...SHIPMENT_READ_ROLES),
  listShipmentAssignmentsHandler,
);

shipmentRouter.get(
  '/:shipmentId/events',
  requireOrganizationRole(...SHIPMENT_READ_ROLES),
  listShipmentEventsHandler,
);

shipmentRouter.get(
  '/:shipmentId/quotations',
  requireOrganizationRole(...QUOTATION_READ_ROLES),
  listShipmentQuotationsHandler,
);

shipmentRouter.post(
  '/:shipmentId/quotations',
  requireCsrf,
  requireOrganizationRole(...QUOTATION_MANAGE_ROLES),
  createShipmentQuotationHandler,
);

shipmentRouter.get(
  '/:shipmentId/documents',
  requireOrganizationRole(...DOCUMENT_READ_ROLES),
  listShipmentDocumentsHandler,
);

shipmentRouter.post(
  '/:shipmentId/documents',
  requireCsrf,
  requireOrganizationRole(...DOCUMENT_MANAGE_ROLES),
  parseSingleDocumentUpload,
  uploadShipmentDocumentHandler,
);

shipmentRouter.post(
  '/',
  requireCsrf,
  requireOrganizationRole(...SHIPMENT_MANAGE_ROLES),
  createShipmentHandler,
);

shipmentRouter.post(
  '/:shipmentId/pickup',
  requireCsrf,
  requireOrganizationRole(...SHIPMENT_MANAGE_ROLES),
  confirmPickupHandler,
);

shipmentRouter.post(
  '/:shipmentId/in-transit',
  requireCsrf,
  requireOrganizationRole(...SHIPMENT_MANAGE_ROLES),
  markInTransitHandler,
);

shipmentRouter.post(
  '/:shipmentId/deliver',
  requireCsrf,
  requireOrganizationRole(...SHIPMENT_MANAGE_ROLES),
  confirmDeliveryHandler,
);

shipmentRouter.patch(
  '/:shipmentId',
  requireCsrf,
  requireOrganizationRole(...SHIPMENT_MANAGE_ROLES),
  updateShipmentHandler,
);

shipmentRouter.patch(
  '/:shipmentId/status',
  requireCsrf,
  requireOrganizationRole(...SHIPMENT_MANAGE_ROLES),
  updateShipmentStatusHandler,
);

export default shipmentRouter;
