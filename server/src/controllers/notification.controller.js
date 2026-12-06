import {
  getUnreadNotificationCount,
  listUserNotifications,
  markAllNotificationsAsRead,
  markNotificationAsRead,
} from '../services/notification.service.js';

export async function listNotificationsHandler(req, res, next) {
  try {
    const result = await listUserNotifications({
      organizationId: req.auth.organizationId,
      recipientUserId: req.auth.user._id,
      query: req.query,
    });
    res.status(200).json(result);
  } catch (error) {
    next(error);
  }
}

export async function unreadNotificationCountHandler(req, res, next) {
  try {
    const result = await getUnreadNotificationCount({
      organizationId: req.auth.organizationId,
      recipientUserId: req.auth.user._id,
    });
    res.status(200).json(result);
  } catch (error) {
    next(error);
  }
}

export async function markNotificationReadHandler(req, res, next) {
  try {
    const result = await markNotificationAsRead({
      organizationId: req.auth.organizationId,
      recipientUserId: req.auth.user._id,
      notificationId: req.params.notificationId,
    });
    res.status(200).json(result);
  } catch (error) {
    next(error);
  }
}

export async function markAllNotificationsReadHandler(req, res, next) {
  try {
    const result = await markAllNotificationsAsRead({
      organizationId: req.auth.organizationId,
      recipientUserId: req.auth.user._id,
    });
    res.status(200).json(result);
  } catch (error) {
    next(error);
  }
}
