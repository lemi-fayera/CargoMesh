import { ShipmentAssignment } from '../models/ShipmentAssignment.js';
import { Vehicle } from '../models/Vehicle.js';
import { AppError } from '../utils/errors.js';
import { toSafeVehicle } from '../utils/serializers.js';
import {
  normalizeRegistrationNumber,
  validateCreateVehicleInput,
  validateListVehiclesQuery,
  validateUpdateVehicleInput,
  validateVehicleId,
  validateVehicleStatusInput,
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

function isDuplicateVehicleError(error) {
  return Boolean(error && error.code === 11000);
}

/**
 * Create an organization-scoped vehicle linked to an active transport provider in the same organization.
 */
export async function createVehicle({ organizationId, userId, input }) {
  const data = validateCreateVehicleInput(input);

  // Enforce same-organization ownership and active status of the transport provider.
  await requireActiveTransportProvider({
    organizationId,
    providerId: data.transportProvider,
  });

  try {
    const created = await Vehicle.create({
      ...data,
      organization: organizationId,
      operationalStatus: 'operational',
      availabilityStatus: 'available',
      createdBy: userId,
      updatedBy: userId,
    });

    const populated = await Vehicle.findOne(
      scopeQueryToOrganization({ _id: created._id }, organizationId),
    )
      .populate(PROVIDER_POPULATE)
      .lean();

    return toSafeVehicle(populated);
  } catch (error) {
    if (isDuplicateVehicleError(error)) {
      throw new AppError(
        'A vehicle with this registration number already exists in your organization.',
        {
          statusCode: 409,
          code: 'VEHICLE_ALREADY_EXISTS',
        },
      );
    }
    throw error;
  }
}

/**
 * List organization-scoped vehicles with optional provider, search, and status filters.
 */
export async function listVehicles({ organizationId, query, fixedProviderId = null }) {
  const { search, providerId, operationalStatus, availabilityStatus, page, limit } =
    validateListVehiclesQuery(query, { allowProviderFilter: !fixedProviderId });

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
  if (operationalStatus !== 'all') {
    filter.operationalStatus = operationalStatus;
  }
  if (availabilityStatus !== 'all') {
    filter.availabilityStatus = availabilityStatus;
  }
  if (search) {
    const normalizedSearch = normalizeRegistrationNumber(search);
    if (normalizedSearch) {
      filter.normalizedRegistrationNumber = {
        $regex: escapeRegex(normalizedSearch),
        $options: 'i',
      };
    } else {
      filter.registrationNumber = {
        $regex: escapeRegex(search),
        $options: 'i',
      };
    }
  }

  const scopedFilter = scopeQueryToOrganization(filter, organizationId);
  const skip = (page - 1) * limit;

  const [items, total] = await Promise.all([
    Vehicle.find(scopedFilter)
      .populate(PROVIDER_POPULATE)
      .sort({ normalizedRegistrationNumber: 1, _id: 1 })
      .skip(skip)
      .limit(limit)
      .lean(),
    Vehicle.countDocuments(scopedFilter),
  ]);

  const totalPages = total === 0 ? 1 : Math.ceil(total / limit);

  return {
    ...(scopedProvider ? { provider: scopedProvider } : {}),
    vehicles: items.map(toSafeVehicle),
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
 * Fetch a single vehicle strictly scoped to the authorized organization.
 */
export async function getVehicleById({ organizationId, vehicleId }) {
  const validId = validateVehicleId(vehicleId);
  const vehicle = await Vehicle.findOne(
    scopeQueryToOrganization({ _id: validId }, organizationId),
  )
    .populate(PROVIDER_POPULATE)
    .lean();

  if (!vehicle) {
    throw new AppError('Vehicle not found.', {
      statusCode: 404,
      code: 'VEHICLE_NOT_FOUND',
    });
  }

  return toSafeVehicle(vehicle);
}

/**
 * Update editable vehicle attributes.
 * Never implicitly changes operationalStatus or availabilityStatus; validates any provider reassignment.
 */
export async function updateVehicle({ organizationId, userId, vehicleId, input }) {
  const validId = validateVehicleId(vehicleId);
  const updates = validateUpdateVehicleInput(input);

  if (Object.hasOwn(updates, 'transportProvider')) {
    await requireActiveTransportProvider({
      organizationId,
      providerId: updates.transportProvider,
    });

    const currentVehicle = await Vehicle.findOne(
      scopeQueryToOrganization({ _id: validId }, organizationId),
    )
      .select('transportProvider')
      .lean();
    if (
      currentVehicle &&
      String(currentVehicle.transportProvider) !== String(updates.transportProvider)
    ) {
      const hasActiveAssignment = await ShipmentAssignment.exists(
        scopeQueryToOrganization({ vehicle: validId, status: 'active' }, organizationId),
      );
      if (hasActiveAssignment) {
        throw new AppError(
          'Cannot reassign transport provider while vehicle has an active shipment assignment.',
          {
            statusCode: 409,
            code: 'VEHICLE_HAS_ACTIVE_ASSIGNMENT',
          },
        );
      }
    }
  }

  try {
    const vehicle = await Vehicle.findOneAndUpdate(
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

    if (!vehicle) {
      throw new AppError('Vehicle not found.', {
        statusCode: 404,
        code: 'VEHICLE_NOT_FOUND',
      });
    }

    return toSafeVehicle(vehicle);
  } catch (error) {
    if (isDuplicateVehicleError(error)) {
      throw new AppError(
        'A vehicle with this registration number already exists in your organization.',
        {
          statusCode: 409,
          code: 'VEHICLE_ALREADY_EXISTS',
        },
      );
    }
    throw error;
  }
}

/**
 * Enforce explicit operational and availability state transitions for a vehicle.
 * Retired and maintenance vehicles cannot become available without transitioning to operational.
 */
export async function updateVehicleStatus({ organizationId, userId, vehicleId, input }) {
  const validId = validateVehicleId(vehicleId);
  const requested = validateVehicleStatusInput(input);

  const existing = await Vehicle.findOne(
    scopeQueryToOrganization({ _id: validId }, organizationId),
  );

  if (!existing) {
    throw new AppError('Vehicle not found.', {
      statusCode: 404,
      code: 'VEHICLE_NOT_FOUND',
    });
  }

  const nextOperationalStatus =
    requested.operationalStatus ?? existing.operationalStatus;

  if (nextOperationalStatus !== 'operational') {
    if (requested.availabilityStatus === 'available') {
      throw new AppError(
        `A vehicle in "${nextOperationalStatus}" status cannot be marked available without transitioning to operational.`,
        {
          statusCode: 409,
          code: 'INVALID_STATUS_TRANSITION',
        },
      );
    }
  }

  const nextAvailabilityStatus =
    nextOperationalStatus !== 'operational'
      ? 'unavailable'
      : requested.availabilityStatus ?? existing.availabilityStatus;

  if (nextAvailabilityStatus === 'available') {
    const hasActiveAssignment = await ShipmentAssignment.exists(
      scopeQueryToOrganization({ vehicle: validId, status: 'active' }, organizationId),
    );
    if (hasActiveAssignment) {
      throw new AppError(
        'Cannot mark a vehicle available while it has an active shipment assignment.',
        {
          statusCode: 409,
          code: 'VEHICLE_HAS_ACTIVE_ASSIGNMENT',
        },
      );
    }
  }

  const updated = await Vehicle.findOneAndUpdate(
    scopeQueryToOrganization({ _id: validId }, organizationId),
    {
      $set: {
        operationalStatus: nextOperationalStatus,
        availabilityStatus: nextAvailabilityStatus,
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

  return toSafeVehicle(updated);
}

/**
 * Reusable guard for future shipment assignment workflows:
 * requires an operational, available vehicle whose transport provider is active.
 */
export async function requireAssignableVehicle({
  organizationId,
  vehicleId,
  expectedProviderId = null,
}) {
  const vehicle = await getVehicleById({ organizationId, vehicleId });
  if (expectedProviderId && vehicle.transportProviderId !== String(expectedProviderId)) {
    throw new AppError('Vehicle does not belong to the selected transport provider.', {
      statusCode: 409,
      code: 'VEHICLE_PROVIDER_MISMATCH',
    });
  }

  if (vehicle.operationalStatus !== 'operational' || vehicle.availabilityStatus !== 'available') {
    throw new AppError('Vehicle is not operational and available for assignment.', {
      statusCode: 409,
      code: 'VEHICLE_NOT_ASSIGNABLE',
    });
  }

  await requireActiveTransportProvider({
    organizationId,
    providerId: vehicle.transportProviderId,
  });

  return vehicle;
}

/**
 * Safely restore vehicle availability ONLY if the vehicle remains operational
 * and no active shipment assignment references it (verified before and after update).
 */
export async function releaseVehicleIfSafe({ organizationId, vehicleId, userId }) {
  const hasActiveBefore = await ShipmentAssignment.exists(
    scopeQueryToOrganization({ vehicle: vehicleId, status: 'active' }, organizationId),
  );
  if (hasActiveBefore) {
    return null;
  }

  const released = await Vehicle.findOneAndUpdate(
    scopeQueryToOrganization(
      {
        _id: vehicleId,
        operationalStatus: 'operational',
        availabilityStatus: 'unavailable',
      },
      organizationId,
    ),
    {
      $set: {
        availabilityStatus: 'available',
        updatedBy: userId,
      },
    },
    { returnDocument: 'after' },
  ).lean();

  if (!released) {
    return null;
  }

  // Re-verify no active assignment claimed this vehicle concurrently; if so, restore unavailable.
  const hasActiveAfter = await ShipmentAssignment.exists(
    scopeQueryToOrganization({ vehicle: vehicleId, status: 'active' }, organizationId),
  );
  if (hasActiveAfter) {
    await Vehicle.findOneAndUpdate(
      scopeQueryToOrganization(
        {
          _id: vehicleId,
          operationalStatus: 'operational',
          availabilityStatus: 'available',
        },
        organizationId,
      ),
      {
        $set: {
          availabilityStatus: 'unavailable',
          updatedBy: userId,
        },
      },
    );
    return null;
  }

  return released;
}
