import { TransportProvider } from '../models/TransportProvider.js';
import { AppError } from '../utils/errors.js';
import { toSafeTransportProvider } from '../utils/serializers.js';
import {
  validateCreateProviderInput,
  validateListProvidersQuery,
  validateProviderId,
  validateProviderStatusInput,
  validateUpdateProviderInput,
} from '../utils/validation.js';
import { scopeQueryToOrganization } from './organization.service.js';

function escapeRegex(value) {
  return value.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

function isDuplicateProviderError(error) {
  return Boolean(error && error.code === 11000);
}

/**
 * Create a new organization-scoped transport provider.
 */
export async function createTransportProvider({ organizationId, userId, input }) {
  const data = validateCreateProviderInput(input);

  try {
    const provider = await TransportProvider.create({
      ...data,
      organization: organizationId,
      status: 'active',
      createdBy: userId,
      updatedBy: userId,
    });

    return toSafeTransportProvider(provider);
  } catch (error) {
    if (isDuplicateProviderError(error)) {
      throw new AppError('A transport provider with this name already exists in your organization.', {
        statusCode: 409,
        code: 'PROVIDER_ALREADY_EXISTS',
      });
    }
    throw error;
  }
}

/**
 * List organization-scoped transport providers with search, status filtering, and pagination.
 */
export async function listTransportProviders({ organizationId, query }) {
  const { search, status, page, limit } = validateListProvidersQuery(query);

  const filter = {};
  if (status !== 'all') {
    filter.status = status;
  }
  if (search) {
    filter.normalizedName = {
      $regex: escapeRegex(search.toLowerCase()),
      $options: 'i',
    };
  }

  const scopedFilter = scopeQueryToOrganization(filter, organizationId);
  const skip = (page - 1) * limit;

  const [items, total] = await Promise.all([
    TransportProvider.find(scopedFilter)
      .sort({ normalizedName: 1, _id: 1 })
      .skip(skip)
      .limit(limit)
      .lean(),
    TransportProvider.countDocuments(scopedFilter),
  ]);

  const totalPages = total === 0 ? 1 : Math.ceil(total / limit);

  return {
    providers: items.map(toSafeTransportProvider),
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
 * Retrieve a single transport provider scoped strictly to the authorized organization.
 */
export async function getTransportProviderById({ organizationId, providerId }) {
  const validId = validateProviderId(providerId);
  const provider = await TransportProvider.findOne(
    scopeQueryToOrganization({ _id: validId }, organizationId),
  ).lean();

  if (!provider) {
    throw new AppError('Transport provider not found.', {
      statusCode: 404,
      code: 'PROVIDER_NOT_FOUND',
    });
  }

  return toSafeTransportProvider(provider);
}

/**
 * Update editable details of an organization-scoped transport provider.
 * Preserves existing status; status transitions must use updateTransportProviderStatus.
 */
export async function updateTransportProvider({ organizationId, userId, providerId, input }) {
  const validId = validateProviderId(providerId);
  const updates = validateUpdateProviderInput(input);

  try {
    const provider = await TransportProvider.findOneAndUpdate(
      scopeQueryToOrganization({ _id: validId }, organizationId),
      {
        $set: {
          ...updates,
          updatedBy: userId,
        },
      },
      {
        returnDocument: 'after',
        runValidators: true,
      },
    ).lean();

    if (!provider) {
      throw new AppError('Transport provider not found.', {
        statusCode: 404,
        code: 'PROVIDER_NOT_FOUND',
      });
    }

    return toSafeTransportProvider(provider);
  } catch (error) {
    if (isDuplicateProviderError(error)) {
      throw new AppError('A transport provider with this name already exists in your organization.', {
        statusCode: 409,
        code: 'PROVIDER_ALREADY_EXISTS',
      });
    }
    throw error;
  }
}

/**
 * Activate or softly deactivate a transport provider within the authorized organization.
 */
export async function updateTransportProviderStatus({ organizationId, userId, providerId, input }) {
  const validId = validateProviderId(providerId);
  const { status } = validateProviderStatusInput(input);

  const provider = await TransportProvider.findOneAndUpdate(
    scopeQueryToOrganization({ _id: validId }, organizationId),
    {
      $set: {
        status,
        updatedBy: userId,
      },
    },
    {
      returnDocument: 'after',
      runValidators: true,
    },
  ).lean();

  if (!provider) {
    throw new AppError('Transport provider not found.', {
      statusCode: 404,
      code: 'PROVIDER_NOT_FOUND',
    });
  }

  return toSafeTransportProvider(provider);
}

/**
 * Reusable guard for upcoming assignment/shipment workflows to ensure an inactive provider
 * is never silently treated as active.
 */
export async function requireActiveTransportProvider({ organizationId, providerId }) {
  const provider = await getTransportProviderById({ organizationId, providerId });
  if (provider.status !== 'active') {
    throw new AppError('Transport provider is inactive and cannot be assigned.', {
      statusCode: 409,
      code: 'PROVIDER_INACTIVE',
    });
  }
  return provider;
}
