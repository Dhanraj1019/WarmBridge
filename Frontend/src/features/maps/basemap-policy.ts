import type { MapLocation } from "./location";

// Explicit operator approval for illustrative points only. Never infer permission
// from a name, address, role, URL parameter or the tile provider configuration.
const approvedCampaign = "winter-demo-2026";
const approvedLocations = [
  { id: "centre-a", type: "CENTRE", latitude: 26.9124, longitude: 75.7873 },
  { id: "shelter-a", type: "SHELTER", latitude: 26.9304, longitude: 75.8073 },
] as const;

export function approvesDemoBasemap(
  campaignId: string | undefined,
  locations: readonly MapLocation[],
  connections: readonly { sourceId: string; destinationId: string }[] = [],
): boolean {
  if (campaignId !== approvedCampaign || !locations.length) return false;
  if (
    !locations.every((location) =>
      approvedLocations.some(
        (approved) =>
          location.id === approved.id &&
          location.type === approved.type &&
          location.latitude === approved.latitude &&
          location.longitude === approved.longitude,
      ),
    )
  )
    return false;
  return connections.every(
    (connection) =>
      locations.some(
        (location) =>
          location.id === connection.sourceId && location.type === "CENTRE",
      ) &&
      locations.some(
        (location) =>
          location.id === connection.destinationId &&
          location.type === "SHELTER",
      ),
  );
}
