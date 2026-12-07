import { SHIPMENT_ALLOWED_TRANSITIONS } from '../constants/shipments.js';
import { Shipment } from '../models/Shipment.js';
import { ShipmentAssignment } from '../models/ShipmentAssignment.js';
import { ShipmentCounter } from '../models/ShipmentCounter.js';
import { TransportQuotation } from '../models/TransportQuotation.js';
import { AppError } from '../utils/errors.js';
import { toSafeShipment } from '../utils/serializers.js';
import {
  validateCreateShipmentInput,
  validateDeliveryConfirmationInput,
  validateInTransitInput,
  validateListShipmentsQuery,
  validatePickupConfirmationInput,
  validateShipmentId,
  validateShipmentStatusInput,
  validateUpdateShipmentInput,
} from '../utils/validation.js';
import { requireAssignableDriver } from './driver.service.js';
import { createNotificationsForEvent } from './notification.service.js';
import { scopeQueryToOrganization } from './organization.service.js';
import { appendShipmentEvent, listShipmentEvents } from './shipmentEvent.service.js';
import { requireActiveTransportProvider } from './transportProvider.service.js';
import { getVehicleById, releaseVehicleIfSafe } from './vehicle.service.js';

function escapeRegex(value) {
  return value.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

function isDuplicateKeyError(error) {
  return Boolean(error && error.code === 11000);
}

/**
 * Allocate the next organization-scoped sequential shipment number safely under concurrency.
 */
async function allocateNextShipmentNumber(organizationId, year = new Date().getUTCFullYear()) {
  for (let attempt = 0; attempt < 5; attempt += 1) {
    try {
      const counter = await ShipmentCounter.findOneAndUpdate(
        scopeQueryToOrganization({ year }, organizationId),
        { $inc: { seq: 1 } },
        { upsert: true, returnDocument: 'after' },
      ).lean();

      const sequence = String(counter.seq).padStart(5, '0');
      return `SHP-${year}-${sequence}`;
    } catch (error) {
      if (isDuplicateKeyError(error) && attempt < 4) {
        continue;
      }
      throw error;
    }
  }

  throw new AppError('Unable to allocate unique shipment number. Please retry.', {
    statusCode: 503,
    code: 'SHIPMENT_NUMBER_ALLOCATION_FAILED',
  });
}

/**
 * Create a new organization-scoped shipment in draft status and record its initial event.
 */
export async function createShipment({ organizationId, userId, input }) {
  const data = validateCreateShipmentInput(input);

  for (let attempt = 0; attempt < 3; attempt += 1) {
    const shipmentNumber = await allocateNextShipmentNumber(organizationId);
    let created = null;
    try {
      created = await Shipment.create({
        ...data,
        organization: organizationId,
        shipmentNumber,
        status: 'draft',
        createdBy: userId,
        updatedBy: userId,
      });
    } catch (error) {
      if (isDuplicateKeyError(error) && attempt < 2) {
        continue;
      }
      if (isDuplicateKeyError(error)) {
        throw new AppError('Shipment number collision occurred. Please retry.', {
          statusCode: 409,
          code: 'SHIPMENT_NUMBER_CONFLICT',
        });
      }
      throw error;
    }

    try {
      await appendShipmentEvent({
        organizationId,
        shipmentId: created._id,
        eventType: 'shipment_created',
        previousStatus: null,
        newStatus: 'draft',
        description: `Shipment ${shipmentNumber} created in draft status.`,
        metadata: { shipmentNumber },
        occurredAt: created.createdAt || new Date(),
        recordedBy: userId,
      });
    } catch (eventError) {
      await Shipment.deleteOne(scopeQueryToOrganization({ _id: created._id }, organizationId));
      throw eventError;
    }

    return toSafeShipment(created);
  }

  throw new AppError('Unable to create shipment.', {
    statusCode: 500,
    code: 'INTERNAL_SERVER_ERROR',
  });
}

/**
 * List organization-scoped shipments with search, status, cargo type, city filters, and pagination.
 */
export async function listShipments({ organizationId, query }) {
  const { search, status, cargoType, originCity, destinationCity, page, limit } =
    validateListShipmentsQuery(query);

  const filter = {};
  if (status !== 'all') {
    filter.status = status;
  }
  if (cargoType !== 'all') {
    filter.cargoType = cargoType;
  }
  if (originCity) {
    filter['origin.normalizedCity'] = {
      $regex: escapeRegex(originCity.toLowerCase()),
      $options: 'i',
    };
  }
  if (destinationCity) {
    filter['destination.normalizedCity'] = {
      $regex: escapeRegex(destinationCity.toLowerCase()),
      $options: 'i',
    };
  }
  if (search) {
    const escapedLower = escapeRegex(search.toLowerCase());
    const escapedRaw = escapeRegex(search);
    filter.$or = [
      { shipmentNumber: { $regex: escapedRaw, $options: 'i' } },
      { normalizedDescription: { $regex: escapedLower, $options: 'i' } },
    ];
  }

  const scopedFilter = scopeQueryToOrganization(filter, organizationId);
  const skip = (page - 1) * limit;

  const [items, total] = await Promise.all([
    Shipment.find(scopedFilter)
      .sort({ createdAt: -1, _id: -1 })
      .skip(skip)
      .limit(limit)
      .lean(),
    Shipment.countDocuments(scopedFilter),
  ]);

  const totalPages = total === 0 ? 1 : Math.ceil(total / limit);

  return {
    shipments: items.map(toSafeShipment),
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
 * Retrieve a single shipment strictly scoped to the authorized organization.
 */
export async function getShipmentById({ organizationId, shipmentId }) {
  const validId = validateShipmentId(shipmentId);
  const shipment = await Shipment.findOne(
    scopeQueryToOrganization({ _id: validId }, organizationId),
  ).lean();

  if (!shipment) {
    throw new AppError('Shipment not found.', {
      statusCode: 404,
      code: 'SHIPMENT_NOT_FOUND',
    });
  }

  return toSafeShipment(shipment);
}

/**
 * List chronological append-only events for an organization-owned shipment.
 */
export async function getShipmentEvents({ organizationId, shipmentId, query }) {
  return listShipmentEvents({
    organizationId,
    shipmentId,
    shipmentExistsCheck: getShipmentById,
    query,
  });
}

/**
 * Update editable fields of a non-cancelled, non-delivered shipment while preserving status.
 */
export async function updateShipment({ organizationId, userId, shipmentId, input }) {
  const validId = validateShipmentId(shipmentId);
  const updates = validateUpdateShipmentInput(input);

  const existing = await Shipment.findOne(
    scopeQueryToOrganization({ _id: validId }, organizationId),
  ).lean();

  if (!existing) {
    throw new AppError('Shipment not found.', {
      statusCode: 404,
      code: 'SHIPMENT_NOT_FOUND',
    });
  }

  if (existing.status === 'cancelled') {
    throw new AppError('Cancelled shipments cannot be edited.', {
      statusCode: 409,
      code: 'SHIPMENT_CANCELLED_IMMUTABLE',
    });
  }

  if (existing.status === 'delivered') {
    throw new AppError('Delivered shipments cannot be edited.', {
      statusCode: 409,
      code: 'SHIPMENT_DELIVERED_IMMUTABLE',
    });
  }

  const effectivePickupDate = updates.pickupDate || existing.pickupDate;
  const effectiveExpectedDeliveryDate =
    updates.expectedDeliveryDate || existing.expectedDeliveryDate;

  if (effectiveExpectedDeliveryDate.getTime() < effectivePickupDate.getTime()) {
    throw new AppError('Validation failed for shipment dates.', {
      statusCode: 400,
      code: 'VALIDATION_ERROR',
      details: [
        {
          field: 'expectedDeliveryDate',
          message: 'Expected delivery date cannot precede pickup date.',
        },
      ],
    });
  }

  const updated = await Shipment.findOneAndUpdate(
    scopeQueryToOrganization(
      { _id: validId, status: { $nin: ['cancelled', 'delivered'] } },
      organizationId,
    ),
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

  if (!updated) {
    throw new AppError('Shipment cannot be edited in its current status.', {
      statusCode: 409,
      code: 'SHIPMENT_IMMUTABLE',
    });
  }

  return toSafeShipment(updated);
}

/**
 * Transition shipment status for client pre-execution workflows (draft -> pending/cancelled, pending -> cancelled).
 */
export async function updateShipmentStatus({ organizationId, userId, shipmentId, input }) {
  const validId = validateShipmentId(shipmentId);
  const { status: nextStatus } = validateShipmentStatusInput(input);

  const existing = await Shipment.findOne(
    scopeQueryToOrganization({ _id: validId }, organizationId),
  ).lean();

  if (!existing) {
    throw new AppError('Shipment not found.', {
      statusCode: 404,
      code: 'SHIPMENT_NOT_FOUND',
    });
  }

  if (existing.status === nextStatus) {
    throw new AppError(`Shipment is already in "${nextStatus}" status.`, {
      statusCode: 409,
      code: 'INVALID_STATUS_TRANSITION',
    });
  }

  if (nextStatus === 'cancelled') {
    if (
      existing.status === 'picked_up' ||
      existing.status === 'in_transit' ||
      existing.status === 'delivered'
    ) {
      throw new AppError('Cannot cancel a shipment once cargo pickup has been confirmed.', {
        statusCode: 409,
        code: 'INVALID_STATUS_TRANSITION',
      });
    }

    const hasActiveAssignment = await ShipmentAssignment.exists(
      scopeQueryToOrganization({ shipment: validId, status: 'active' }, organizationId),
    );
    if (hasActiveAssignment) {
      throw new AppError(
        'Cannot cancel a shipment that has an active transport assignment. Cancel the assignment first.',
        {
          statusCode: 409,
          code: 'SHIPMENT_HAS_ACTIVE_ASSIGNMENT',
        },
      );
    }

    const hasSelectedQuotation = await TransportQuotation.exists(
      scopeQueryToOrganization({ shipment: validId, status: 'selected' }, organizationId),
    );
    if (hasSelectedQuotation) {
      throw new AppError(
        'Cannot cancel a shipment while a transport quotation is selected.',
        {
          statusCode: 409,
          code: 'SHIPMENT_HAS_SELECTED_QUOTATION',
        },
      );
    }
  }

  const allowedTargets = SHIPMENT_ALLOWED_TRANSITIONS[existing.status] || [];
  if (!allowedTargets.includes(nextStatus)) {
    const message =
      existing.status === 'cancelled'
        ? 'Cancelled shipments cannot transition to another status.'
        : existing.status === 'delivered'
          ? 'Delivered shipments cannot be reopened.'
          : `Cannot transition shipment from "${existing.status}" to "${nextStatus}".`;
    throw new AppError(message, {
      statusCode: 409,
      code: 'INVALID_STATUS_TRANSITION',
    });
  }

  const updated = await Shipment.findOneAndUpdate(
    scopeQueryToOrganization({ _id: validId, status: existing.status }, organizationId),
    {
      $set: {
        status: nextStatus,
        updatedBy: userId,
      },
    },
    {
      returnDocument: 'after',
      runValidators: true,
    },
  ).lean();

  if (!updated) {
    throw new AppError(
      'Shipment status changed concurrently. Refresh and retry if still applicable.',
      {
        statusCode: 409,
        code: 'INVALID_STATUS_TRANSITION',
      },
    );
  }

  if (nextStatus === 'cancelled') {
    const [concurrentAssignment, concurrentQuotation] = await Promise.all([
      ShipmentAssignment.exists(
        scopeQueryToOrganization({ shipment: validId, status: 'active' }, organizationId),
      ),
      TransportQuotation.exists(
        scopeQueryToOrganization({ shipment: validId, status: 'selected' }, organizationId),
      ),
    ]);

    if (concurrentAssignment || concurrentQuotation) {
      await Shipment.findOneAndUpdate(
        scopeQueryToOrganization({ _id: updated._id, status: 'cancelled' }, organizationId),
        {
          $set: {
            status: existing.status,
            updatedBy: userId,
          },
        },
      ).catch((err) => {
        console.error(`[shipment-rollback] Failed to revert concurrent cancellation: ${err.message}`);
      });

      if (concurrentAssignment) {
        throw new AppError(
          'Cannot cancel a shipment that has an active transport assignment. Cancel the assignment first.',
          {
            statusCode: 409,
            code: 'SHIPMENT_HAS_ACTIVE_ASSIGNMENT',
          },
        );
      }

      throw new AppError('Cannot cancel a shipment while a transport quotation is selected.', {
        statusCode: 409,
        code: 'SHIPMENT_HAS_SELECTED_QUOTATION',
      });
    }
  }

  let recordedEvent = null;
  try {
    recordedEvent = await appendShipmentEvent({
      organizationId,
      shipmentId: updated._id,
      eventType: nextStatus === 'pending' ? 'shipment_submitted' : 'shipment_cancelled',
      previousStatus: existing.status,
      newStatus: nextStatus,
      description:
        nextStatus === 'pending'
          ? `Shipment ${updated.shipmentNumber} submitted to pending.`
          : `Shipment ${updated.shipmentNumber} cancelled.`,
      occurredAt: new Date(),
      recordedBy: userId,
    });
  } catch (eventError) {
    await Shipment.findOneAndUpdate(
      scopeQueryToOrganization({ _id: updated._id, status: nextStatus }, organizationId),
      {
        $set: {
          status: existing.status,
          updatedBy: userId,
        },
      },
    ).catch((err) => {
      console.error(`[shipment-rollback] Failed to restore shipment status: ${err.message}`);
    });
    throw eventError;
  }

  if (nextStatus === 'pending') {
    await createNotificationsForEvent({
      organizationId,
      actorUserId: userId,
      type: 'shipment_submitted',
      title: `Shipment ${updated.shipmentNumber} Submitted`,
      message: `Shipment ${updated.shipmentNumber} (${updated.origin?.city} to ${updated.destination?.city}) is pending assignment.`,
      resourceType: 'shipment',
      resourceId: updated._id,
      relatedShipmentId: updated._id,
      dedupeKey: `shipment_submitted:event:${recordedEvent.id}`,
    });
  }

  return toSafeShipment(updated);
}

/**
 * Confirm cargo pickup for an assigned shipment whose active vehicle and driver remain eligible.
 */
export async function confirmShipmentPickup({ organizationId, userId, shipmentId, input }) {
  const validId = validateShipmentId(shipmentId);
  const { occurredAt, driverConfirmed, notes } = validatePickupConfirmationInput(input);

  const existing = await Shipment.findOne(
    scopeQueryToOrganization({ _id: validId }, organizationId),
  ).lean();

  if (!existing) {
    throw new AppError('Shipment not found.', {
      statusCode: 404,
      code: 'SHIPMENT_NOT_FOUND',
    });
  }

  if (
    existing.status === 'picked_up' ||
    existing.status === 'in_transit' ||
    existing.status === 'delivered'
  ) {
    throw new AppError('Shipment pickup has already been confirmed.', {
      statusCode: 409,
      code: 'PICKUP_ALREADY_CONFIRMED',
    });
  }

  if (existing.status !== 'assigned') {
    throw new AppError(
      `Pickup can only be confirmed when shipment is assigned (current status: "${existing.status}").`,
      {
        statusCode: 409,
        code: 'INVALID_STATUS_TRANSITION',
      },
    );
  }

  const activeAssignment = await ShipmentAssignment.findOne(
    scopeQueryToOrganization({ shipment: validId, status: 'active' }, organizationId),
  ).lean();

  if (!activeAssignment) {
    throw new AppError('An active transport assignment is required to confirm pickup.', {
      statusCode: 409,
      code: 'ACTIVE_ASSIGNMENT_REQUIRED',
    });
  }

  await requireActiveTransportProvider({
    organizationId,
    providerId: activeAssignment.transportProvider,
  });

  const vehicle = await getVehicleById({
    organizationId,
    vehicleId: activeAssignment.vehicle,
  });
  if (
    vehicle.transportProviderId !== String(activeAssignment.transportProvider) ||
    vehicle.operationalStatus !== 'operational'
  ) {
    throw new AppError(
      'Assigned vehicle is no longer operational for pickup confirmation.',
      {
        statusCode: 409,
        code: 'VEHICLE_NOT_ELIGIBLE',
      },
    );
  }

  const driver = await requireAssignableDriver({
    organizationId,
    driverId: activeAssignment.driver,
    expectedProviderId: activeAssignment.transportProvider,
  });

  const updated = await Shipment.findOneAndUpdate(
    scopeQueryToOrganization({ _id: validId, status: 'assigned' }, organizationId),
    {
      $set: {
        status: 'picked_up',
        pickupConfirmedAt: occurredAt,
        updatedBy: userId,
      },
    },
    {
      returnDocument: 'after',
      runValidators: true,
    },
  ).lean();

  if (!updated) {
    throw new AppError('Shipment pickup could not be confirmed due to a concurrent update.', {
      statusCode: 409,
      code: 'PICKUP_ALREADY_CONFIRMED',
    });
  }

  const assignmentStillActive = await ShipmentAssignment.exists(
    scopeQueryToOrganization({ _id: activeAssignment._id, status: 'active' }, organizationId),
  );
  if (!assignmentStillActive) {
    await Shipment.findOneAndUpdate(
      scopeQueryToOrganization({ _id: updated._id, status: 'picked_up' }, organizationId),
      {
        $set: {
          status: 'assigned',
          pickupConfirmedAt: existing.pickupConfirmedAt || null,
          updatedBy: userId,
        },
      },
    ).catch((err) => {
      console.error(`[shipment-rollback] Failed to revert pickup after assignment change: ${err.message}`);
    });
    throw new AppError('An active transport assignment is required to confirm pickup.', {
      statusCode: 409,
      code: 'ACTIVE_ASSIGNMENT_REQUIRED',
    });
  }

  let pickupEvent = null;
  try {
    pickupEvent = await appendShipmentEvent({
      organizationId,
      shipmentId: updated._id,
      assignmentId: activeAssignment._id,
      eventType: 'pickup_confirmed',
      previousStatus: 'assigned',
      newStatus: 'picked_up',
      description: `Cargo pickup confirmed for ${updated.shipmentNumber} (Vehicle ${vehicle.registrationNumber}, Driver ${driver.fullName}).`,
      metadata: {
        driverConfirmed,
        vehicleRegistrationNumber: vehicle.registrationNumber,
        driverName: driver.fullName,
        notes,
      },
      occurredAt,
      recordedBy: userId,
    });
  } catch (eventError) {
    await Shipment.findOneAndUpdate(
      scopeQueryToOrganization({ _id: updated._id, status: 'picked_up' }, organizationId),
      {
        $set: {
          status: 'assigned',
          pickupConfirmedAt: existing.pickupConfirmedAt || null,
          updatedBy: userId,
        },
      },
    ).catch((err) => {
      console.error(`[shipment-rollback] Failed to revert pickup status: ${err.message}`);
    });
    throw eventError;
  }

  await createNotificationsForEvent({
    organizationId,
    actorUserId: userId,
    type: 'pickup_confirmed',
    title: `Pickup Confirmed: ${updated.shipmentNumber}`,
    message: `Cargo pickup confirmed for shipment ${updated.shipmentNumber} (Vehicle ${vehicle.registrationNumber}).`,
    resourceType: 'shipment',
    resourceId: updated._id,
    relatedShipmentId: updated._id,
    dedupeKey: `pickup_confirmed:event:${pickupEvent.id}`,
  });

  return toSafeShipment(updated);
}

/**
 * Mark a picked-up shipment as in transit after verifying an active assignment exists.
 */
export async function markShipmentInTransit({ organizationId, userId, shipmentId, input }) {
  const validId = validateShipmentId(shipmentId);
  const { occurredAt, notes } = validateInTransitInput(input);
  const hasExplicitTimestamp = Boolean(
    input && typeof input === 'object' && Object.hasOwn(input, 'occurredAt') && input.occurredAt,
  );

  const existing = await Shipment.findOne(
    scopeQueryToOrganization({ _id: validId }, organizationId),
  ).lean();

  if (!existing) {
    throw new AppError('Shipment not found.', {
      statusCode: 404,
      code: 'SHIPMENT_NOT_FOUND',
    });
  }

  if (existing.status !== 'picked_up') {
    throw new AppError(
      `Shipment can only be marked in_transit after pickup confirmation (current status: "${existing.status}").`,
      {
        statusCode: 409,
        code: 'INVALID_STATUS_TRANSITION',
      },
    );
  }

  if (
    hasExplicitTimestamp &&
    existing.pickupConfirmedAt &&
    occurredAt.getTime() < existing.pickupConfirmedAt.getTime()
  ) {
    throw new AppError('In-transit timestamp cannot precede pickup confirmation.', {
      statusCode: 400,
      code: 'VALIDATION_ERROR',
      details: [
        {
          field: 'occurredAt',
          message: 'In-transit timestamp cannot precede pickup confirmation.',
        },
      ],
    });
  }

  const activeAssignment = await ShipmentAssignment.findOne(
    scopeQueryToOrganization({ shipment: validId, status: 'active' }, organizationId),
  ).lean();

  if (!activeAssignment) {
    throw new AppError('An active transport assignment is required to mark in transit.', {
      statusCode: 409,
      code: 'ACTIVE_ASSIGNMENT_REQUIRED',
    });
  }

  const updated = await Shipment.findOneAndUpdate(
    scopeQueryToOrganization({ _id: validId, status: 'picked_up' }, organizationId),
    {
      $set: {
        status: 'in_transit',
        inTransitAt: occurredAt,
        updatedBy: userId,
      },
    },
    {
      returnDocument: 'after',
      runValidators: true,
    },
  ).lean();

  if (!updated) {
    throw new AppError('Shipment in-transit update conflicted with a concurrent update.', {
      statusCode: 409,
      code: 'INVALID_STATUS_TRANSITION',
    });
  }

  let inTransitEvent = null;
  try {
    inTransitEvent = await appendShipmentEvent({
      organizationId,
      shipmentId: updated._id,
      assignmentId: activeAssignment._id,
      eventType: 'in_transit_marked',
      previousStatus: 'picked_up',
      newStatus: 'in_transit',
      description: `Shipment ${updated.shipmentNumber} marked in transit.`,
      metadata: { notes },
      occurredAt,
      recordedBy: userId,
    });
  } catch (eventError) {
    await Shipment.findOneAndUpdate(
      scopeQueryToOrganization({ _id: updated._id, status: 'in_transit' }, organizationId),
      {
        $set: {
          status: 'picked_up',
          inTransitAt: existing.inTransitAt || null,
          updatedBy: userId,
        },
      },
    ).catch((err) => {
      console.error(`[shipment-rollback] Failed to revert in_transit status: ${err.message}`);
    });
    throw eventError;
  }

  await createNotificationsForEvent({
    organizationId,
    actorUserId: userId,
    type: 'in_transit_marked',
    title: `In Transit: ${updated.shipmentNumber}`,
    message: `Shipment ${updated.shipmentNumber} is now in transit from ${updated.origin?.city} to ${updated.destination?.city}.`,
    resourceType: 'shipment',
    resourceId: updated._id,
    relatedShipmentId: updated._id,
    dedupeKey: `in_transit_marked:event:${inTransitEvent.id}`,
  });

  return toSafeShipment(updated);
}

/**
 * Confirm delivery for an in-transit shipment, complete its active assignment,
 * record an immutable delivery_confirmed event, and safely release vehicle availability.
 */
export async function confirmShipmentDelivery({ organizationId, userId, shipmentId, input }) {
  const validId = validateShipmentId(shipmentId);
  const { deliveredAt, receiverName, deliveryNotes } =
    validateDeliveryConfirmationInput(input);
  const hasExplicitDeliveredAt = Boolean(
    input && typeof input === 'object' && Object.hasOwn(input, 'deliveredAt') && input.deliveredAt,
  );

  const existing = await Shipment.findOne(
    scopeQueryToOrganization({ _id: validId }, organizationId),
  ).lean();

  if (!existing) {
    throw new AppError('Shipment not found.', {
      statusCode: 404,
      code: 'SHIPMENT_NOT_FOUND',
    });
  }

  if (existing.status === 'delivered') {
    throw new AppError('Delivery has already been confirmed for this shipment.', {
      statusCode: 409,
      code: 'SHIPMENT_ALREADY_DELIVERED',
    });
  }

  if (existing.status !== 'in_transit') {
    throw new AppError(
      `Delivery can only be confirmed when shipment is in_transit (current status: "${existing.status}").`,
      {
        statusCode: 409,
        code: 'INVALID_STATUS_TRANSITION',
      },
    );
  }

  if (
    hasExplicitDeliveredAt &&
    existing.inTransitAt &&
    deliveredAt.getTime() < existing.inTransitAt.getTime()
  ) {
    throw new AppError('Delivery timestamp cannot precede in-transit confirmation.', {
      statusCode: 400,
      code: 'VALIDATION_ERROR',
      details: [
        {
          field: 'deliveredAt',
          message: 'Delivery timestamp cannot precede in-transit confirmation.',
        },
      ],
    });
  }

  const activeAssignment = await ShipmentAssignment.findOne(
    scopeQueryToOrganization({ shipment: validId, status: 'active' }, organizationId),
  ).lean();

  if (!activeAssignment) {
    throw new AppError('An active transport assignment is required to confirm delivery.', {
      statusCode: 409,
      code: 'ACTIVE_ASSIGNMENT_REQUIRED',
    });
  }

  // Step 1: Atomically claim delivered state on the shipment (single winner under concurrency).
  const updatedShipment = await Shipment.findOneAndUpdate(
    scopeQueryToOrganization({ _id: validId, status: 'in_transit' }, organizationId),
    {
      $set: {
        status: 'delivered',
        deliveredAt,
        receiverName,
        deliveryNotes,
        deliveryConfirmedBy: userId,
        updatedBy: userId,
      },
    },
    {
      returnDocument: 'after',
      runValidators: true,
    },
  ).lean();

  if (!updatedShipment) {
    throw new AppError('Delivery confirmation conflicted with a concurrent update.', {
      statusCode: 409,
      code: 'SHIPMENT_ALREADY_DELIVERED',
    });
  }

  // Step 2: Complete the active assignment; roll back Shipment if this step fails.
  let completedAssignment = null;
  try {
    completedAssignment = await ShipmentAssignment.findOneAndUpdate(
      scopeQueryToOrganization({ _id: activeAssignment._id, status: 'active' }, organizationId),
      {
        $set: {
          status: 'completed',
          completedAt: deliveredAt,
          updatedBy: userId,
        },
      },
      { returnDocument: 'after' },
    ).lean();

    if (!completedAssignment) {
      throw new AppError('Active assignment was modified concurrently during delivery.', {
        statusCode: 409,
        code: 'ACTIVE_ASSIGNMENT_REQUIRED',
      });
    }
  } catch (assignmentError) {
    await Shipment.findOneAndUpdate(
      scopeQueryToOrganization({ _id: validId, status: 'delivered' }, organizationId),
      {
        $set: {
          status: 'in_transit',
          deliveredAt: existing.deliveredAt || null,
          receiverName: existing.receiverName || '',
          deliveryNotes: existing.deliveryNotes || '',
          deliveryConfirmedBy: existing.deliveryConfirmedBy || null,
          updatedBy: userId,
        },
      },
    ).catch((err) => {
      console.error(`[shipment-rollback] Failed to revert delivery after assignment conflict: ${err.message}`);
    });
    throw assignmentError;
  }

  // Step 3: Append immutable delivery event; roll back Assignment and Shipment if logging fails.
  let deliveryEvent = null;
  try {
    deliveryEvent = await appendShipmentEvent({
      organizationId,
      shipmentId: updatedShipment._id,
      assignmentId: completedAssignment._id,
      eventType: 'delivery_confirmed',
      previousStatus: 'in_transit',
      newStatus: 'delivered',
      description: `Delivery confirmed for ${updatedShipment.shipmentNumber} to receiver ${receiverName}.`,
      metadata: {
        receiverName,
        deliveryNotes,
      },
      occurredAt: deliveredAt,
      recordedBy: userId,
    });
  } catch (eventError) {
    await ShipmentAssignment.findOneAndUpdate(
      scopeQueryToOrganization({ _id: completedAssignment._id, status: 'completed' }, organizationId),
      {
        $set: {
          status: 'active',
          completedAt: null,
          updatedBy: userId,
        },
      },
    ).catch((err) => {
      console.error(`[shipment-rollback] Failed to restore active assignment on delivery error: ${err.message}`);
    });
    await Shipment.findOneAndUpdate(
      scopeQueryToOrganization({ _id: validId, status: 'delivered' }, organizationId),
      {
        $set: {
          status: 'in_transit',
          deliveredAt: existing.deliveredAt || null,
          receiverName: existing.receiverName || '',
          deliveryNotes: existing.deliveryNotes || '',
          deliveryConfirmedBy: existing.deliveryConfirmedBy || null,
          updatedBy: userId,
        },
      },
    ).catch((err) => {
      console.error(`[shipment-rollback] Failed to revert delivered shipment on event error: ${err.message}`);
    });
    throw eventError;
  }

  // Step 4: Safely release vehicle availability ONLY if operational & no other active assignment exists.
  // Release errors are logged without failing an already-committed delivery and audit event.
  try {
    await releaseVehicleIfSafe({
      organizationId,
      vehicleId: activeAssignment.vehicle,
      userId,
    });
  } catch (releaseError) {
    console.error(
      `[vehicle-release-error] Failed to release vehicle ${String(activeAssignment.vehicle)} after delivery confirmation: ${releaseError?.message || 'Unknown error'}`,
    );
  }

  await createNotificationsForEvent({
    organizationId,
    actorUserId: userId,
    type: 'delivery_confirmed',
    title: `Delivered: ${updatedShipment.shipmentNumber}`,
    message: `Delivery confirmed for shipment ${updatedShipment.shipmentNumber} at ${updatedShipment.destination?.city}.`,
    resourceType: 'shipment',
    resourceId: updatedShipment._id,
    relatedShipmentId: updatedShipment._id,
    dedupeKey: `delivery_confirmed:event:${deliveryEvent.id}`,
  });

  return toSafeShipment(updatedShipment);
}
