import { z } from "zod";
export const coordinateFields = {
  latitude: z.number().finite().min(-90).max(90).optional(),
  longitude: z.number().finite().min(-180).max(180).optional(),
};
export function pairedCoordinates(location: {
  latitude?: number;
  longitude?: number;
}) {
  return (
    (location.latitude === undefined) === (location.longitude === undefined)
  );
}
export const locationSchema = z
  .strictObject({
    id: z.string().min(1),
    name: z.string().min(1),
    publicAddress: z.string().min(1),
    ...coordinateFields,
  })
  .refine(pairedCoordinates);
export type Location = z.infer<typeof locationSchema>;
export type MapLocation = Location & { type: "CENTRE" | "SHELTER" };
export function coordinates(location: {
  latitude?: number;
  longitude?: number;
}): [number, number] | undefined {
  const { latitude, longitude } = location;
  return typeof latitude === "number" &&
    Number.isFinite(latitude) &&
    latitude >= -90 &&
    latitude <= 90 &&
    typeof longitude === "number" &&
    Number.isFinite(longitude) &&
    longitude >= -180 &&
    longitude <= 180
    ? [latitude, longitude]
    : undefined;
}
export const isDemoLocation = (
  location: Pick<Location, "name" | "publicAddress">,
) =>
  /\b(demo|synthetic|example)\b|not a real|not real/i.test(
    `${location.name} ${location.publicAddress}`,
  );
/** Called only on authoritative, authorized locations; never includes identity or auth data. */
export function directionsUrl(
  location: Location,
  allowPublicAddress = false,
): string | undefined {
  if (isDemoLocation(location)) return undefined;
  const pair = coordinates(location);
  if (!pair && !allowPublicAddress) return undefined;
  const url = new URL("https://www.google.com/maps/dir/");
  url.searchParams.set("api", "1");
  url.searchParams.set(
    "destination",
    pair ? pair.join(",") : location.publicAddress,
  );
  url.searchParams.set("travelmode", "driving");
  return url.href.length <= 2048 ? url.href : undefined;
}
export const straightLineDistance = (distance: number | null) =>
  distance === null
    ? "Straight-line distance unavailable"
    : `${distance.toFixed(1)} km straight-line distance`;
