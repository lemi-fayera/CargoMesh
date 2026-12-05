import { Driver } from '../models/Driver.js';
import { ShipmentAssignment } from '../models/ShipmentAssignment.js';
import { AppError } from '../utils/errors.js';
import { isDriverLicenseExpired, toSafeDriver } from '../utils/serializers.js';
import {
  normalizeLicenseNumber,
  validateCreateDriverInput,
  validateDriverId,
  validateDriverStatusInput,
  validateListDriversQuery,
  validateUpdateDriverInput,
} from '../utils/validation.js';
import { scopeQueryToOrganization } from './organization.service.js';
import {
  getTransportProviderById,
  requireActiveTransportProvider,
} from './transportProvider.service.js';

const PROVIDER_POPULATE = {
  path: 'transportProvider',
  select: '_id name status',
};

function escapeRegex(value) {
  return value.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

function isDuplicateDriverError(error) {
  return Boolean(error && error.code === 11000);
}

/**
 * Create an organization-scoped driver linked to an active transport provider in the same organization.
 */
export async function createDriver({ organizationId, userId, input }) {
  const data = validateCreateDriverInput(input);

  await requireActiveTransportProvider({
    organizationId,
    providerId: data.transportProvider,
  });

  try {
    const created = await Driver.create({
      ...data,
      organization: organizationId,
      status: 'active',
      createdBy: userId,
      updatedBy: userId,
    });

    const populated = await Driver.findOne(
      scopeQueryToOrganization({ _id: created._id }, organizationId),
    )
      .populate(PROVIDER_POPULATE)
      .lean();

    return toSafeDriver(populated);
  } catch (error) {
    if (isDuplicateDriverError(error)) {
      throw new AppError(
        'A driver with this licence number already exists in your organization.',
        {
          statusCode: 409,
          code: 'DRIVER_LICENSE_ALREADY_EXISTS',
        },
      );
    }
    throw error;
  }
}

/**
 * List organization-scoped drivers with search (name, licence number, phone, email),
 * provider/status filters, deterministic sorting, and pagination.
 */
export async function listDrivers({ organizationId, query, fixedProviderId = null }) {
  const { search, providerId, status, page, limit } = validateListDriversQuery(query, {
    allowProviderFilter: !fixedProviderId,
  });

  let scopedProvider = null;
  if (fixedProviderId) {
    scopedProvider = await getTransportProviderById({
      organizationId,
      providerId: fixedProviderId,
    });
  }

  const filter = {};
  const effectiveProviderId = fixedProviderId ? scopedProvider.id : providerId;
  if (effectiveProviderId) {
    filter.transportProvider = effectiveProviderId;
  }
  if (status !== 'all') {
    filter.status = status;
  }
  if (search) {
    const lowerSearch = escapeRegex(search.toLowerCase());
    const rawSearch = escapeRegex(search);
    const orClauses = [
      { normalizedName: { $regex: lowerSearch, $options: 'i' } },
      { email: { $regex: lowerSearch, $options: 'i' } },
      { phone: { $regex: rawSearch, $options: 'i' } },
    ];

    const normalizedLicenseSearch = normalizeLicenseNumber(search);
    if (normalizedLicenseSearch) {
      orClauses.push({
        normalizedLicenseNumber: {
          $regex: escapeRegex(normalizedLicenseSearch),
          $options: 'i',
        },
      });
    }

    filter.$or = orClauses;
  }

  const scopedFilter = scopeQueryToOrganization(filter, organizationId);
  const skip = (page - 1) * limit;

  const [items, total] = await Promise.all([
    Driver.find(scopedFilter)
      .populate(PROVIDER_POPULATE)
      .sort({ normalizedName: 1, _id: 1 })
      .skip(skip)
      .limit(limit)
      .lean(),
    Driver.countDocuments(scopedFilter),
  ]);

  const totalPages = total === 0 ? 1 : Math.ceil(total / limit);

  return {
    ...(scopedProvider ? { provider: scopedProvider } : {}),
    drivers: items.map(toSafeDriver),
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
 * Retrieve a single driver strictly scoped to the authorized organization.
 */
export async function getDriverById({ organizationId, driverId }) {
  const validId = validateDriverId(driverId);
  const driver = await Driver.findOne(
    scopeQueryToOrganization({ _id: validId }, organizationId),
  )
    .populate(PROVIDER_POPULATE)
    .lean();

  if (!driver) {
    throw new AppError('Driver not found.', {
      statusCode: 404,
      code: 'DRIVER_NOT_FOUND',
    });
  }

  return toSafeDriver(driver);
}

/**
 * Update editable driver attributes while preserving driver status.
 * Any provider reassignment requires an active provider in the same organization.
 */
export async function updateDriver({ organizationId, userId, driverId, input }) {
  const validId = validateDriverId(driverId);
  const updates = validateUpdateDriverInput(input);

  if (Object.hasOwn(updates, 'transportProvider')) {
    await requireActiveTransportProvider({
      organizationId,
      providerId: updates.transportProvider,
    });

    const currentDriver = await Driver.findOne(
      scopeQueryToOrganization({ _id: validId }, organizationId),
    )
      .select('transportProvider')
      .lean();
    if (
      currentDriver &&
      String(currentDriver.transportProvider) !== String(updates.transportProvider)
    ) {
      const hasActiveAssignment = await ShipmentAssignment.exists(
        scopeQueryToOrganization({ driver: validId, status: 'active' }, organizationId),
      );
      if (hasActiveAssignment) {
        throw new AppError(
          'Cannot reassign transport provider while driver has an active shipment assignment.',
          {
            statusCode: 409,
            code: 'DRIVER_HAS_ACTIVE_ASSIGNMENT',
          },
        );
      }
    }
  }

  try {
    const driver = await Driver.findOneAndUpdate(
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
    )
      .populate(PROVIDER_POPULATE)
      .lean();

    if (!driver) {
      throw new AppError('Driver not found.', {
        statusCode: 404,
        code: 'DRIVER_NOT_FOUND',
      });
    }

    return toSafeDriver(driver);
  } catch (error) {
    if (isDuplicateDriverError(error)) {
      throw new AppError(
        'A driver with this licence number already exists in your organization.',
        {
          statusCode: 409,
          code: 'DRIVER_LICENSE_ALREADY_EXISTS',
        },
      );
    }
    throw error;
  }
}

/**
 * Activate or softly deactivate a driver within the authorized organization.
 */
export async function updateDriverStatus({ organizationId, userId, driverId, input }) {
  const validId = validateDriverId(driverId);
  const { status } = validateDriverStatusInput(input);

  const driver = await Driver.findOneAndUpdate(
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
  )
    .populate(PROVIDER_POPULATE)
    .lean();

  if (!driver) {
    throw new AppError('Driver not found.', {
      statusCode: 404,
      code: 'DRIVER_NOT_FOUND',
    });
  }

  return toSafeDriver(driver);
}

/**
 * Reusable guard for future shipment assignment workflows:
 * verifies organization ownership, active driver status, non-expired licence,
 * and active same-organization transport provider.
 */
export async function requireAssignableDriver({
  organizationId,
  driverId,
  expectedProviderId = null,
  referenceDate = new Date(),
}) {
  const driver = await getDriverById({ organizationId, driverId });

  if (expectedProviderId && driver.transportProviderId !== String(expectedProviderId)) {
    throw new AppError('Driver does not belong to the selected transport provider.', {
      statusCode: 409,
      code: 'DRIVER_PROVIDER_MISMATCH',
    });
  }

  if (driver.status !== 'active') {
    throw new AppError('Driver is inactive and cannot be assigned.', {
      statusCode: 409,
      code: 'DRIVER_INACTIVE',
    });
  }

  if (isDriverLicenseExpired(driver.licenseExpiryDate, referenceDate)) {
    throw new AppError('Driver licence has expired and cannot be assigned.', {
      statusCode: 409,
      code: 'DRIVER_LICENSE_EXPIRED',
    });
  }

  await requireActiveTransportProvider({
    organizationId,
    providerId: driver.transportProviderId,
  });

  return driver;
}
