import mongoose from 'mongoose';
import { Organization } from '../models/Organization.js';
import { OrganizationMembership } from '../models/OrganizationMembership.js';
import { AppError } from '../utils/errors.js';
import { toSafeMembership, toSafeOrganization } from '../utils/serializers.js';

/**
 * Helper for future domain queries to always enforce organization scoping.
 */
export function scopeQueryToOrganization(filter, organizationId) {
  if (!organizationId || !mongoose.isValidObjectId(organizationId)) {
    throw new AppError('Valid organization context is required.', {
      statusCode: 403,
      code: 'ORGANIZATION_ACCESS_DENIED',
    });
  }

  return {
    ...filter,
    organization: organizationId,
  };
}

/**
 * Resolve and verify an active membership for the given user and organization from MongoDB.
 */
export async function resolveAuthorizedOrganization({ userId, organizationId }) {
  if (!userId || !mongoose.isValidObjectId(userId)) {
    throw new AppError('Authentication required.', {
      statusCode: 401,
      code: 'UNAUTHORIZED',
    });
  }

  if (!organizationId || !mongoose.isValidObjectId(organizationId)) {
    throw new AppError('No active organization context in session.', {
      statusCode: 403,
      code: 'ORGANIZATION_ACCESS_DENIED',
    });
  }

  const membership = await OrganizationMembership.findOne({
    user: userId,
    organization: organizationId,
    status: 'active',
  });

  if (!membership) {
    throw new AppError('You do not have an active membership in this organization.', {
      statusCode: 403,
      code: 'ORGANIZATION_ACCESS_DENIED',
    });
  }

  const organization = await Organization.findOne({
    _id: organizationId,
    status: 'active',
  });

  if (!organization) {
    throw new AppError('The selected organization is not active.', {
      statusCode: 403,
      code: 'ORGANIZATION_INACTIVE',
    });
  }

  return {
    organization,
    membership,
  };
}

/**
 * Format the current organization context response payload.
 */
export function formatOrganizationContext({ organization, membership }) {
  return {
    organization: toSafeOrganization(organization),
    membership: toSafeMembership(membership),
    role: membership.role,
  };
}
