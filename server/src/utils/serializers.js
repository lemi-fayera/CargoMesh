import { ROLE_LABELS } from '../constants/roles.js';

export function toSafeUser(user) {
  if (!user) {
    return null;
  }

  return {
    id: String(user._id),
    fullName: user.fullName,
    email: user.email,
    accountStatus: user.accountStatus,
    emailVerified: Boolean(user.emailVerified),
    createdAt: user.createdAt,
  };
}

export function toSafeOrganization(organization) {
  if (!organization) {
    return null;
  }

  const rawCreator = organization.createdBy;
  const isPopulatedCreator =
    rawCreator && typeof rawCreator === 'object' && rawCreator._id && rawCreator.fullName;

  return {
    id: String(organization._id),
    name: organization.name,
    slug: organization.slug,
    status: organization.status,
    createdById: isPopulatedCreator
      ? String(rawCreator._id)
      : rawCreator
        ? String(rawCreator)
        : null,
    createdBy: isPopulatedCreator
      ? {
          id: String(rawCreator._id),
          fullName: rawCreator.fullName,
        }
      : null,
    createdAt: organization.createdAt,
    updatedAt: organization.updatedAt,
  };
}

export function toSafeMembership(membership) {
  if (!membership) {
    return null;
  }

  const organizationId =
    membership.organization && typeof membership.organization === 'object' && membership.organization._id
      ? String(membership.organization._id)
      : String(membership.organization);

  return {
    id: String(membership._id),
    organizationId,
    role: membership.role,
    status: membership.status,
    createdAt: membership.createdAt,
  };
}

export function toSafeTransportProvider(provider) {
  if (!provider) {
    return null;
  }

  return {
    id: String(provider._id),
    organizationId: String(provider.organization),
    name: provider.name,
    contactPerson: provider.contactPerson || '',
    phone: provider.phone || '',
    email: provider.email || '',
    serviceAreas: Array.isArray(provider.serviceAreas) ? provider.serviceAreas : [],
    notes: provider.notes || '',
    status: provider.status,
    createdBy: provider.createdBy ? String(provider.createdBy) : null,
    updatedBy: provider.updatedBy ? String(provider.updatedBy) : null,
    createdAt: provider.createdAt,
    updatedAt: provider.updatedAt,
  };
}

export function toSafeVehicle(vehicle) {
  if (!vehicle) {
    return null;
  }

  const rawProvider = vehicle.transportProvider;
  const isPopulatedProvider =
    rawProvider && typeof rawProvider === 'object' && rawProvider._id && rawProvider.name;

  const transportProviderId = isPopulatedProvider
    ? String(rawProvider._id)
    : rawProvider
      ? String(rawProvider)
      : null;

  return {
    id: String(vehicle._id),
    organizationId: String(vehicle.organization),
    transportProviderId,
    transportProvider: isPopulatedProvider
      ? {
          id: String(rawProvider._id),
          name: rawProvider.name,
          status: rawProvider.status,
        }
      : null,
    registrationNumber: vehicle.registrationNumber,
    vehicleType: vehicle.vehicleType,
    make: vehicle.make || '',
    model: vehicle.model || '',
    manufactureYear: vehicle.manufactureYear ?? null,
    capacityKg: vehicle.capacityKg,
    operationalStatus: vehicle.operationalStatus,
    availabilityStatus: vehicle.availabilityStatus,
    notes: vehicle.notes || '',
    createdBy: vehicle.createdBy ? String(vehicle.createdBy) : null,
    updatedBy: vehicle.updatedBy ? String(vehicle.updatedBy) : null,
    createdAt: vehicle.createdAt,
    updatedAt: vehicle.updatedAt,
  };
}

export function isDriverLicenseExpired(licenseExpiryDate, referenceDate = new Date()) {
  if (!licenseExpiryDate) {
    return true;
  }
  const expiry = licenseExpiryDate instanceof Date ? licenseExpiryDate : new Date(licenseExpiryDate);
  if (Number.isNaN(expiry.getTime())) {
    return true;
  }

  const expiryUtcMidnight = Date.UTC(
    expiry.getUTCFullYear(),
    expiry.getUTCMonth(),
    expiry.getUTCDate(),
  );
  const todayUtcMidnight = Date.UTC(
    referenceDate.getUTCFullYear(),
    referenceDate.getUTCMonth(),
    referenceDate.getUTCDate(),
  );

  return expiryUtcMidnight < todayUtcMidnight;
}

export function toSafeDriver(driver) {
  if (!driver) {
    return null;
  }

  const rawProvider = driver.transportProvider;
  const isPopulatedProvider =
    rawProvider && typeof rawProvider === 'object' && rawProvider._id && rawProvider.name;

  const transportProviderId = isPopulatedProvider
    ? String(rawProvider._id)
    : rawProvider
      ? String(rawProvider)
      : null;

  const expiryIso =
    driver.licenseExpiryDate instanceof Date
      ? driver.licenseExpiryDate.toISOString().slice(0, 10)
      : typeof driver.licenseExpiryDate === 'string'
        ? driver.licenseExpiryDate.slice(0, 10)
        : null;

  return {
    id: String(driver._id),
    organizationId: String(driver.organization),
    transportProviderId,
    transportProvider: isPopulatedProvider
      ? {
          id: String(rawProvider._id),
          name: rawProvider.name,
          status: rawProvider.status,
        }
      : null,
    fullName: driver.fullName,
    phone: driver.phone,
    email: driver.email || '',
    licenseNumber: driver.licenseNumber,
    licenseClass: driver.licenseClass,
    licenseExpiryDate: expiryIso,
    isLicenseExpired: isDriverLicenseExpired(driver.licenseExpiryDate),
    notes: driver.notes || '',
    status: driver.status,
    createdBy: driver.createdBy ? String(driver.createdBy) : null,
    updatedBy: driver.updatedBy ? String(driver.updatedBy) : null,
    createdAt: driver.createdAt,
    updatedAt: driver.updatedAt,
  };
}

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

function toSafeLocation(location) {
  if (!location) {
    return null;
  }
  return {
    address: location.address,
    city: location.city,
    region: location.region || '',
  };
}

export function toSafeShipment(shipment) {
  if (!shipment) {
    return null;
  }

  return {
    id: String(shipment._id),
    organizationId: String(shipment.organization),
    shipmentNumber: shipment.shipmentNumber,
    description: shipment.description,
    cargoType: shipment.cargoType,
    weightKg: shipment.weightKg,
    origin: toSafeLocation(shipment.origin),
    destination: toSafeLocation(shipment.destination),
    pickupDate: formatUtcDateOnly(shipment.pickupDate),
    expectedDeliveryDate: formatUtcDateOnly(shipment.expectedDeliveryDate),
    status: shipment.status,
    notes: shipment.notes || '',
    pickupConfirmedAt: shipment.pickupConfirmedAt || null,
    inTransitAt: shipment.inTransitAt || null,
    deliveredAt: shipment.deliveredAt || null,
    receiverName: shipment.receiverName || '',
    deliveryNotes: shipment.deliveryNotes || '',
    deliveryConfirmedBy: shipment.deliveryConfirmedBy
      ? String(shipment.deliveryConfirmedBy)
      : null,
    createdBy: shipment.createdBy ? String(shipment.createdBy) : null,
    updatedBy: shipment.updatedBy ? String(shipment.updatedBy) : null,
    createdAt: shipment.createdAt,
    updatedAt: shipment.updatedAt,
  };
}

export function toSafeAssignment(assignment) {
  if (!assignment) {
    return null;
  }

  const rawShipment = assignment.shipment;
  const isPopulatedShipment =
    rawShipment && typeof rawShipment === 'object' && rawShipment._id && rawShipment.shipmentNumber;

  const rawProvider = assignment.transportProvider;
  const isPopulatedProvider =
    rawProvider && typeof rawProvider === 'object' && rawProvider._id && rawProvider.name;

  const rawVehicle = assignment.vehicle;
  const isPopulatedVehicle =
    rawVehicle && typeof rawVehicle === 'object' && rawVehicle._id && rawVehicle.registrationNumber;

  const rawDriver = assignment.driver;
  const isPopulatedDriver =
    rawDriver && typeof rawDriver === 'object' && rawDriver._id && rawDriver.fullName;

  const rawQuotation = assignment.selectedQuotation;
  const isPopulatedQuotation =
    rawQuotation && typeof rawQuotation === 'object' && rawQuotation._id && rawQuotation.currency;

  return {
    id: String(assignment._id),
    organizationId: String(assignment.organization),
    shipmentId: isPopulatedShipment
      ? String(rawShipment._id)
      : assignment.shipment
        ? String(assignment.shipment)
        : null,
    shipment: isPopulatedShipment
      ? {
          id: String(rawShipment._id),
          shipmentNumber: rawShipment.shipmentNumber,
          description: rawShipment.description,
          cargoType: rawShipment.cargoType,
          weightKg: rawShipment.weightKg,
          origin: toSafeLocation(rawShipment.origin),
          destination: toSafeLocation(rawShipment.destination),
          pickupDate: formatUtcDateOnly(rawShipment.pickupDate),
          expectedDeliveryDate: formatUtcDateOnly(rawShipment.expectedDeliveryDate),
          status: rawShipment.status,
        }
      : null,
    transportProviderId: isPopulatedProvider
      ? String(rawProvider._id)
      : assignment.transportProvider
        ? String(assignment.transportProvider)
        : null,
    transportProvider: isPopulatedProvider
      ? {
          id: String(rawProvider._id),
          name: rawProvider.name,
          status: rawProvider.status,
        }
      : null,
    vehicleId: isPopulatedVehicle
      ? String(rawVehicle._id)
      : assignment.vehicle
        ? String(assignment.vehicle)
        : null,
    vehicle: isPopulatedVehicle
      ? {
          id: String(rawVehicle._id),
          registrationNumber: rawVehicle.registrationNumber,
          vehicleType: rawVehicle.vehicleType,
          capacityKg: rawVehicle.capacityKg,
          operationalStatus: rawVehicle.operationalStatus,
          availabilityStatus: rawVehicle.availabilityStatus,
        }
      : null,
    driverId: isPopulatedDriver
      ? String(rawDriver._id)
      : assignment.driver
        ? String(assignment.driver)
        : null,
    driver: isPopulatedDriver
      ? {
          id: String(rawDriver._id),
          fullName: rawDriver.fullName,
          phone: rawDriver.phone,
          licenseNumber: rawDriver.licenseNumber,
          licenseClass: rawDriver.licenseClass,
          licenseExpiryDate: formatUtcDateOnly(rawDriver.licenseExpiryDate),
          isLicenseExpired: isDriverLicenseExpired(rawDriver.licenseExpiryDate),
          status: rawDriver.status,
        }
      : null,
    selectedQuotationId: isPopulatedQuotation
      ? String(rawQuotation._id)
      : assignment.selectedQuotation
        ? String(assignment.selectedQuotation)
        : null,
    selectedQuotation: isPopulatedQuotation
      ? {
          id: String(rawQuotation._id),
          quotedAmount: rawQuotation.quotedAmount,
          currency: rawQuotation.currency,
          estimatedTransitDays: rawQuotation.estimatedTransitDays,
          selectedAt: rawQuotation.selectedAt || null,
          status: rawQuotation.status,
        }
      : null,
    status: assignment.status,
    assignedAt: assignment.assignedAt,
    completedAt: assignment.completedAt || null,
    cancelledAt: assignment.cancelledAt || null,
    cancellationReason: assignment.cancellationReason || '',
    createdBy: assignment.createdBy ? String(assignment.createdBy) : null,
    updatedBy: assignment.updatedBy ? String(assignment.updatedBy) : null,
    createdAt: assignment.createdAt,
    updatedAt: assignment.updatedAt,
  };
}

export function toSafeShipmentEvent(event) {
  if (!event) {
    return null;
  }

  const rawRecorder = event.recordedBy;
  const isPopulatedRecorder =
    rawRecorder && typeof rawRecorder === 'object' && rawRecorder._id && rawRecorder.fullName;

  return {
    id: String(event._id),
    organizationId: String(event.organization),
    shipmentId: String(event.shipment),
    assignmentId: event.assignment ? String(event.assignment) : null,
    eventType: event.eventType,
    previousStatus: event.previousStatus ?? null,
    newStatus: event.newStatus,
    description: event.description,
    metadata: event.metadata && typeof event.metadata === 'object' ? event.metadata : {},
    occurredAt: event.occurredAt,
    recordedById: isPopulatedRecorder
      ? String(rawRecorder._id)
      : rawRecorder
        ? String(rawRecorder)
        : null,
    recordedBy: isPopulatedRecorder
      ? {
          id: String(rawRecorder._id),
          fullName: rawRecorder.fullName,
          email: rawRecorder.email || '',
        }
      : null,
    createdAt: event.createdAt,
  };
}

export function isQuotationExpired(quotation, referenceDate = new Date()) {
  if (!quotation || !quotation.validUntil) {
    return true;
  }
  const validUntilDate =
    quotation.validUntil instanceof Date ? quotation.validUntil : new Date(quotation.validUntil);
  if (Number.isNaN(validUntilDate.getTime())) {
    return true;
  }
  return validUntilDate.getTime() < referenceDate.getTime();
}

export function toSafeQuotation(quotation, referenceDate = new Date()) {
  if (!quotation) {
    return null;
  }

  const rawShipment = quotation.shipment;
  const isPopulatedShipment =
    rawShipment && typeof rawShipment === 'object' && rawShipment._id && rawShipment.shipmentNumber;

  const rawProvider = quotation.transportProvider;
  const isPopulatedProvider =
    rawProvider && typeof rawProvider === 'object' && rawProvider._id && rawProvider.name;

  const expired =
    (quotation.status === 'draft' ||
      quotation.status === 'submitted' ||
      quotation.status === 'expired') &&
    isQuotationExpired(quotation, referenceDate);

  const effectiveStatus =
    (quotation.status === 'draft' || quotation.status === 'submitted') && expired
      ? 'expired'
      : quotation.status;

  return {
    id: String(quotation._id),
    organizationId: String(quotation.organization),
    shipmentId: isPopulatedShipment
      ? String(rawShipment._id)
      : quotation.shipment
        ? String(quotation.shipment)
        : null,
    shipment: isPopulatedShipment
      ? {
          id: String(rawShipment._id),
          shipmentNumber: rawShipment.shipmentNumber,
          description: rawShipment.description,
          status: rawShipment.status,
        }
      : null,
    transportProviderId: isPopulatedProvider
      ? String(rawProvider._id)
      : quotation.transportProvider
        ? String(quotation.transportProvider)
        : null,
    transportProvider: isPopulatedProvider
      ? {
          id: String(rawProvider._id),
          name: rawProvider.name,
          status: rawProvider.status,
        }
      : null,
    quotedAmount: quotation.quotedAmount,
    currency: quotation.currency,
    estimatedTransitDays: quotation.estimatedTransitDays,
    validUntil: formatUtcDateOnly(quotation.validUntil),
    isExpired: effectiveStatus === 'expired',
    terms: quotation.terms || '',
    notes: quotation.notes || '',
    status: effectiveStatus,
    submittedAt: quotation.submittedAt || null,
    selectedAt: quotation.selectedAt || null,
    rejectedAt: quotation.rejectedAt || null,
    withdrawnAt: quotation.withdrawnAt || null,
    createdBy: quotation.createdBy ? String(quotation.createdBy) : null,
    updatedBy: quotation.updatedBy ? String(quotation.updatedBy) : null,
    createdAt: quotation.createdAt,
    updatedAt: quotation.updatedAt,
  };
}

/**
 * Serialize a ShipmentDocument safely without exposing internal storage keys or filesystem paths.
 */
export function toSafeShipmentDocument(doc) {
  if (!doc) {
    return null;
  }

  const rawUploader = doc.uploadedBy;
  const isPopulatedUploader =
    rawUploader && typeof rawUploader === 'object' && rawUploader._id && rawUploader.fullName;

  return {
    id: String(doc._id),
    organizationId: String(doc.organization),
    shipmentId: String(doc.shipment),
    assignmentId: doc.assignment ? String(doc.assignment) : null,
    documentType: doc.documentType,
    originalFilename: doc.originalFilename,
    mimeType: doc.mimeType,
    sizeBytes: doc.sizeBytes,
    checksum: doc.checksum,
    description: doc.description || '',
    uploadedById: isPopulatedUploader
      ? String(rawUploader._id)
      : rawUploader
        ? String(rawUploader)
        : null,
    uploadedBy: isPopulatedUploader
      ? {
          id: String(rawUploader._id),
          fullName: rawUploader.fullName,
          email: rawUploader.email || '',
        }
      : null,
    uploadedAt: doc.uploadedAt,
    createdAt: doc.createdAt,
    updatedAt: doc.updatedAt,
  };
}

export function toSafeNotification(notification) {
  if (!notification) {
    return null;
  }

  const relatedShipmentId = notification.relatedShipment
    ? String(notification.relatedShipment)
    : notification.resourceType === 'shipment'
      ? String(notification.resourceId)
      : null;

  return {
    id: String(notification._id),
    organizationId: String(notification.organization),
    recipientUserId: String(notification.recipientUser),
    type: notification.type,
    title: notification.title,
    message: notification.message,
    resourceType: notification.resourceType,
    resourceId: String(notification.resourceId),
    shipmentId: relatedShipmentId,
    readAt: notification.readAt || null,
    isRead: Boolean(notification.readAt),
    createdAt: notification.createdAt,
  };
}

export function toSafeOrganizationMember(membership) {
  if (!membership) {
    return null;
  }

  const rawUser = membership.user;
  const isPopulatedUser = rawUser && typeof rawUser === 'object' && rawUser._id;
  const rawInvitedBy = membership.invitedBy;
  const isPopulatedInvitedBy =
    rawInvitedBy && typeof rawInvitedBy === 'object' && rawInvitedBy._id && rawInvitedBy.fullName;

  return {
    id: String(membership._id),
    organizationId:
      membership.organization &&
      typeof membership.organization === 'object' &&
      membership.organization._id
        ? String(membership.organization._id)
        : String(membership.organization),
    userId: isPopulatedUser ? String(rawUser._id) : rawUser ? String(rawUser) : null,
    user: isPopulatedUser
      ? {
          id: String(rawUser._id),
          fullName: rawUser.fullName,
          email: rawUser.email,
          accountStatus: rawUser.accountStatus,
        }
      : null,
    role: membership.role,
    roleLabel: ROLE_LABELS[membership.role] || membership.role,
    status: membership.status,
    invitedBy: isPopulatedInvitedBy
      ? {
          id: String(rawInvitedBy._id),
          fullName: rawInvitedBy.fullName,
        }
      : null,
    createdAt: membership.createdAt,
    updatedAt: membership.updatedAt,
  };
}
