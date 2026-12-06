import { Shipment } from '../models/Shipment.js';
import { ShipmentAssignment } from '../models/ShipmentAssignment.js';
import { TransportQuotation } from '../models/TransportQuotation.js';
import { AppError } from '../utils/errors.js';
import { isQuotationExpired, toSafeQuotation } from '../utils/serializers.js';
import {
  validateCreateQuotationInput,
  validateEmptyActionInput,
  validateListQuotationsQuery,
  validateQuotationId,
  validateShipmentId,
  validateUpdateQuotationInput,
} from '../utils/validation.js';
import { createNotificationsForEvent } from './notification.service.js';
import { scopeQueryToOrganization } from './organization.service.js';
import { getShipmentById } from './shipment.service.js';
import { requireActiveTransportProvider } from './transportProvider.service.js';

const QUOTATION_POPULATE = [
  {
    path: 'shipment',
    select: '_id shipmentNumber description status',
  },
  {
    path: 'transportProvider',
    select: '_id name status',
  },
];

const SORT_SPECS = {
  newest: { createdAt: -1, _id: -1 },
  amount_asc: { quotedAmount: 1, estimatedTransitDays: 1, _id: -1 },
  amount_desc: { quotedAmount: -1, _id: -1 },
  duration_asc: { estimatedTransitDays: 1, quotedAmount: 1, _id: -1 },
};

function isDuplicateKeyError(error) {
  return Boolean(error && error.code === 11000);
}

/**
 * Lazily mark an expired draft or submitted quotation in MongoDB so stored state stays aligned
 * without requiring a background cron job.
 */
async function syncExpiredStatusIfNeeded({ organizationId, quotation, userId, now }) {
  if (
    (quotation.status === 'draft' || quotation.status === 'submitted') &&
    isQuotationExpired(quotation, now)
  ) {
    await TransportQuotation.findOneAndUpdate(
      scopeQueryToOrganization(
        {
          _id: quotation._id,
          status: quotation.status,
          validUntil: { $lt: now },
        },
        organizationId,
      ),
      {
        $set: {
          status: 'expired',
          updatedBy: userId,
        },
      },
    );
    return true;
  }
  return quotation.status === 'expired';
}

/**
 * Create a new transport quotation in draft status for a pending shipment and active provider.
 */
export async function createQuotation({ organizationId, userId, shipmentId, input }) {
  const validShipmentId = validateShipmentId(shipmentId);
  const data = validateCreateQuotationInput(input);

  const shipment = await getShipmentById({
    organizationId,
    shipmentId: validShipmentId,
  });

  if (shipment.status !== 'pending') {
    throw new AppError('New quotations can only be created for pending shipments.', {
      statusCode: 409,
      code: 'SHIPMENT_NOT_PENDING',
    });
  }

  const provider = await requireActiveTransportProvider({
    organizationId,
    providerId: data.transportProvider,
  });

  const created = await TransportQuotation.create({
    organization: organizationId,
    shipment: shipment.id,
    transportProvider: provider.id,
    quotedAmount: data.quotedAmount,
    currency: data.currency,
    estimatedTransitDays: data.estimatedTransitDays,
    validUntil: data.validUntil,
    terms: data.terms,
    notes: data.notes,
    status: 'draft',
    createdBy: userId,
    updatedBy: userId,
  });

  const populated = await TransportQuotation.findOne(
    scopeQueryToOrganization({ _id: created._id }, organizationId),
  )
    .populate(QUOTATION_POPULATE)
    .lean();

  return toSafeQuotation(populated);
}

/**
 * List organization-scoped quotations for a shipment with filters, comparison sorting, and pagination.
 */
export async function listShipmentQuotations({ organizationId, shipmentId, query }) {
  const validShipmentId = validateShipmentId(shipmentId);
  const { providerId, status, currency, sortBy, page, limit } =
    validateListQuotationsQuery(query);

  const shipment = await getShipmentById({
    organizationId,
    shipmentId: validShipmentId,
  });

  const now = new Date();
  const filter = { shipment: shipment.id };
  if (providerId) {
    filter.transportProvider = providerId;
  }
  if (currency !== 'all') {
    filter.currency = currency;
  }
  if (status === 'expired') {
    filter.$or = [
      { status: 'expired' },
      { status: { $in: ['draft', 'submitted'] }, validUntil: { $lt: now } },
    ];
  } else if (status === 'draft' || status === 'submitted') {
    filter.status = status;
    filter.validUntil = { $gte: now };
  } else if (status !== 'all') {
    filter.status = status;
  }

  const scopedFilter = scopeQueryToOrganization(filter, organizationId);
  const skip = (page - 1) * limit;
  const sort = SORT_SPECS[sortBy] || SORT_SPECS.newest;

  const [items, total] = await Promise.all([
    TransportQuotation.find(scopedFilter)
      .populate(QUOTATION_POPULATE)
      .sort(sort)
      .skip(skip)
      .limit(limit)
      .lean(),
    TransportQuotation.countDocuments(scopedFilter),
  ]);

  const totalPages = total === 0 ? 1 : Math.ceil(total / limit);

  return {
    shipment,
    quotations: items.map((item) => toSafeQuotation(item, now)),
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
 * Retrieve a single quotation strictly scoped to the authorized organization.
 */
export async function getQuotationById({ organizationId, quotationId }) {
  const validId = validateQuotationId(quotationId);
  const quotation = await TransportQuotation.findOne(
    scopeQueryToOrganization({ _id: validId }, organizationId),
  )
    .populate(QUOTATION_POPULATE)
    .lean();

  if (!quotation) {
    throw new AppError('Quotation not found.', {
      statusCode: 404,
      code: 'QUOTATION_NOT_FOUND',
    });
  }

  return toSafeQuotation(quotation);
}

/**
 * Edit commercial terms or notes on a non-expired draft quotation only.
 */
export async function updateQuotation({ organizationId, userId, quotationId, input }) {
  const validId = validateQuotationId(quotationId);
  const updates = validateUpdateQuotationInput(input);

  const existing = await TransportQuotation.findOne(
    scopeQueryToOrganization({ _id: validId }, organizationId),
  ).lean();

  if (!existing) {
    throw new AppError('Quotation not found.', {
      statusCode: 404,
      code: 'QUOTATION_NOT_FOUND',
    });
  }

  const now = new Date();
  const expired = await syncExpiredStatusIfNeeded({
    organizationId,
    quotation: existing,
    userId,
    now,
  });

  if (expired) {
    throw new AppError('Expired quotations cannot be edited.', {
      statusCode: 409,
      code: 'QUOTATION_EXPIRED',
    });
  }

  if (existing.status !== 'draft') {
    throw new AppError(
      `Only draft quotations can be edited (current status: "${existing.status}").`,
      {
        statusCode: 409,
        code: 'QUOTATION_NOT_EDITABLE',
      },
    );
  }

  const updated = await TransportQuotation.findOneAndUpdate(
    scopeQueryToOrganization({ _id: validId, status: 'draft', validUntil: { $gte: now } }, organizationId),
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
    .populate(QUOTATION_POPULATE)
    .lean();

  if (!updated) {
    throw new AppError('Quotation could not be edited because its status or validity changed.', {
      statusCode: 409,
      code: 'QUOTATION_NOT_EDITABLE',
    });
  }

  return toSafeQuotation(updated);
}

/**
 * Submit a non-expired draft quotation for evaluation/comparison.
 */
export async function submitQuotation({ organizationId, userId, quotationId, input }) {
  const validId = validateQuotationId(quotationId);
  validateEmptyActionInput(input, 'submission');

  const existing = await TransportQuotation.findOne(
    scopeQueryToOrganization({ _id: validId }, organizationId),
  ).lean();

  if (!existing) {
    throw new AppError('Quotation not found.', {
      statusCode: 404,
      code: 'QUOTATION_NOT_FOUND',
    });
  }

  const now = new Date();
  const expired = await syncExpiredStatusIfNeeded({
    organizationId,
    quotation: existing,
    userId,
    now,
  });

  if (expired) {
    throw new AppError('Expired quotations cannot be submitted.', {
      statusCode: 409,
      code: 'QUOTATION_EXPIRED',
    });
  }

  if (existing.status !== 'draft') {
    throw new AppError(
      `Only draft quotations can be submitted (current status: "${existing.status}").`,
      {
        statusCode: 409,
        code: 'INVALID_QUOTATION_TRANSITION',
      },
    );
  }

  const shipment = await Shipment.findOne(
    scopeQueryToOrganization({ _id: existing.shipment }, organizationId),
  )
    .select('status')
    .lean();
  if (!shipment || shipment.status !== 'pending') {
    throw new AppError('Quotations can only be submitted while the shipment is pending.', {
      statusCode: 409,
      code: 'SHIPMENT_NOT_PENDING',
    });
  }

  await requireActiveTransportProvider({
    organizationId,
    providerId: existing.transportProvider,
  });

  const updated = await TransportQuotation.findOneAndUpdate(
    scopeQueryToOrganization(
      { _id: validId, status: 'draft', validUntil: { $gte: now } },
      organizationId,
    ),
    {
      $set: {
        status: 'submitted',
        submittedAt: now,
        updatedBy: userId,
      },
    },
    {
      returnDocument: 'after',
      runValidators: true,
    },
  )
    .populate(QUOTATION_POPULATE)
    .lean();

  if (!updated) {
    throw new AppError('Quotation could not be submitted due to expiration or status change.', {
      statusCode: 409,
      code: 'INVALID_QUOTATION_TRANSITION',
    });
  }

  return toSafeQuotation(updated, now);
}

/**
 * Atomically select a single submitted, non-expired quotation for a pending shipment.
 */
export async function selectQuotation({ organizationId, userId, quotationId, input }) {
  const validId = validateQuotationId(quotationId);
  validateEmptyActionInput(input, 'selection');

  const existing = await TransportQuotation.findOne(
    scopeQueryToOrganization({ _id: validId }, organizationId),
  ).lean();

  if (!existing) {
    throw new AppError('Quotation not found.', {
      statusCode: 404,
      code: 'QUOTATION_NOT_FOUND',
    });
  }

  if (existing.status === 'selected') {
    throw new AppError('This quotation is already selected.', {
      statusCode: 409,
      code: 'QUOTATION_ALREADY_SELECTED',
    });
  }

  const now = new Date();
  const expired = await syncExpiredStatusIfNeeded({
    organizationId,
    quotation: existing,
    userId,
    now,
  });

  if (expired) {
    throw new AppError('Expired quotations cannot be selected.', {
      statusCode: 409,
      code: 'QUOTATION_EXPIRED',
    });
  }

  if (existing.status !== 'submitted') {
    throw new AppError(
      `Only submitted quotations can be selected (current status: "${existing.status}").`,
      {
        statusCode: 409,
        code: 'INVALID_QUOTATION_TRANSITION',
      },
    );
  }

  const shipment = await Shipment.findOne(
    scopeQueryToOrganization({ _id: existing.shipment }, organizationId),
  )
    .select('status')
    .lean();
  if (!shipment || shipment.status !== 'pending') {
    throw new AppError('Quotations can only be selected for pending shipments.', {
      statusCode: 409,
      code: 'SHIPMENT_NOT_PENDING',
    });
  }

  const hasActiveAssignment = await ShipmentAssignment.exists(
    scopeQueryToOrganization({ shipment: existing.shipment, status: 'active' }, organizationId),
  );
  if (hasActiveAssignment) {
    throw new AppError('Cannot select a quotation after shipment assignment exists.', {
      statusCode: 409,
      code: 'SHIPMENT_ALREADY_ASSIGNED',
    });
  }

  await requireActiveTransportProvider({
    organizationId,
    providerId: existing.transportProvider,
  });

  const existingSelected = await TransportQuotation.exists(
    scopeQueryToOrganization({ shipment: existing.shipment, status: 'selected' }, organizationId),
  );
  if (existingSelected) {
    throw new AppError('Another quotation has already been selected for this shipment.', {
      statusCode: 409,
      code: 'SHIPMENT_QUOTATION_ALREADY_SELECTED',
    });
  }

  let updated = null;
  try {
    updated = await TransportQuotation.findOneAndUpdate(
      scopeQueryToOrganization(
        { _id: validId, status: 'submitted', validUntil: { $gte: now } },
        organizationId,
      ),
      {
        $set: {
          status: 'selected',
          selectedAt: now,
          updatedBy: userId,
        },
      },
      {
        returnDocument: 'after',
        runValidators: true,
      },
    )
      .populate(QUOTATION_POPULATE)
      .lean();
  } catch (error) {
    if (isDuplicateKeyError(error)) {
      throw new AppError('Another quotation has already been selected for this shipment.', {
        statusCode: 409,
        code: 'SHIPMENT_QUOTATION_ALREADY_SELECTED',
      });
    }
    throw error;
  }

  if (!updated) {
    throw new AppError('Quotation could not be selected due to a concurrent update or expiration.', {
      statusCode: 409,
      code: 'INVALID_QUOTATION_TRANSITION',
    });
  }

  // Guard against a concurrent shipment cancellation racing with quotation selection.
  const shipmentStillPending = await Shipment.exists(
    scopeQueryToOrganization({ _id: existing.shipment, status: 'pending' }, organizationId),
  );
  if (!shipmentStillPending) {
    await TransportQuotation.findOneAndUpdate(
      scopeQueryToOrganization({ _id: updated._id, status: 'selected' }, organizationId),
      {
        $set: {
          status: 'submitted',
          selectedAt: null,
          updatedBy: userId,
        },
      },
    );
    throw new AppError('Shipment is no longer pending; quotation selection was rolled back.', {
      statusCode: 409,
      code: 'SHIPMENT_NOT_PENDING',
    });
  }

  await createNotificationsForEvent({
    organizationId,
    actorUserId: userId,
    type: 'quotation_selected',
    title: `Quotation Selected: ${updated.shipment?.shipmentNumber || 'Shipment'}`,
    message: `Quotation from ${updated.transportProvider?.name || 'carrier'} was selected for ${updated.shipment?.shipmentNumber || 'shipment'}.`,
    resourceType: 'quotation',
    resourceId: updated._id,
    relatedShipmentId: updated.shipment?._id || existing.shipment,
    dedupeKey: `quotation_selected:${String(updated._id)}`,
  });

  return toSafeQuotation(updated, now);
}

/**
 * Reject a submitted quotation while preserving historical commercial records.
 */
export async function rejectQuotation({ organizationId, userId, quotationId, input }) {
  const validId = validateQuotationId(quotationId);
  validateEmptyActionInput(input, 'rejection');

  const existing = await TransportQuotation.findOne(
    scopeQueryToOrganization({ _id: validId }, organizationId),
  ).lean();

  if (!existing) {
    throw new AppError('Quotation not found.', {
      statusCode: 404,
      code: 'QUOTATION_NOT_FOUND',
    });
  }

  const now = new Date();
  const expired = await syncExpiredStatusIfNeeded({
    organizationId,
    quotation: existing,
    userId,
    now,
  });

  if (expired) {
    throw new AppError('Expired quotations cannot be rejected.', {
      statusCode: 409,
      code: 'QUOTATION_EXPIRED',
    });
  }

  if (existing.status !== 'submitted') {
    throw new AppError(
      `Only submitted quotations can be rejected (current status: "${existing.status}").`,
      {
        statusCode: 409,
        code: 'INVALID_QUOTATION_TRANSITION',
      },
    );
  }

  const updated = await TransportQuotation.findOneAndUpdate(
    scopeQueryToOrganization(
      { _id: validId, status: 'submitted', validUntil: { $gte: now } },
      organizationId,
    ),
    {
      $set: {
        status: 'rejected',
        rejectedAt: now,
        updatedBy: userId,
      },
    },
    {
      returnDocument: 'after',
      runValidators: true,
    },
  )
    .populate(QUOTATION_POPULATE)
    .lean();

  if (!updated) {
    throw new AppError('Quotation could not be rejected due to a concurrent state change.', {
      statusCode: 409,
      code: 'INVALID_QUOTATION_TRANSITION',
    });
  }

  await createNotificationsForEvent({
    organizationId,
    actorUserId: userId,
    type: 'quotation_rejected',
    title: `Quotation Rejected: ${updated.shipment?.shipmentNumber || 'Shipment'}`,
    message: `Quotation from ${updated.transportProvider?.name || 'carrier'} was rejected for ${updated.shipment?.shipmentNumber || 'shipment'}.`,
    resourceType: 'quotation',
    resourceId: updated._id,
    relatedShipmentId: updated.shipment?._id || existing.shipment,
    dedupeKey: `quotation_rejected:${String(updated._id)}`,
  });

  return toSafeQuotation(updated, now);
}

/**
 * Withdraw a draft or submitted quotation before selection or expiration.
 */
export async function withdrawQuotation({ organizationId, userId, quotationId, input }) {
  const validId = validateQuotationId(quotationId);
  validateEmptyActionInput(input, 'withdrawal');

  const existing = await TransportQuotation.findOne(
    scopeQueryToOrganization({ _id: validId }, organizationId),
  ).lean();

  if (!existing) {
    throw new AppError('Quotation not found.', {
      statusCode: 404,
      code: 'QUOTATION_NOT_FOUND',
    });
  }

  const now = new Date();
  const expired = await syncExpiredStatusIfNeeded({
    organizationId,
    quotation: existing,
    userId,
    now,
  });

  if (expired) {
    throw new AppError('Expired quotations cannot be withdrawn.', {
      statusCode: 409,
      code: 'QUOTATION_EXPIRED',
    });
  }

  if (existing.status !== 'draft' && existing.status !== 'submitted') {
    throw new AppError(
      `Only draft or submitted quotations can be withdrawn (current status: "${existing.status}").`,
      {
        statusCode: 409,
        code: 'INVALID_QUOTATION_TRANSITION',
      },
    );
  }

  const updated = await TransportQuotation.findOneAndUpdate(
    scopeQueryToOrganization(
      {
        _id: validId,
        status: { $in: ['draft', 'submitted'] },
        validUntil: { $gte: now },
      },
      organizationId,
    ),
    {
      $set: {
        status: 'withdrawn',
        withdrawnAt: now,
        updatedBy: userId,
      },
    },
    {
      returnDocument: 'after',
      runValidators: true,
    },
  )
    .populate(QUOTATION_POPULATE)
    .lean();

  if (!updated) {
    throw new AppError('Quotation could not be withdrawn due to a concurrent state change.', {
      statusCode: 409,
      code: 'INVALID_QUOTATION_TRANSITION',
    });
  }

  return toSafeQuotation(updated, now);
}
