import { Router } from 'express';
import { getCurrentOrganization } from '../controllers/organization.controller.js';
import { requireAuth, requireOrganizationMembership } from '../middleware/auth.js';

const organizationRouter = Router();

organizationRouter.get('/current', requireAuth, requireOrganizationMembership, getCurrentOrganization);

export default organizationRouter;
