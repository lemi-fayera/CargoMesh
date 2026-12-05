import mongoose from 'mongoose';
import { User } from '../models/User.js';
import { resolveAuthorizedOrganization } from '../services/organization.service.js';
import { AppError } from '../utils/errors.js';

/**
 * Verify an authenticated server-side session and load the active user account.
 */
export async function requireAuth(req, res, next) {
  try {
    const userId = req.session?.userId;
    if (!userId || !mongoose.isValidObjectId(userId)) {
      throw new AppError('Authentication required.', {
        statusCode: 401,
        code: 'UNAUTHORIZED',
      });
    }

    const user = await User.findById(userId);
    if (!user || user.accountStatus !== 'active') {
      throw new AppError('Authentication required.', {
        statusCode: 401,
        code: 'UNAUTHORIZED',
      });
    }

    req.auth = {
      user,
      organizationId: req.session?.organizationId || null,
    };
    next();
  } catch (error) {
    next(error);
  }
}

/**
 * Verify active organization membership in MongoDB.
 * Never trusts client-supplied organization IDs or roles without database membership verification.
 */
export async function requireOrganizationMembership(req, res, next) {
  try {
    if (!req.auth?.user) {
      throw new AppError('Authentication required.', {
        statusCode: 401,
        code: 'UNAUTHORIZED',
      });
    }

    const targetOrganizationId = req.params?.organizationId || req.session?.organizationId;
    const { organization, membership } = await resolveAuthorizedOrganization({
      userId: req.auth.user._id,
      organizationId: targetOrganizationId,
    });

    req.auth = {
      ...req.auth,
      organizationId: String(organization._id),
      organization,
      membership,
    };
    next();
  } catch (error) {
    next(error);
  }
}

/**
 * Enforce that the authenticated user's verified organization membership holds an allowed role.
 */
export function requireOrganizationRole(...allowedRoles) {
  const allowedSet = new Set(allowedRoles);

  return (req, res, next) => {
    const role = req.auth?.membership?.role;
    if (!role || !allowedSet.has(role)) {
      next(
        new AppError('You do not have permission to perform this action.', {
          statusCode: 403,
          code: 'FORBIDDEN',
        }),
      );
      return;
    }

    next();
  };
}
