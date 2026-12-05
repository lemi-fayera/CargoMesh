import crypto from 'node:crypto';
import mongoose from 'mongoose';
import { Organization } from '../models/Organization.js';
import { OrganizationMembership } from '../models/OrganizationMembership.js';
import { User } from '../models/User.js';
import { AppError } from '../utils/errors.js';
import { DEFAULT_BCRYPT_WORK_FACTOR, hashPassword, verifyPassword } from '../utils/password.js';
import { toSafeMembership, toSafeOrganization, toSafeUser } from '../utils/serializers.js';
import { validateLoginInput, validateRegistrationInput } from '../utils/validation.js';
import { resolveAuthorizedOrganization } from './organization.service.js';

function isDuplicateKeyError(error, fieldName) {
  if (!error || error.code !== 11000) {
    return false;
  }
  if (!fieldName) {
    return true;
  }
  return Boolean(
    error.keyPattern?.[fieldName] ||
      error.keyValue?.[fieldName] ||
      (typeof error.message === 'string' && error.message.includes(fieldName)),
  );
}

export function buildOrganizationSlug(name) {
  const normalized = name
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 100);

  return normalized || 'organization';
}

async function supportsMongoTransactions() {
  try {
    const db = mongoose.connection.db;
    if (!db) {
      return false;
    }
    const hello = await db.admin().command({ hello: 1 });
    return Boolean(hello?.setName || hello?.msg === 'isdbgrid');
  } catch {
    return false;
  }
}

async function createOrganizationWithUniqueSlug({ name, createdBy, session = null }) {
  const baseSlug = buildOrganizationSlug(name);

  for (let attempt = 0; attempt < 5; attempt += 1) {
    const candidateSlug =
      attempt === 0 ? baseSlug : `${baseSlug}-${crypto.randomBytes(3).toString('hex')}`;
    const doc = {
      name,
      slug: candidateSlug,
      status: 'active',
      createdBy,
    };

    try {
      if (session) {
        const [created] = await Organization.create([doc], { session });
        return created;
      }
      return await Organization.create(doc);
    } catch (error) {
      if (isDuplicateKeyError(error, 'slug') && attempt < 4) {
        continue;
      }
      throw error;
    }
  }

  throw new AppError('Unable to allocate a unique organization identifier.', {
    statusCode: 409,
    code: 'ORGANIZATION_SLUG_CONFLICT',
  });
}

async function compensateRegistrationCleanup({ user, organization, membership }) {
  if (membership?._id) {
    await OrganizationMembership.deleteOne({ _id: membership._id }).catch((err) => {
      console.error(`[auth-rollback] Failed to remove membership: ${err.message}`);
    });
  }
  if (organization?._id) {
    await Organization.deleteOne({ _id: organization._id }).catch((err) => {
      console.error(`[auth-rollback] Failed to remove organization: ${err.message}`);
    });
  }
  if (user?._id) {
    await User.deleteOne({ _id: user._id }).catch((err) => {
      console.error(`[auth-rollback] Failed to remove user: ${err.message}`);
    });
  }
}

/**
 * Register a new human User, create their initial Organization, and grant organization_owner
 * membership atomically (using MongoDB transactions when supported, or compensating rollback).
 */
export async function registerUserAndOrganization(
  rawInput,
  { bcryptWorkFactor = DEFAULT_BCRYPT_WORK_FACTOR } = {},
) {
  const { fullName, email, password, organizationName } = validateRegistrationInput(rawInput);

  const existingUser = await User.exists({ email });
  if (existingUser) {
    throw new AppError('An account with this email already exists.', {
      statusCode: 409,
      code: 'EMAIL_ALREADY_EXISTS',
    });
  }

  const passwordHash = await hashPassword(password, bcryptWorkFactor);

  const canUseTransactions = await supportsMongoTransactions();
  let createdUser = null;
  let createdOrganization = null;
  let createdMembership = null;

  try {
    if (canUseTransactions) {
      const session = await mongoose.startSession();
      try {
        await session.withTransaction(async () => {
          const [userDoc] = await User.create(
            [
              {
                fullName,
                email,
                passwordHash,
                accountStatus: 'active',
                emailVerified: false,
              },
            ],
            { session },
          );
          createdUser = userDoc;

          createdOrganization = await createOrganizationWithUniqueSlug({
            name: organizationName,
            createdBy: createdUser._id,
            session,
          });

          const [membershipDoc] = await OrganizationMembership.create(
            [
              {
                user: createdUser._id,
                organization: createdOrganization._id,
                role: 'organization_owner',
                status: 'active',
              },
            ],
            { session },
          );
          createdMembership = membershipDoc;
        });
      } finally {
        await session.endSession();
      }
    } else {
      createdUser = await User.create({
        fullName,
        email,
        passwordHash,
        accountStatus: 'active',
        emailVerified: false,
      });

      try {
        createdOrganization = await createOrganizationWithUniqueSlug({
          name: organizationName,
          createdBy: createdUser._id,
        });

        createdMembership = await OrganizationMembership.create({
          user: createdUser._id,
          organization: createdOrganization._id,
          role: 'organization_owner',
          status: 'active',
        });
      } catch (innerError) {
        await compensateRegistrationCleanup({
          user: createdUser,
          organization: createdOrganization,
          membership: createdMembership,
        });
        throw innerError;
      }
    }
  } catch (error) {
    if (isDuplicateKeyError(error, 'email')) {
      throw new AppError('An account with this email already exists.', {
        statusCode: 409,
        code: 'EMAIL_ALREADY_EXISTS',
      });
    }
    throw error;
  }

  return {
    user: toSafeUser(createdUser),
    organization: toSafeOrganization(createdOrganization),
    membership: toSafeMembership(createdMembership),
  };
}

/**
 * Authenticate a user by email and password and resolve their initial active organization membership.
 */
export async function authenticateUser(rawInput) {
  const { email, password } = validateLoginInput(rawInput);

  const user = await User.findOne({ email }).select('+passwordHash');
  const passwordMatches = await verifyPassword(password, user?.passwordHash);

  if (!user || user.accountStatus !== 'active' || !passwordMatches) {
    throw new AppError('Invalid email or password.', {
      statusCode: 401,
      code: 'INVALID_CREDENTIALS',
    });
  }

  const memberships = await OrganizationMembership.find({
    user: user._id,
    status: 'active',
  }).sort({ createdAt: 1, _id: 1 });

  let selectedOrganization = null;
  let selectedMembership = null;

  for (const membership of memberships) {
    const org = await Organization.findOne({
      _id: membership.organization,
      status: 'active',
    });
    if (org) {
      selectedOrganization = org;
      selectedMembership = membership;
      break;
    }
  }

  if (!selectedOrganization || !selectedMembership) {
    throw new AppError('No active organization membership is available for this account.', {
      statusCode: 403,
      code: 'NO_ACTIVE_ORGANIZATION',
    });
  }

  return {
    user: toSafeUser(user),
    organization: toSafeOrganization(selectedOrganization),
    membership: toSafeMembership(selectedMembership),
  };
}

/**
 * Load authenticated user and current authorized organization context from persisted records.
 */
export async function getAuthenticatedContext({ userId, organizationId }) {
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

  const { organization, membership } = await resolveAuthorizedOrganization({
    userId: user._id,
    organizationId,
  });

  return {
    userDoc: user,
    organizationDoc: organization,
    membershipDoc: membership,
    user: toSafeUser(user),
    organization: toSafeOrganization(organization),
    membership: toSafeMembership(membership),
  };
}
