/** A ZIP alone does not identify the town used for vendor coverage. */
export function missingClassification(serviceId: string | null, locationId: string | null) {
  if (!serviceId) return locationId ? "service" : "service and town";
  return locationId ? null : "town";
}
