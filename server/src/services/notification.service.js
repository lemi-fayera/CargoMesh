import mongoose from 'mongoose';
import {
  MAX_NOTIFICATION_MESSAGE_LENGTH,
  MAX_NOTIFICATION_TITLE_LENGTH,
  NOTIFICATION_RESOURCE_TYPES,
  NOTIFICATION_TYPES,
} from '../constants/notifications.js';
import {
  ASSIGNMENT_READ_ROLES,
  QUOTATION_READ_ROLES,
  SHIPMENT_READ_ROLES,
} from '../constants/roles.js';
import { Notification } from '../models/Notification.js';
import { OrganizationMembership } from '../models/OrganizationMembership.js';
import { AppError } from '../utils/errors.js';
import { toSafeNotification } from '../utils/serializers.js';
import {
  validateListNotificationsQuery,
  validateNotificationId,
} from '../utils/validation.js';

const DEFAULT_RECIPIENT_ROLES_BY_TYPE = Object.freeze({
  shipment_submitted: SHIPMENT_READ_ROLES,
  assignment_created: ASSIGNMENT_READ_ROLES,
  assignment_cancelled: ASSIGNMENT_READ_ROLES,
  pickup_confirmed: SHIPMENT_READ_ROLES,
  in_transit_marked: SHIPMENT_READ_ROLES,
  delivery_confirmed: SHIPMENT_READ_ROLES,
  quotation_selected: QUOTATION_READ_ROLES,
  quotation_rejected: QUOTATION_READ_ROLES,
});

function toObjectId(value) {
  return value instanceof mongoose.Types.ObjectId
    ? value
    : new mongoose.Types.ObjectId(String(value));
}

function isPureDuplicateBulkError(error) {
  if (!error) {
    return false;
  }
  if (error.code === 11000 && !Array.isArray(error.writeErrors)) {
    return true;
  }
  if (Array.isArray(error.writeErrors) && error.writeErrors.length > 0) {
    return error.writeErrors.every((item) => item?.code === 11000);
  }
  return false;
}

/**
 * Safely generate organization-scoped in-app notifications for eligible active members
 * while excluding the acting user and preventing notification errors from failing workflows.
 */
export async function createNotificationsForEvent({
  organizationId,
  actorUserId,
  type,
  title,
  message,
  resourceType,
  resourceId,
  relatedShipmentId = null,
  dedupeKey,
  allowedRoles = null,
}) {
  try {
    if (
      !organizationId ||
      !mongoose.isValidObjectId(String(organizationId)) ||
      !resourceId ||
      !mongoose.isValidObjectId(String(resourceId)) ||
      !NOTIFICATION_TYPES.includes(type) ||
      !NOTIFICATION_RESOURCE_TYPES.includes(resourceType) ||
      typeof dedupeKey !== 'string' ||
      !dedupeKey.trim()
    ) {
      return { createdCount: 0 };
    }

    const orgObjectId = toObjectId(organizationId);
    const resourceObjectId = toObjectId(resourceId);
    const actorObjectId =
      actorUserId && mongoose.isValidObjectId(String(actorUserId))
        ? toObjectId(actorUserId)
        : null;
    const shipmentObjectId =
      relatedShipmentId && mongoose.isValidObjectId(String(relatedShipmentId))
        ? toObjectId(relatedShipmentId)
        : null;

    const targetRoles = allowedRoles || DEFAULT_RECIPIENT_ROLES_BY_TYPE[type] || SHIPMENT_READ_ROLES;

    const memberships = await OrganizationMembership.find({
      organization: orgObjectId,
      status: 'active',
      role: { $in: targetRoles },
      ...(actorObjectId ? { user: { $ne: actorObjectId } } : {}),
    })
      .select('user')
      .populate('user', '_id accountStatus')
      .lean();

    const recipientIds = new Set();
    for (const membership of memberships) {
      const recipient = membership?.user;
      if (recipient && recipient._id && recipient.accountStatus === 'active') {
        recipientIds.add(String(recipient._id));
      }
    }

    if (recipientIds.size === 0) {
      return { createdCount: 0 };
    }

    const safeTitle = String(title || '').trim().slice(0, MAX_NOTIFICATION_TITLE_LENGTH);
    const safeMessage = String(message || '').trim().slice(0, MAX_NOTIFICATION_MESSAGE_LENGTH);
    const normalizedDedupeKey = dedupeKey.trim().slice(0, 200);

    const docs = Array.from(recipientIds, (recipientId) => ({
      organization: orgObjectId,
      recipientUser: toObjectId(recipientId),
      type,
      title: safeTitle,
      message: safeMessage,
      resourceType,
      resourceId: resourceObjectId,
      relatedShipment: shipmentObjectId,
      dedupeKey: normalizedDedupeKey,
      readAt: null,
    }));

    try {
      const inserted = await Notification.insertMany(docs, { ordered: false });
      return { createdCount: inserted.length };
    } catch (insertError) {
      if (isPureDuplicateBulkError(insertError)) {
        const insertedCount = Array.isArray(insertError.insertedDocs)
          ? insertError.insertedDocs.length
          : 0;
        return { createdCount: insertedCount };
      }
      throw insertError;
    }
  } catch (error) {
    // Notification delivery must never fail or roll back an already-succeeded business action.
    console.error(`[notification-error] Failed to deliver "${type}" notifications: ${error?.message || 'Unknown error'}`);
    return { createdCount: 0, error: true };
  }
}

/**
 * List paginated notifications strictly owned by the authenticated user in their active organization.
 */
export async function listUserNotifications({ organizationId, recipientUserId, query }) {
  const { unreadOnly, page, limit } = validateListNotificationsQuery(query);
  const orgObjectId = toObjectId(organizationId);
  const userObjectId = toObjectId(recipientUserId);

  const listFilter = {
    organization: orgObjectId,
    recipientUser: userObjectId,
    ...(unreadOnly ? { readAt: null } : {}),
  };

  const unreadFilter = {
    organization: orgObjectId,
    recipientUser: userObjectId,
    readAt: null,
  };

  const skip = (page - 1) * limit;

  const [items, total, unreadCount] = await Promise.all([
    Notification.find(listFilter)
      .sort({ createdAt: -1, _id: -1 })
      .skip(skip)
      .limit(limit)
      .lean(),
    Notification.countDocuments(listFilter),
    Notification.countDocuments(unreadFilter),
  ]);

  const totalPages = total === 0 ? 1 : Math.ceil(total / limit);

  return {
    notifications: items.map(toSafeNotification),
    unreadCount,
    pagination: {
      page,
      limit,
      total,
      totalPages,
      hasNextPage: page < totalPages,
      hasPreviousPage: page > 1,
    },
  };
}

/**
 * Count unread notifications for the authenticated user within the active organization.
 */
export async function getUnreadNotificationCount({ organizationId, recipientUserId }) {
  const unreadCount = await Notification.countDocuments({
    organization: toObjectId(organizationId),
    recipientUser: toObjectId(recipientUserId),
    readAt: null,
  });

  return { unreadCount };
}

/**
 * Mark a single recipient-owned notification as read within the active organization.
 */
export async function markNotificationAsRead({
  organizationId,
  recipientUserId,
  notificationId,
}) {
  const validId = validateNotificationId(notificationId);
  const orgObjectId = toObjectId(organizationId);
  const userObjectId = toObjectId(recipientUserId);

  const existing = await Notification.findOne({
    _id: validId,
    organization: orgObjectId,
    recipientUser: userObjectId,
  }).lean();

  if (!existing) {
    throw new AppError('Notification not found.', {
      statusCode: 404,
      code: 'NOTIFICATION_NOT_FOUND',
    });
  }

  let updated = existing;
  if (!existing.readAt) {
    updated =
      (await Notification.findOneAndUpdate(
        {
          _id: validId,
          organization: orgObjectId,
          recipientUser: userObjectId,
          readAt: null,
        },
        {
          $set: { readAt: new Date() },
        },
        { returnDocument: 'after' },
      ).lean()) ||
      (await Notification.findOne({
        _id: validId,
        organization: orgObjectId,
        recipientUser: userObjectId,
      }).lean());
  }

  return { notification: toSafeNotification(updated) };
}

/**
 * Mark all unread notifications for the authenticated user within the active organization as read.
 */
export async function markAllNotificationsAsRead({ organizationId, recipientUserId }) {
  const result = await Notification.updateMany(
    {
      organization: toObjectId(organizationId),
      recipientUser: toObjectId(recipientUserId),
      readAt: null,
    },
    {
      $set: { readAt: new Date() },
    },
  );

  return {
    updatedCount: result?.modifiedCount ?? 0,
    unreadCount: 0,
  };
}
