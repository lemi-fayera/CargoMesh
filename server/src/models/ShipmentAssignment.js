import mongoose from 'mongoose';
import {
  ASSIGNMENT_STATUSES,
  MAX_CANCELLATION_REASON_LENGTH,
} from '../constants/assignments.js';

const shipmentAssignmentSchema = new mongoose.Schema(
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
    transportProvider: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'TransportProvider',
      required: true,
    },
    vehicle: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'Vehicle',
      required: true,
    },
    driver: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'Driver',
      required: true,
    },
    selectedQuotation: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'TransportQuotation',
      default: null,
    },
    status: {
      type: String,
      enum: ASSIGNMENT_STATUSES,
      default: 'active',
      required: true,
    },
    assignedAt: {
      type: Date,
      required: true,
      default: Date.now,
    },
    completedAt: {
      type: Date,
      default: null,
    },
    cancelledAt: {
      type: Date,
      default: null,
    },
    cancellationReason: {
      type: String,
      trim: true,
      maxlength: MAX_CANCELLATION_REASON_LENGTH,
      default: '',
    },
    createdBy: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'User',
      required: true,
    },
    updatedBy: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'User',
      required: true,
    },
  },
  {
    timestamps: true,
  },
);

// Prevent more than one active assignment per shipment, vehicle, or driver within an organization.
shipmentAssignmentSchema.index(
  { organization: 1, shipment: 1 },
  { unique: true, partialFilterExpression: { status: 'active' } },
);
shipmentAssignmentSchema.index(
  { organization: 1, vehicle: 1 },
  { unique: true, partialFilterExpression: { status: 'active' } },
);
shipmentAssignmentSchema.index(
  { organization: 1, driver: 1 },
  { unique: true, partialFilterExpression: { status: 'active' } },
);

// Support deterministic directory listing and filtered history queries.
shipmentAssignmentSchema.index({ organization: 1, assignedAt: -1, _id: -1 });
shipmentAssignmentSchema.index({ organization: 1, status: 1, assignedAt: -1, _id: -1 });
shipmentAssignmentSchema.index({ organization: 1, shipment: 1, assignedAt: -1, _id: -1 });
shipmentAssignmentSchema.index({
  organization: 1,
  transportProvider: 1,
  assignedAt: -1,
  _id: -1,
});
shipmentAssignmentSchema.index({ organization: 1, vehicle: 1, assignedAt: -1, _id: -1 });
shipmentAssignmentSchema.index({ organization: 1, driver: 1, assignedAt: -1, _id: -1 });

export const ShipmentAssignment =
  mongoose.models.ShipmentAssignment ||
  mongoose.model('ShipmentAssignment', shipmentAssignmentSchema);
