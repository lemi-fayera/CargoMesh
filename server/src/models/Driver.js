import mongoose from 'mongoose';
import { DRIVER_STATUSES } from '../constants/drivers.js';

const driverSchema = new mongoose.Schema(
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
    fullName: {
      type: String,
      required: true,
      trim: true,
      minlength: 2,
      maxlength: 100,
    },
    normalizedName: {
      type: String,
      required: true,
      trim: true,
      lowercase: true,
      maxlength: 100,
    },
    phone: {
      type: String,
      required: true,
      trim: true,
      maxlength: 30,
    },
    email: {
      type: String,
      trim: true,
      lowercase: true,
      maxlength: 254,
      default: '',
    },
    licenseNumber: {
      type: String,
      required: true,
      trim: true,
      minlength: 2,
      maxlength: 40,
    },
    normalizedLicenseNumber: {
      type: String,
      required: true,
      trim: true,
      lowercase: true,
      maxlength: 40,
    },
    licenseClass: {
      type: String,
      required: true,
      trim: true,
      minlength: 1,
      maxlength: 30,
    },
    licenseExpiryDate: {
      type: Date,
      required: true,
    },
    notes: {
      type: String,
      trim: true,
      maxlength: 1000,
      default: '',
    },
    status: {
      type: String,
      enum: DRIVER_STATUSES,
      default: 'active',
      required: true,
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

// Prevent duplicate licence numbers within the same organization while keeping separate organizations isolated.
driverSchema.index({ organization: 1, normalizedLicenseNumber: 1 }, { unique: true });

// Support provider-scoped driver listings and deterministic sorting.
driverSchema.index({
  organization: 1,
  transportProvider: 1,
  normalizedName: 1,
  _id: 1,
});

// Support status-filtered and unfiltered deterministic directory queries per organization.
driverSchema.index({ organization: 1, status: 1, normalizedName: 1, _id: 1 });
driverSchema.index({ organization: 1, normalizedName: 1, _id: 1 });

export const Driver = mongoose.models.Driver || mongoose.model('Driver', driverSchema);
