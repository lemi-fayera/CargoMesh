import { Router } from 'express';
import { ASSIGNMENT_MANAGE_ROLES, ASSIGNMENT_READ_ROLES } from '../constants/roles.js';
import {
  cancelAssignmentHandler,
  createAssignmentHandler,
  getAssignmentHandler,
  listAssignmentsHandler,
} from '../controllers/assignment.controller.js';
import {
  requireAuth,
  requireOrganizationMembership,
  requireOrganizationRole,
} from '../middleware/auth.js';
import { requireCsrf } from '../middleware/csrf.js';

const assignmentRouter = Router();

assignmentRouter.use(requireAuth, requireOrganizationMembership);

assignmentRouter.get('/', requireOrganizationRole(...ASSIGNMENT_READ_ROLES), listAssignmentsHandler);

assignmentRouter.get(
  '/:assignmentId',
  requireOrganizationRole(...ASSIGNMENT_READ_ROLES),
  getAssignmentHandler,
);

assignmentRouter.post(
  '/',
  requireCsrf,
  requireOrganizationRole(...ASSIGNMENT_MANAGE_ROLES),
  createAssignmentHandler,
);

assignmentRouter.post(
  '/:assignmentId/cancel',
  requireCsrf,
  requireOrganizationRole(...ASSIGNMENT_MANAGE_ROLES),
  cancelAssignmentHandler,
);

export default assignmentRouter;
