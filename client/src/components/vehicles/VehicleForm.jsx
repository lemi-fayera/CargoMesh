import { useEffect, useState } from 'react';
import { formatCapacityDisplay, VEHICLE_TYPE_OPTIONS } from '../../constants/vehicles.js';

const REGISTRATION_CHAR_REGEX = /^[A-Za-z0-9\s-]+$/;

function buildInitialValues(vehicle, activeProviders) {
  const defaultProviderId =
    vehicle?.transportProviderId ||
    vehicle?.transportProvider?.id ||
    activeProviders[0]?.id ||
    '';

  return {
    transportProvider: defaultProviderId,
    registrationNumber: vehicle?.registrationNumber || '',
    vehicleType: vehicle?.vehicleType || 'medium_truck',
    capacityKg: vehicle?.capacityKg ? String(vehicle.capacityKg) : '',
    make: vehicle?.make || '',
    model: vehicle?.model || '',
    manufactureYear: vehicle?.manufactureYear ? String(vehicle.manufactureYear) : '',
    notes: vehicle?.notes || '',
  };
}

export function VehicleForm({
  mode = 'create',
  initialVehicle = null,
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
    initialVehicle?.transportProvider &&
    initialVehicle.transportProvider.status !== 'active'
      ? initialVehicle.transportProvider
      : null;

  const [values, setValues] = useState(() => buildInitialValues(initialVehicle, activeProviders));
  const [validationError, setValidationError] = useState(null);
  const [fieldErrors, setFieldErrors] = useState([]);

  useEffect(() => {
    setValues(buildInitialValues(initialVehicle, activeProviders));
    setValidationError(null);
    setFieldErrors([]);
  }, [initialVehicle, mode, providers.length]);

  function handleChange(field, value) {
    setValues((prev) => ({ ...prev, [field]: value }));
  }

  async function handleFormSubmit(event) {
    event.preventDefault();
    setValidationError(null);
    setFieldErrors([]);

    const transportProvider = values.transportProvider.trim();
    const registrationNumber = values.registrationNumber.trim().replace(/\s+/g, ' ').toUpperCase();
    const vehicleType = values.vehicleType.trim();
    const parsedCapacity = Number(values.capacityKg);
    const make = values.make.trim();
    const model = values.model.trim();
    const rawYear = values.manufactureYear.trim();
    const parsedYear = rawYear === '' ? null : Number(rawYear);
    const notes = values.notes.trim();
    const maxYear = new Date().getUTCFullYear() + 1;

    const errors = [];
    if (!transportProvider) {
      errors.push('Select an active transport provider.');
    }
    if (
      registrationNumber.length < 2 ||
      registrationNumber.length > 30 ||
      !REGISTRATION_CHAR_REGEX.test(registrationNumber)
    ) {
      errors.push('Registration number must be 2 to 30 alphanumeric characters.');
    }
    if (!vehicleType) {
      errors.push('Select a vehicle type.');
    }
    if (!Number.isFinite(parsedCapacity) || parsedCapacity <= 0 || parsedCapacity > 200000) {
      errors.push('Capacity must be a positive number up to 200,000 kg.');
    }
    if (make.length > 60) {
      errors.push('Make cannot exceed 60 characters.');
    }
    if (model.length > 60) {
      errors.push('Model cannot exceed 60 characters.');
    }
    if (
      parsedYear !== null &&
      (!Number.isInteger(parsedYear) || parsedYear < 1950 || parsedYear > maxYear)
    ) {
      errors.push(`Manufacture year must be between 1950 and ${maxYear}.`);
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
      registrationNumber,
      vehicleType,
      capacityKg: parsedCapacity,
      make,
      model,
      manufactureYear: parsedYear,
      notes,
    };

    // Only send transportProvider when creating or explicitly changing provider so editing a vehicle
    // whose historical provider was later deactivated remains allowed.
    const originalProviderId =
      initialVehicle?.transportProviderId || initialVehicle?.transportProvider?.id || '';
    if (mode === 'create' || transportProvider !== originalProviderId) {
      payload.transportProvider = transportProvider;
    }

    await onSubmit(payload);
  }

  const parsedPreviewKg = Number(values.capacityKg);
  const displayedError = validationError || serverError;
  const displayedDetails = fieldErrors.length > 0 ? fieldErrors : serverFieldErrors;

  return (
    <section
      aria-labelledby="vehicle-form-heading"
      className="rounded-xl border border-slate-200 bg-white p-6 shadow-xs"
    >
      <div className="mb-4 flex items-center justify-between gap-4">
        <div>
          <h2 id="vehicle-form-heading" className="text-base font-semibold text-slate-900">
            {mode === 'edit' ? 'Edit Vehicle' : 'Register Vehicle'}
          </h2>
          <p className="text-xs text-slate-500">
            Assign vehicle capacity in kilograms and link it to an active transport provider.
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
          <label htmlFor="vehicle-provider" className="block text-sm font-medium text-slate-700">
            Transport provider
          </label>
          <select
            id="vehicle-provider"
            name="transportProvider"
            value={values.transportProvider}
            onChange={(event) => handleChange('transportProvider', event.target.value)}
            className="mt-1 block w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm text-slate-900 focus:border-slate-900 focus:outline-none"
          >
            <option value="">Select a provider...</option>
            {currentInactiveProvider && (
              <option value={currentInactiveProvider.id}>
                {currentInactiveProvider.name} (inactive — current)
              </option>
            )}
            {activeProviders.map((provider) => (
              <option key={provider.id} value={provider.id}>
                {provider.name}
              </option>
            ))}
          </select>
          {activeProviders.length === 0 && mode === 'create' && (
            <p className="mt-1 text-xs text-amber-700">
              An active transport provider is required before registering a vehicle.
            </p>
          )}
        </div>

        <div>
          <label
            htmlFor="vehicle-registration-number"
            className="block text-sm font-medium text-slate-700"
          >
            Registration number
          </label>
          <input
            id="vehicle-registration-number"
            name="registrationNumber"
            type="text"
            required
            value={values.registrationNumber}
            onChange={(event) => handleChange('registrationNumber', event.target.value)}
            className="mt-1 block w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm text-slate-900 focus:border-slate-900 focus:outline-none"
            placeholder="ET 3-45821"
          />
        </div>

        <div>
          <label htmlFor="vehicle-type" className="block text-sm font-medium text-slate-700">
            Vehicle type
          </label>
          <select
            id="vehicle-type"
            name="vehicleType"
            value={values.vehicleType}
            onChange={(event) => handleChange('vehicleType', event.target.value)}
            className="mt-1 block w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm text-slate-900 focus:border-slate-900 focus:outline-none"
          >
            {VEHICLE_TYPE_OPTIONS.map((option) => (
              <option key={option.value} value={option.value}>
                {option.label}
              </option>
            ))}
          </select>
        </div>

        <div>
          <label htmlFor="vehicle-capacity-kg" className="block text-sm font-medium text-slate-700">
            Capacity (kg)
          </label>
          <input
            id="vehicle-capacity-kg"
            name="capacityKg"
            type="number"
            min="1"
            max="200000"
            step="1"
            required
            value={values.capacityKg}
            onChange={(event) => handleChange('capacityKg', event.target.value)}
            className="mt-1 block w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm text-slate-900 focus:border-slate-900 focus:outline-none"
            placeholder="15000"
          />
          {Number.isFinite(parsedPreviewKg) && parsedPreviewKg > 0 && (
            <p className="mt-1 text-xs text-slate-500">
              Equivalent: {formatCapacityDisplay(parsedPreviewKg)}
            </p>
          )}
        </div>

        <div>
          <label htmlFor="vehicle-make" className="block text-sm font-medium text-slate-700">
            Make
          </label>
          <input
            id="vehicle-make"
            name="make"
            type="text"
            value={values.make}
            onChange={(event) => handleChange('make', event.target.value)}
            className="mt-1 block w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm text-slate-900 focus:border-slate-900 focus:outline-none"
            placeholder="Isuzu"
          />
        </div>

        <div>
          <label htmlFor="vehicle-model" className="block text-sm font-medium text-slate-700">
            Model
          </label>
          <input
            id="vehicle-model"
            name="model"
            type="text"
            value={values.model}
            onChange={(event) => handleChange('model', event.target.value)}
            className="mt-1 block w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm text-slate-900 focus:border-slate-900 focus:outline-none"
            placeholder="FSR"
          />
        </div>

        <div>
          <label htmlFor="vehicle-year" className="block text-sm font-medium text-slate-700">
            Manufacture year
          </label>
          <input
            id="vehicle-year"
            name="manufactureYear"
            type="number"
            min="1950"
            value={values.manufactureYear}
            onChange={(event) => handleChange('manufactureYear', event.target.value)}
            className="mt-1 block w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm text-slate-900 focus:border-slate-900 focus:outline-none"
            placeholder="2022"
          />
        </div>

        <div className="sm:col-span-2">
          <label htmlFor="vehicle-notes" className="block text-sm font-medium text-slate-700">
            Notes
          </label>
          <textarea
            id="vehicle-notes"
            name="notes"
            rows={3}
            value={values.notes}
            onChange={(event) => handleChange('notes', event.target.value)}
            className="mt-1 block w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm text-slate-900 focus:border-slate-900 focus:outline-none"
            placeholder="Body dimensions, tarpaulin gear, or corridor suitability."
          />
        </div>

        <div className="flex justify-end gap-2 sm:col-span-2">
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
            className="rounded-lg bg-slate-900 px-4 py-2 text-sm font-medium text-white transition hover:bg-slate-800 disabled:cursor-not-allowed disabled:opacity-60"
          >
            {isSubmitting
              ? mode === 'edit'
                ? 'Saving changes...'
                : 'Registering vehicle...'
              : mode === 'edit'
                ? 'Save changes'
                : 'Register vehicle'}
          </button>
        </div>
      </form>
    </section>
  );
}
