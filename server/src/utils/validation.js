import mongoose from 'mongoose';
import {
  ASSIGNMENT_STATUSES,
  MAX_CANCELLATION_REASON_LENGTH,
} from '../constants/assignments.js';
import {
  DOCUMENT_TYPES,
  MAX_DOCUMENT_DESCRIPTION_LENGTH,
} from '../constants/documents.js';
import { DRIVER_STATUSES } from '../constants/drivers.js';
import {
  MAX_ESTIMATED_TRANSIT_DAYS,
  MAX_QUOTATION_NOTES_LENGTH,
  MAX_QUOTATION_TERMS_LENGTH,
  MAX_QUOTED_AMOUNT_MINOR_UNITS,
  QUOTATION_CURRENCIES,
  QUOTATION_SORT_OPTIONS,
  QUOTATION_STATUSES,
} from '../constants/quotations.js';
import { MEMBERSHIP_STATUSES, ORGANIZATION_ROLES, PROVIDER_STATUSES } from '../constants/roles.js';
import {
  CLIENT_MANUAL_SHIPMENT_STATUSES,
  MAX_SHIPMENT_WEIGHT_KG,
  SHIPMENT_CARGO_TYPES,
  SHIPMENT_EVENT_TYPES,
  SHIPMENT_STATUSES,
} from '../constants/shipments.js';
import {
  MAX_VEHICLE_CAPACITY_KG,
  MIN_MANUFACTURE_YEAR,
  VEHICLE_AVAILABILITY_STATUSES,
  VEHICLE_OPERATIONAL_STATUSES,
  VEHICLE_TYPES,
} from '../constants/vehicles.js';
import { AppError } from './errors.js';

const EMAIL_REGEX = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
const PHONE_REGEX = /^[+\d\s().-]{6,30}$/;
const REGISTRATION_CHAR_REGEX = /^[A-Za-z0-9\s-]+$/;
const LICENSE_CHAR_REGEX = /^[A-Za-z0-9\s/-]+$/;
const ISO_DATE_REGEX = /^(\d{4})-(\d{2})-(\d{2})(?:T.*)?$/;
const PRIVILEGED_PROVIDER_FIELDS = new Set([
  '_id',
  'id',
  'organization',
  'organizationId',
  'normalizedName',
  'createdBy',
  'updatedBy',
  'createdAt',
  'updatedAt',
  'status',
]);
const PRIVILEGED_VEHICLE_FIELDS = new Set([
  '_id',
  'id',
  'organization',
  'organizationId',
  'normalizedRegistrationNumber',
  'operationalStatus',
  'availabilityStatus',
  'createdBy',
  'updatedBy',
  'createdAt',
  'updatedAt',
]);
const PRIVILEGED_DRIVER_FIELDS = new Set([
  '_id',
  'id',
  'organization',
  'organizationId',
  'normalizedName',
  'normalizedLicenseNumber',
  'status',
  'createdBy',
  'updatedBy',
  'createdAt',
  'updatedAt',
]);
const PRIVILEGED_SHIPMENT_FIELDS = new Set([
  '_id',
  'id',
  'organization',
  'organizationId',
  'shipmentNumber',
  'normalizedDescription',
  'status',
  'createdBy',
  'updatedBy',
  'createdAt',
  'updatedAt',
]);
const STRICT_SHIPMENT_DATE_REGEX =
  /^(\d{4})-(\d{2})-(\d{2})(?:T\d{2}:\d{2}:\d{2}(?:\.\d+)?(?:Z|[+-]\d{2}:\d{2}))?$/;
export const MIN_PASSWORD_LENGTH = 12;
export const MAX_PASSWORD_LENGTH = 128;

export function normalizeEmail(email) {
  return typeof email === 'string' ? email.trim().toLowerCase() : '';
}

export function normalizeProviderName(name) {
  return typeof name === 'string' ? name.trim().replace(/\s+/g, ' ').toLowerCase() : '';
}

export function cleanProviderDisplayName(name) {
  return typeof name === 'string' ? name.trim().replace(/\s+/g, ' ') : '';
}

export function cleanRegistrationNumber(registrationNumber) {
  return typeof registrationNumber === 'string'
    ? registrationNumber.trim().replace(/\s+/g, ' ').toUpperCase()
    : '';
}

export function normalizeRegistrationNumber(registrationNumber) {
  return typeof registrationNumber === 'string'
    ? registrationNumber.trim().replace(/[\s-]+/g, '').toLowerCase()
    : '';
}

export function cleanDriverDisplayName(name) {
  return typeof name === 'string' ? name.trim().replace(/\s+/g, ' ') : '';
}

export function normalizeDriverName(name) {
  return cleanDriverDisplayName(name).toLowerCase();
}

export function normalizePhoneNumber(phone) {
  return typeof phone === 'string' ? phone.trim().replace(/\s+/g, ' ') : '';
}

export function cleanLicenseNumber(licenseNumber) {
  return typeof licenseNumber === 'string'
    ? licenseNumber.trim().replace(/\s+/g, ' ').toUpperCase()
    : '';
}

export function normalizeLicenseNumber(licenseNumber) {
  return typeof licenseNumber === 'string'
    ? licenseNumber.trim().replace(/[\s/-]+/g, '').toLowerCase()
    : '';
}

export function validateRegistrationInput(input) {
  const payload = input && typeof input === 'object' ? input : {};
  const details = [];

  const fullName = typeof payload.fullName === 'string' ? payload.fullName.trim() : '';
  if (fullName.length < 2 || fullName.length > 100) {
    details.push({
      field: 'fullName',
      message: 'Full name must be between 2 and 100 characters.',
    });
  }

  const email = normalizeEmail(payload.email);
  if (!email || email.length > 254 || !EMAIL_REGEX.test(email)) {
    details.push({
      field: 'email',
      message: 'A valid email address is required.',
    });
  }

  const password = typeof payload.password === 'string' ? payload.password : '';
  if (password.length < MIN_PASSWORD_LENGTH || password.length > MAX_PASSWORD_LENGTH) {
    details.push({
      field: 'password',
      message: `Password must be between ${MIN_PASSWORD_LENGTH} and ${MAX_PASSWORD_LENGTH} characters.`,
    });
  }

  const organizationName =
    typeof payload.organizationName === 'string' ? payload.organizationName.trim() : '';
  if (organizationName.length < 2 || organizationName.length > 120) {
    details.push({
      field: 'organizationName',
      message: 'Organization name must be between 2 and 120 characters.',
    });
  }

  if (details.length > 0) {
    throw new AppError('Validation failed for registration data.', {
      statusCode: 400,
      code: 'VALIDATION_ERROR',
      details,
    });
  }

  return {
    fullName,
    email,
    password,
    organizationName,
  };
}

export function validateLoginInput(input) {
  const payload = input && typeof input === 'object' ? input : {};
  const details = [];

  const email = normalizeEmail(payload.email);
  if (!email || email.length > 254 || !EMAIL_REGEX.test(email)) {
    details.push({
      field: 'email',
      message: 'A valid email address is required.',
    });
  }

  const password = typeof payload.password === 'string' ? payload.password : '';
  if (!password || password.length > MAX_PASSWORD_LENGTH) {
    details.push({
      field: 'password',
      message: 'Password is required.',
    });
  }

  if (details.length > 0) {
    throw new AppError('Validation failed for login credentials.', {
      statusCode: 400,
      code: 'VALIDATION_ERROR',
      details,
    });
  }

  return {
    email,
    password,
  };
}

function rejectPrivilegedFields(payload, allowedExtraKeys = new Set()) {
  const disallowed = Object.keys(payload).filter(
    (key) => PRIVILEGED_PROVIDER_FIELDS.has(key) && !allowedExtraKeys.has(key),
  );
  if (disallowed.length > 0) {
    throw new AppError('Request contains restricted or server-managed fields.', {
      statusCode: 400,
      code: 'VALIDATION_ERROR',
      details: disallowed.map((field) => ({
        field,
        message: `Field "${field}" cannot be supplied by the client.`,
      })),
    });
  }
}

function parseProviderFields(payload, { isCreate }) {
  const details = [];
  const parsed = {};

  if (isCreate || Object.hasOwn(payload, 'name')) {
    const name = cleanProviderDisplayName(payload.name);
    if (name.length < 2 || name.length > 120) {
      details.push({
        field: 'name',
        message: 'Provider name must be between 2 and 120 characters.',
      });
    } else {
      parsed.name = name;
      parsed.normalizedName = normalizeProviderName(name);
    }
  }

  if (Object.hasOwn(payload, 'contactPerson')) {
    if (typeof payload.contactPerson !== 'string') {
      details.push({
        field: 'contactPerson',
        message: 'Contact person must be a string.',
      });
    } else {
      const contactPerson = payload.contactPerson.trim();
      if (contactPerson.length > 100 || (contactPerson.length > 0 && contactPerson.length < 2)) {
        details.push({
          field: 'contactPerson',
          message: 'Contact person must be between 2 and 100 characters when provided.',
        });
      } else {
        parsed.contactPerson = contactPerson;
      }
    }
  } else if (isCreate) {
    parsed.contactPerson = '';
  }

  if (Object.hasOwn(payload, 'phone')) {
    if (typeof payload.phone !== 'string') {
      details.push({
        field: 'phone',
        message: 'Phone number must be a string.',
      });
    } else {
      const phone = payload.phone.trim();
      if (phone.length > 0 && !PHONE_REGEX.test(phone)) {
        details.push({
          field: 'phone',
          message: 'Phone number must be 6 to 30 valid phone characters.',
        });
      } else {
        parsed.phone = phone;
      }
    }
  } else if (isCreate) {
    parsed.phone = '';
  }

  if (Object.hasOwn(payload, 'email')) {
    if (typeof payload.email !== 'string') {
      details.push({
        field: 'email',
        message: 'Email must be a string.',
      });
    } else {
      const email = normalizeEmail(payload.email);
      if (email.length > 0 && (email.length > 254 || !EMAIL_REGEX.test(email))) {
        details.push({
          field: 'email',
          message: 'Provider email must be a valid email address.',
        });
      } else {
        parsed.email = email;
      }
    }
  } else if (isCreate) {
    parsed.email = '';
  }

  if (Object.hasOwn(payload, 'serviceAreas')) {
    if (!Array.isArray(payload.serviceAreas)) {
      details.push({
        field: 'serviceAreas',
        message: 'Service areas must be an array of location strings.',
      });
    } else if (payload.serviceAreas.length > 25) {
      details.push({
        field: 'serviceAreas',
        message: 'Service areas cannot exceed 25 locations.',
      });
    } else {
      const seen = new Set();
      const cleanedAreas = [];
      let areaInvalid = false;

      for (const item of payload.serviceAreas) {
        if (typeof item !== 'string') {
          areaInvalid = true;
          break;
        }
        const cleaned = item.trim().replace(/\s+/g, ' ');
        if (!cleaned) {
          continue;
        }
        if (cleaned.length > 100) {
          areaInvalid = true;
          break;
        }
        const key = cleaned.toLowerCase();
        if (!seen.has(key)) {
          seen.add(key);
          cleanedAreas.push(cleaned);
        }
      }

      if (areaInvalid) {
        details.push({
          field: 'serviceAreas',
          message: 'Each service area must be a string of up to 100 characters.',
        });
      } else {
        parsed.serviceAreas = cleanedAreas;
      }
    }
  } else if (isCreate) {
    parsed.serviceAreas = [];
  }

  if (Object.hasOwn(payload, 'notes')) {
    if (typeof payload.notes !== 'string') {
      details.push({
        field: 'notes',
        message: 'Notes must be a string.',
      });
    } else {
      const notes = payload.notes.trim();
      if (notes.length > 1000) {
        details.push({
          field: 'notes',
          message: 'Notes cannot exceed 1000 characters.',
        });
      } else {
        parsed.notes = notes;
      }
    }
  } else if (isCreate) {
    parsed.notes = '';
  }

  if (details.length > 0) {
    throw new AppError('Validation failed for transport provider data.', {
      statusCode: 400,
      code: 'VALIDATION_ERROR',
      details,
    });
  }

  return parsed;
}

export function validateProviderId(providerId) {
  if (!providerId || !mongoose.isValidObjectId(providerId)) {
    throw new AppError('Invalid transport provider identifier.', {
      statusCode: 400,
      code: 'INVALID_PROVIDER_ID',
    });
  }
  return String(providerId);
}

export function validateCreateProviderInput(input) {
  if (!input || typeof input !== 'object' || Array.isArray(input)) {
    throw new AppError('Request body must be a JSON object.', {
      statusCode: 400,
      code: 'VALIDATION_ERROR',
    });
  }

  rejectPrivilegedFields(input);
  return parseProviderFields(input, { isCreate: true });
}

export function validateUpdateProviderInput(input) {
  if (!input || typeof input !== 'object' || Array.isArray(input)) {
    throw new AppError('Request body must be a JSON object.', {
      statusCode: 400,
      code: 'VALIDATION_ERROR',
    });
  }

  rejectPrivilegedFields(input);
  const parsed = parseProviderFields(input, { isCreate: false });

  if (Object.keys(parsed).length === 0) {
    throw new AppError('At least one editable transport provider field is required.', {
      statusCode: 400,
      code: 'VALIDATION_ERROR',
    });
  }

  return parsed;
}

export function validateProviderStatusInput(input) {
  const payload = input && typeof input === 'object' && !Array.isArray(input) ? input : {};
  const status = typeof payload.status === 'string' ? payload.status.trim().toLowerCase() : '';

  if (!PROVIDER_STATUSES.includes(status)) {
    throw new AppError('Status must be either "active" or "inactive".', {
      statusCode: 400,
      code: 'VALIDATION_ERROR',
      details: [
        {
          field: 'status',
          message: 'Status must be either "active" or "inactive".',
        },
      ],
    });
  }

  return { status };
}

export function validateListProvidersQuery(query) {
  const source = query && typeof query === 'object' ? query : {};
  const details = [];

  let search = '';
  if (source.search !== undefined) {
    if (typeof source.search !== 'string') {
      details.push({ field: 'search', message: 'Search must be a string.' });
    } else {
      search = source.search.trim().replace(/\s+/g, ' ');
      if (search.length > 100) {
        details.push({ field: 'search', message: 'Search query cannot exceed 100 characters.' });
      }
    }
  }

  let status = 'all';
  if (source.status !== undefined && source.status !== '') {
    const rawStatus = typeof source.status === 'string' ? source.status.trim().toLowerCase() : '';
    if (rawStatus !== 'all' && !PROVIDER_STATUSES.includes(rawStatus)) {
      details.push({
        field: 'status',
        message: 'Status filter must be one of: all, active, inactive.',
      });
    } else {
      status = rawStatus;
    }
  }

  let page = 1;
  if (source.page !== undefined && source.page !== '') {
    const parsedPage = Number(source.page);
    if (!Number.isInteger(parsedPage) || parsedPage < 1 || parsedPage > 10000) {
      details.push({
        field: 'page',
        message: 'Page must be an integer between 1 and 10000.',
      });
    } else {
      page = parsedPage;
    }
  }

  let limit = 10;
  if (source.limit !== undefined && source.limit !== '') {
    const parsedLimit = Number(source.limit);
    if (!Number.isInteger(parsedLimit) || parsedLimit < 1 || parsedLimit > 50) {
      details.push({
        field: 'limit',
        message: 'Limit must be an integer between 1 and 50.',
      });
    } else {
      limit = parsedLimit;
    }
  }

  if (details.length > 0) {
    throw new AppError('Invalid transport provider query parameters.', {
      statusCode: 400,
      code: 'VALIDATION_ERROR',
      details,
    });
  }

  return {
    search,
    status,
    page,
    limit,
  };
}

function rejectPrivilegedVehicleFields(payload) {
  const disallowed = Object.keys(payload).filter((key) => PRIVILEGED_VEHICLE_FIELDS.has(key));
  if (disallowed.length > 0) {
    throw new AppError('Request contains restricted or server-managed vehicle fields.', {
      statusCode: 400,
      code: 'VALIDATION_ERROR',
      details: disallowed.map((field) => ({
        field,
        message: `Field "${field}" cannot be supplied by the client on this endpoint.`,
      })),
    });
  }
}

function parseVehicleFields(payload, { isCreate }) {
  const details = [];
  const parsed = {};
  const maxYear = new Date().getUTCFullYear() + 1;

  if (isCreate || Object.hasOwn(payload, 'transportProvider')) {
    const providerId =
      typeof payload.transportProvider === 'string' ? payload.transportProvider.trim() : '';
    if (!providerId || !mongoose.isValidObjectId(providerId)) {
      details.push({
        field: 'transportProvider',
        message: 'A valid transportProvider ID is required.',
      });
    } else {
      parsed.transportProvider = providerId;
    }
  }

  if (isCreate || Object.hasOwn(payload, 'registrationNumber')) {
    const registrationNumber = cleanRegistrationNumber(payload.registrationNumber);
    const normalizedRegistrationNumber = normalizeRegistrationNumber(registrationNumber);
    if (
      registrationNumber.length < 2 ||
      registrationNumber.length > 30 ||
      !REGISTRATION_CHAR_REGEX.test(registrationNumber) ||
      normalizedRegistrationNumber.length < 2
    ) {
      details.push({
        field: 'registrationNumber',
        message:
          'Registration number must be 2 to 30 alphanumeric characters (spaces or hyphens allowed).',
      });
    } else {
      parsed.registrationNumber = registrationNumber;
      parsed.normalizedRegistrationNumber = normalizedRegistrationNumber;
    }
  }

  if (isCreate || Object.hasOwn(payload, 'vehicleType')) {
    const vehicleType = typeof payload.vehicleType === 'string' ? payload.vehicleType.trim() : '';
    if (!VEHICLE_TYPES.includes(vehicleType)) {
      details.push({
        field: 'vehicleType',
        message: `Vehicle type must be one of: ${VEHICLE_TYPES.join(', ')}.`,
      });
    } else {
      parsed.vehicleType = vehicleType;
    }
  }

  if (isCreate || Object.hasOwn(payload, 'capacityKg')) {
    const capacityKg = payload.capacityKg;
    if (
      typeof capacityKg !== 'number' ||
      !Number.isFinite(capacityKg) ||
      capacityKg <= 0 ||
      capacityKg > MAX_VEHICLE_CAPACITY_KG
    ) {
      details.push({
        field: 'capacityKg',
        message: `Capacity must be a positive number up to ${MAX_VEHICLE_CAPACITY_KG} kg.`,
      });
    } else {
      parsed.capacityKg = capacityKg;
    }
  }

  if (Object.hasOwn(payload, 'make')) {
    if (typeof payload.make !== 'string') {
      details.push({ field: 'make', message: 'Make must be a string.' });
    } else {
      const make = payload.make.trim();
      if (make.length > 60) {
        details.push({ field: 'make', message: 'Make cannot exceed 60 characters.' });
      } else {
        parsed.make = make;
      }
    }
  } else if (isCreate) {
    parsed.make = '';
  }

  if (Object.hasOwn(payload, 'model')) {
    if (typeof payload.model !== 'string') {
      details.push({ field: 'model', message: 'Model must be a string.' });
    } else {
      const model = payload.model.trim();
      if (model.length > 60) {
        details.push({ field: 'model', message: 'Model cannot exceed 60 characters.' });
      } else {
        parsed.model = model;
      }
    }
  } else if (isCreate) {
    parsed.model = '';
  }

  if (Object.hasOwn(payload, 'manufactureYear')) {
    const year = payload.manufactureYear;
    if (year === null || year === '') {
      parsed.manufactureYear = null;
    } else if (!Number.isInteger(year) || year < MIN_MANUFACTURE_YEAR || year > maxYear) {
      details.push({
        field: 'manufactureYear',
        message: `Manufacture year must be an integer between ${MIN_MANUFACTURE_YEAR} and ${maxYear}.`,
      });
    } else {
      parsed.manufactureYear = year;
    }
  } else if (isCreate) {
    parsed.manufactureYear = null;
  }

  if (Object.hasOwn(payload, 'notes')) {
    if (typeof payload.notes !== 'string') {
      details.push({ field: 'notes', message: 'Notes must be a string.' });
    } else {
      const notes = payload.notes.trim();
      if (notes.length > 1000) {
        details.push({ field: 'notes', message: 'Notes cannot exceed 1000 characters.' });
      } else {
        parsed.notes = notes;
      }
    }
  } else if (isCreate) {
    parsed.notes = '';
  }

  if (details.length > 0) {
    throw new AppError('Validation failed for vehicle data.', {
      statusCode: 400,
      code: 'VALIDATION_ERROR',
      details,
    });
  }

  return parsed;
}

export function validateVehicleId(vehicleId) {
  if (!vehicleId || !mongoose.isValidObjectId(vehicleId)) {
    throw new AppError('Invalid vehicle identifier.', {
      statusCode: 400,
      code: 'INVALID_VEHICLE_ID',
    });
  }
  return String(vehicleId);
}

export function validateCreateVehicleInput(input) {
  if (!input || typeof input !== 'object' || Array.isArray(input)) {
    throw new AppError('Request body must be a JSON object.', {
      statusCode: 400,
      code: 'VALIDATION_ERROR',
    });
  }

  rejectPrivilegedVehicleFields(input);
  return parseVehicleFields(input, { isCreate: true });
}

export function validateUpdateVehicleInput(input) {
  if (!input || typeof input !== 'object' || Array.isArray(input)) {
    throw new AppError('Request body must be a JSON object.', {
      statusCode: 400,
      code: 'VALIDATION_ERROR',
    });
  }

  rejectPrivilegedVehicleFields(input);
  const parsed = parseVehicleFields(input, { isCreate: false });

  if (Object.keys(parsed).length === 0) {
    throw new AppError('At least one editable vehicle field is required.', {
      statusCode: 400,
      code: 'VALIDATION_ERROR',
    });
  }

  return parsed;
}

export function validateVehicleStatusInput(input) {
  if (!input || typeof input !== 'object' || Array.isArray(input)) {
    throw new AppError('Request body must be a JSON object.', {
      statusCode: 400,
      code: 'VALIDATION_ERROR',
    });
  }

  const allowedKeys = new Set(['operationalStatus', 'availabilityStatus']);
  const unexpectedKeys = Object.keys(input).filter((key) => !allowedKeys.has(key));
  if (unexpectedKeys.length > 0) {
    throw new AppError('Only operationalStatus and availabilityStatus may be updated here.', {
      statusCode: 400,
      code: 'VALIDATION_ERROR',
      details: unexpectedKeys.map((field) => ({
        field,
        message: `Field "${field}" cannot be supplied on status updates.`,
      })),
    });
  }

  const details = [];
  const parsed = {};

  if (Object.hasOwn(input, 'operationalStatus')) {
    const val = typeof input.operationalStatus === 'string' ? input.operationalStatus.trim() : '';
    if (!VEHICLE_OPERATIONAL_STATUSES.includes(val)) {
      details.push({
        field: 'operationalStatus',
        message: `Operational status must be one of: ${VEHICLE_OPERATIONAL_STATUSES.join(', ')}.`,
      });
    } else {
      parsed.operationalStatus = val;
    }
  }

  if (Object.hasOwn(input, 'availabilityStatus')) {
    const val =
      typeof input.availabilityStatus === 'string' ? input.availabilityStatus.trim() : '';
    if (!VEHICLE_AVAILABILITY_STATUSES.includes(val)) {
      details.push({
        field: 'availabilityStatus',
        message: `Availability status must be one of: ${VEHICLE_AVAILABILITY_STATUSES.join(', ')}.`,
      });
    } else {
      parsed.availabilityStatus = val;
    }
  }

  if (details.length > 0) {
    throw new AppError('Validation failed for vehicle status.', {
      statusCode: 400,
      code: 'VALIDATION_ERROR',
      details,
    });
  }

  if (Object.keys(parsed).length === 0) {
    throw new AppError('At least one of operationalStatus or availabilityStatus is required.', {
      statusCode: 400,
      code: 'VALIDATION_ERROR',
    });
  }

  return parsed;
}

export function validateListVehiclesQuery(query, { allowProviderFilter = true } = {}) {
  const source = query && typeof query === 'object' ? query : {};
  const details = [];

  let search = '';
  if (source.search !== undefined) {
    if (typeof source.search !== 'string') {
      details.push({ field: 'search', message: 'Search must be a string.' });
    } else {
      search = source.search.trim().replace(/\s+/g, ' ');
      if (search.length > 50) {
        details.push({ field: 'search', message: 'Search query cannot exceed 50 characters.' });
      }
    }
  }

  let providerId = null;
  if (allowProviderFilter && source.providerId !== undefined && source.providerId !== '') {
    const rawProvider = typeof source.providerId === 'string' ? source.providerId.trim() : '';
    if (!mongoose.isValidObjectId(rawProvider)) {
      details.push({ field: 'providerId', message: 'Invalid transport provider filter ID.' });
    } else {
      providerId = rawProvider;
    }
  }

  let operationalStatus = 'all';
  if (source.operationalStatus !== undefined && source.operationalStatus !== '') {
    const val =
      typeof source.operationalStatus === 'string'
        ? source.operationalStatus.trim().toLowerCase()
        : '';
    if (val !== 'all' && !VEHICLE_OPERATIONAL_STATUSES.includes(val)) {
      details.push({
        field: 'operationalStatus',
        message: 'Operational status filter must be one of: all, operational, maintenance, retired.',
      });
    } else {
      operationalStatus = val;
    }
  }

  let availabilityStatus = 'all';
  if (source.availabilityStatus !== undefined && source.availabilityStatus !== '') {
    const val =
      typeof source.availabilityStatus === 'string'
        ? source.availabilityStatus.trim().toLowerCase()
        : '';
    if (val !== 'all' && !VEHICLE_AVAILABILITY_STATUSES.includes(val)) {
      details.push({
        field: 'availabilityStatus',
        message: 'Availability status filter must be one of: all, available, unavailable.',
      });
    } else {
      availabilityStatus = val;
    }
  }

  let page = 1;
  if (source.page !== undefined && source.page !== '') {
    const parsedPage = Number(source.page);
    if (!Number.isInteger(parsedPage) || parsedPage < 1 || parsedPage > 10000) {
      details.push({ field: 'page', message: 'Page must be an integer between 1 and 10000.' });
    } else {
      page = parsedPage;
    }
  }

  let limit = 10;
  if (source.limit !== undefined && source.limit !== '') {
    const parsedLimit = Number(source.limit);
    if (!Number.isInteger(parsedLimit) || parsedLimit < 1 || parsedLimit > 50) {
      details.push({ field: 'limit', message: 'Limit must be an integer between 1 and 50.' });
    } else {
      limit = parsedLimit;
    }
  }

  if (details.length > 0) {
    throw new AppError('Invalid vehicle query parameters.', {
      statusCode: 400,
      code: 'VALIDATION_ERROR',
      details,
    });
  }

  return {
    search,
    providerId,
    operationalStatus,
    availabilityStatus,
    page,
    limit,
  };
}

function parseStrictUtcDate(rawValue) {
  if (rawValue instanceof Date) {
    if (Number.isNaN(rawValue.getTime())) {
      return null;
    }
    const year = rawValue.getUTCFullYear();
    if (year < 1970 || year > 2100) {
      return null;
    }
    return new Date(Date.UTC(year, rawValue.getUTCMonth(), rawValue.getUTCDate()));
  }

  if (typeof rawValue !== 'string') {
    return null;
  }

  const trimmed = rawValue.trim();
  const match = ISO_DATE_REGEX.exec(trimmed);
  if (!match) {
    return null;
  }

  const year = Number(match[1]);
  const month = Number(match[2]);
  const day = Number(match[3]);

  if (year < 1970 || year > 2100 || month < 1 || month > 12 || day < 1 || day > 31) {
    return null;
  }

  const utcDate = new Date(Date.UTC(year, month - 1, day));
  if (
    utcDate.getUTCFullYear() !== year ||
    utcDate.getUTCMonth() !== month - 1 ||
    utcDate.getUTCDate() !== day
  ) {
    return null;
  }

  return utcDate;
}

function rejectPrivilegedDriverFields(payload) {
  const disallowed = Object.keys(payload).filter((key) => PRIVILEGED_DRIVER_FIELDS.has(key));
  if (disallowed.length > 0) {
    throw new AppError('Request contains restricted or server-managed driver fields.', {
      statusCode: 400,
      code: 'VALIDATION_ERROR',
      details: disallowed.map((field) => ({
        field,
        message: `Field "${field}" cannot be supplied by the client on this endpoint.`,
      })),
    });
  }
}

function parseDriverFields(payload, { isCreate }) {
  const details = [];
  const parsed = {};

  if (isCreate || Object.hasOwn(payload, 'transportProvider')) {
    const providerId =
      typeof payload.transportProvider === 'string' ? payload.transportProvider.trim() : '';
    if (!providerId || !mongoose.isValidObjectId(providerId)) {
      details.push({
        field: 'transportProvider',
        message: 'A valid transportProvider ID is required.',
      });
    } else {
      parsed.transportProvider = providerId;
    }
  }

  if (isCreate || Object.hasOwn(payload, 'fullName')) {
    const fullName = cleanDriverDisplayName(payload.fullName);
    if (fullName.length < 2 || fullName.length > 100) {
      details.push({
        field: 'fullName',
        message: 'Driver full name must be between 2 and 100 characters.',
      });
    } else {
      parsed.fullName = fullName;
      parsed.normalizedName = normalizeDriverName(fullName);
    }
  }

  if (isCreate || Object.hasOwn(payload, 'phone')) {
    if (typeof payload.phone !== 'string') {
      details.push({
        field: 'phone',
        message: 'Phone number must be a string.',
      });
    } else {
      const phone = normalizePhoneNumber(payload.phone);
      const digitCount = phone.replace(/\D/g, '').length;
      if (!phone || !PHONE_REGEX.test(phone) || digitCount < 6) {
        details.push({
          field: 'phone',
          message: 'A valid driver phone number (6 to 30 characters, at least 6 digits) is required.',
        });
      } else {
        parsed.phone = phone;
      }
    }
  }

  if (Object.hasOwn(payload, 'email')) {
    if (typeof payload.email !== 'string') {
      details.push({
        field: 'email',
        message: 'Email must be a string.',
      });
    } else {
      const email = normalizeEmail(payload.email);
      if (email.length > 0 && (email.length > 254 || !EMAIL_REGEX.test(email))) {
        details.push({
          field: 'email',
          message: 'Driver email must be a valid email address.',
        });
      } else {
        parsed.email = email;
      }
    }
  } else if (isCreate) {
    parsed.email = '';
  }

  if (isCreate || Object.hasOwn(payload, 'licenseNumber')) {
    const licenseNumber = cleanLicenseNumber(payload.licenseNumber);
    const normalizedLicenseNumber = normalizeLicenseNumber(licenseNumber);
    if (
      licenseNumber.length < 2 ||
      licenseNumber.length > 40 ||
      !LICENSE_CHAR_REGEX.test(licenseNumber) ||
      normalizedLicenseNumber.length < 2
    ) {
      details.push({
        field: 'licenseNumber',
        message:
          'Licence number must be 2 to 40 alphanumeric characters (spaces, hyphens, or slashes allowed).',
      });
    } else {
      parsed.licenseNumber = licenseNumber;
      parsed.normalizedLicenseNumber = normalizedLicenseNumber;
    }
  }

  if (isCreate || Object.hasOwn(payload, 'licenseClass')) {
    const licenseClass =
      typeof payload.licenseClass === 'string' ? payload.licenseClass.trim().replace(/\s+/g, ' ') : '';
    if (licenseClass.length < 1 || licenseClass.length > 30) {
      details.push({
        field: 'licenseClass',
        message: 'Licence class must be between 1 and 30 characters.',
      });
    } else {
      parsed.licenseClass = licenseClass;
    }
  }

  if (isCreate || Object.hasOwn(payload, 'licenseExpiryDate')) {
    const expiryDate = parseStrictUtcDate(payload.licenseExpiryDate);
    if (!expiryDate) {
      details.push({
        field: 'licenseExpiryDate',
        message: 'A valid licence expiry date (YYYY-MM-DD) is required.',
      });
    } else {
      parsed.licenseExpiryDate = expiryDate;
    }
  }

  if (Object.hasOwn(payload, 'notes')) {
    if (typeof payload.notes !== 'string') {
      details.push({ field: 'notes', message: 'Notes must be a string.' });
    } else {
      const notes = payload.notes.trim();
      if (notes.length > 1000) {
        details.push({ field: 'notes', message: 'Notes cannot exceed 1000 characters.' });
      } else {
        parsed.notes = notes;
      }
    }
  } else if (isCreate) {
    parsed.notes = '';
  }

  if (details.length > 0) {
    throw new AppError('Validation failed for driver data.', {
      statusCode: 400,
      code: 'VALIDATION_ERROR',
      details,
    });
  }

  return parsed;
}

export function validateDriverId(driverId) {
  if (!driverId || !mongoose.isValidObjectId(driverId)) {
    throw new AppError('Invalid driver identifier.', {
      statusCode: 400,
      code: 'INVALID_DRIVER_ID',
    });
  }
  return String(driverId);
}

export function validateCreateDriverInput(input) {
  if (!input || typeof input !== 'object' || Array.isArray(input)) {
    throw new AppError('Request body must be a JSON object.', {
      statusCode: 400,
      code: 'VALIDATION_ERROR',
    });
  }

  rejectPrivilegedDriverFields(input);
  return parseDriverFields(input, { isCreate: true });
}

export function validateUpdateDriverInput(input) {
  if (!input || typeof input !== 'object' || Array.isArray(input)) {
    throw new AppError('Request body must be a JSON object.', {
      statusCode: 400,
      code: 'VALIDATION_ERROR',
    });
  }

  rejectPrivilegedDriverFields(input);
  const parsed = parseDriverFields(input, { isCreate: false });

  if (Object.keys(parsed).length === 0) {
    throw new AppError('At least one editable driver field is required.', {
      statusCode: 400,
      code: 'VALIDATION_ERROR',
    });
  }

  return parsed;
}

export function validateDriverStatusInput(input) {
  const payload = input && typeof input === 'object' && !Array.isArray(input) ? input : {};
  const allowedKeys = new Set(['status']);
  const unexpectedKeys = Object.keys(payload).filter((key) => !allowedKeys.has(key));
  if (unexpectedKeys.length > 0) {
    throw new AppError('Only status may be supplied on driver status updates.', {
      statusCode: 400,
      code: 'VALIDATION_ERROR',
      details: unexpectedKeys.map((field) => ({
        field,
        message: `Field "${field}" cannot be supplied on status updates.`,
      })),
    });
  }

  const status = typeof payload.status === 'string' ? payload.status.trim().toLowerCase() : '';
  if (!DRIVER_STATUSES.includes(status)) {
    throw new AppError('Status must be either "active" or "inactive".', {
      statusCode: 400,
      code: 'VALIDATION_ERROR',
      details: [{ field: 'status', message: 'Status must be either "active" or "inactive".' }],
    });
  }

  return { status };
}

export function validateListDriversQuery(query, { allowProviderFilter = true } = {}) {
  const source = query && typeof query === 'object' ? query : {};
  const details = [];

  let search = '';
  if (source.search !== undefined) {
    if (typeof source.search !== 'string') {
      details.push({ field: 'search', message: 'Search must be a string.' });
    } else {
      search = source.search.trim().replace(/\s+/g, ' ');
      if (search.length > 100) {
        details.push({ field: 'search', message: 'Search query cannot exceed 100 characters.' });
      }
    }
  }

  let providerId = null;
  if (allowProviderFilter && source.providerId !== undefined && source.providerId !== '') {
    const rawProvider = typeof source.providerId === 'string' ? source.providerId.trim() : '';
    if (!mongoose.isValidObjectId(rawProvider)) {
      details.push({ field: 'providerId', message: 'Invalid transport provider filter ID.' });
    } else {
      providerId = rawProvider;
    }
  }

  let status = 'all';
  if (source.status !== undefined && source.status !== '') {
    const val = typeof source.status === 'string' ? source.status.trim().toLowerCase() : '';
    if (val !== 'all' && !DRIVER_STATUSES.includes(val)) {
      details.push({
        field: 'status',
        message: 'Status filter must be one of: all, active, inactive.',
      });
    } else {
      status = val;
    }
  }

  let page = 1;
  if (source.page !== undefined && source.page !== '') {
    const parsedPage = Number(source.page);
    if (!Number.isInteger(parsedPage) || parsedPage < 1 || parsedPage > 10000) {
      details.push({ field: 'page', message: 'Page must be an integer between 1 and 10000.' });
    } else {
      page = parsedPage;
    }
  }

  let limit = 10;
  if (source.limit !== undefined && source.limit !== '') {
    const parsedLimit = Number(source.limit);
    if (!Number.isInteger(parsedLimit) || parsedLimit < 1 || parsedLimit > 50) {
      details.push({ field: 'limit', message: 'Limit must be an integer between 1 and 50.' });
    } else {
      limit = parsedLimit;
    }
  }

  if (details.length > 0) {
    throw new AppError('Invalid driver query parameters.', {
      statusCode: 400,
      code: 'VALIDATION_ERROR',
      details,
    });
  }

  return {
    search,
    providerId,
    status,
    page,
    limit,
  };
}

function findDisallowedOperatorPaths(value, prefix = '', depth = 0, out = []) {
  if (depth > 8 || !value || typeof value !== 'object') {
    return out;
  }

  if (Array.isArray(value)) {
    value.forEach((item, index) => {
      findDisallowedOperatorPaths(item, `${prefix}[${index}]`, depth + 1, out);
    });
    return out;
  }

  for (const key of Object.keys(value)) {
    const path = prefix ? `${prefix}.${key}` : key;
    if (key.startsWith('$') || key.includes('.')) {
      out.push(path);
    }
    findDisallowedOperatorPaths(value[key], path, depth + 1, out);
  }

  return out;
}

function rejectMongoOperatorKeys(payload) {
  const disallowed = findDisallowedOperatorPaths(payload);
  if (disallowed.length > 0) {
    throw new AppError('Request payload contains disallowed query operators or key names.', {
      statusCode: 400,
      code: 'VALIDATION_ERROR',
      details: disallowed.map((field) => ({
        field,
        message: `Key "${field}" is not permitted.`,
      })),
    });
  }
}

function rejectPrivilegedShipmentFields(payload) {
  const disallowed = Object.keys(payload).filter((key) => PRIVILEGED_SHIPMENT_FIELDS.has(key));
  if (disallowed.length > 0) {
    throw new AppError('Request contains restricted or server-managed shipment fields.', {
      statusCode: 400,
      code: 'VALIDATION_ERROR',
      details: disallowed.map((field) => ({
        field,
        message: `Field "${field}" cannot be supplied by the client on this endpoint.`,
      })),
    });
  }
}

function parseStrictShipmentDate(rawValue) {
  if (typeof rawValue !== 'string') {
    return null;
  }
  const trimmed = rawValue.trim();
  const match = STRICT_SHIPMENT_DATE_REGEX.exec(trimmed);
  if (!match) {
    return null;
  }

  const year = Number(match[1]);
  const month = Number(match[2]);
  const day = Number(match[3]);

  if (year < 1970 || year > 2100 || month < 1 || month > 12 || day < 1 || day > 31) {
    return null;
  }

  if (trimmed.includes('T') && Number.isNaN(Date.parse(trimmed))) {
    return null;
  }

  const utcDate = new Date(Date.UTC(year, month - 1, day));
  if (
    utcDate.getUTCFullYear() !== year ||
    utcDate.getUTCMonth() !== month - 1 ||
    utcDate.getUTCDate() !== day
  ) {
    return null;
  }

  return utcDate;
}

function parseShipmentLocation(rawLocation, fieldName, details) {
  if (!rawLocation || typeof rawLocation !== 'object' || Array.isArray(rawLocation)) {
    details.push({
      field: fieldName,
      message: `${fieldName} must be an object containing address, city, and optional region.`,
    });
    return null;
  }

  const allowedKeys = new Set(['address', 'city', 'region']);
  for (const key of Object.keys(rawLocation)) {
    if (!allowedKeys.has(key)) {
      details.push({
        field: `${fieldName}.${key}`,
        message: `Field "${key}" is not allowed on ${fieldName}.`,
      });
    }
  }

  const cleanText = (val) => (typeof val === 'string' ? val.trim().replace(/\s+/g, ' ') : '');
  const address = cleanText(rawLocation.address);
  const city = cleanText(rawLocation.city);

  let region = '';
  let locationValid = true;

  if (address.length < 2 || address.length > 200) {
    details.push({
      field: `${fieldName}.address`,
      message: `${fieldName} address must be between 2 and 200 characters.`,
    });
    locationValid = false;
  }

  if (city.length < 2 || city.length > 100) {
    details.push({
      field: `${fieldName}.city`,
      message: `${fieldName} city must be between 2 and 100 characters.`,
    });
    locationValid = false;
  }

  if (rawLocation.region !== undefined && rawLocation.region !== null) {
    if (typeof rawLocation.region !== 'string') {
      details.push({
        field: `${fieldName}.region`,
        message: `${fieldName} region must be a string.`,
      });
      locationValid = false;
    } else {
      region = cleanText(rawLocation.region);
      if (region.length > 100) {
        details.push({
          field: `${fieldName}.region`,
          message: `${fieldName} region cannot exceed 100 characters.`,
        });
        locationValid = false;
      }
    }
  }

  if (!locationValid) {
    return null;
  }

  return {
    address,
    city,
    normalizedCity: city.toLowerCase(),
    region,
  };
}

function parseShipmentFields(payload, { isCreate }) {
  const details = [];
  const parsed = {};

  if (isCreate || Object.hasOwn(payload, 'description')) {
    const description =
      typeof payload.description === 'string'
        ? payload.description.trim().replace(/\s+/g, ' ')
        : '';
    if (description.length < 3 || description.length > 300) {
      details.push({
        field: 'description',
        message: 'Cargo description must be between 3 and 300 characters.',
      });
    } else {
      parsed.description = description;
      parsed.normalizedDescription = description.toLowerCase();
    }
  }

  if (isCreate || Object.hasOwn(payload, 'cargoType')) {
    const cargoType = typeof payload.cargoType === 'string' ? payload.cargoType.trim() : '';
    if (!SHIPMENT_CARGO_TYPES.includes(cargoType)) {
      details.push({
        field: 'cargoType',
        message: `Cargo type must be one of: ${SHIPMENT_CARGO_TYPES.join(', ')}.`,
      });
    } else {
      parsed.cargoType = cargoType;
    }
  }

  if (isCreate || Object.hasOwn(payload, 'weightKg')) {
    const weightKg = payload.weightKg;
    if (
      typeof weightKg !== 'number' ||
      !Number.isFinite(weightKg) ||
      weightKg <= 0 ||
      weightKg > MAX_SHIPMENT_WEIGHT_KG
    ) {
      details.push({
        field: 'weightKg',
        message: `Weight must be a positive number up to ${MAX_SHIPMENT_WEIGHT_KG} kg.`,
      });
    } else {
      parsed.weightKg = weightKg;
    }
  }

  if (isCreate || Object.hasOwn(payload, 'origin')) {
    const origin = parseShipmentLocation(payload.origin, 'origin', details);
    if (origin) {
      parsed.origin = origin;
    }
  }

  if (isCreate || Object.hasOwn(payload, 'destination')) {
    const destination = parseShipmentLocation(payload.destination, 'destination', details);
    if (destination) {
      parsed.destination = destination;
    }
  }

  if (isCreate || Object.hasOwn(payload, 'pickupDate')) {
    const pickupDate = parseStrictShipmentDate(payload.pickupDate);
    if (!pickupDate) {
      details.push({
        field: 'pickupDate',
        message: 'A valid pickup date (YYYY-MM-DD) is required.',
      });
    } else {
      parsed.pickupDate = pickupDate;
    }
  }

  if (isCreate || Object.hasOwn(payload, 'expectedDeliveryDate')) {
    const expectedDeliveryDate = parseStrictShipmentDate(payload.expectedDeliveryDate);
    if (!expectedDeliveryDate) {
      details.push({
        field: 'expectedDeliveryDate',
        message: 'A valid expected delivery date (YYYY-MM-DD) is required.',
      });
    } else {
      parsed.expectedDeliveryDate = expectedDeliveryDate;
    }
  }

  if (
    parsed.pickupDate &&
    parsed.expectedDeliveryDate &&
    parsed.expectedDeliveryDate.getTime() < parsed.pickupDate.getTime()
  ) {
    details.push({
      field: 'expectedDeliveryDate',
      message: 'Expected delivery date cannot precede pickup date.',
    });
  }

  if (Object.hasOwn(payload, 'notes')) {
    if (typeof payload.notes !== 'string') {
      details.push({ field: 'notes', message: 'Notes must be a string.' });
    } else {
      const notes = payload.notes.trim();
      if (notes.length > 2000) {
        details.push({ field: 'notes', message: 'Notes cannot exceed 2000 characters.' });
      } else {
        parsed.notes = notes;
      }
    }
  } else if (isCreate) {
    parsed.notes = '';
  }

  if (details.length > 0) {
    throw new AppError('Validation failed for shipment data.', {
      statusCode: 400,
      code: 'VALIDATION_ERROR',
      details,
    });
  }

  return parsed;
}

export function validateShipmentId(shipmentId) {
  if (!shipmentId || !mongoose.isValidObjectId(shipmentId)) {
    throw new AppError('Invalid shipment identifier.', {
      statusCode: 400,
      code: 'INVALID_SHIPMENT_ID',
    });
  }
  return String(shipmentId);
}

export function validateCreateShipmentInput(input) {
  if (!input || typeof input !== 'object' || Array.isArray(input)) {
    throw new AppError('Request body must be a JSON object.', {
      statusCode: 400,
      code: 'VALIDATION_ERROR',
    });
  }

  rejectMongoOperatorKeys(input);
  rejectPrivilegedShipmentFields(input);
  return parseShipmentFields(input, { isCreate: true });
}

export function validateUpdateShipmentInput(input) {
  if (!input || typeof input !== 'object' || Array.isArray(input)) {
    throw new AppError('Request body must be a JSON object.', {
      statusCode: 400,
      code: 'VALIDATION_ERROR',
    });
  }

  rejectMongoOperatorKeys(input);
  rejectPrivilegedShipmentFields(input);
  const parsed = parseShipmentFields(input, { isCreate: false });

  if (Object.keys(parsed).length === 0) {
    throw new AppError('At least one editable shipment field is required.', {
      statusCode: 400,
      code: 'VALIDATION_ERROR',
    });
  }

  return parsed;
}

export function validateShipmentStatusInput(input) {
  if (!input || typeof input !== 'object' || Array.isArray(input)) {
    throw new AppError('Request body must be a JSON object.', {
      statusCode: 400,
      code: 'VALIDATION_ERROR',
    });
  }

  rejectMongoOperatorKeys(input);

  const allowedKeys = new Set(['status']);
  const unexpectedKeys = Object.keys(input).filter((key) => !allowedKeys.has(key));
  if (unexpectedKeys.length > 0) {
    throw new AppError('Only status may be supplied on shipment status updates.', {
      statusCode: 400,
      code: 'VALIDATION_ERROR',
      details: unexpectedKeys.map((field) => ({
        field,
        message: `Field "${field}" cannot be supplied on status updates.`,
      })),
    });
  }

  const status = typeof input.status === 'string' ? input.status.trim().toLowerCase() : '';
  if (!CLIENT_MANUAL_SHIPMENT_STATUSES.includes(status)) {
    throw new AppError(
      `Status must be one of: ${CLIENT_MANUAL_SHIPMENT_STATUSES.join(', ')}. Execution transitions require dedicated endpoints.`,
      {
        statusCode: 400,
        code: 'VALIDATION_ERROR',
        details: [
          {
            field: 'status',
            message: `Status must be one of: ${CLIENT_MANUAL_SHIPMENT_STATUSES.join(', ')}.`,
          },
        ],
      },
    );
  }

  return { status };
}

export function validateListShipmentsQuery(query) {
  const source = query && typeof query === 'object' ? query : {};
  const details = [];

  let search = '';
  if (source.search !== undefined) {
    if (typeof source.search !== 'string') {
      details.push({ field: 'search', message: 'Search must be a string.' });
    } else {
      search = source.search.trim().replace(/\s+/g, ' ');
      if (search.length > 100) {
        details.push({ field: 'search', message: 'Search query cannot exceed 100 characters.' });
      }
    }
  }

  let status = 'all';
  if (source.status !== undefined && source.status !== '') {
    const val = typeof source.status === 'string' ? source.status.trim().toLowerCase() : '';
    if (val !== 'all' && !SHIPMENT_STATUSES.includes(val)) {
      details.push({
        field: 'status',
        message: `Status filter must be one of: all, ${SHIPMENT_STATUSES.join(', ')}.`,
      });
    } else {
      status = val;
    }
  }

  let cargoType = 'all';
  if (source.cargoType !== undefined && source.cargoType !== '') {
    const val = typeof source.cargoType === 'string' ? source.cargoType.trim() : '';
    if (val !== 'all' && !SHIPMENT_CARGO_TYPES.includes(val)) {
      details.push({
        field: 'cargoType',
        message: `Cargo type filter must be one of: all, ${SHIPMENT_CARGO_TYPES.join(', ')}.`,
      });
    } else {
      cargoType = val;
    }
  }

  let originCity = '';
  if (source.originCity !== undefined) {
    if (typeof source.originCity !== 'string') {
      details.push({ field: 'originCity', message: 'Origin city filter must be a string.' });
    } else {
      originCity = source.originCity.trim().replace(/\s+/g, ' ');
      if (originCity.length > 100) {
        details.push({
          field: 'originCity',
          message: 'Origin city filter cannot exceed 100 characters.',
        });
      }
    }
  }

  let destinationCity = '';
  if (source.destinationCity !== undefined) {
    if (typeof source.destinationCity !== 'string') {
      details.push({
        field: 'destinationCity',
        message: 'Destination city filter must be a string.',
      });
    } else {
      destinationCity = source.destinationCity.trim().replace(/\s+/g, ' ');
      if (destinationCity.length > 100) {
        details.push({
          field: 'destinationCity',
          message: 'Destination city filter cannot exceed 100 characters.',
        });
      }
    }
  }

  let page = 1;
  if (source.page !== undefined && source.page !== '') {
    const parsedPage = Number(source.page);
    if (!Number.isInteger(parsedPage) || parsedPage < 1 || parsedPage > 10000) {
      details.push({ field: 'page', message: 'Page must be an integer between 1 and 10000.' });
    } else {
      page = parsedPage;
    }
  }

  let limit = 10;
  if (source.limit !== undefined && source.limit !== '') {
    const parsedLimit = Number(source.limit);
    if (!Number.isInteger(parsedLimit) || parsedLimit < 1 || parsedLimit > 50) {
      details.push({ field: 'limit', message: 'Limit must be an integer between 1 and 50.' });
    } else {
      limit = parsedLimit;
    }
  }

  if (details.length > 0) {
    throw new AppError('Invalid shipment query parameters.', {
      statusCode: 400,
      code: 'VALIDATION_ERROR',
      details,
    });
  }

  return {
    search,
    status,
    cargoType,
    originCity,
    destinationCity,
    page,
    limit,
  };
}

export function validateAssignmentId(assignmentId) {
  if (!assignmentId || !mongoose.isValidObjectId(assignmentId)) {
    throw new AppError('Invalid assignment identifier.', {
      statusCode: 400,
      code: 'INVALID_ASSIGNMENT_ID',
    });
  }
  return String(assignmentId);
}

export function validateCreateAssignmentInput(input) {
  if (!input || typeof input !== 'object' || Array.isArray(input)) {
    throw new AppError('Request body must be a JSON object.', {
      statusCode: 400,
      code: 'VALIDATION_ERROR',
    });
  }

  rejectMongoOperatorKeys(input);

  const allowedKeys = new Set(['shipment', 'transportProvider', 'vehicle', 'driver']);
  const unexpectedKeys = Object.keys(input).filter((key) => !allowedKeys.has(key));
  if (unexpectedKeys.length > 0) {
    throw new AppError('Request contains disallowed or server-managed assignment fields.', {
      statusCode: 400,
      code: 'VALIDATION_ERROR',
      details: unexpectedKeys.map((field) => ({
        field,
        message: `Field "${field}" cannot be supplied by the client on assignment creation.`,
      })),
    });
  }

  const details = [];
  const parsed = {};

  for (const [field, label] of [
    ['shipment', 'shipment'],
    ['transportProvider', 'transport provider'],
    ['vehicle', 'vehicle'],
    ['driver', 'driver'],
  ]) {
    const rawId = typeof input[field] === 'string' ? input[field].trim() : '';
    if (!rawId || !mongoose.isValidObjectId(rawId)) {
      details.push({
        field,
        message: `A valid ${label} ID is required.`,
      });
    } else {
      parsed[field] = rawId;
    }
  }

  if (details.length > 0) {
    throw new AppError('Validation failed for assignment data.', {
      statusCode: 400,
      code: 'VALIDATION_ERROR',
      details,
    });
  }

  return parsed;
}

export function validateCancelAssignmentInput(input) {
  if (input === undefined || input === null) {
    return { cancellationReason: '' };
  }

  if (typeof input !== 'object' || Array.isArray(input)) {
    throw new AppError('Request body must be a JSON object.', {
      statusCode: 400,
      code: 'VALIDATION_ERROR',
    });
  }

  rejectMongoOperatorKeys(input);

  const allowedKeys = new Set(['cancellationReason']);
  const unexpectedKeys = Object.keys(input).filter((key) => !allowedKeys.has(key));
  if (unexpectedKeys.length > 0) {
    throw new AppError('Request contains unexpected fields on assignment cancellation.', {
      statusCode: 400,
      code: 'VALIDATION_ERROR',
      details: unexpectedKeys.map((field) => ({
        field,
        message: `Field "${field}" cannot be supplied on cancellation.`,
      })),
    });
  }

  if (!Object.hasOwn(input, 'cancellationReason') || input.cancellationReason === undefined) {
    return { cancellationReason: '' };
  }

  if (typeof input.cancellationReason !== 'string') {
    throw new AppError('Cancellation reason must be a string.', {
      statusCode: 400,
      code: 'VALIDATION_ERROR',
      details: [{ field: 'cancellationReason', message: 'Cancellation reason must be a string.' }],
    });
  }

  const cancellationReason = input.cancellationReason.trim();
  if (cancellationReason.length > MAX_CANCELLATION_REASON_LENGTH) {
    throw new AppError(
      `Cancellation reason cannot exceed ${MAX_CANCELLATION_REASON_LENGTH} characters.`,
      {
        statusCode: 400,
        code: 'VALIDATION_ERROR',
        details: [
          {
            field: 'cancellationReason',
            message: `Cancellation reason cannot exceed ${MAX_CANCELLATION_REASON_LENGTH} characters.`,
          },
        ],
      },
    );
  }

  return { cancellationReason };
}

export function validateListAssignmentsQuery(query, { allowShipmentFilter = true } = {}) {
  const source = query && typeof query === 'object' ? query : {};
  const details = [];

  const parseOptionalObjectId = (key, label) => {
    if (source[key] === undefined || source[key] === '') {
      return null;
    }
    const raw = typeof source[key] === 'string' ? source[key].trim() : '';
    if (!mongoose.isValidObjectId(raw)) {
      details.push({ field: key, message: `Invalid ${label} filter ID.` });
      return null;
    }
    return raw;
  };

  const shipmentId = allowShipmentFilter ? parseOptionalObjectId('shipmentId', 'shipment') : null;
  const providerId = parseOptionalObjectId('providerId', 'transport provider');
  const vehicleId = parseOptionalObjectId('vehicleId', 'vehicle');
  const driverId = parseOptionalObjectId('driverId', 'driver');

  let status = 'all';
  if (source.status !== undefined && source.status !== '') {
    const val = typeof source.status === 'string' ? source.status.trim().toLowerCase() : '';
    if (val !== 'all' && !ASSIGNMENT_STATUSES.includes(val)) {
      details.push({
        field: 'status',
        message: `Status filter must be one of: all, ${ASSIGNMENT_STATUSES.join(', ')}.`,
      });
    } else {
      status = val;
    }
  }

  let page = 1;
  if (source.page !== undefined && source.page !== '') {
    const parsedPage = Number(source.page);
    if (!Number.isInteger(parsedPage) || parsedPage < 1 || parsedPage > 10000) {
      details.push({ field: 'page', message: 'Page must be an integer between 1 and 10000.' });
    } else {
      page = parsedPage;
    }
  }

  let limit = 10;
  if (source.limit !== undefined && source.limit !== '') {
    const parsedLimit = Number(source.limit);
    if (!Number.isInteger(parsedLimit) || parsedLimit < 1 || parsedLimit > 50) {
      details.push({ field: 'limit', message: 'Limit must be an integer between 1 and 50.' });
    } else {
      limit = parsedLimit;
    }
  }

  if (details.length > 0) {
    throw new AppError('Invalid assignment query parameters.', {
      statusCode: 400,
      code: 'VALIDATION_ERROR',
      details,
    });
  }

  return {
    shipmentId,
    providerId,
    vehicleId,
    driverId,
    status,
    page,
    limit,
  };
}

function parseStrictEventTimestamp(rawValue, fieldName) {
  if (typeof rawValue !== 'string') {
    return null;
  }
  const trimmed = rawValue.trim();
  const match = STRICT_SHIPMENT_DATE_REGEX.exec(trimmed);
  if (!match) {
    return null;
  }
  const year = Number(match[1]);
  const month = Number(match[2]);
  const day = Number(match[3]);
  if (year < 1970 || year > 2100 || month < 1 || month > 12 || day < 1 || day > 31) {
    return null;
  }
  const utcCalendar = new Date(Date.UTC(year, month - 1, day));
  if (
    utcCalendar.getUTCFullYear() !== year ||
    utcCalendar.getUTCMonth() !== month - 1 ||
    utcCalendar.getUTCDate() !== day
  ) {
    return null;
  }
  const parsed = trimmed.includes('T') ? new Date(trimmed) : utcCalendar;
  if (Number.isNaN(parsed.getTime())) {
    return null;
  }
  if (parsed.getTime() > Date.now() + 24 * 60 * 60 * 1000) {
    return { error: `${fieldName} cannot be more than 24 hours in the future.` };
  }
  return { date: parsed };
}

export function validatePickupConfirmationInput(input) {
  if (input === undefined || input === null) {
    return { occurredAt: new Date(), driverConfirmed: false, notes: '' };
  }
  if (typeof input !== 'object' || Array.isArray(input)) {
    throw new AppError('Request body must be a JSON object.', {
      statusCode: 400,
      code: 'VALIDATION_ERROR',
    });
  }

  rejectMongoOperatorKeys(input);

  const allowedKeys = new Set(['occurredAt', 'driverConfirmed', 'notes']);
  const unexpectedKeys = Object.keys(input).filter((key) => !allowedKeys.has(key));
  if (unexpectedKeys.length > 0) {
    throw new AppError('Request contains unexpected fields for pickup confirmation.', {
      statusCode: 400,
      code: 'VALIDATION_ERROR',
      details: unexpectedKeys.map((field) => ({
        field,
        message: `Field "${field}" is not permitted on pickup confirmation.`,
      })),
    });
  }

  const details = [];
  let occurredAt = new Date();
  if (Object.hasOwn(input, 'occurredAt') && input.occurredAt !== undefined && input.occurredAt !== '') {
    const res = parseStrictEventTimestamp(input.occurredAt, 'occurredAt');
    if (!res || res.error) {
      details.push({
        field: 'occurredAt',
        message: res?.error || 'Pickup timestamp must be a valid ISO date or timestamp.',
      });
    } else {
      occurredAt = res.date;
    }
  }

  let driverConfirmed = false;
  if (Object.hasOwn(input, 'driverConfirmed') && input.driverConfirmed !== undefined) {
    if (typeof input.driverConfirmed !== 'boolean') {
      details.push({ field: 'driverConfirmed', message: 'driverConfirmed must be a boolean.' });
    } else {
      driverConfirmed = input.driverConfirmed;
    }
  }

  let notes = '';
  if (Object.hasOwn(input, 'notes') && input.notes !== undefined) {
    if (typeof input.notes !== 'string') {
      details.push({ field: 'notes', message: 'Notes must be a string.' });
    } else {
      notes = input.notes.trim();
      if (notes.length > 1000) {
        details.push({ field: 'notes', message: 'Pickup notes cannot exceed 1000 characters.' });
      }
    }
  }

  if (details.length > 0) {
    throw new AppError('Validation failed for pickup confirmation.', {
      statusCode: 400,
      code: 'VALIDATION_ERROR',
      details,
    });
  }

  return { occurredAt, driverConfirmed, notes };
}

export function validateInTransitInput(input) {
  if (input === undefined || input === null) {
    return { occurredAt: new Date(), notes: '' };
  }
  if (typeof input !== 'object' || Array.isArray(input)) {
    throw new AppError('Request body must be a JSON object.', {
      statusCode: 400,
      code: 'VALIDATION_ERROR',
    });
  }

  rejectMongoOperatorKeys(input);

  const allowedKeys = new Set(['occurredAt', 'notes']);
  const unexpectedKeys = Object.keys(input).filter((key) => !allowedKeys.has(key));
  if (unexpectedKeys.length > 0) {
    throw new AppError('Request contains unexpected fields for in-transit confirmation.', {
      statusCode: 400,
      code: 'VALIDATION_ERROR',
      details: unexpectedKeys.map((field) => ({
        field,
        message: `Field "${field}" is not permitted on in-transit confirmation.`,
      })),
    });
  }

  const details = [];
  let occurredAt = new Date();
  if (Object.hasOwn(input, 'occurredAt') && input.occurredAt !== undefined && input.occurredAt !== '') {
    const res = parseStrictEventTimestamp(input.occurredAt, 'occurredAt');
    if (!res || res.error) {
      details.push({
        field: 'occurredAt',
        message: res?.error || 'Timestamp must be a valid ISO date or timestamp.',
      });
    } else {
      occurredAt = res.date;
    }
  }

  let notes = '';
  if (Object.hasOwn(input, 'notes') && input.notes !== undefined) {
    if (typeof input.notes !== 'string') {
      details.push({ field: 'notes', message: 'Notes must be a string.' });
    } else {
      notes = input.notes.trim();
      if (notes.length > 1000) {
        details.push({ field: 'notes', message: 'Transit notes cannot exceed 1000 characters.' });
      }
    }
  }

  if (details.length > 0) {
    throw new AppError('Validation failed for in-transit confirmation.', {
      statusCode: 400,
      code: 'VALIDATION_ERROR',
      details,
    });
  }

  return { occurredAt, notes };
}

export function validateDeliveryConfirmationInput(input) {
  if (!input || typeof input !== 'object' || Array.isArray(input)) {
    throw new AppError('Request body must be a JSON object.', {
      statusCode: 400,
      code: 'VALIDATION_ERROR',
    });
  }

  rejectMongoOperatorKeys(input);

  const allowedKeys = new Set(['deliveredAt', 'receiverName', 'deliveryNotes']);
  const unexpectedKeys = Object.keys(input).filter((key) => !allowedKeys.has(key));
  if (unexpectedKeys.length > 0) {
    throw new AppError('Request contains unexpected fields for delivery confirmation.', {
      statusCode: 400,
      code: 'VALIDATION_ERROR',
      details: unexpectedKeys.map((field) => ({
        field,
        message: `Field "${field}" is not permitted on delivery confirmation.`,
      })),
    });
  }

  const details = [];
  const receiverName =
    typeof input.receiverName === 'string'
      ? input.receiverName.trim().replace(/\s+/g, ' ')
      : '';
  if (receiverName.length < 2 || receiverName.length > 150) {
    details.push({
      field: 'receiverName',
      message: 'Receiver name is required and must be between 2 and 150 characters.',
    });
  }

  let deliveredAt = new Date();
  if (Object.hasOwn(input, 'deliveredAt') && input.deliveredAt !== undefined && input.deliveredAt !== '') {
    const res = parseStrictEventTimestamp(input.deliveredAt, 'deliveredAt');
    if (!res || res.error) {
      details.push({
        field: 'deliveredAt',
        message: res?.error || 'Delivery timestamp must be a valid ISO date or timestamp.',
      });
    } else {
      deliveredAt = res.date;
    }
  }

  let deliveryNotes = '';
  if (Object.hasOwn(input, 'deliveryNotes') && input.deliveryNotes !== undefined) {
    if (typeof input.deliveryNotes !== 'string') {
      details.push({ field: 'deliveryNotes', message: 'Delivery notes must be a string.' });
    } else {
      deliveryNotes = input.deliveryNotes.trim();
      if (deliveryNotes.length > 1000) {
        details.push({
          field: 'deliveryNotes',
          message: 'Delivery notes cannot exceed 1000 characters.',
        });
      }
    }
  }

  if (details.length > 0) {
    throw new AppError('Validation failed for delivery confirmation.', {
      statusCode: 400,
      code: 'VALIDATION_ERROR',
      details,
    });
  }

  return { deliveredAt, receiverName, deliveryNotes };
}

export function validateShipmentEventMetadata(eventType, metadata) {
  if (!SHIPMENT_EVENT_TYPES.includes(eventType)) {
    throw new AppError('Invalid shipment event type.', {
      statusCode: 500,
      code: 'INTERNAL_SERVER_ERROR',
    });
  }

  const source = metadata && typeof metadata === 'object' && !Array.isArray(metadata) ? metadata : {};
  switch (eventType) {
    case 'shipment_created':
      return { shipmentNumber: String(source.shipmentNumber || '') };
    case 'shipment_submitted':
    case 'shipment_cancelled':
      return {};
    case 'assignment_created':
      return {
        providerName: String(source.providerName || ''),
        vehicleRegistrationNumber: String(source.vehicleRegistrationNumber || ''),
        driverName: String(source.driverName || ''),
      };
    case 'assignment_cancelled':
      return {
        cancellationReason: String(source.cancellationReason || '').slice(0, 500),
      };
    case 'pickup_confirmed':
      return {
        driverConfirmed: Boolean(source.driverConfirmed),
        vehicleRegistrationNumber: String(source.vehicleRegistrationNumber || ''),
        driverName: String(source.driverName || ''),
        notes: String(source.notes || '').slice(0, 1000),
      };
    case 'in_transit_marked':
      return {
        notes: String(source.notes || '').slice(0, 1000),
      };
    case 'delivery_confirmed':
      return {
        receiverName: String(source.receiverName || '').slice(0, 150),
        deliveryNotes: String(source.deliveryNotes || '').slice(0, 1000),
      };
    default:
      return {};
  }
}

export function validateListShipmentEventsQuery(query) {
  const source = query && typeof query === 'object' ? query : {};
  const details = [];

  let page = 1;
  if (source.page !== undefined && source.page !== '') {
    const parsedPage = Number(source.page);
    if (!Number.isInteger(parsedPage) || parsedPage < 1 || parsedPage > 10000) {
      details.push({ field: 'page', message: 'Page must be an integer between 1 and 10000.' });
    } else {
      page = parsedPage;
    }
  }

  let limit = 25;
  if (source.limit !== undefined && source.limit !== '') {
    const parsedLimit = Number(source.limit);
    if (!Number.isInteger(parsedLimit) || parsedLimit < 1 || parsedLimit > 50) {
      details.push({ field: 'limit', message: 'Limit must be an integer between 1 and 50.' });
    } else {
      limit = parsedLimit;
    }
  }

  if (details.length > 0) {
    throw new AppError('Invalid shipment event query parameters.', {
      statusCode: 400,
      code: 'VALIDATION_ERROR',
      details,
    });
  }

  return { page, limit };
}

const PRIVILEGED_QUOTATION_FIELDS = new Set([
  '_id',
  'id',
  'organization',
  'organizationId',
  'shipment',
  'shipmentId',
  'status',
  'submittedAt',
  'selectedAt',
  'rejectedAt',
  'withdrawnAt',
  'createdBy',
  'updatedBy',
  'createdAt',
  'updatedAt',
]);

function parseQuotationValidUntil(rawValue) {
  if (typeof rawValue !== 'string') {
    return null;
  }
  const trimmed = rawValue.trim();
  const match = STRICT_SHIPMENT_DATE_REGEX.exec(trimmed);
  if (!match) {
    return null;
  }
  const year = Number(match[1]);
  const month = Number(match[2]);
  const day = Number(match[3]);
  if (year < 1970 || year > 2100 || month < 1 || month > 12 || day < 1 || day > 31) {
    return null;
  }
  const calendarCheck = new Date(Date.UTC(year, month - 1, day));
  if (
    calendarCheck.getUTCFullYear() !== year ||
    calendarCheck.getUTCMonth() !== month - 1 ||
    calendarCheck.getUTCDate() !== day
  ) {
    return null;
  }
  if (trimmed.includes('T')) {
    const parsed = new Date(trimmed);
    return Number.isNaN(parsed.getTime()) ? null : parsed;
  }
  // Date-only values remain valid through the end of that UTC calendar day.
  return new Date(Date.UTC(year, month - 1, day, 23, 59, 59, 999));
}

function rejectPrivilegedQuotationFields(payload, { allowTransportProvider = true } = {}) {
  const disallowed = Object.keys(payload).filter(
    (key) =>
      PRIVILEGED_QUOTATION_FIELDS.has(key) ||
      (!allowTransportProvider && key === 'transportProvider'),
  );
  if (disallowed.length > 0) {
    throw new AppError('Request contains restricted or server-managed quotation fields.', {
      statusCode: 400,
      code: 'VALIDATION_ERROR',
      details: disallowed.map((field) => ({
        field,
        message: `Field "${field}" cannot be supplied by the client on this endpoint.`,
      })),
    });
  }
}

function parseQuotationFields(payload, { isCreate }) {
  const details = [];
  const parsed = {};

  if (isCreate) {
    const providerId =
      typeof payload.transportProvider === 'string' ? payload.transportProvider.trim() : '';
    if (!providerId || !mongoose.isValidObjectId(providerId)) {
      details.push({
        field: 'transportProvider',
        message: 'A valid transportProvider ID is required.',
      });
    } else {
      parsed.transportProvider = providerId;
    }
  }

  if (isCreate || Object.hasOwn(payload, 'quotedAmount')) {
    const amount = payload.quotedAmount;
    if (
      typeof amount !== 'number' ||
      !Number.isSafeInteger(amount) ||
      amount < 1 ||
      amount > MAX_QUOTED_AMOUNT_MINOR_UNITS
    ) {
      details.push({
        field: 'quotedAmount',
        message: `Quoted amount must be a positive integer in minor currency units (1 to ${MAX_QUOTED_AMOUNT_MINOR_UNITS}).`,
      });
    } else {
      parsed.quotedAmount = amount;
    }
  }

  if (isCreate || Object.hasOwn(payload, 'currency')) {
    const currency = typeof payload.currency === 'string' ? payload.currency.trim().toUpperCase() : '';
    if (!QUOTATION_CURRENCIES.includes(currency)) {
      details.push({
        field: 'currency',
        message: `Currency must be one of: ${QUOTATION_CURRENCIES.join(', ')}.`,
      });
    } else {
      parsed.currency = currency;
    }
  }

  if (isCreate || Object.hasOwn(payload, 'estimatedTransitDays')) {
    const days = payload.estimatedTransitDays;
    if (
      typeof days !== 'number' ||
      !Number.isInteger(days) ||
      days < 1 ||
      days > MAX_ESTIMATED_TRANSIT_DAYS
    ) {
      details.push({
        field: 'estimatedTransitDays',
        message: `Estimated transit days must be an integer between 1 and ${MAX_ESTIMATED_TRANSIT_DAYS}.`,
      });
    } else {
      parsed.estimatedTransitDays = days;
    }
  }

  if (isCreate || Object.hasOwn(payload, 'validUntil')) {
    const validUntil = parseQuotationValidUntil(payload.validUntil);
    if (!validUntil) {
      details.push({
        field: 'validUntil',
        message: 'A valid quotation validity date (YYYY-MM-DD or ISO timestamp) is required.',
      });
    } else {
      parsed.validUntil = validUntil;
    }
  }

  if (Object.hasOwn(payload, 'terms')) {
    if (typeof payload.terms !== 'string') {
      details.push({ field: 'terms', message: 'Terms must be a string.' });
    } else {
      const terms = payload.terms.trim();
      if (terms.length > MAX_QUOTATION_TERMS_LENGTH) {
        details.push({
          field: 'terms',
          message: `Terms cannot exceed ${MAX_QUOTATION_TERMS_LENGTH} characters.`,
        });
      } else {
        parsed.terms = terms;
      }
    }
  } else if (isCreate) {
    parsed.terms = '';
  }

  if (Object.hasOwn(payload, 'notes')) {
    if (typeof payload.notes !== 'string') {
      details.push({ field: 'notes', message: 'Notes must be a string.' });
    } else {
      const notes = payload.notes.trim();
      if (notes.length > MAX_QUOTATION_NOTES_LENGTH) {
        details.push({
          field: 'notes',
          message: `Notes cannot exceed ${MAX_QUOTATION_NOTES_LENGTH} characters.`,
        });
      } else {
        parsed.notes = notes;
      }
    }
  } else if (isCreate) {
    parsed.notes = '';
  }

  if (details.length > 0) {
    throw new AppError('Validation failed for quotation data.', {
      statusCode: 400,
      code: 'VALIDATION_ERROR',
      details,
    });
  }

  return parsed;
}

export function validateQuotationId(quotationId) {
  if (!quotationId || !mongoose.isValidObjectId(quotationId)) {
    throw new AppError('Invalid quotation identifier.', {
      statusCode: 400,
      code: 'INVALID_QUOTATION_ID',
    });
  }
  return String(quotationId);
}

export function validateCreateQuotationInput(input) {
  if (!input || typeof input !== 'object' || Array.isArray(input)) {
    throw new AppError('Request body must be a JSON object.', {
      statusCode: 400,
      code: 'VALIDATION_ERROR',
    });
  }

  rejectMongoOperatorKeys(input);
  rejectPrivilegedQuotationFields(input, { allowTransportProvider: true });
  return parseQuotationFields(input, { isCreate: true });
}

export function validateUpdateQuotationInput(input) {
  if (!input || typeof input !== 'object' || Array.isArray(input)) {
    throw new AppError('Request body must be a JSON object.', {
      statusCode: 400,
      code: 'VALIDATION_ERROR',
    });
  }

  rejectMongoOperatorKeys(input);
  rejectPrivilegedQuotationFields(input, { allowTransportProvider: false });
  const parsed = parseQuotationFields(input, { isCreate: false });

  if (Object.keys(parsed).length === 0) {
    throw new AppError('At least one editable quotation field is required.', {
      statusCode: 400,
      code: 'VALIDATION_ERROR',
    });
  }

  return parsed;
}

export function validateEmptyActionInput(input, actionLabel = 'action') {
  if (input === undefined || input === null) {
    return {};
  }
  if (typeof input !== 'object' || Array.isArray(input)) {
    throw new AppError('Request body must be a JSON object.', {
      statusCode: 400,
      code: 'VALIDATION_ERROR',
    });
  }
  rejectMongoOperatorKeys(input);
  const unexpectedKeys = Object.keys(input);
  if (unexpectedKeys.length > 0) {
    throw new AppError(`Unexpected fields supplied on quotation ${actionLabel}.`, {
      statusCode: 400,
      code: 'VALIDATION_ERROR',
      details: unexpectedKeys.map((field) => ({
        field,
        message: `Field "${field}" cannot be supplied on quotation ${actionLabel}.`,
      })),
    });
  }
  return {};
}

export function validateListQuotationsQuery(query) {
  const source = query && typeof query === 'object' ? query : {};
  const details = [];

  let providerId = null;
  if (source.providerId !== undefined && source.providerId !== '') {
    const rawProvider = typeof source.providerId === 'string' ? source.providerId.trim() : '';
    if (!mongoose.isValidObjectId(rawProvider)) {
      details.push({ field: 'providerId', message: 'Invalid transport provider filter ID.' });
    } else {
      providerId = rawProvider;
    }
  }

  let status = 'all';
  if (source.status !== undefined && source.status !== '') {
    const val = typeof source.status === 'string' ? source.status.trim().toLowerCase() : '';
    if (val !== 'all' && !QUOTATION_STATUSES.includes(val)) {
      details.push({
        field: 'status',
        message: `Status filter must be one of: all, ${QUOTATION_STATUSES.join(', ')}.`,
      });
    } else {
      status = val;
    }
  }

  let currency = 'all';
  if (source.currency !== undefined && source.currency !== '') {
    const rawCur = typeof source.currency === 'string' ? source.currency.trim().toUpperCase() : '';
    if (rawCur !== 'ALL' && !QUOTATION_CURRENCIES.includes(rawCur)) {
      details.push({
        field: 'currency',
        message: `Currency filter must be one of: all, ${QUOTATION_CURRENCIES.join(', ')}.`,
      });
    } else {
      currency = rawCur === 'ALL' ? 'all' : rawCur;
    }
  }

  let sortBy = 'newest';
  if (source.sortBy !== undefined && source.sortBy !== '') {
    const val = typeof source.sortBy === 'string' ? source.sortBy.trim() : '';
    if (!QUOTATION_SORT_OPTIONS.includes(val)) {
      details.push({
        field: 'sortBy',
        message: `sortBy must be one of: ${QUOTATION_SORT_OPTIONS.join(', ')}.`,
      });
    } else {
      sortBy = val;
    }
  }

  let page = 1;
  if (source.page !== undefined && source.page !== '') {
    const parsedPage = Number(source.page);
    if (!Number.isInteger(parsedPage) || parsedPage < 1 || parsedPage > 10000) {
      details.push({ field: 'page', message: 'Page must be an integer between 1 and 10000.' });
    } else {
      page = parsedPage;
    }
  }

  let limit = 10;
  if (source.limit !== undefined && source.limit !== '') {
    const parsedLimit = Number(source.limit);
    if (!Number.isInteger(parsedLimit) || parsedLimit < 1 || parsedLimit > 50) {
      details.push({ field: 'limit', message: 'Limit must be an integer between 1 and 50.' });
    } else {
      limit = parsedLimit;
    }
  }

  if (details.length > 0) {
    throw new AppError('Invalid quotation query parameters.', {
      statusCode: 400,
      code: 'VALIDATION_ERROR',
      details,
    });
  }

  return {
    providerId,
    status,
    currency,
    sortBy,
    page,
    limit,
  };
}

const PRIVILEGED_DOCUMENT_FIELDS = new Set([
  '_id',
  'id',
  'organization',
  'organizationId',
  'shipment',
  'shipmentId',
  'assignment',
  'assignmentId',
  'originalFilename',
  'storageKey',
  'storedFilename',
  'mimeType',
  'sizeBytes',
  'checksum',
  'uploadedBy',
  'uploadedAt',
  'createdAt',
  'updatedAt',
]);

export function validateDocumentId(documentId) {
  if (typeof documentId !== 'string' || !mongoose.isValidObjectId(documentId.trim())) {
    throw new AppError('Document ID must be a valid identifier.', {
      statusCode: 400,
      code: 'INVALID_DOCUMENT_ID',
    });
  }
  return documentId.trim();
}

export function validateCreateDocumentInput(payload) {
  if (!payload || typeof payload !== 'object' || Array.isArray(payload)) {
    throw new AppError('Document metadata must be a valid object.', {
      statusCode: 400,
      code: 'VALIDATION_ERROR',
    });
  }

  for (const key of Object.keys(payload)) {
    if (PRIVILEGED_DOCUMENT_FIELDS.has(key)) {
      throw new AppError(`Field "${key}" cannot be supplied or modified by clients.`, {
        statusCode: 400,
        code: 'PRIVILEGED_FIELD_NOT_ALLOWED',
        details: [{ field: key, message: `Field "${key}" is managed by the server.` }],
      });
    }
  }

  const details = [];
  const rawType = typeof payload.documentType === 'string' ? payload.documentType.trim() : '';
  if (!DOCUMENT_TYPES.includes(rawType)) {
    details.push({
      field: 'documentType',
      message: `documentType must be one of: ${DOCUMENT_TYPES.join(', ')}.`,
    });
  }

  let description = '';
  if (payload.description !== undefined && payload.description !== null) {
    if (typeof payload.description !== 'string') {
      details.push({ field: 'description', message: 'Description must be a string.' });
    } else {
      description = payload.description.trim();
      if (description.length > MAX_DOCUMENT_DESCRIPTION_LENGTH) {
        details.push({
          field: 'description',
          message: `Description cannot exceed ${MAX_DOCUMENT_DESCRIPTION_LENGTH} characters.`,
        });
      }
    }
  }

  if (details.length > 0) {
    throw new AppError('Invalid document metadata.', {
      statusCode: 400,
      code: 'VALIDATION_ERROR',
      details,
    });
  }

  return {
    documentType: rawType,
    description,
  };
}

export function validateListDocumentsQuery(query) {
  const source = query && typeof query === 'object' ? query : {};
  const details = [];

  let documentType = 'all';
  if (source.documentType !== undefined && source.documentType !== '') {
    const raw = typeof source.documentType === 'string' ? source.documentType.trim() : '';
    if (raw !== 'all' && !DOCUMENT_TYPES.includes(raw)) {
      details.push({
        field: 'documentType',
        message: `documentType filter must be one of: all, ${DOCUMENT_TYPES.join(', ')}.`,
      });
    } else {
      documentType = raw;
    }
  }

  let page = 1;
  if (source.page !== undefined && source.page !== '') {
    const parsedPage = Number(source.page);
    if (!Number.isInteger(parsedPage) || parsedPage < 1 || parsedPage > 10000) {
      details.push({ field: 'page', message: 'Page must be an integer between 1 and 10000.' });
    } else {
      page = parsedPage;
    }
  }

  let limit = 20;
  if (source.limit !== undefined && source.limit !== '') {
    const parsedLimit = Number(source.limit);
    if (!Number.isInteger(parsedLimit) || parsedLimit < 1 || parsedLimit > 50) {
      details.push({ field: 'limit', message: 'Limit must be an integer between 1 and 50.' });
    } else {
      limit = parsedLimit;
    }
  }

  if (details.length > 0) {
    throw new AppError('Invalid document query parameters.', {
      statusCode: 400,
      code: 'VALIDATION_ERROR',
      details,
    });
  }

  return {
    documentType,
    page,
    limit,
  };
}

export function validateNotificationId(notificationId) {
  if (typeof notificationId !== 'string' || !mongoose.isValidObjectId(notificationId.trim())) {
    throw new AppError('Notification ID must be a valid identifier.', {
      statusCode: 400,
      code: 'INVALID_NOTIFICATION_ID',
    });
  }
  return notificationId.trim();
}

export function validateListNotificationsQuery(query) {
  const source = query && typeof query === 'object' ? query : {};
  const details = [];

  let unreadOnly = false;
  if (source.unreadOnly !== undefined && source.unreadOnly !== '') {
    if (source.unreadOnly === true || source.unreadOnly === 'true') {
      unreadOnly = true;
    } else if (source.unreadOnly === false || source.unreadOnly === 'false') {
      unreadOnly = false;
    } else {
      details.push({
        field: 'unreadOnly',
        message: 'unreadOnly must be either "true" or "false".',
      });
    }
  }

  let page = 1;
  if (source.page !== undefined && source.page !== '') {
    const parsedPage = Number(source.page);
    if (!Number.isInteger(parsedPage) || parsedPage < 1 || parsedPage > 10000) {
      details.push({ field: 'page', message: 'Page must be an integer between 1 and 10000.' });
    } else {
      page = parsedPage;
    }
  }

  let limit = 10;
  if (source.limit !== undefined && source.limit !== '') {
    const parsedLimit = Number(source.limit);
    if (!Number.isInteger(parsedLimit) || parsedLimit < 1 || parsedLimit > 50) {
      details.push({ field: 'limit', message: 'Limit must be an integer between 1 and 50.' });
    } else {
      limit = parsedLimit;
    }
  }

  if (details.length > 0) {
    throw new AppError('Invalid notification query parameters.', {
      statusCode: 400,
      code: 'VALIDATION_ERROR',
      details,
    });
  }

  return {
    unreadOnly,
    page,
    limit,
  };
}

function rejectDisallowedClientFields(payload, allowedFields, resourceLabel) {
  const disallowed = Object.keys(payload).filter((key) => !allowedFields.has(key));
  if (disallowed.length > 0) {
    throw new AppError(`Request contains unsupported or restricted ${resourceLabel} fields.`, {
      statusCode: 400,
      code: 'VALIDATION_ERROR',
      details: disallowed.map((field) => ({
        field,
        message: `Field "${field}" cannot be supplied by the client on this endpoint.`,
      })),
    });
  }
}

export function cleanOrganizationDisplayName(name) {
  return typeof name === 'string' ? name.trim().replace(/\s+/g, ' ') : '';
}

export function validateUpdateOrganizationInput(input) {
  if (!input || typeof input !== 'object' || Array.isArray(input)) {
    throw new AppError('Organization update payload must be an object.', {
      statusCode: 400,
      code: 'VALIDATION_ERROR',
    });
  }

  rejectMongoOperatorKeys(input);
  rejectDisallowedClientFields(input, new Set(['name']), 'organization');

  const name = cleanOrganizationDisplayName(input.name);
  if (name.length < 2 || name.length > 120) {
    throw new AppError('Validation failed for organization settings.', {
      statusCode: 400,
      code: 'VALIDATION_ERROR',
      details: [
        {
          field: 'name',
          message: 'Organization name must be between 2 and 120 characters.',
        },
      ],
    });
  }

  return { name };
}

export function validateMembershipId(membershipId) {
  if (typeof membershipId !== 'string' || !mongoose.isValidObjectId(membershipId.trim())) {
    throw new AppError('Membership ID must be a valid identifier.', {
      statusCode: 400,
      code: 'INVALID_MEMBERSHIP_ID',
    });
  }
  return membershipId.trim();
}

export function validateListOrganizationMembersQuery(query) {
  const source = query && typeof query === 'object' ? query : {};
  const details = [];

  const search = typeof source.search === 'string' ? source.search.trim().slice(0, 100) : '';

  let role = '';
  if (source.role !== undefined && source.role !== '' && source.role !== 'all') {
    if (typeof source.role !== 'string' || !ORGANIZATION_ROLES.includes(source.role.trim())) {
      details.push({
        field: 'role',
        message: `Role must be one of: ${ORGANIZATION_ROLES.join(', ')}.`,
      });
    } else {
      role = source.role.trim();
    }
  }

  let status = 'active';
  if (source.status !== undefined && source.status !== '') {
    if (source.status === 'all') {
      status = 'all';
    } else if (
      typeof source.status !== 'string' ||
      !MEMBERSHIP_STATUSES.includes(source.status.trim())
    ) {
      details.push({
        field: 'status',
        message: `Status must be one of: all, ${MEMBERSHIP_STATUSES.join(', ')}.`,
      });
    } else {
      status = source.status.trim();
    }
  }

  let page = 1;
  if (source.page !== undefined && source.page !== '') {
    const parsedPage = Number(source.page);
    if (!Number.isInteger(parsedPage) || parsedPage < 1 || parsedPage > 10000) {
      details.push({ field: 'page', message: 'Page must be an integer between 1 and 10000.' });
    } else {
      page = parsedPage;
    }
  }

  let limit = 20;
  if (source.limit !== undefined && source.limit !== '') {
    const parsedLimit = Number(source.limit);
    if (!Number.isInteger(parsedLimit) || parsedLimit < 1 || parsedLimit > 50) {
      details.push({ field: 'limit', message: 'Limit must be an integer between 1 and 50.' });
    } else {
      limit = parsedLimit;
    }
  }

  if (details.length > 0) {
    throw new AppError('Invalid organization member query parameters.', {
      statusCode: 400,
      code: 'VALIDATION_ERROR',
      details,
    });
  }

  return {
    search,
    role,
    status,
    page,
    limit,
  };
}

export function validateAddOrganizationMemberInput(input) {
  if (!input || typeof input !== 'object' || Array.isArray(input)) {
    throw new AppError('Team member payload must be an object.', {
      statusCode: 400,
      code: 'VALIDATION_ERROR',
    });
  }

  rejectMongoOperatorKeys(input);
  rejectDisallowedClientFields(input, new Set(['email', 'role']), 'membership');

  const details = [];
  const email = normalizeEmail(input.email);
  if (!email || email.length > 254 || !EMAIL_REGEX.test(email)) {
    details.push({
      field: 'email',
      message: 'A valid registered user email address is required.',
    });
  }

  const role = typeof input.role === 'string' ? input.role.trim() : '';
  if (!ORGANIZATION_ROLES.includes(role)) {
    details.push({
      field: 'role',
      message: `Role must be one of: ${ORGANIZATION_ROLES.join(', ')}.`,
    });
  }

  if (details.length > 0) {
    throw new AppError('Validation failed for team member addition.', {
      statusCode: 400,
      code: 'VALIDATION_ERROR',
      details,
    });
  }

  return { email, role };
}

export function validateUpdateOrganizationMemberRoleInput(input) {
  if (!input || typeof input !== 'object' || Array.isArray(input)) {
    throw new AppError('Role update payload must be an object.', {
      statusCode: 400,
      code: 'VALIDATION_ERROR',
    });
  }

  rejectMongoOperatorKeys(input);
  rejectDisallowedClientFields(input, new Set(['role']), 'membership');

  const role = typeof input.role === 'string' ? input.role.trim() : '';
  if (!ORGANIZATION_ROLES.includes(role)) {
    throw new AppError('Validation failed for role update.', {
      statusCode: 400,
      code: 'VALIDATION_ERROR',
      details: [
        {
          field: 'role',
          message: `Role must be one of: ${ORGANIZATION_ROLES.join(', ')}.`,
        },
      ],
    });
  }

  return { role };
}
