import mongoose from 'mongoose';
import {
  MAX_SHIPMENT_WEIGHT_KG,
  SHIPMENT_CARGO_TYPES,
  SHIPMENT_STATUSES,
} from '../constants/shipments.js';

const locationSchema = new mongoose.Schema(
  {
    address: {
      type: String,
      required: true,
      trim: true,
      minlength: 2,
      maxlength: 200,
    },
    city: {
      type: String,
      required: true,
      trim: true,
      minlength: 2,
      maxlength: 100,
    },
    normalizedCity: {
      type: String,
      required: true,
      trim: true,
      lowercase: true,
      maxlength: 100,
    },
    region: {
      type: String,
      trim: true,
      maxlength: 100,
      default: '',
    },
  },
  { _id: false },
);

const shipmentSchema = new mongoose.Schema(
  {
    organization: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'Organization',
      required: true,
    },
    shipmentNumber: {
      type: String,
      required: true,
      trim: true,
      uppercase: true,
      maxlength: 40,
    },
    description: {
      type: String,
      required: true,
      trim: true,
      minlength: 3,
      maxlength: 300,
    },
    normalizedDescription: {
      type: String,
      required: true,
      trim: true,
      lowercase: true,
      maxlength: 300,
    },
    cargoType: {
      type: String,
      enum: SHIPMENT_CARGO_TYPES,
      required: true,
    },
    weightKg: {
      type: Number,
      required: true,
      min: 0.01,
      max: MAX_SHIPMENT_WEIGHT_KG,
    },
    origin: {
      type: locationSchema,
      required: true,
    },
    destination: {
      type: locationSchema,
      required: true,
    },
    pickupDate: {
      type: Date,
      required: true,
    },
    expectedDeliveryDate: {
      type: Date,
      required: true,
    },
    status: {
      type: String,
      enum: SHIPMENT_STATUSES,
      default: 'draft',
      required: true,
    },
    notes: {
      type: String,
      trim: true,
      maxlength: 2000,
      default: '',
    },
    pickupConfirmedAt: {
      type: Date,
      default: null,
    },
    inTransitAt: {
      type: Date,
      default: null,
    },
    deliveredAt: {
      type: Date,
      default: null,
    },
    receiverName: {
      type: String,
      trim: true,
      maxlength: 150,
      default: '',
    },
    deliveryNotes: {
      type: String,
      trim: true,
      maxlength: 1000,
      default: '',
    },
    deliveryConfirmedBy: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'User',
      default: null,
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

// Guarantee organization-scoped unique shipment numbers at the database layer.
shipmentSchema.index({ organization: 1, shipmentNumber: 1 }, { unique: true });

// Support deterministic newest-first listing and status/cargoType/city filtering per organization.
shipmentSchema.index({ organization: 1, createdAt: -1, _id: -1 });
shipmentSchema.index({ organization: 1, status: 1, createdAt: -1, _id: -1 });
shipmentSchema.index({ organization: 1, status: 1, expectedDeliveryDate: 1, _id: 1 });
shipmentSchema.index({ organization: 1, cargoType: 1, createdAt: -1, _id: -1 });
shipmentSchema.index({
  organization: 1,
  'origin.normalizedCity': 1,
  'destination.normalizedCity': 1,
  createdAt: -1,
  _id: -1,
});

export const Shipment =
  mongoose.models.Shipment || mongoose.model('Shipment', shipmentSchema);
