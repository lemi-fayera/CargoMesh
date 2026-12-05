import mongoose from 'mongoose';
import { SHIPMENT_STATUSES } from '../constants/shipments.js';
import { Shipment } from '../models/Shipment.js';
import { ShipmentEvent } from '../models/ShipmentEvent.js';
import { Vehicle } from '../models/Vehicle.js';
import {
  buildOverdueShipmentFilter,
  DEFAULT_ORGANIZATION_TIMEZONE,
  getOverdueDateOnlyCutoff,
} from '../utils/deliveryDeadline.js';
import { AppError } from '../utils/errors.js';

const ATTENTION_ITEMS_LIMIT = 15;
const RECENT_ACTIVITY_LIMIT = 15;

const OVERDUE_ATTENTION_REASONS = Object.freeze({
  pending: 'Awaiting assignment past expected delivery date',
  assigned: 'Awaiting pickup past expected delivery date',
  picked_up: 'Pickup completed but delivery deadline missed',
  in_transit: 'Shipment past expected delivery date',
});

function formatUtcDateOnly(value) {
  if (!value) {
    return null;
  }
  const date = value instanceof Date ? value : new Date(value);
  if (Number.isNaN(date.getTime())) {
    return null;
  }
  return date.toISOString().slice(0, 10);
}

function mapAttentionItem(shipment, { attentionType, attentionReason, severity }) {
  return {
    shipmentId: String(shipment._id),
    shipmentNumber: shipment.shipmentNumber,
    description: shipment.description,
    originCity: shipment.origin?.city || '',
    destinationCity: shipment.destination?.city || '',
    status: shipment.status,
    expectedDeliveryDate: formatUtcDateOnly(shipment.expectedDeliveryDate),
    pickupDate: formatUtcDateOnly(shipment.pickupDate),
    attentionType,
    attentionReason,
    severity,
  };
}

/**
 * Compute an organization-scoped operations overview using parallel indexed aggregations and bounded queries.
 */
export async function getDashboardOverview({
  organizationId,
  now = new Date(),
  timeZone = DEFAULT_ORGANIZATION_TIMEZONE,
}) {
  if (!organizationId || !mongoose.isValidObjectId(String(organizationId))) {
    throw new AppError('Valid organization context is required.', {
      statusCode: 400,
      code: 'INVALID_ORGANIZATION_ID',
    });
  }

  const orgObjectId = new mongoose.Types.ObjectId(String(organizationId));
  const referenceNow = now instanceof Date ? now : new Date(now);
  const overdueCutoff = getOverdueDateOnlyCutoff(referenceNow, timeZone);
  const overdueShipmentFilter = buildOverdueShipmentFilter({
    organizationId: orgObjectId,
    now: referenceNow,
    timeZone,
  });
  const nonOverdueDateCondition = [
    { expectedDeliveryDate: null },
    { expectedDeliveryDate: { $gte: overdueCutoff } },
  ];
  const attentionProjection =
    '_id shipmentNumber description status origin.city destination.city expectedDeliveryDate pickupDate';

  const [
    shipmentStatusBuckets,
    vehicleBuckets,
    overdueCount,
    overdueShipments,
    assignedAwaitingPickupShipments,
    pendingAwaitingAssignmentShipments,
    recentEvents,
  ] = await Promise.all([
    Shipment.aggregate([
      { $match: { organization: orgObjectId } },
      { $group: { _id: '$status', count: { $sum: 1 } } },
    ]),
    Vehicle.aggregate([
      { $match: { organization: orgObjectId } },
      {
        $group: {
          _id: {
            operationalStatus: '$operationalStatus',
            availabilityStatus: '$availabilityStatus',
          },
          count: { $sum: 1 },
        },
      },
    ]),
    Shipment.countDocuments(overdueShipmentFilter),
    Shipment.find(overdueShipmentFilter)
      .select(attentionProjection)
      .sort({ expectedDeliveryDate: 1, _id: 1 })
      .limit(ATTENTION_ITEMS_LIMIT)
      .lean(),
    Shipment.find({
      organization: orgObjectId,
      status: 'assigned',
      $or: nonOverdueDateCondition,
    })
      .select(attentionProjection)
      .sort({ pickupDate: 1, _id: 1 })
      .limit(ATTENTION_ITEMS_LIMIT)
      .lean(),
    Shipment.find({
      organization: orgObjectId,
      status: 'pending',
      $or: nonOverdueDateCondition,
    })
      .select(attentionProjection)
      .sort({ pickupDate: 1, _id: 1 })
      .limit(ATTENTION_ITEMS_LIMIT)
      .lean(),
    ShipmentEvent.find({
      organization: orgObjectId,
    })
      .sort({ occurredAt: -1, createdAt: -1, _id: -1 })
      .limit(RECENT_ACTIVITY_LIMIT)
      .select('shipment eventType previousStatus newStatus description occurredAt recordedBy createdAt')
      .populate('shipment', 'shipmentNumber')
      .populate('recordedBy', 'fullName')
      .lean(),
  ]);

  const shipmentCounts = {
    total: 0,
    draft: 0,
    pending: 0,
    assigned: 0,
    picked_up: 0,
    in_transit: 0,
    delivered: 0,
    cancelled: 0,
    overdue: overdueCount,
  };

  for (const bucket of shipmentStatusBuckets) {
    if (bucket?._id && Object.hasOwn(shipmentCounts, bucket._id)) {
      shipmentCounts[bucket._id] = bucket.count;
      shipmentCounts.total += bucket.count;
    }
  }

  const fleetCounts = {
    total: 0,
    available: 0,
    unavailable: 0,
    maintenance: 0,
    retired: 0,
  };

  // Classify each vehicle into exactly one mutually exclusive bucket based on operational & availability status.
  for (const bucket of vehicleBuckets) {
    const count = Number(bucket?.count || 0);
    const operationalStatus = bucket?._id?.operationalStatus;
    const availabilityStatus = bucket?._id?.availabilityStatus;

    fleetCounts.total += count;
    if (operationalStatus === 'retired') {
      fleetCounts.retired += count;
    } else if (operationalStatus === 'maintenance') {
      fleetCounts.maintenance += count;
    } else if (availabilityStatus === 'available') {
      fleetCounts.available += count;
    } else {
      fleetCounts.unavailable += count;
    }
  }

  const statusDistribution = SHIPMENT_STATUSES.map((status) => {
    const count = shipmentCounts[status];
    const percentage =
      shipmentCounts.total > 0 ? Math.round((count * 1000) / shipmentCounts.total) / 10 : 0;
    return {
      status,
      count,
      percentage,
    };
  });

  const candidateAttention = [
    ...overdueShipments.map((shipment) =>
      mapAttentionItem(shipment, {
        attentionType: 'overdue_delivery',
        attentionReason:
          OVERDUE_ATTENTION_REASONS[shipment.status] || 'Shipment past expected delivery date',
        severity: 'high',
      }),
    ),
    ...assignedAwaitingPickupShipments.map((shipment) =>
      mapAttentionItem(shipment, {
        attentionType: 'awaiting_pickup',
        attentionReason: 'Assigned and awaiting cargo pickup confirmation',
        severity: 'medium',
      }),
    ),
    ...pendingAwaitingAssignmentShipments.map((shipment) =>
      mapAttentionItem(shipment, {
        attentionType: 'awaiting_assignment',
        attentionReason: 'Pending shipment awaiting transport assignment',
        severity: 'low',
      }),
    ),
  ];

  const seenShipmentIds = new Set();
  const combinedAttention = [];
  for (const item of candidateAttention) {
    if (seenShipmentIds.has(item.shipmentId)) {
      continue;
    }
    seenShipmentIds.add(item.shipmentId);
    combinedAttention.push(item);
    if (combinedAttention.length >= ATTENTION_ITEMS_LIMIT) {
      break;
    }
  }

  const recentActivity = recentEvents.map((event) => {
    const rawShipment = event.shipment;
    const rawRecorder = event.recordedBy;
    const shipmentNumber =
      rawShipment && typeof rawShipment === 'object' && rawShipment.shipmentNumber
        ? rawShipment.shipmentNumber
        : null;
    const shipmentId =
      rawShipment && typeof rawShipment === 'object' && rawShipment._id
        ? String(rawShipment._id)
        : rawShipment
          ? String(rawShipment)
          : null;
    const actorName =
      rawRecorder && typeof rawRecorder === 'object' && rawRecorder.fullName
        ? rawRecorder.fullName
        : null;

    return {
      id: String(event._id),
      shipmentId,
      shipmentNumber,
      eventType: event.eventType,
      previousStatus: event.previousStatus ?? null,
      newStatus: event.newStatus,
      description: event.description,
      actorName,
      occurredAt: event.occurredAt || event.createdAt,
    };
  });

  return {
    generatedAt: referenceNow.toISOString(),
    shipmentCounts,
    fleetCounts,
    statusDistribution,
    attentionItems: combinedAttention,
    recentActivity,
  };
}
