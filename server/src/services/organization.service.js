import mongoose from 'mongoose';
import {
  ADMIN_ASSIGNABLE_MEMBER_ROLES,
  ORGANIZATION_SETTINGS_MANAGE_ROLES,
  ORGANIZATION_TEAM_MANAGE_ROLES,
  OWNER_ASSIGNABLE_MEMBER_ROLES,
} from '../constants/roles.js';
import { Organization } from '../models/Organization.js';
import { OrganizationMembership } from '../models/OrganizationMembership.js';
import { User } from '../models/User.js';
import { AppError } from '../utils/errors.js';
import {
  toSafeMembership,
  toSafeOrganization,
  toSafeOrganizationMember,
} from '../utils/serializers.js';
import {
  validateAddOrganizationMemberInput,
  validateListOrganizationMembersQuery,
  validateMembershipId,
  validateUpdateOrganizationInput,
  validateUpdateOrganizationMemberRoleInput,
} from '../utils/validation.js';

const MEMBER_USER_POPULATE = {
  path: 'user',
  select: '_id fullName email accountStatus',
};

const MEMBER_INVITER_POPULATE = {
  path: 'invitedBy',
  select: '_id fullName',
};

const ORG_CREATOR_POPULATE = {
  path: 'createdBy',
  select: '_id fullName',
};

function toObjectId(value) {
  return value instanceof mongoose.Types.ObjectId
    ? value
    : new mongoose.Types.ObjectId(String(value));
}

function escapeRegex(value) {
  return value.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

function isDuplicateKeyError(error) {
  return Boolean(error && error.code === 11000);
}

function assertRoleAllowedToAssign({ actorRole, targetRole }) {
  if (!ORGANIZATION_TEAM_MANAGE_ROLES.includes(actorRole)) {
    throw new AppError('You do not have permission to manage organization team members.', {
      statusCode: 403,
      code: 'FORBIDDEN',
    });
  }

  if (targetRole === 'organization_owner') {
    if (actorRole !== 'organization_owner') {
      throw new AppError('Admins cannot assign or escalate to the organization owner role.', {
        statusCode: 403,
        code: 'FORBIDDEN',
      });
    }
    throw new AppError(
      'Ownership transfer is not supported; assigning the organization owner role is disabled.',
      {
        statusCode: 409,
        code: 'OWNERSHIP_TRANSFER_NOT_SUPPORTED',
      },
    );
  }

  const assignableRoles =
    actorRole === 'organization_owner'
      ? OWNER_ASSIGNABLE_MEMBER_ROLES
      : ADMIN_ASSIGNABLE_MEMBER_ROLES;

  if (!assignableRoles.includes(targetRole)) {
    throw new AppError('Only the organization owner can assign the Organization Admin role.', {
      statusCode: 403,
      code: 'FORBIDDEN',
    });
  }
}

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

/**
 * Retrieve safe organization settings details scoped to the verified active organization.
 */
export async function getOrganizationSettings({ organizationId, membership }) {
  const orgObjectId = toObjectId(organizationId);
  const [organization, activeMemberCount] = await Promise.all([
    Organization.findOne({ _id: orgObjectId, status: 'active' })
      .populate(ORG_CREATOR_POPULATE)
      .lean(),
    OrganizationMembership.countDocuments({
      organization: orgObjectId,
      status: 'active',
    }),
  ]);

  if (!organization) {
    throw new AppError('The selected organization is not active.', {
      statusCode: 403,
      code: 'ORGANIZATION_INACTIVE',
    });
  }

  return {
    organization: toSafeOrganization(organization),
    membership: toSafeMembership(membership),
    role: membership.role,
    activeMemberCount,
  };
}

/**
 * Update editable organization profile settings when authorized as owner or admin.
 */
export async function updateOrganizationSettings({ organizationId, membership, input }) {
  if (!ORGANIZATION_SETTINGS_MANAGE_ROLES.includes(membership?.role)) {
    throw new AppError('You do not have permission to update organization settings.', {
      statusCode: 403,
      code: 'FORBIDDEN',
    });
  }

  const { name } = validateUpdateOrganizationInput(input);
  const orgObjectId = toObjectId(organizationId);

  const updated = await Organization.findOneAndUpdate(
    { _id: orgObjectId, status: 'active' },
    { $set: { name } },
    { returnDocument: 'after', runValidators: true },
  )
    .populate(ORG_CREATOR_POPULATE)
    .lean();

  if (!updated) {
    throw new AppError('The selected organization is not active.', {
      statusCode: 403,
      code: 'ORGANIZATION_INACTIVE',
    });
  }

  return {
    organization: toSafeOrganization(updated),
    membership: toSafeMembership(membership),
    role: membership.role,
  };
}

/**
 * List memberships strictly scoped to the verified active organization.
 */
export async function listOrganizationMembers({ organizationId, query }) {
  const { search, role, status, page, limit } = validateListOrganizationMembersQuery(query);
  const orgObjectId = toObjectId(organizationId);

  const filter = {
    organization: orgObjectId,
  };

  if (status !== 'all') {
    filter.status = status;
  }

  if (role) {
    filter.role = role;
  }

  if (search) {
    const searchRegex = new RegExp(escapeRegex(search), 'i');
    const orgMemberIds = await OrganizationMembership.distinct('user', {
      organization: orgObjectId,
    });
    const matchedUsers =
      orgMemberIds.length > 0
        ? await User.find({
            _id: { $in: orgMemberIds },
            $or: [{ fullName: searchRegex }, { email: searchRegex }],
          })
            .select('_id')
            .lean()
        : [];
    filter.user = { $in: matchedUsers.map((item) => item._id) };
  }

  const skip = (page - 1) * limit;

  const [items, total, activeOwnerCount] = await Promise.all([
    OrganizationMembership.find(filter)
      .populate(MEMBER_USER_POPULATE)
      .populate(MEMBER_INVITER_POPULATE)
      .sort({ createdAt: 1, _id: 1 })
      .skip(skip)
      .limit(limit)
      .lean(),
    OrganizationMembership.countDocuments(filter),
    OrganizationMembership.countDocuments({
      organization: orgObjectId,
      role: 'organization_owner',
      status: 'active',
    }),
  ]);

  const totalPages = total === 0 ? 1 : Math.ceil(total / limit);

  return {
    members: items.map(toSafeOrganizationMember),
    activeOwnerCount,
    pagination: {
      page,
      limit,
      total,
      totalPages,
      hasNextPage: page < totalPages,
      hasPreviousPage: page > 1,
    },
  };
}

/**
 * Add an existing active registered user to the authenticated organization with role enforcement.
 */
export async function addOrganizationMember({ organizationId, actorUserId, actorRole, input }) {
  const { email, role } = validateAddOrganizationMemberInput(input);
  assertRoleAllowedToAssign({ actorRole, targetRole: role });

  const orgObjectId = toObjectId(organizationId);
  const actorObjectId = toObjectId(actorUserId);

  const targetUser = await User.findOne({ email })
    .select('_id fullName email accountStatus')
    .lean();

  if (!targetUser) {
    throw new AppError('No registered user account was found with that email address.', {
      statusCode: 404,
      code: 'USER_NOT_FOUND',
    });
  }

  if (targetUser.accountStatus !== 'active') {
    throw new AppError('Only active user accounts can be added to the organization.', {
      statusCode: 409,
      code: 'USER_ACCOUNT_INACTIVE',
    });
  }

  const existing = await OrganizationMembership.findOne({
    user: targetUser._id,
    organization: orgObjectId,
  }).lean();

  if (existing?.status === 'active') {
    throw new AppError('User is already an active member of this organization.', {
      statusCode: 409,
      code: 'DUPLICATE_MEMBERSHIP',
    });
  }

  let savedMembership = null;
  if (existing) {
    savedMembership = await OrganizationMembership.findOneAndUpdate(
      {
        _id: existing._id,
        organization: orgObjectId,
        status: { $ne: 'active' },
      },
      {
        $set: {
          status: 'active',
          role,
          invitedBy: actorObjectId,
        },
      },
      { returnDocument: 'after', runValidators: true },
    ).lean();

    if (!savedMembership) {
      throw new AppError('User is already an active member of this organization.', {
        statusCode: 409,
        code: 'DUPLICATE_MEMBERSHIP',
      });
    }
  } else {
    try {
      savedMembership = await OrganizationMembership.create({
        user: targetUser._id,
        organization: orgObjectId,
        role,
        status: 'active',
        invitedBy: actorObjectId,
      });
    } catch (error) {
      if (isDuplicateKeyError(error)) {
        throw new AppError('User is already an active member of this organization.', {
          statusCode: 409,
          code: 'DUPLICATE_MEMBERSHIP',
        });
      }
      throw error;
    }
  }

  const populated = await OrganizationMembership.findOne({
    _id: savedMembership._id,
    organization: orgObjectId,
  })
    .populate(MEMBER_USER_POPULATE)
    .populate(MEMBER_INVITER_POPULATE)
    .lean();

  return {
    member: toSafeOrganizationMember(populated),
  };
}

/**
 * Update a team member's role within the authenticated organization with last-owner & escalation guards.
 */
export async function updateOrganizationMemberRole({
  organizationId,
  actorRole,
  membershipId,
  input,
}) {
  if (!ORGANIZATION_TEAM_MANAGE_ROLES.includes(actorRole)) {
    throw new AppError('You do not have permission to update team member roles.', {
      statusCode: 403,
      code: 'FORBIDDEN',
    });
  }

  const validId = validateMembershipId(membershipId);
  const { role } = validateUpdateOrganizationMemberRoleInput(input);
  const orgObjectId = toObjectId(organizationId);

  const target = await OrganizationMembership.findOne({
    _id: validId,
    organization: orgObjectId,
  }).lean();

  if (!target || target.status !== 'active') {
    throw new AppError('Organization member not found.', {
      statusCode: 404,
      code: 'MEMBERSHIP_NOT_FOUND',
    });
  }

  if (actorRole === 'organization_admin' && (target.role === 'organization_owner' || target.role === 'organization_admin')) {
    throw new AppError('Admins cannot modify owner or admin memberships.', {
      statusCode: 403,
      code: 'FORBIDDEN',
    });
  }

  assertRoleAllowedToAssign({ actorRole, targetRole: role });

  if (target.role === 'organization_owner' && role !== 'organization_owner') {
    const activeOwnerCount = await OrganizationMembership.countDocuments({
      organization: orgObjectId,
      role: 'organization_owner',
      status: 'active',
    });
    if (activeOwnerCount <= 1) {
      throw new AppError('The last active organization owner cannot be demoted.', {
        statusCode: 409,
        code: 'LAST_OWNER_PROTECTED',
      });
    }
  }

  let updated = target;
  if (target.role !== role) {
    updated = await OrganizationMembership.findOneAndUpdate(
      {
        _id: validId,
        organization: orgObjectId,
        role: target.role,
        status: 'active',
      },
      { $set: { role } },
      { returnDocument: 'after', runValidators: true },
    ).lean();

    if (!updated) {
      throw new AppError('Membership could not be updated due to a concurrent change.', {
        statusCode: 409,
        code: 'MEMBERSHIP_CONFLICT',
      });
    }

    if (target.role === 'organization_owner') {
      const remainingOwners = await OrganizationMembership.countDocuments({
        organization: orgObjectId,
        role: 'organization_owner',
        status: 'active',
      });
      if (remainingOwners < 1) {
        await OrganizationMembership.findOneAndUpdate(
          { _id: validId, organization: orgObjectId },
          { $set: { role: 'organization_owner' } },
        );
        throw new AppError('The last active organization owner cannot be demoted.', {
          statusCode: 409,
          code: 'LAST_OWNER_PROTECTED',
        });
      }
    }
  }

  const populated = await OrganizationMembership.findOne({
    _id: updated._id,
    organization: orgObjectId,
  })
    .populate(MEMBER_USER_POPULATE)
    .populate(MEMBER_INVITER_POPULATE)
    .lean();

  return {
    member: toSafeOrganizationMember(populated),
  };
}

/**
 * Deactivate (suspend) an organization membership while preserving historical records and last-owner safety.
 */
export async function removeOrganizationMember({
  organizationId,
  actorUserId,
  actorRole,
  membershipId,
}) {
  if (!ORGANIZATION_TEAM_MANAGE_ROLES.includes(actorRole)) {
    throw new AppError('You do not have permission to remove organization members.', {
      statusCode: 403,
      code: 'FORBIDDEN',
    });
  }

  const validId = validateMembershipId(membershipId);
  const orgObjectId = toObjectId(organizationId);

  const target = await OrganizationMembership.findOne({
    _id: validId,
    organization: orgObjectId,
  }).lean();

  if (!target || target.status !== 'active') {
    throw new AppError('Organization member not found.', {
      statusCode: 404,
      code: 'MEMBERSHIP_NOT_FOUND',
    });
  }

  if (
    actorRole === 'organization_admin' &&
    (target.role === 'organization_owner' ||
      target.role === 'organization_admin' ||
      String(target.user) === String(actorUserId))
  ) {
    throw new AppError('Admins cannot remove owner, admin, or self memberships.', {
      statusCode: 403,
      code: 'FORBIDDEN',
    });
  }

  if (target.role === 'organization_owner') {
    const activeOwnerCount = await OrganizationMembership.countDocuments({
      organization: orgObjectId,
      role: 'organization_owner',
      status: 'active',
    });
    if (activeOwnerCount <= 1) {
      throw new AppError('The last active organization owner cannot be removed or deactivated.', {
        statusCode: 409,
        code: 'LAST_OWNER_PROTECTED',
      });
    }
  }

  if (String(target.user) === String(actorUserId)) {
    throw new AppError('You cannot remove your own active membership from this organization.', {
      statusCode: 409,
      code: 'SELF_REMOVAL_NOT_ALLOWED',
    });
  }

  const deactivated = await OrganizationMembership.findOneAndUpdate(
    {
      _id: validId,
      organization: orgObjectId,
      role: target.role,
      status: 'active',
    },
    { $set: { status: 'suspended' } },
    { returnDocument: 'after' },
  ).lean();

  if (!deactivated) {
    throw new AppError('Membership could not be removed due to a concurrent update.', {
      statusCode: 409,
      code: 'MEMBERSHIP_CONFLICT',
    });
  }

  if (target.role === 'organization_owner') {
    const remainingOwners = await OrganizationMembership.countDocuments({
      organization: orgObjectId,
      role: 'organization_owner',
      status: 'active',
    });
    if (remainingOwners < 1) {
      await OrganizationMembership.findOneAndUpdate(
        { _id: validId, organization: orgObjectId },
        { $set: { status: 'active' } },
      );
      throw new AppError('The last active organization owner cannot be removed or deactivated.', {
        statusCode: 409,
        code: 'LAST_OWNER_PROTECTED',
      });
    }
  }

  const populated = await OrganizationMembership.findOne({
    _id: deactivated._id,
    organization: orgObjectId,
  })
    .populate(MEMBER_USER_POPULATE)
    .populate(MEMBER_INVITER_POPULATE)
    .lean();

  return {
    member: toSafeOrganizationMember(populated),
  };
}
