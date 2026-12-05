import { useEffect, useState } from 'react';

const EMAIL_REGEX = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
const PHONE_REGEX = /^[0-9+\-()\s.]{6,30}$/;
const LICENSE_CHAR_REGEX = /^[A-Za-z0-9\s\-/]+$/;
const ISO_DATE_REGEX = /^(\d{4})-(\d{2})-(\d{2})$/;

function isValidIsoCalendarDate(value) {
  const match = ISO_DATE_REGEX.exec(value);
  if (!match) {
    return false;
  }
  const year = Number(match[1]);
  const month = Number(match[2]);
  const day = Number(match[3]);
  if (year < 1970 || year > 2100 || month < 1 || month > 12 || day < 1 || day > 31) {
    return false;
  }
  const utc = new Date(Date.UTC(year, month - 1, day));
  return (
    utc.getUTCFullYear() === year &&
    utc.getUTCMonth() === month - 1 &&
    utc.getUTCDate() === day
  );
}

function buildInitialValues(driver, activeProviders) {
  const defaultProviderId =
    driver?.transportProviderId ||
    driver?.transportProvider?.id ||
    activeProviders[0]?.id ||
    '';

  return {
    transportProvider: defaultProviderId,
    fullName: driver?.fullName || '',
    phone: driver?.phone || '',
    email: driver?.email || '',
    licenseNumber: driver?.licenseNumber || '',
    licenseClass: driver?.licenseClass || '',
    licenseExpiryDate: driver?.licenseExpiryDate || '',
    notes: driver?.notes || '',
  };
}

export function DriverForm({
  mode = 'create',
  initialDriver = null,
  providers = [],
  isSubmitting = false,
  serverError = null,
  serverFieldErrors = [],
  onSubmit,
  onCancel,
}) {
  const activeProviders = providers.filter((provider) => provider.status === 'active');
  const currentInactiveProvider =
    mode === 'edit' &&
    initialDriver?.transportProvider &&
    initialDriver.transportProvider.status !== 'active'
      ? initialDriver.transportProvider
      : null;

  const [values, setValues] = useState(() => buildInitialValues(initialDriver, activeProviders));
  const [validationError, setValidationError] = useState(null);
  const [fieldErrors, setFieldErrors] = useState([]);

  useEffect(() => {
    setValues(buildInitialValues(initialDriver, activeProviders));
    setValidationError(null);
    setFieldErrors([]);
  }, [initialDriver, mode, providers.length]);

  function handleChange(field, value) {
    setValues((prev) => ({ ...prev, [field]: value }));
  }

  async function handleFormSubmit(event) {
    event.preventDefault();
    setValidationError(null);
    setFieldErrors([]);

    const transportProvider = values.transportProvider.trim();
    const fullName = values.fullName.trim().replace(/\s+/g, ' ');
    const phone = values.phone.trim().replace(/\s+/g, ' ');
    const phoneDigits = phone.replace(/\D/g, '').length;
    const email = values.email.trim().toLowerCase();
    const licenseNumber = values.licenseNumber.trim().replace(/\s+/g, ' ').toUpperCase();
    const normalizedLicense = licenseNumber.replace(/[^A-Z0-9]/g, '');
    const licenseClass = values.licenseClass.trim().replace(/\s+/g, ' ');
    const licenseExpiryDate = values.licenseExpiryDate.trim();
    const notes = values.notes.trim();

    const errors = [];
    if (!transportProvider) {
      errors.push('Select an active transport provider.');
    }
    if (fullName.length < 2 || fullName.length > 100) {
      errors.push('Driver full name must be between 2 and 100 characters.');
    }
    if (!phone || !PHONE_REGEX.test(phone) || phoneDigits < 6) {
      errors.push('A valid driver phone number (6 to 30 characters, at least 6 digits) is required.');
    }
    if (email && (email.length > 254 || !EMAIL_REGEX.test(email))) {
      errors.push('Driver email must be a valid email address.');
    }
    if (
      licenseNumber.length < 2 ||
      licenseNumber.length > 40 ||
      !LICENSE_CHAR_REGEX.test(licenseNumber) ||
      normalizedLicense.length < 2
    ) {
      errors.push(
        'Licence number must be 2 to 40 alphanumeric characters (spaces, hyphens, or slashes allowed).',
      );
    }
    if (licenseClass.length < 1 || licenseClass.length > 30) {
      errors.push('Licence class must be between 1 and 30 characters.');
    }
    if (!isValidIsoCalendarDate(licenseExpiryDate)) {
      errors.push('A valid licence expiry date (YYYY-MM-DD) is required.');
    }
    if (notes.length > 1000) {
      errors.push('Notes cannot exceed 1000 characters.');
    }

    if (errors.length > 0) {
      setValidationError('Please fix the following fields:');
      setFieldErrors(errors);
      return;
    }

    const payload = {
      fullName,
      phone,
      email,
      licenseNumber,
      licenseClass,
      licenseExpiryDate,
      notes,
    };

    const originalProviderId =
      initialDriver?.transportProviderId || initialDriver?.transportProvider?.id || '';
    if (mode === 'create' || transportProvider !== originalProviderId) {
      payload.transportProvider = transportProvider;
    }

    await onSubmit(payload);
  }

  const displayedError = validationError || serverError;
  const displayedDetails = fieldErrors.length > 0 ? fieldErrors : serverFieldErrors;

  return (
    <section
      aria-labelledby="driver-form-heading"
      className="rounded-xl border border-slate-200 bg-white p-6 shadow-xs"
    >
      <div className="mb-4 flex items-center justify-between gap-4">
        <div>
          <h2 id="driver-form-heading" className="text-base font-semibold text-slate-900">
            {mode === 'edit' ? 'Edit Driver' : 'Register Driver'}
          </h2>
          <p className="text-xs text-slate-500">
            Record driver contact details, licence credentials, and active transport provider.
          </p>
        </div>

        <button
          type="button"
          onClick={onCancel}
          disabled={isSubmitting}
          className="rounded-lg border border-slate-300 bg-white px-3 py-1.5 text-xs font-medium text-slate-700 hover:bg-slate-50 disabled:opacity-60"
        >
          Cancel
        </button>
      </div>

      {displayedError && (
        <div
          role="alert"
          className="mb-4 rounded-lg border border-rose-200 bg-rose-50 px-4 py-3 text-sm text-rose-800"
        >
          <p className="font-medium">{displayedError}</p>
          {displayedDetails.length > 0 && (
            <ul className="mt-1 list-disc space-y-0.5 pl-5 text-xs text-rose-700">
              {displayedDetails.map((item) => (
                <li key={item}>{item}</li>
              ))}
            </ul>
          )}
        </div>
      )}

      <form onSubmit={handleFormSubmit} className="grid gap-4 sm:grid-cols-2" noValidate>
        <div>
          <label htmlFor="driver-provider" className="block text-sm font-medium text-slate-700">
            Transport Provider *
          </label>
          <select
            id="driver-provider"
            value={values.transportProvider}
            onChange={(event) => handleChange('transportProvider', event.target.value)}
            disabled={isSubmitting}
            className="mt-1 w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm text-slate-900 focus:border-slate-900 focus:outline-none"
          >
            <option value="">Select transport provider...</option>
            {currentInactiveProvider && (
              <option value={currentInactiveProvider.id}>
                {currentInactiveProvider.name} (inactive)
              </option>
            )}
            {activeProviders.map((provider) => (
              <option key={provider.id} value={provider.id}>
                {provider.name}
              </option>
            ))}
          </select>
          {activeProviders.length === 0 && (
            <p className="mt-1 text-xs text-amber-700">
              No active transport providers found. Create or reactivate a provider first.
            </p>
          )}
        </div>

        <div>
          <label htmlFor="driver-full-name" className="block text-sm font-medium text-slate-700">
            Full Name *
          </label>
          <input
            id="driver-full-name"
            type="text"
            value={values.fullName}
            onChange={(event) => handleChange('fullName', event.target.value)}
            disabled={isSubmitting}
            placeholder="e.g. Abebe Bikila"
            className="mt-1 w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm text-slate-900 focus:border-slate-900 focus:outline-none"
          />
        </div>

        <div>
          <label htmlFor="driver-phone" className="block text-sm font-medium text-slate-700">
            Phone Number *
          </label>
          <input
            id="driver-phone"
            type="tel"
            value={values.phone}
            onChange={(event) => handleChange('phone', event.target.value)}
            disabled={isSubmitting}
            placeholder="e.g. +251 911 223344"
            className="mt-1 w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm text-slate-900 focus:border-slate-900 focus:outline-none"
          />
        </div>

        <div>
          <label htmlFor="driver-email" className="block text-sm font-medium text-slate-700">
            Email Address
          </label>
          <input
            id="driver-email"
            type="email"
            value={values.email}
            onChange={(event) => handleChange('email', event.target.value)}
            disabled={isSubmitting}
            placeholder="Optional driver email"
            className="mt-1 w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm text-slate-900 focus:border-slate-900 focus:outline-none"
          />
        </div>

        <div>
          <label
            htmlFor="driver-license-number"
            className="block text-sm font-medium text-slate-700"
          >
            Licence Number *
          </label>
          <input
            id="driver-license-number"
            type="text"
            value={values.licenseNumber}
            onChange={(event) => handleChange('licenseNumber', event.target.value)}
            disabled={isSubmitting}
            placeholder="e.g. ET-DL 4455/26"
            className="mt-1 w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm text-slate-900 focus:border-slate-900 focus:outline-none"
          />
        </div>

        <div>
          <label
            htmlFor="driver-license-class"
            className="block text-sm font-medium text-slate-700"
          >
            Licence Class *
          </label>
          <input
            id="driver-license-class"
            type="text"
            value={values.licenseClass}
            onChange={(event) => handleChange('licenseClass', event.target.value)}
            disabled={isSubmitting}
            placeholder="e.g. Heavy Truck CE"
            className="mt-1 w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm text-slate-900 focus:border-slate-900 focus:outline-none"
          />
        </div>

        <div>
          <label
            htmlFor="driver-license-expiry"
            className="block text-sm font-medium text-slate-700"
          >
            Licence Expiry Date *
          </label>
          <input
            id="driver-license-expiry"
            type="date"
            value={values.licenseExpiryDate}
            onChange={(event) => handleChange('licenseExpiryDate', event.target.value)}
            disabled={isSubmitting}
            className="mt-1 w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm text-slate-900 focus:border-slate-900 focus:outline-none"
          />
        </div>

        <div className="sm:col-span-2">
          <label htmlFor="driver-notes" className="block text-sm font-medium text-slate-700">
            Notes
          </label>
          <textarea
            id="driver-notes"
            rows={3}
            value={values.notes}
            onChange={(event) => handleChange('notes', event.target.value)}
            disabled={isSubmitting}
            placeholder="Route certifications, shift preferences, or compliance notes..."
            className="mt-1 w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm text-slate-900 focus:border-slate-900 focus:outline-none"
          />
        </div>

        <div className="flex items-center justify-end gap-2 sm:col-span-2">
          <button
            type="button"
            onClick={onCancel}
            disabled={isSubmitting}
            className="rounded-lg border border-slate-300 bg-white px-4 py-2 text-sm font-medium text-slate-700 hover:bg-slate-50 disabled:opacity-60"
          >
            Cancel
          </button>
          <button
            type="submit"
            disabled={isSubmitting}
            className="rounded-lg bg-slate-900 px-4 py-2 text-sm font-medium text-white hover:bg-slate-800 disabled:cursor-not-allowed disabled:opacity-60"
          >
            {isSubmitting
              ? 'Saving...'
              : mode === 'edit'
                ? 'Save Changes'
                : 'Register Driver'}
          </button>
        </div>
      </form>
    </section>
  );
}
