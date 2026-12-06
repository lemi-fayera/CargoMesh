import { Router } from 'express';
import { NOTIFICATION_READ_ROLES } from '../constants/roles.js';
import {
  listNotificationsHandler,
  markAllNotificationsReadHandler,
  markNotificationReadHandler,
  unreadNotificationCountHandler,
} from '../controllers/notification.controller.js';
import {
  requireAuth,
  requireOrganizationMembership,
  requireOrganizationRole,
} from '../middleware/auth.js';
import { requireCsrf } from '../middleware/csrf.js';

const notificationRouter = Router();

notificationRouter.use(
  requireAuth,
  requireOrganizationMembership,
  requireOrganizationRole(...NOTIFICATION_READ_ROLES),
);

notificationRouter.get('/', listNotificationsHandler);
notificationRouter.get('/unread-count', unreadNotificationCountHandler);
notificationRouter.patch('/read-all', requireCsrf, markAllNotificationsReadHandler);
notificationRouter.patch('/:notificationId/read', requireCsrf, markNotificationReadHandler);

export default notificationRouter;
