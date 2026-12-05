import { Router } from 'express';
import { QUOTATION_MANAGE_ROLES, QUOTATION_READ_ROLES } from '../constants/roles.js';
import {
  getQuotationHandler,
  rejectQuotationHandler,
  selectQuotationHandler,
  submitQuotationHandler,
  updateQuotationHandler,
  withdrawQuotationHandler,
} from '../controllers/quotation.controller.js';
import {
  requireAuth,
  requireOrganizationMembership,
  requireOrganizationRole,
} from '../middleware/auth.js';
import { requireCsrf } from '../middleware/csrf.js';

const quotationRouter = Router();

quotationRouter.use(requireAuth, requireOrganizationMembership);

quotationRouter.get(
  '/:quotationId',
  requireOrganizationRole(...QUOTATION_READ_ROLES),
  getQuotationHandler,
);

quotationRouter.patch(
  '/:quotationId',
  requireCsrf,
  requireOrganizationRole(...QUOTATION_MANAGE_ROLES),
  updateQuotationHandler,
);

quotationRouter.post(
  '/:quotationId/submit',
  requireCsrf,
  requireOrganizationRole(...QUOTATION_MANAGE_ROLES),
  submitQuotationHandler,
);

quotationRouter.post(
  '/:quotationId/select',
  requireCsrf,
  requireOrganizationRole(...QUOTATION_MANAGE_ROLES),
  selectQuotationHandler,
);

quotationRouter.post(
  '/:quotationId/reject',
  requireCsrf,
  requireOrganizationRole(...QUOTATION_MANAGE_ROLES),
  rejectQuotationHandler,
);

quotationRouter.post(
  '/:quotationId/withdraw',
  requireCsrf,
  requireOrganizationRole(...QUOTATION_MANAGE_ROLES),
  withdrawQuotationHandler,
);

export default quotationRouter;
