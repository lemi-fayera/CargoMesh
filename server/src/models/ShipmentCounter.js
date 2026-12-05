import mongoose from 'mongoose';

const shipmentCounterSchema = new mongoose.Schema(
  {
    organization: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'Organization',
      required: true,
    },
    year: {
      type: Number,
      required: true,
    },
    seq: {
      type: Number,
      default: 0,
      required: true,
    },
  },
  {
    timestamps: true,
  },
);

shipmentCounterSchema.index({ organization: 1, year: 1 }, { unique: true });

export const ShipmentCounter =
  mongoose.models.ShipmentCounter ||
  mongoose.model('ShipmentCounter', shipmentCounterSchema);
