import { useEffect, useState } from 'react';
import {
  formatWeightDisplay,
  MAX_SHIPMENT_WEIGHT_KG,
  SHIPMENT_CARGO_TYPE_OPTIONS,
} from '../../constants/shipments.js';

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

function buildInitialValues(shipment) {
  return {
    description: shipment?.description || '',
    cargoType: shipment?.cargoType || 'general_freight',
    weightKg: shipment?.weightKg ? String(shipment.weightKg) : '',
    originAddress: shipment?.origin?.address || '',
    originCity: shipment?.origin?.city || '',
    originRegion: shipment?.origin?.region || '',
    destinationAddress: shipment?.destination?.address || '',
    destinationCity: shipment?.destination?.city || '',
    destinationRegion: shipment?.destination?.region || '',
    pickupDate: shipment?.pickupDate || '',
    expectedDeliveryDate: shipment?.expectedDeliveryDate || '',
    notes: shipment?.notes || '',
  };
}

export function ShipmentForm({
  mode = 'create',
  initialShipment = null,
  isSubmitting = false,
  serverError = null,
  serverFieldErrors = [],
  onSubmit,
  onCancel,
}) {
  const [values, setValues] = useState(() => buildInitialValues(initialShipment));
  const [validationError, setValidationError] = useState(null);
  const [fieldErrors, setFieldErrors] = useState([]);

  useEffect(() => {
    setValues(buildInitialValues(initialShipment));
    setValidationError(null);
    setFieldErrors([]);
  }, [initialShipment, mode]);

  function handleChange(field, value) {
    setValues((prev) => ({ ...prev, [field]: value }));
  }

  async function handleFormSubmit(event) {
    event.preventDefault();
    setValidationError(null);
    setFieldErrors([]);

    const description = values.description.trim().replace(/\s+/g, ' ');
    const cargoType = values.cargoType.trim();
    const parsedWeightKg = Number(values.weightKg);
    const originAddress = values.originAddress.trim().replace(/\s+/g, ' ');
    const originCity = values.originCity.trim().replace(/\s+/g, ' ');
    const originRegion = values.originRegion.trim().replace(/\s+/g, ' ');
    const destinationAddress = values.destinationAddress.trim().replace(/\s+/g, ' ');
    const destinationCity = values.destinationCity.trim().replace(/\s+/g, ' ');
    const destinationRegion = values.destinationRegion.trim().replace(/\s+/g, ' ');
    const pickupDate = values.pickupDate.trim();
    const expectedDeliveryDate = values.expectedDeliveryDate.trim();
    const notes = values.notes.trim();

    const errors = [];
    if (description.length < 3 || description.length > 300) {
      errors.push('Cargo description must be between 3 and 300 characters.');
    }
    if (!cargoType) {
      errors.push('Select a cargo type.');
    }
    if (
      !Number.isFinite(parsedWeightKg) ||
      parsedWeightKg <= 0 ||
      parsedWeightKg > MAX_SHIPMENT_WEIGHT_KG
    ) {
      errors.push(
        `Cargo weight must be greater than 0 kg and at most ${MAX_SHIPMENT_WEIGHT_KG.toLocaleString()} kg.`,
      );
    }
    if (originAddress.length < 2 || originAddress.length > 200) {
      errors.push('Origin address must be between 2 and 200 characters.');
    }
    if (originCity.length < 2 || originCity.length > 100) {
      errors.push('Origin city must be between 2 and 100 characters.');
    }
    if (originRegion.length > 100) {
      errors.push('Origin region cannot exceed 100 characters.');
    }
    if (destinationAddress.length < 2 || destinationAddress.length > 200) {
      errors.push('Destination address must be between 2 and 200 characters.');
    }
    if (destinationCity.length < 2 || destinationCity.length > 100) {
      errors.push('Destination city must be between 2 and 100 characters.');
    }
    if (destinationRegion.length > 100) {
      errors.push('Destination region cannot exceed 100 characters.');
    }
    if (!isValidIsoCalendarDate(pickupDate)) {
      errors.push('A valid pickup date (YYYY-MM-DD) is required.');
    }
    if (!isValidIsoCalendarDate(expectedDeliveryDate)) {
      errors.push('A valid expected delivery date (YYYY-MM-DD) is required.');
    }
    if (
      isValidIsoCalendarDate(pickupDate) &&
      isValidIsoCalendarDate(expectedDeliveryDate) &&
      expectedDeliveryDate < pickupDate
    ) {
      errors.push('Expected delivery date cannot precede pickup date.');
    }
    if (notes.length > 2000) {
      errors.push('Notes cannot exceed 2000 characters.');
    }

    if (errors.length > 0) {
      setValidationError('Please fix the following fields:');
      setFieldErrors(errors);
      return;
    }

    await onSubmit({
      description,
      cargoType,
      weightKg: parsedWeightKg,
      origin: {
        address: originAddress,
        city: originCity,
        region: originRegion,
      },
      destination: {
        address: destinationAddress,
        city: destinationCity,
        region: destinationRegion,
      },
      pickupDate,
      expectedDeliveryDate,
      notes,
    });
  }

  const parsedPreviewKg = Number(values.weightKg);
  const displayedError = validationError || serverError;
  const displayedDetails = fieldErrors.length > 0 ? fieldErrors : serverFieldErrors;

  return (
    <section
      aria-labelledby="shipment-form-heading"
      className="rounded-xl border border-slate-200 bg-white p-6 shadow-xs"
    >
      <div className="mb-4 flex items-center justify-between gap-4">
        <div>
          <h2 id="shipment-form-heading" className="text-base font-semibold text-slate-900">
            {mode === 'edit' ? `Edit Shipment ${initialShipment?.shipmentNumber || ''}` : 'Create Shipment'}
          </h2>
          <p className="text-xs text-slate-500">
            New shipments are created as draft records with a server-assigned shipment number.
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

      <form onSubmit={handleFormSubmit} className="space-y-6" noValidate>
        <div className="grid gap-4 sm:grid-cols-2">
          <div className="sm:col-span-2">
            <label
              htmlFor="shipment-description"
              className="block text-sm font-medium text-slate-700"
            >
              Cargo Description *
            </label>
            <input
              id="shipment-description"
              type="text"
              value={values.description}
              onChange={(event) => handleChange('description', event.target.value)}
              disabled={isSubmitting}
              placeholder="e.g. Palletized Arabica Coffee Beans — Lot 42"
              className="mt-1 w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm text-slate-900 focus:border-slate-900 focus:outline-none"
            />
          </div>

          <div>
            <label
              htmlFor="shipment-cargo-type"
              className="block text-sm font-medium text-slate-700"
            >
              Cargo Type *
            </label>
            <select
              id="shipment-cargo-type"
              value={values.cargoType}
              onChange={(event) => handleChange('cargoType', event.target.value)}
              disabled={isSubmitting}
              className="mt-1 w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm text-slate-900 focus:border-slate-900 focus:outline-none"
            >
              {SHIPMENT_CARGO_TYPE_OPTIONS.map((option) => (
                <option key={option.value} value={option.value}>
                  {option.label}
                </option>
              ))}
            </select>
          </div>

          <div>
            <label htmlFor="shipment-weight-kg" className="block text-sm font-medium text-slate-700">
              Cargo Weight (kg) *
            </label>
            <input
              id="shipment-weight-kg"
              type="number"
              min="0.01"
              max={MAX_SHIPMENT_WEIGHT_KG}
              step="0.01"
              value={values.weightKg}
              onChange={(event) => handleChange('weightKg', event.target.value)}
              disabled={isSubmitting}
              placeholder="e.g. 12500"
              className="mt-1 w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm text-slate-900 focus:border-slate-900 focus:outline-none"
            />
            <p className="mt-1 text-xs text-slate-500">
              {Number.isFinite(parsedPreviewKg) && parsedPreviewKg > 0
                ? `Converted display: ${formatWeightDisplay(parsedPreviewKg)}`
                : 'Enter canonical weight in kilograms (kg); tonnes (t) shown automatically.'}
            </p>
          </div>
        </div>

        <div className="grid gap-6 sm:grid-cols-2">
          <fieldset className="space-y-3 rounded-lg border border-slate-200 bg-slate-50 p-4">
            <legend className="px-1 text-xs font-semibold uppercase tracking-wide text-slate-700">
              Origin Location
            </legend>

            <div>
              <label
                htmlFor="shipment-origin-address"
                className="block text-xs font-medium text-slate-700"
              >
                Street / Facility Address *
              </label>
              <input
                id="shipment-origin-address"
                type="text"
                value={values.originAddress}
                onChange={(event) => handleChange('originAddress', event.target.value)}
                disabled={isSubmitting}
                placeholder="e.g. Bole Cargo Warehouse 4"
                className="mt-1 w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm text-slate-900 focus:border-slate-900 focus:outline-none"
              />
            </div>

            <div>
              <label
                htmlFor="shipment-origin-city"
                className="block text-xs font-medium text-slate-700"
              >
                Origin City *
              </label>
              <input
                id="shipment-origin-city"
                type="text"
                value={values.originCity}
                onChange={(event) => handleChange('originCity', event.target.value)}
                disabled={isSubmitting}
                placeholder="e.g. Addis Ababa"
                className="mt-1 w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm text-slate-900 focus:border-slate-900 focus:outline-none"
              />
            </div>

            <div>
              <label
                htmlFor="shipment-origin-region"
                className="block text-xs font-medium text-slate-700"
              >
                Origin Region / State (Optional)
              </label>
              <input
                id="shipment-origin-region"
                type="text"
                value={values.originRegion}
                onChange={(event) => handleChange('originRegion', event.target.value)}
                disabled={isSubmitting}
                placeholder="e.g. Oromia"
                className="mt-1 w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm text-slate-900 focus:border-slate-900 focus:outline-none"
              />
            </div>
          </fieldset>

          <fieldset className="space-y-3 rounded-lg border border-slate-200 bg-slate-50 p-4">
            <legend className="px-1 text-xs font-semibold uppercase tracking-wide text-slate-700">
              Destination Location
            </legend>

            <div>
              <label
                htmlFor="shipment-destination-address"
                className="block text-xs font-medium text-slate-700"
              >
                Destination Address *
              </label>
              <input
                id="shipment-destination-address"
                type="text"
                value={values.destinationAddress}
                onChange={(event) => handleChange('destinationAddress', event.target.value)}
                disabled={isSubmitting}
                placeholder="e.g. Port Terminal Gate 7"
                className="mt-1 w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm text-slate-900 focus:border-slate-900 focus:outline-none"
              />
            </div>

            <div>
              <label
                htmlFor="shipment-destination-city"
                className="block text-xs font-medium text-slate-700"
              >
                Destination City *
              </label>
              <input
                id="shipment-destination-city"
                type="text"
                value={values.destinationCity}
                onChange={(event) => handleChange('destinationCity', event.target.value)}
                disabled={isSubmitting}
                placeholder="e.g. Djibouti City"
                className="mt-1 w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm text-slate-900 focus:border-slate-900 focus:outline-none"
              />
            </div>

            <div>
              <label
                htmlFor="shipment-destination-region"
                className="block text-xs font-medium text-slate-700"
              >
                Destination Region / State (Optional)
              </label>
              <input
                id="shipment-destination-region"
                type="text"
                value={values.destinationRegion}
                onChange={(event) => handleChange('destinationRegion', event.target.value)}
                disabled={isSubmitting}
                placeholder="Optional region"
                className="mt-1 w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm text-slate-900 focus:border-slate-900 focus:outline-none"
              />
            </div>
          </fieldset>
        </div>

        <div className="grid gap-4 sm:grid-cols-2">
          <div>
            <label
              htmlFor="shipment-pickup-date"
              className="block text-sm font-medium text-slate-700"
            >
              Pickup Date *
            </label>
            <input
              id="shipment-pickup-date"
              type="date"
              value={values.pickupDate}
              onChange={(event) => handleChange('pickupDate', event.target.value)}
              disabled={isSubmitting}
              className="mt-1 w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm text-slate-900 focus:border-slate-900 focus:outline-none"
            />
          </div>

          <div>
            <label
              htmlFor="shipment-expected-delivery-date"
              className="block text-sm font-medium text-slate-700"
            >
              Expected Delivery Date *
            </label>
            <input
              id="shipment-expected-delivery-date"
              type="date"
              value={values.expectedDeliveryDate}
              onChange={(event) => handleChange('expectedDeliveryDate', event.target.value)}
              disabled={isSubmitting}
              className="mt-1 w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm text-slate-900 focus:border-slate-900 focus:outline-none"
            />
          </div>
        </div>

        <div>
          <label htmlFor="shipment-notes" className="block text-sm font-medium text-slate-700">
            Handling Notes
          </label>
          <textarea
            id="shipment-notes"
            rows={3}
            value={values.notes}
            onChange={(event) => handleChange('notes', event.target.value)}
            disabled={isSubmitting}
            placeholder="Loading dock hours, customs instructions, packaging details (max 2000 characters)..."
            className="mt-1 w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm text-slate-900 focus:border-slate-900 focus:outline-none"
          />
        </div>

        <div className="flex items-center justify-end gap-2">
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
                : 'Save as Draft'}
          </button>
        </div>
      </form>
    </section>
  );
}
