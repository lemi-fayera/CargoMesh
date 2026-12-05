import mongoose from 'mongoose';
import {
  ALLOWED_DOCUMENT_MIME_TYPES,
  DOCUMENT_TYPES,
  MAX_DOCUMENT_DESCRIPTION_LENGTH,
  MAX_DOCUMENT_FILENAME_LENGTH,
  MAX_DOCUMENT_SIZE_BYTES,
} from '../constants/documents.js';

const shipmentDocumentSchema = new mongoose.Schema(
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
    documentType: {
      type: String,
      enum: DOCUMENT_TYPES,
      required: true,
    },
    originalFilename: {
      type: String,
      required: true,
      trim: true,
      maxlength: MAX_DOCUMENT_FILENAME_LENGTH,
    },
    // Internal storage identifier; never serialized to API clients.
    storageKey: {
      type: String,
      required: true,
      trim: true,
      maxlength: 255,
    },
    mimeType: {
      type: String,
      enum: ALLOWED_DOCUMENT_MIME_TYPES,
      required: true,
    },
    sizeBytes: {
      type: Number,
      required: true,
      min: 1,
      max: MAX_DOCUMENT_SIZE_BYTES,
      validate: {
        validator: Number.isInteger,
        message: 'Document sizeBytes must be a positive integer.',
      },
    },
    checksum: {
      type: String,
      required: true,
      match: /^[a-f0-9]{64}$/,
    },
    description: {
      type: String,
      trim: true,
      maxlength: MAX_DOCUMENT_DESCRIPTION_LENGTH,
      default: '',
    },
    uploadedBy: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'User',
      required: true,
    },
    uploadedAt: {
      type: Date,
      required: true,
      default: Date.now,
    },
  },
  {
    timestamps: true,
  },
);

shipmentDocumentSchema.index({ organization: 1, shipment: 1, uploadedAt: -1, _id: -1 });
shipmentDocumentSchema.index({ organization: 1, assignment: 1, uploadedAt: -1, _id: -1 });
shipmentDocumentSchema.index({ organization: 1, storageKey: 1 }, { unique: true });

// Preserve historical evidence records by blocking in-place modifications or deletions.
function rejectDocumentMutation() {
  throw new Error('ShipmentDocument records are immutable historical evidence and cannot be modified.');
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
  shipmentDocumentSchema.pre(hook, rejectDocumentMutation);
}

export const ShipmentDocument =
  mongoose.models.ShipmentDocument || mongoose.model('ShipmentDocument', shipmentDocumentSchema);
