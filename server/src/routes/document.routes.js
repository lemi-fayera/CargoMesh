import { Router } from 'express';
import { DOCUMENT_READ_ROLES } from '../constants/roles.js';
import { downloadDocumentHandler } from '../controllers/document.controller.js';
import {
  requireAuth,
  requireOrganizationMembership,
  requireOrganizationRole,
} from '../middleware/auth.js';

const documentRouter = Router();

documentRouter.use(requireAuth, requireOrganizationMembership);

documentRouter.get(
  '/:documentId/download',
  requireOrganizationRole(...DOCUMENT_READ_ROLES),
  downloadDocumentHandler,
);

export default documentRouter;
