export const DEFAULT_DISCOVERY_RADIUS_KM = 50;

export function isValidDiscoveryRadiusKm(value: unknown): value is number {
  return (
    typeof value === "number" &&
    Number.isInteger(value) &&
    (value === 0 || (value >= 5 && value <= 500 && value % 5 === 0))
  );
}

export function normalizeDiscoveryRadiusKm(value: unknown): number {
  return isValidDiscoveryRadiusKm(value)
    ? value
    : DEFAULT_DISCOVERY_RADIUS_KM;
}
