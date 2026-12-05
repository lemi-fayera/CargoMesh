import crypto from 'node:crypto';
import { DOCUMENT_UPLOAD_ALLOWED_SHIPMENT_STATUSES } from '../constants/documents.js';
import { Shipment } from '../models/Shipment.js';
import { ShipmentAssignment } from '../models/ShipmentAssignment.js';
import { ShipmentDocument } from '../models/ShipmentDocument.js';
import {
  buildAttachmentContentDisposition,
  validateAndInspectDocumentFile,
} from '../utils/documentSecurity.js';
import { AppError } from '../utils/errors.js';
import { toSafeShipmentDocument } from '../utils/serializers.js';
import {
  validateCreateDocumentInput,
  validateDocumentId,
  validateListDocumentsQuery,
  validateShipmentId,
} from '../utils/validation.js';
import { scopeQueryToOrganization } from './organization.service.js';
import { getDocumentStorage } from './storage/localDocumentStorage.js';

async function findShipmentAssignmentForDocument(organizationId, shipment) {
  const preferredStatus = shipment.status === 'delivered' ? 'completed' : 'active';
  const preferred = await ShipmentAssignment.findOne(
    scopeQueryToOrganization(
      { shipment: shipment._id, status: preferredStatus },
      organizationId,
    ),
  )
    .sort({ completedAt: -1, assignedAt: -1, _id: -1 })
    .lean();

  if (preferred) {
    return preferred;
  }

  return ShipmentAssignment.findOne(
    scopeQueryToOrganization(
      { shipment: shipment._id, status: { $in: ['active', 'completed'] } },
      organizationId,
    ),
  )
    .sort({ assignedAt: -1, _id: -1 })
    .lean();
}

/**
 * Upload and persist an immutable supporting document / proof of delivery for a shipment.
 */
export async function uploadShipmentDocument({
  organizationId,
  userId,
  shipmentId,
  input,
  file,
  storage = getDocumentStorage(),
}) {
  const validShipmentId = validateShipmentId(shipmentId);
  const { documentType, description } = validateCreateDocumentInput(input);

  const shipment = await Shipment.findOne(
    scopeQueryToOrganization({ _id: validShipmentId }, organizationId),
  ).lean();

  if (!shipment) {
    throw new AppError('Shipment not found.', {
      statusCode: 404,
      code: 'SHIPMENT_NOT_FOUND',
    });
  }

  if (!DOCUMENT_UPLOAD_ALLOWED_SHIPMENT_STATUSES.includes(shipment.status)) {
    throw new AppError(
      `Documents can only be uploaded when shipment is in_transit or delivered (current status: "${shipment.status}").`,
      {
        statusCode: 409,
        code: 'INVALID_SHIPMENT_STATUS_FOR_DOCUMENT',
      },
    );
  }

  const inspected = validateAndInspectDocumentFile(file);
  const associatedAssignment = await findShipmentAssignmentForDocument(organizationId, shipment);

  const storageKey = `${String(organizationId)}/${crypto.randomUUID()}${inspected.canonicalExtension}`;

  await storage.putObject({
    key: storageKey,
    buffer: inspected.buffer,
    contentType: inspected.mimeType,
  });

  let created;
  try {
    created = await ShipmentDocument.create({
      organization: organizationId,
      shipment: shipment._id,
      assignment: associatedAssignment?._id || null,
      documentType,
      originalFilename: inspected.originalFilename,
      storageKey,
      mimeType: inspected.mimeType,
      sizeBytes: inspected.sizeBytes,
      checksum: inspected.checksum,
      description,
      uploadedBy: userId,
      uploadedAt: new Date(),
    });
  } catch (dbError) {
    // Clean up orphaned stored file safely whenever metadata persistence fails.
    await storage.deleteObject({ key: storageKey }).catch(() => {});
    throw dbError;
  }

  const populated = await ShipmentDocument.findOne(
    scopeQueryToOrganization({ _id: created._id }, organizationId),
  )
    .populate('uploadedBy', 'fullName email')
    .lean();

  return toSafeShipmentDocument(populated || created.toObject());
}

/**
 * List metadata for all organization-scoped documents attached to a shipment.
 */
export async function listShipmentDocuments({ organizationId, shipmentId, query }) {
  const validShipmentId = validateShipmentId(shipmentId);
  const { documentType, page, limit } = validateListDocumentsQuery(query);

  const shipment = await Shipment.findOne(
    scopeQueryToOrganization({ _id: validShipmentId }, organizationId),
  )
    .select('_id shipmentNumber status')
    .lean();

  if (!shipment) {
    throw new AppError('Shipment not found.', {
      statusCode: 404,
      code: 'SHIPMENT_NOT_FOUND',
    });
  }

  const filter = scopeQueryToOrganization({ shipment: validShipmentId }, organizationId);
  if (documentType !== 'all') {
    filter.documentType = documentType;
  }

  const skip = (page - 1) * limit;
  const [docs, total] = await Promise.all([
    ShipmentDocument.find(filter)
      .sort({ uploadedAt: -1, _id: -1 })
      .skip(skip)
      .limit(limit)
      .populate('uploadedBy', 'fullName email')
      .lean(),
    ShipmentDocument.countDocuments(filter),
  ]);

  const totalPages = Math.max(1, Math.ceil(total / limit));

  return {
    shipment: {
      id: String(shipment._id),
      shipmentNumber: shipment.shipmentNumber,
      status: shipment.status,
    },
    documents: docs.map(toSafeShipmentDocument),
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
 * Verify organization ownership and open an authenticated download stream for a shipment document.
 */
export async function getShipmentDocumentForDownload({
  organizationId,
  documentId,
  storage = getDocumentStorage(),
}) {
  const validDocumentId = validateDocumentId(documentId);

  const doc = await ShipmentDocument.findOne(
    scopeQueryToOrganization({ _id: validDocumentId }, organizationId),
  ).lean();

  if (!doc) {
    throw new AppError('Document not found.', {
      statusCode: 404,
      code: 'DOCUMENT_NOT_FOUND',
    });
  }

  const opened = await storage.openObject({ key: doc.storageKey });

  return {
    document: toSafeShipmentDocument(doc),
    stream: opened.stream,
    mimeType: doc.mimeType,
    sizeBytes: doc.sizeBytes,
    contentDisposition: buildAttachmentContentDisposition(doc.originalFilename),
  };
}
