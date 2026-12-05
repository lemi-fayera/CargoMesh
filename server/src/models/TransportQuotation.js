import mongoose from 'mongoose';
import {
  MAX_ESTIMATED_TRANSIT_DAYS,
  MAX_QUOTATION_NOTES_LENGTH,
  MAX_QUOTATION_TERMS_LENGTH,
  MAX_QUOTED_AMOUNT_MINOR_UNITS,
  QUOTATION_CURRENCIES,
  QUOTATION_STATUSES,
} from '../constants/quotations.js';

const transportQuotationSchema = new mongoose.Schema(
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
    // Stored strictly as positive integer minor units (santim/cents) to avoid float precision loss.
    quotedAmount: {
      type: Number,
      required: true,
      min: 1,
      max: MAX_QUOTED_AMOUNT_MINOR_UNITS,
      validate: {
        validator: Number.isSafeInteger,
        message: 'Quoted amount must be a safe integer in minor currency units.',
      },
    },
    currency: {
      type: String,
      enum: QUOTATION_CURRENCIES,
      required: true,
    },
    estimatedTransitDays: {
      type: Number,
      required: true,
      min: 1,
      max: MAX_ESTIMATED_TRANSIT_DAYS,
      validate: {
        validator: Number.isInteger,
        message: 'Estimated transit days must be an integer.',
      },
    },
    validUntil: {
      type: Date,
      required: true,
    },
    terms: {
      type: String,
      trim: true,
      maxlength: MAX_QUOTATION_TERMS_LENGTH,
      default: '',
    },
    notes: {
      type: String,
      trim: true,
      maxlength: MAX_QUOTATION_NOTES_LENGTH,
      default: '',
    },
    status: {
      type: String,
      enum: QUOTATION_STATUSES,
      default: 'draft',
      required: true,
    },
    submittedAt: {
      type: Date,
      default: null,
    },
    selectedAt: {
      type: Date,
      default: null,
    },
    rejectedAt: {
      type: Date,
      default: null,
    },
    withdrawnAt: {
      type: Date,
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

// Enforce at most one selected quotation per organization and shipment at the database layer.
transportQuotationSchema.index(
  { organization: 1, shipment: 1 },
  { unique: true, partialFilterExpression: { status: 'selected' } },
);

// Support shipment-scoped listing, provider lookups, and status/validity queries.
transportQuotationSchema.index({ organization: 1, shipment: 1, createdAt: -1, _id: -1 });
transportQuotationSchema.index({ organization: 1, transportProvider: 1, createdAt: -1, _id: -1 });
transportQuotationSchema.index({ organization: 1, shipment: 1, status: 1, createdAt: -1, _id: -1 });
transportQuotationSchema.index({ organization: 1, status: 1, validUntil: 1, createdAt: -1, _id: -1 });

export const TransportQuotation =
  mongoose.models.TransportQuotation ||
  mongoose.model('TransportQuotation', transportQuotationSchema);
