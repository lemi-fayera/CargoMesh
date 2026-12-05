export const VEHICLE_TYPE_OPTIONS = [
  { value: 'light_truck', label: 'Light Truck' },
  { value: 'medium_truck', label: 'Medium Truck' },
  { value: 'heavy_truck', label: 'Heavy Truck' },
  { value: 'semi_trailer', label: 'Semi-Trailer' },
  { value: 'flatbed', label: 'Flatbed' },
  { value: 'refrigerated', label: 'Refrigerated' },
  { value: 'tanker', label: 'Tanker' },
  { value: 'van', label: 'Cargo Van' },
];

export const VEHICLE_TYPE_LABELS = Object.fromEntries(
  VEHICLE_TYPE_OPTIONS.map((option) => [option.value, option.label]),
);

export function formatCapacityDisplay(capacityKg) {
  if (typeof capacityKg !== 'number' || !Number.isFinite(capacityKg) || capacityKg <= 0) {
    return 'Not specified';
  }
  const tonnes = capacityKg / 1000;
  const formattedTonnes = Number.isInteger(tonnes) ? tonnes.toFixed(1) : tonnes.toFixed(2).replace(/0$/, '');
  return `${formattedTonnes} t (${capacityKg.toLocaleString()} kg)`;
}
