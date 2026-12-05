import mongoose from 'mongoose';
import {
  MAX_VEHICLE_CAPACITY_KG,
  MIN_MANUFACTURE_YEAR,
  VEHICLE_AVAILABILITY_STATUSES,
  VEHICLE_OPERATIONAL_STATUSES,
  VEHICLE_TYPES,
} from '../constants/vehicles.js';

const vehicleSchema = new mongoose.Schema(
  {
    organization: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'Organization',
      required: true,
    },
    transportProvider: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'TransportProvider',
      required: true,
    },
    registrationNumber: {
      type: String,
      required: true,
      trim: true,
      minlength: 2,
      maxlength: 30,
    },
    normalizedRegistrationNumber: {
      type: String,
      required: true,
      trim: true,
      lowercase: true,
      maxlength: 30,
    },
    vehicleType: {
      type: String,
      enum: VEHICLE_TYPES,
      required: true,
    },
    make: {
      type: String,
      trim: true,
      maxlength: 60,
      default: '',
    },
    model: {
      type: String,
      trim: true,
      maxlength: 60,
      default: '',
    },
    manufactureYear: {
      type: Number,
      min: MIN_MANUFACTURE_YEAR,
      default: null,
    },
    capacityKg: {
      type: Number,
      required: true,
      min: 1,
      max: MAX_VEHICLE_CAPACITY_KG,
    },
    operationalStatus: {
      type: String,
      enum: VEHICLE_OPERATIONAL_STATUSES,
      default: 'operational',
      required: true,
    },
    availabilityStatus: {
      type: String,
      enum: VEHICLE_AVAILABILITY_STATUSES,
      default: 'available',
      required: true,
    },
    notes: {
      type: String,
      trim: true,
      maxlength: 1000,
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

// Prevent duplicate registration numbers within the same organization while allowing identical ones across organizations.
vehicleSchema.index({ organization: 1, normalizedRegistrationNumber: 1 }, { unique: true });

// Support provider-scoped vehicle listings and deterministic sorting.
vehicleSchema.index({
  organization: 1,
  transportProvider: 1,
  normalizedRegistrationNumber: 1,
  _id: 1,
});

// Support operational/availability filtered fleet directory queries.
vehicleSchema.index({
  organization: 1,
  operationalStatus: 1,
  availabilityStatus: 1,
  normalizedRegistrationNumber: 1,
  _id: 1,
});

// Support unfiltered deterministic listing per organization.
vehicleSchema.index({ organization: 1, normalizedRegistrationNumber: 1, _id: 1 });

export const Vehicle = mongoose.models.Vehicle || mongoose.model('Vehicle', vehicleSchema);
