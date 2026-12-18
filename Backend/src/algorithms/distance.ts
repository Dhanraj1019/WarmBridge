export interface Coordinates {
  latitude?: number;
  longitude?: number;
}
function valid(point: Coordinates) {
  return (
    Number.isFinite(point.latitude) &&
    Number.isFinite(point.longitude) &&
    Math.abs(point.latitude!) <= 90 &&
    Math.abs(point.longitude!) <= 180
  );
}
/** Great-circle (straight-line) distance; never a road distance or travel time. */
export function haversineKm(a: Coordinates, b: Coordinates): number | null {
  if (!valid(a) || !valid(b)) return null;
  const radians = (degrees: number) => (degrees * Math.PI) / 180;
  const dLat = radians(b.latitude! - a.latitude!),
    dLon = radians(b.longitude! - a.longitude!);
  const h =
    Math.sin(dLat / 2) ** 2 +
    Math.cos(radians(a.latitude!)) *
      Math.cos(radians(b.latitude!)) *
      Math.sin(dLon / 2) ** 2;
  return 6371 * 2 * Math.asin(Math.sqrt(Math.min(1, Math.max(0, h))));
}
