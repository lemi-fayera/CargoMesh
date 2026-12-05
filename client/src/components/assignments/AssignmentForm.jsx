import { useMemo, useState } from 'react';
import { formatQuotationAmount } from '../../constants/quotations.js';
import { formatWeightDisplay } from '../../constants/shipments.js';
import { formatCapacityDisplay, VEHICLE_TYPE_LABELS } from '../../constants/vehicles.js';

export function AssignmentForm({
  pendingShipments = [],
  providers = [],
  vehicles = [],
  drivers = [],
  activeAssignments = [],
  selectedQuotationsByShipment = {},
  isSubmitting = false,
  serverError = null,
  serverFieldErrors = [],
  onSubmit,
  onCancel,
}) {
  const activeAssignedShipmentIds = useMemo(
    () =>
      new Set(
        activeAssignments
          .filter((item) => item.status === 'active')
          .map((item) => item.shipmentId),
      ),
    [activeAssignments],
  );
  const activeAssignedVehicleIds = useMemo(
    () =>
      new Set(
        activeAssignments
          .filter((item) => item.status === 'active')
          .map((item) => item.vehicleId),
      ),
    [activeAssignments],
  );
  const activeAssignedDriverIds = useMemo(
    () =>
      new Set(
        activeAssignments
          .filter((item) => item.status === 'active')
          .map((item) => item.driverId),
      ),
    [activeAssignments],
  );

  const eligibleShipments = useMemo(
    () =>
      pendingShipments.filter(
        (shipment) =>
          shipment.status === 'pending' && !activeAssignedShipmentIds.has(shipment.id),
      ),
    [activeAssignedShipmentIds, pendingShipments],
  );

  const activeProviders = useMemo(
    () => providers.filter((provider) => provider.status === 'active'),
    [providers],
  );

  const [shipmentId, setShipmentId] = useState('');
  const [providerId, setProviderId] = useState('');
  const [vehicleId, setVehicleId] = useState('');
  const [driverId, setDriverId] = useState('');
  const [validationError, setValidationError] = useState(null);
  const [fieldErrors, setFieldErrors] = useState([]);

  const providerVehicles = useMemo(
    () => vehicles.filter((vehicle) => vehicle.transportProviderId === providerId),
    [providerId, vehicles],
  );
  const eligibleVehicles = useMemo(
    () =>
      providerVehicles.filter(
        (vehicle) =>
          vehicle.operationalStatus === 'operational' &&
          vehicle.availabilityStatus === 'available' &&
          !activeAssignedVehicleIds.has(vehicle.id),
      ),
    [activeAssignedVehicleIds, providerVehicles],
  );

  const providerDrivers = useMemo(
    () => drivers.filter((driver) => driver.transportProviderId === providerId),
    [drivers, providerId],
  );
  const eligibleDrivers = useMemo(
    () =>
      providerDrivers.filter(
        (driver) =>
          driver.status === 'active' &&
          !driver.isLicenseExpired &&
          !activeAssignedDriverIds.has(driver.id),
      ),
    [activeAssignedDriverIds, providerDrivers],
  );

  const selectedShipment = eligibleShipments.find((item) => item.id === shipmentId) || null;
  const selectedQuotation = shipmentId ? selectedQuotationsByShipment[shipmentId] || null : null;
  const lockedProviderId = selectedQuotation?.transportProviderId || '';

  function handleShipmentChange(nextShipmentId) {
    setShipmentId(nextShipmentId);
    const quotation = nextShipmentId ? selectedQuotationsByShipment[nextShipmentId] : null;
    if (quotation?.transportProviderId) {
      setProviderId(quotation.transportProviderId);
      setVehicleId('');
      setDriverId('');
    }
  }

  function handleProviderChange(nextProviderId) {
    if (lockedProviderId && nextProviderId !== lockedProviderId) {
      return;
    }
    setProviderId(nextProviderId);
    // Reset incompatible vehicle and driver selections immediately on provider change.
    setVehicleId('');
    setDriverId('');
  }

  async function handleFormSubmit(event) {
    event.preventDefault();
    setValidationError(null);
    setFieldErrors([]);

    const errors = [];
    if (!shipmentId) {
      errors.push('Select an eligible pending shipment.');
    }
    if (!providerId) {
      errors.push('Select an active transport provider.');
    }
    if (!vehicleId) {
      errors.push('Select an operational and available vehicle for the chosen provider.');
    }
    if (!driverId) {
      errors.push('Select an active driver with a valid licence for the chosen provider.');
    }

    if (errors.length > 0) {
      setValidationError('Please fix the following fields:');
      setFieldErrors(errors);
      return;
    }

    await onSubmit({
      shipment: shipmentId,
      transportProvider: providerId,
      vehicle: vehicleId,
      driver: driverId,
    });
  }

  const displayedError = validationError || serverError;
  const displayedDetails = fieldErrors.length > 0 ? fieldErrors : serverFieldErrors;
  const ineligibleVehicleCount = providerVehicles.length - eligibleVehicles.length;
  const ineligibleDriverCount = providerDrivers.length - eligibleDrivers.length;

  return (
    <section
      aria-labelledby="assignment-form-heading"
      className="rounded-xl border border-slate-200 bg-white p-6 shadow-xs"
    >
      <div className="mb-4 flex items-center justify-between gap-4">
        <div>
          <h2 id="assignment-form-heading" className="text-base font-semibold text-slate-900">
            Create Transport Assignment
          </h2>
          <p className="text-xs text-slate-500">
            Match an unassigned pending shipment to an active provider, operational available
            vehicle, and active licensed driver.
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
        <div className="sm:col-span-2">
          <label htmlFor="assignment-shipment" className="block text-sm font-medium text-slate-700">
            Pending Shipment *
          </label>
          <select
            id="assignment-shipment"
            value={shipmentId}
            onChange={(event) => handleShipmentChange(event.target.value)}
            disabled={isSubmitting}
            className="mt-1 w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm text-slate-900 focus:border-slate-900 focus:outline-none"
          >
            <option value="">Select eligible pending shipment...</option>
            {eligibleShipments.map((shipment) => (
              <option key={shipment.id} value={shipment.id}>
                {shipment.shipmentNumber} — {shipment.description} ({shipment.origin?.city} &rarr;{' '}
                {shipment.destination?.city}, {formatWeightDisplay(shipment.weightKg)})
              </option>
            ))}
          </select>
          {eligibleShipments.length === 0 ? (
            <p className="mt-1 text-xs text-amber-700">
              No unassigned pending shipments available. Submit a draft shipment to pending first.
            </p>
          ) : selectedShipment ? (
            <p className="mt-1 text-xs text-slate-600">
              Route: {selectedShipment.origin?.city} &rarr; {selectedShipment.destination?.city}{' '}
              &bull; Pickup: {selectedShipment.pickupDate} &bull; Cargo:{' '}
              {formatWeightDisplay(selectedShipment.weightKg)}
            </p>
          ) : (
            <p className="mt-1 text-xs text-slate-500">
              Only unassigned pending shipments are eligible for dispatch.
            </p>
          )}
          {selectedQuotation && (
            <div
              role="status"
              className="mt-2 rounded-lg border border-emerald-200 bg-emerald-50 px-3 py-2 text-xs text-emerald-900"
            >
              Selected Quotation:{' '}
              {selectedQuotation.transportProvider?.name || 'Selected provider'} —{' '}
              {formatQuotationAmount(selectedQuotation.quotedAmount, selectedQuotation.currency)},{' '}
              {selectedQuotation.estimatedTransitDays} day(s). Provider is locked to this quotation.
            </div>
          )}
        </div>

        <div className="sm:col-span-2">
          <label htmlFor="assignment-provider" className="block text-sm font-medium text-slate-700">
            Transport Provider *
          </label>
          <select
            id="assignment-provider"
            value={providerId}
            onChange={(event) => handleProviderChange(event.target.value)}
            disabled={isSubmitting || Boolean(lockedProviderId)}
            className="mt-1 w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm text-slate-900 focus:border-slate-900 focus:outline-none disabled:bg-slate-100 disabled:text-slate-600"
          >
            <option value="">Select active transport provider...</option>
            {activeProviders.map((provider) => (
              <option
                key={provider.id}
                value={provider.id}
                disabled={Boolean(lockedProviderId) && provider.id !== lockedProviderId}
              >
                {provider.name}
              </option>
            ))}
          </select>
          {activeProviders.length === 0 && (
            <p className="mt-1 text-xs text-amber-700">
              No active transport providers found. Activate or create a provider first.
            </p>
          )}
        </div>

        <div>
          <label htmlFor="assignment-vehicle" className="block text-sm font-medium text-slate-700">
            Vehicle *
          </label>
          <select
            id="assignment-vehicle"
            value={vehicleId}
            onChange={(event) => setVehicleId(event.target.value)}
            disabled={isSubmitting || !providerId}
            className="mt-1 w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm text-slate-900 focus:border-slate-900 focus:outline-none disabled:bg-slate-100 disabled:text-slate-500"
          >
            <option value="">
              {providerId ? 'Select eligible vehicle...' : 'Select a provider first...'}
            </option>
            {eligibleVehicles.map((vehicle) => (
              <option key={vehicle.id} value={vehicle.id}>
                {vehicle.registrationNumber} —{' '}
                {VEHICLE_TYPE_LABELS[vehicle.vehicleType] || vehicle.vehicleType} (
                {formatCapacityDisplay(vehicle.capacityKg)})
              </option>
            ))}
          </select>
          <p className="mt-1 text-xs text-slate-500">
            {!providerId
              ? 'Filtered to operational and available vehicles of the selected provider.'
              : eligibleVehicles.length === 0
                ? 'No operational, available vehicles for this provider.'
                : `${eligibleVehicles.length} eligible vehicle(s) shown${
                    ineligibleVehicleCount > 0
                      ? ` (${ineligibleVehicleCount} unavailable/maintenance/retired excluded)`
                      : ''
                  }.`}
          </p>
        </div>

        <div>
          <label htmlFor="assignment-driver" className="block text-sm font-medium text-slate-700">
            Driver *
          </label>
          <select
            id="assignment-driver"
            value={driverId}
            onChange={(event) => setDriverId(event.target.value)}
            disabled={isSubmitting || !providerId}
            className="mt-1 w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm text-slate-900 focus:border-slate-900 focus:outline-none disabled:bg-slate-100 disabled:text-slate-500"
          >
            <option value="">
              {providerId ? 'Select eligible driver...' : 'Select a provider first...'}
            </option>
            {eligibleDrivers.map((driver) => (
              <option key={driver.id} value={driver.id}>
                {driver.fullName} — Licence {driver.licenseNumber} ({driver.licenseClass}, exp{' '}
                {driver.licenseExpiryDate})
              </option>
            ))}
          </select>
          <p className="mt-1 text-xs text-slate-500">
            {!providerId
              ? 'Filtered to active drivers with non-expired licences of the selected provider.'
              : eligibleDrivers.length === 0
                ? 'No active drivers with valid licences for this provider.'
                : `${eligibleDrivers.length} eligible driver(s) shown${
                    ineligibleDriverCount > 0
                      ? ` (${ineligibleDriverCount} inactive/expired/assigned excluded)`
                      : ''
                  }.`}
          </p>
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
            {isSubmitting ? 'Assigning...' : 'Assign Transport'}
          </button>
        </div>
      </form>
    </section>
  );
}
