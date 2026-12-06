import mongoose from 'mongoose';
import {
  MAX_NOTIFICATION_MESSAGE_LENGTH,
  MAX_NOTIFICATION_TITLE_LENGTH,
  NOTIFICATION_RESOURCE_TYPES,
  NOTIFICATION_TYPES,
} from '../constants/notifications.js';

const notificationSchema = new mongoose.Schema(
  {
    organization: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'Organization',
      required: true,
    },
    recipientUser: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'User',
      required: true,
    },
    type: {
      type: String,
      enum: NOTIFICATION_TYPES,
      required: true,
    },
    title: {
      type: String,
      required: true,
      trim: true,
      maxlength: MAX_NOTIFICATION_TITLE_LENGTH,
    },
    message: {
      type: String,
      required: true,
      trim: true,
      maxlength: MAX_NOTIFICATION_MESSAGE_LENGTH,
    },
    resourceType: {
      type: String,
      enum: NOTIFICATION_RESOURCE_TYPES,
      required: true,
    },
    resourceId: {
      type: mongoose.Schema.Types.ObjectId,
      required: true,
    },
    relatedShipment: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'Shipment',
      default: null,
    },
    // Deterministic per-source event key used solely for idempotent deduplication.
    dedupeKey: {
      type: String,
      required: true,
      trim: true,
      maxlength: 200,
    },
    readAt: {
      type: Date,
      default: null,
    },
  },
  {
    timestamps: { createdAt: true, updatedAt: true },
  },
);

// Prevent duplicate notifications per organization, recipient, and source event.
notificationSchema.index(
  { organization: 1, recipientUser: 1, dedupeKey: 1 },
  { unique: true },
);

// Support newest-first listing and pagination for an authenticated recipient within an org.
notificationSchema.index({ organization: 1, recipientUser: 1, createdAt: -1, _id: -1 });

// Support unread count and unread-filtered queries efficiently.
notificationSchema.index({ organization: 1, recipientUser: 1, readAt: 1, createdAt: -1, _id: -1 });

export const Notification =
  mongoose.models.Notification || mongoose.model('Notification', notificationSchema);
