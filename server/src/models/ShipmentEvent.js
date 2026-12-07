import mongoose from 'mongoose';
import {
  SHIPMENT_EVENT_TYPES,
  SHIPMENT_STATUSES,
} from '../constants/shipments.js';

const shipmentEventSchema = new mongoose.Schema(
  {
    organization: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'Organization',
      required: true,
    },
    shipment: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'Shipment',
      required: true,
    },
    assignment: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'ShipmentAssignment',
      default: null,
    },
    eventType: {
      type: String,
      enum: SHIPMENT_EVENT_TYPES,
      required: true,
    },
    previousStatus: {
      type: String,
      enum: [null, ...SHIPMENT_STATUSES],
      default: null,
    },
    newStatus: {
      type: String,
      enum: SHIPMENT_STATUSES,
      required: true,
    },
    description: {
      type: String,
      required: true,
      trim: true,
      maxlength: 500,
    },
    metadata: {
      type: mongoose.Schema.Types.Mixed,
      default: () => ({}),
    },
    occurredAt: {
      type: Date,
      required: true,
      default: Date.now,
    },
    recordedBy: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'User',
      required: true,
    },
  },
  {
    timestamps: true,
  },
);

// Support chronological audit timeline retrieval per organization and shipment.
shipmentEventSchema.index({ organization: 1, occurredAt: -1, createdAt: -1, _id: -1 });
shipmentEventSchema.index({ organization: 1, shipment: 1, occurredAt: 1, _id: 1 });
shipmentEventSchema.index({ organization: 1, shipment: 1, createdAt: 1, _id: 1 });

// Prevent duplicate delivery confirmation events at the database layer.
shipmentEventSchema.index(
  { organization: 1, shipment: 1, eventType: 1 },
  { unique: true, partialFilterExpression: { eventType: 'delivery_confirmed' } },
);

// Prevent duplicate assignment-scoped operational events per assignment lifecycle stage.
shipmentEventSchema.index(
  { organization: 1, assignment: 1, eventType: 1 },
  { unique: true, partialFilterExpression: { assignment: { $type: 'objectId' } } },
);

function rejectEventMutation() {
  throw new Error('ShipmentEvent records are append-only and cannot be modified or deleted.');
}

for (const hook of [
  'updateOne',
  'updateMany',
  'findOneAndUpdate',
  'replaceOne',
  'deleteOne',
  'deleteMany',
  'findOneAndDelete',
  'findByIdAndUpdate',
  'findByIdAndDelete',
]) {
  shipmentEventSchema.pre(hook, rejectEventMutation);
}

export const ShipmentEvent =
  mongoose.models.ShipmentEvent || mongoose.model('ShipmentEvent', shipmentEventSchema);
