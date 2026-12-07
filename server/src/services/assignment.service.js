import { Shipment } from '../models/Shipment.js';
import { ShipmentAssignment } from '../models/ShipmentAssignment.js';
import { TransportQuotation } from '../models/TransportQuotation.js';
import { Vehicle } from '../models/Vehicle.js';
import { AppError } from '../utils/errors.js';
import { toSafeAssignment } from '../utils/serializers.js';
import {
  validateAssignmentId,
  validateCancelAssignmentInput,
  validateCreateAssignmentInput,
  validateListAssignmentsQuery,
} from '../utils/validation.js';
import { requireAssignableDriver } from './driver.service.js';
import { createNotificationsForEvent } from './notification.service.js';
import { scopeQueryToOrganization } from './organization.service.js';
import { getShipmentById } from './shipment.service.js';
import { appendShipmentEvent } from './shipmentEvent.service.js';
import { requireActiveTransportProvider } from './transportProvider.service.js';
import { releaseVehicleIfSafe, requireAssignableVehicle } from './vehicle.service.js';

const ASSIGNMENT_POPULATE = [
  {
    path: 'shipment',
    select:
      '_id shipmentNumber description cargoType weightKg origin destination pickupDate expectedDeliveryDate status',
  },
  {
    path: 'transportProvider',
    select: '_id name status',
  },
  {
    path: 'vehicle',
    select:
      '_id registrationNumber vehicleType capacityKg operationalStatus availabilityStatus',
  },
  {
    path: 'driver',
    select: '_id fullName phone licenseNumber licenseClass licenseExpiryDate status',
  },
  {
    path: 'selectedQuotation',
    select: '_id quotedAmount currency estimatedTransitDays selectedAt status',
  },
];

function isDuplicateKeyError(error) {
  return Boolean(error && error.code === 11000);
}

function mapAssignmentDuplicateError(error) {
  const keyFields = [
    ...Object.keys(error?.keyPattern || {}),
    ...Object.keys(error?.keyValue || {}),
  ];
  const msg = String(error?.message || '');

  if (keyFields.includes('shipment') || msg.includes('shipment_1')) {
    return new AppError('Shipment already has an active transport assignment.', {
      statusCode: 409,
      code: 'SHIPMENT_ALREADY_ASSIGNED',
    });
  }
  if (keyFields.includes('vehicle') || msg.includes('vehicle_1')) {
    return new AppError('Vehicle already has an active transport assignment.', {
      statusCode: 409,
      code: 'VEHICLE_ALREADY_ASSIGNED',
    });
  }
  if (keyFields.includes('driver') || msg.includes('driver_1')) {
    return new AppError('Driver already has an active transport assignment.', {
      statusCode: 409,
      code: 'DRIVER_ALREADY_ASSIGNED',
    });
  }

  return new AppError('An active assignment conflict occurred.', {
    statusCode: 409,
    code: 'ASSIGNMENT_CONFLICT',
  });
}

async function compensateAssignmentCreation({
  organizationId,
  assignmentId,
  shipmentId,
  shipmentUpdated,
  vehicleId,
  vehicleReserved,
  vehicleClaimAttempted,
  userId,
}) {
  let shipmentReverted = false;

  if (shipmentUpdated) {
    try {
      const revertedShipment = await Shipment.findOneAndUpdate(
        scopeQueryToOrganization({ _id: shipmentId, status: 'assigned' }, organizationId),
        {
          $set: {
            status: 'pending',
            updatedBy: userId,
          },
        },
        { returnDocument: 'after' },
      ).lean();

      shipmentReverted = Boolean(revertedShipment);
      if (!shipmentReverted) {
        const currentShipment = await Shipment.findOne(
          scopeQueryToOrganization({ _id: shipmentId }, organizationId),
        )
          .select('status')
          .lean()
          .catch(() => null);
        console.error(
          `[assignment-rollback] Preserving assignment ${String(assignmentId)} because shipment ${String(shipmentId)} is no longer in "assigned" status (current status: "${currentShipment?.status || 'unknown'}").`,
        );
      }
    } catch (err) {
      console.error(`[assignment-rollback] Failed to restore shipment status: ${err.message}`);
    }
  }

  // Only delete the active assignment when this operation never moved the shipment to "assigned"
  // or when this compensation atomically reverted its own "assigned" state back to "pending".
  const safeToRemoveAssignment = Boolean(assignmentId) && (!shipmentUpdated || shipmentReverted);
  let assignmentRemoved = false;

  if (safeToRemoveAssignment) {
    try {
      const deleteResult = await ShipmentAssignment.deleteOne(
        scopeQueryToOrganization({ _id: assignmentId, status: 'active' }, organizationId),
      );
      assignmentRemoved = deleteResult.deletedCount > 0;
    } catch (err) {
      console.error(`[assignment-rollback] Failed to remove partial assignment: ${err.message}`);
    }
  }

  if (assignmentRemoved && (vehicleReserved || vehicleClaimAttempted)) {
    await releaseVehicleIfSafe({ organizationId, vehicleId, userId }).catch((err) => {
      console.error(`[assignment-rollback] Failed to release reserved vehicle: ${err.message}`);
    });
  }
}

async function compensateAssignmentCancellation({
  organizationId,
  assignmentId,
  shipmentId,
  shipmentUpdated,
  assignmentUpdated,
  userId,
}) {
  let shipmentIsAssigned = false;

  if (shipmentUpdated) {
    try {
      const restoredShipment = await Shipment.findOneAndUpdate(
        scopeQueryToOrganization({ _id: shipmentId, status: 'pending' }, organizationId),
        {
          $set: {
            status: 'assigned',
            updatedBy: userId,
          },
        },
        { returnDocument: 'after' },
      ).lean();
      shipmentIsAssigned = Boolean(restoredShipment);
    } catch (err) {
      console.error(`[assignment-rollback] Failed to restore shipment to assigned: ${err.message}`);
    }
  } else {
    shipmentIsAssigned = Boolean(
      await Shipment.exists(
        scopeQueryToOrganization({ _id: shipmentId, status: 'assigned' }, organizationId),
      ).catch(() => false),
    );
  }

  if (assignmentUpdated && shipmentIsAssigned) {
    await ShipmentAssignment.findOneAndUpdate(
      scopeQueryToOrganization({ _id: assignmentId, status: 'cancelled' }, organizationId),
      {
        $set: {
          status: 'active',
          cancelledAt: null,
          cancellationReason: '',
          updatedBy: userId,
        },
      },
    ).catch((err) => {
      console.error(`[assignment-rollback] Failed to restore active assignment: ${err.message}`);
    });
  }
}

/**
 * Assign an eligible pending shipment to an active transport provider,
 * operational/available vehicle, and active licensed driver in the same organization,
 * transitioning the shipment to assigned and recording an assignment_created event.
 */
export async function createAssignment({ organizationId, userId, input }) {
  const data = validateCreateAssignmentInput(input);

  const shipment = await getShipmentById({
    organizationId,
    shipmentId: data.shipment,
  });

  const shipmentAlreadyAssigned = await ShipmentAssignment.exists(
    scopeQueryToOrganization({ shipment: shipment.id, status: 'active' }, organizationId),
  );
  if (shipmentAlreadyAssigned) {
    throw new AppError('Shipment already has an active transport assignment.', {
      statusCode: 409,
      code: 'SHIPMENT_ALREADY_ASSIGNED',
    });
  }

  if (shipment.status !== 'pending') {
    throw new AppError('Only pending shipments can receive transport assignments.', {
      statusCode: 409,
      code: 'SHIPMENT_NOT_PENDING',
    });
  }

  const provider = await requireActiveTransportProvider({
    organizationId,
    providerId: data.transportProvider,
  });

  const vehicle = await requireAssignableVehicle({
    organizationId,
    vehicleId: data.vehicle,
    expectedProviderId: provider.id,
  });

  const driver = await requireAssignableDriver({
    organizationId,
    driverId: data.driver,
    expectedProviderId: provider.id,
  });

  const driverAlreadyAssigned = await ShipmentAssignment.exists(
    scopeQueryToOrganization({ driver: driver.id, status: 'active' }, organizationId),
  );
  if (driverAlreadyAssigned) {
    throw new AppError('Driver already has an active transport assignment.', {
      statusCode: 409,
      code: 'DRIVER_ALREADY_ASSIGNED',
    });
  }

  const selectedQuotation = await TransportQuotation.findOne(
    scopeQueryToOrganization({ shipment: shipment.id, status: 'selected' }, organizationId),
  )
    .select('_id transportProvider')
    .lean();

  if (
    selectedQuotation &&
    String(selectedQuotation.transportProvider) !== String(provider.id)
  ) {
    throw new AppError(
      'Selected transport provider does not match the shipment\'s selected quotation.',
      {
        statusCode: 409,
        code: 'ASSIGNMENT_QUOTATION_PROVIDER_MISMATCH',
      },
    );
  }

  let created = null;
  let vehicleClaimAttempted = false;
  let vehicleReserved = false;
  let shipmentUpdated = false;
  let assignmentCreatedEvent = null;
  const assignedAt = new Date();
  try {
    // Step 1: Create active assignment first so partial unique indexes serialize shipment/vehicle/driver claims.
    created = await ShipmentAssignment.create({
      organization: organizationId,
      shipment: shipment.id,
      transportProvider: provider.id,
      vehicle: vehicle.id,
      driver: driver.id,
      selectedQuotation: selectedQuotation ? selectedQuotation._id : null,
      status: 'active',
      assignedAt,
      createdBy: userId,
      updatedBy: userId,
    });

    // Step 2: Atomically claim operational/available vehicle after assignment uniqueness is locked.
    vehicleClaimAttempted = true;
    const reservedVehicle = await Vehicle.findOneAndUpdate(
      scopeQueryToOrganization(
        {
          _id: vehicle.id,
          transportProvider: provider.id,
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
      { returnDocument: 'after' },
    ).lean();

    if (!reservedVehicle) {
      throw new AppError('Vehicle is no longer operational and available for assignment.', {
        statusCode: 409,
        code: 'VEHICLE_NOT_ASSIGNABLE',
      });
    }
    vehicleReserved = true;

    // Step 3: Atomically transition pending -> assigned so cancelled or moved shipments cannot be overwritten.
    const updatedShipment = await Shipment.findOneAndUpdate(
      scopeQueryToOrganization({ _id: shipment.id, status: 'pending' }, organizationId),
      {
        $set: {
          status: 'assigned',
          updatedBy: userId,
        },
      },
      { returnDocument: 'after' },
    ).lean();

    if (!updatedShipment) {
      throw new AppError('Shipment is no longer pending and cannot be assigned.', {
        statusCode: 409,
        code: 'SHIPMENT_NOT_PENDING',
      });
    }
    shipmentUpdated = true;

    // Step 4: Append assignment_created operational audit event.
    assignmentCreatedEvent = await appendShipmentEvent({
      organizationId,
      shipmentId: shipment.id,
      assignmentId: created._id,
      eventType: 'assignment_created',
      previousStatus: 'pending',
      newStatus: 'assigned',
      description: `Shipment ${shipment.shipmentNumber} assigned to ${provider.name} (Vehicle ${vehicle.registrationNumber}, Driver ${driver.fullName}).`,
      metadata: {
        providerName: provider.name,
        vehicleRegistrationNumber: vehicle.registrationNumber,
        driverName: driver.fullName,
      },
      occurredAt: assignedAt,
      recordedBy: userId,
    });
  } catch (error) {
    await compensateAssignmentCreation({
      organizationId,
      assignmentId: created?._id,
      shipmentId: shipment.id,
      shipmentUpdated,
      vehicleId: vehicle.id,
      vehicleReserved,
      vehicleClaimAttempted,
      userId,
    });
    if (isDuplicateKeyError(error)) {
      throw mapAssignmentDuplicateError(error);
    }
    throw error;
  }

  const populated = await ShipmentAssignment.findOne(
    scopeQueryToOrganization({ _id: created._id }, organizationId),
  )
    .populate(ASSIGNMENT_POPULATE)
    .lean();

  await createNotificationsForEvent({
    organizationId,
    actorUserId: userId,
    type: 'assignment_created',
    title: `Assignment Created: ${shipment.shipmentNumber}`,
    message: `Shipment ${shipment.shipmentNumber} assigned to ${provider.name} (Vehicle ${vehicle.registrationNumber}).`,
    resourceType: 'shipment',
    resourceId: shipment.id,
    relatedShipmentId: shipment.id,
    dedupeKey: `assignment_created:event:${assignmentCreatedEvent.id}`,
  });

  return toSafeAssignment(populated);
}

/**
 * List organization-scoped assignments with optional filters, deterministic sorting, and pagination.
 */
export async function listAssignments({
  organizationId,
  query,
  fixedShipmentId = null,
}) {
  const { shipmentId, providerId, vehicleId, driverId, status, page, limit } =
    validateListAssignmentsQuery(query, { allowShipmentFilter: !fixedShipmentId });

  let scopedShipment = null;
  if (fixedShipmentId) {
    scopedShipment = await getShipmentById({
      organizationId,
      shipmentId: fixedShipmentId,
    });
  }

  const filter = {};
  const effectiveShipmentId = fixedShipmentId ? scopedShipment.id : shipmentId;
  if (effectiveShipmentId) {
    filter.shipment = effectiveShipmentId;
  }
  if (providerId) {
    filter.transportProvider = providerId;
  }
  if (vehicleId) {
    filter.vehicle = vehicleId;
  }
  if (driverId) {
    filter.driver = driverId;
  }
  if (status !== 'all') {
    filter.status = status;
  }

  const scopedFilter = scopeQueryToOrganization(filter, organizationId);
  const skip = (page - 1) * limit;

  const [items, total] = await Promise.all([
    ShipmentAssignment.find(scopedFilter)
      .populate(ASSIGNMENT_POPULATE)
      .sort({ assignedAt: -1, _id: -1 })
      .skip(skip)
      .limit(limit)
      .lean(),
    ShipmentAssignment.countDocuments(scopedFilter),
  ]);

  const totalPages = total === 0 ? 1 : Math.ceil(total / limit);

  return {
    ...(scopedShipment ? { shipment: scopedShipment } : {}),
    assignments: items.map(toSafeAssignment),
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
 * Retrieve a single assignment strictly scoped to the authorized organization.
 */
export async function getAssignmentById({ organizationId, assignmentId }) {
  const validId = validateAssignmentId(assignmentId);
  const assignment = await ShipmentAssignment.findOne(
    scopeQueryToOrganization({ _id: validId }, organizationId),
  )
    .populate(ASSIGNMENT_POPULATE)
    .lean();

  if (!assignment) {
    throw new AppError('Assignment not found.', {
      statusCode: 404,
      code: 'ASSIGNMENT_NOT_FOUND',
    });
  }

  return toSafeAssignment(assignment);
}

/**
 * Cancel an active assignment before pickup, return its shipment to pending,
 * record an immutable event, preserve historical records, and safely release vehicle availability.
 */
export async function cancelAssignment({ organizationId, userId, assignmentId, input }) {
  const validId = validateAssignmentId(assignmentId);
  const { cancellationReason } = validateCancelAssignmentInput(input);

  const existing = await ShipmentAssignment.findOne(
    scopeQueryToOrganization({ _id: validId }, organizationId),
  ).lean();

  if (!existing) {
    throw new AppError('Assignment not found.', {
      statusCode: 404,
      code: 'ASSIGNMENT_NOT_FOUND',
    });
  }

  if (existing.status === 'cancelled') {
    throw new AppError('Assignment is already cancelled.', {
      statusCode: 409,
      code: 'ASSIGNMENT_ALREADY_CANCELLED',
    });
  }

  if (existing.status === 'completed') {
    throw new AppError('Completed assignments cannot be cancelled.', {
      statusCode: 409,
      code: 'ASSIGNMENT_ALREADY_COMPLETED',
    });
  }

  const linkedShipment = await Shipment.findOne(
    scopeQueryToOrganization({ _id: existing.shipment }, organizationId),
  ).lean();

  if (!linkedShipment) {
    throw new AppError('Associated shipment not found.', {
      statusCode: 404,
      code: 'SHIPMENT_NOT_FOUND',
    });
  }

  if (linkedShipment.status !== 'assigned') {
    throw new AppError(
      `Cannot cancel assignment once shipment has reached "${linkedShipment.status}" status.`,
      {
        statusCode: 409,
        code: 'CANNOT_CANCEL_ASSIGNMENT_AFTER_PICKUP',
      },
    );
  }

  const cancelledAt = new Date();
  let updatedShipment = null;
  let updatedAssignment = null;
  let assignmentCancelledEvent = null;

  try {
    // Step 1: Atomically claim shipment assigned -> pending so pickup & cancel cannot both win.
    updatedShipment = await Shipment.findOneAndUpdate(
      scopeQueryToOrganization({ _id: linkedShipment._id, status: 'assigned' }, organizationId),
      {
        $set: {
          status: 'pending',
          updatedBy: userId,
        },
      },
      { returnDocument: 'after' },
    ).lean();

    if (!updatedShipment) {
      const latestAssignment = await ShipmentAssignment.findOne(
        scopeQueryToOrganization({ _id: validId }, organizationId),
      )
        .select('status')
        .lean();
      if (latestAssignment?.status === 'cancelled') {
        throw new AppError('Assignment is already cancelled.', {
          statusCode: 409,
          code: 'ASSIGNMENT_ALREADY_CANCELLED',
        });
      }
      throw new AppError(
        'Cannot cancel assignment because shipment status changed concurrently.',
        {
          statusCode: 409,
          code: 'CANNOT_CANCEL_ASSIGNMENT_AFTER_PICKUP',
        },
      );
    }

    // Step 2: Transition active assignment -> cancelled.
    updatedAssignment = await ShipmentAssignment.findOneAndUpdate(
      scopeQueryToOrganization({ _id: validId, status: 'active' }, organizationId),
      {
        $set: {
          status: 'cancelled',
          cancelledAt,
          cancellationReason,
          updatedBy: userId,
        },
      },
      {
        returnDocument: 'after',
        runValidators: true,
      },
    ).lean();

    if (!updatedAssignment) {
      throw new AppError('Assignment could not be cancelled due to a concurrent update.', {
        statusCode: 409,
        code: 'ASSIGNMENT_ALREADY_CANCELLED',
      });
    }

    // Step 3: Append assignment_cancelled event; compensate safely if event persistence fails.
    assignmentCancelledEvent = await appendShipmentEvent({
      organizationId,
      shipmentId: linkedShipment._id,
      assignmentId: updatedAssignment._id,
      eventType: 'assignment_cancelled',
      previousStatus: 'assigned',
      newStatus: 'pending',
      description: `Transport assignment cancelled for ${linkedShipment.shipmentNumber}; shipment returned to pending.`,
      metadata: { cancellationReason },
      occurredAt: cancelledAt,
      recordedBy: userId,
    });
  } catch (error) {
    await compensateAssignmentCancellation({
      organizationId,
      assignmentId: validId,
      shipmentId: linkedShipment._id,
      shipmentUpdated: Boolean(updatedShipment),
      assignmentUpdated: Boolean(updatedAssignment),
      userId,
    });
    throw error;
  }

  // Step 4: Safely release vehicle availability without failing an already-committed cancellation.
  try {
    await releaseVehicleIfSafe({
      organizationId,
      vehicleId: existing.vehicle,
      userId,
    });
  } catch (releaseError) {
    console.error(
      `[vehicle-release-error] Failed to release vehicle ${String(existing.vehicle)} after assignment cancellation: ${releaseError?.message || 'Unknown error'}`,
    );
  }

  const populated = await ShipmentAssignment.findOne(
    scopeQueryToOrganization({ _id: updatedAssignment._id }, organizationId),
  )
    .populate(ASSIGNMENT_POPULATE)
    .lean();

  await createNotificationsForEvent({
    organizationId,
    actorUserId: userId,
    type: 'assignment_cancelled',
    title: `Assignment Cancelled: ${linkedShipment.shipmentNumber}`,
    message: `Transport assignment for shipment ${linkedShipment.shipmentNumber} was cancelled; shipment returned to pending.`,
    resourceType: 'shipment',
    resourceId: linkedShipment._id,
    relatedShipmentId: linkedShipment._id,
    dedupeKey: `assignment_cancelled:event:${assignmentCancelledEvent.id}`,
  });

  return toSafeAssignment(populated);
}
