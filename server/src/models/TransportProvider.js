import mongoose from 'mongoose';
import { PROVIDER_STATUSES } from '../constants/roles.js';

const transportProviderSchema = new mongoose.Schema(
  {
    organization: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'Organization',
      required: true,
    },
    name: {
      type: String,
      required: true,
      trim: true,
      minlength: 2,
      maxlength: 120,
    },
    normalizedName: {
      type: String,
      required: true,
      trim: true,
      lowercase: true,
      maxlength: 120,
    },
    contactPerson: {
      type: String,
      trim: true,
      maxlength: 100,
      default: '',
    },
    phone: {
      type: String,
      trim: true,
      maxlength: 30,
      default: '',
    },
    email: {
      type: String,
      trim: true,
      lowercase: true,
      maxlength: 254,
      default: '',
    },
    serviceAreas: {
      type: [String],
      default: [],
    },
    notes: {
      type: String,
      trim: true,
      maxlength: 1000,
      default: '',
    },
    status: {
      type: String,
      enum: PROVIDER_STATUSES,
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

// Prevent duplicate provider names within the same organization while allowing identical names across organizations.
transportProviderSchema.index({ organization: 1, normalizedName: 1 }, { unique: true });

// Support status-filtered and unfiltered deterministic directory listing/pagination per organization.
transportProviderSchema.index({ organization: 1, status: 1, normalizedName: 1, _id: 1 });
transportProviderSchema.index({ organization: 1, normalizedName: 1, _id: 1 });

export const TransportProvider =
  mongoose.models.TransportProvider ||
  mongoose.model('TransportProvider', transportProviderSchema);
