import mongoose from 'mongoose';
import { MEMBERSHIP_STATUSES, ORGANIZATION_ROLES } from '../constants/roles.js';

const organizationMembershipSchema = new mongoose.Schema(
  {
    user: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'User',
      required: true,
    },
    organization: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'Organization',
      required: true,
    },
    role: {
      type: String,
      enum: ORGANIZATION_ROLES,
      required: true,
    },
    status: {
      type: String,
      enum: MEMBERSHIP_STATUSES,
      default: 'active',
      required: true,
    },
    invitedBy: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'User',
      default: null,
    },
  },
  {
    timestamps: true,
  },
);

organizationMembershipSchema.index({ user: 1, organization: 1 }, { unique: true });
organizationMembershipSchema.index({ organization: 1, role: 1, status: 1 });

export const OrganizationMembership =
  mongoose.models.OrganizationMembership ||
  mongoose.model('OrganizationMembership', organizationMembershipSchema);
