import { ShipmentEvent } from '../models/ShipmentEvent.js';
import { AppError } from '../utils/errors.js';
import { toSafeShipmentEvent } from '../utils/serializers.js';
import {
  validateListShipmentEventsQuery,
  validateShipmentEventMetadata,
  validateShipmentId,
} from '../utils/validation.js';
import { scopeQueryToOrganization } from './organization.service.js';

const RECORDER_POPULATE = {
  path: 'recordedBy',
  select: '_id fullName email',
};

/**
 * Append an immutable lifecycle event to the organization-scoped shipment history.
 */
export async function appendShipmentEvent({
  organizationId,
  shipmentId,
  assignmentId = null,
  eventType,
  previousStatus = null,
  newStatus,
  description,
  metadata = {},
  occurredAt = new Date(),
  recordedBy,
}) {
  const safeMetadata = validateShipmentEventMetadata(eventType, metadata);

  const created = await ShipmentEvent.create({
    organization: organizationId,
    shipment: shipmentId,
    assignment: assignmentId || null,
    eventType,
    previousStatus,
    newStatus,
    description,
    metadata: safeMetadata,
    occurredAt,
    recordedBy,
  });

  return toSafeShipmentEvent(created);
}

/**
 * Retrieve chronological append-only events for an organization-owned shipment.
 */
export async function listShipmentEvents({
  organizationId,
  shipmentId,
  shipmentExistsCheck,
  query,
}) {
  const validId = validateShipmentId(shipmentId);
  const { page, limit } = validateListShipmentEventsQuery(query);

  const shipment = await shipmentExistsCheck({
    organizationId,
    shipmentId: validId,
  });

  const scopedFilter = scopeQueryToOrganization({ shipment: shipment.id }, organizationId);
  const skip = (page - 1) * limit;

  const [items, total] = await Promise.all([
    ShipmentEvent.find(scopedFilter)
      .populate(RECORDER_POPULATE)
      .sort({ occurredAt: 1, createdAt: 1, _id: 1 })
      .skip(skip)
      .limit(limit)
      .lean(),
    ShipmentEvent.countDocuments(scopedFilter),
  ]);

  const totalPages = total === 0 ? 1 : Math.ceil(total / limit);

  return {
    shipment,
    events: items.map(toSafeShipmentEvent),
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
