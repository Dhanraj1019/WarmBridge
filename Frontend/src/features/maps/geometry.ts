import { coordinates, type MapLocation } from "./location";
import type { Connection } from "./MapPanel";
import type { FeatureCollection, LineString } from "geojson";

export function mapboxCoordinates(
  location: MapLocation,
): [number, number] | undefined {
  const point = coordinates(location);
  return point && [point[1], point[0]];
}
export function connectionFeatures(
  locations: readonly MapLocation[],
  connections: readonly Connection[] = [],
  selected?: string,
): FeatureCollection<LineString> {
  const groups = new Map<string, Connection[]>();
  for (const row of connections) {
    const key = JSON.stringify([row.sourceId, row.destinationId]);
    groups.set(key, [...(groups.get(key) ?? []), row]);
  }
  return {
    type: "FeatureCollection",
    features: connections.flatMap((row) => {
      const source = locations.find((location) => location.id === row.sourceId);
      const destination = locations.find(
        (location) => location.id === row.destinationId,
      );
      const start = source && mapboxCoordinates(source);
      const end = destination && mapboxCoordinates(destination);
      if (!start || !end) return [];
      const siblings = groups.get(
        JSON.stringify([row.sourceId, row.destinationId]),
      )!;
      return [
        {
          type: "Feature" as const,
          id: row.id,
          properties: {
            deliveryId: row.id,
            state: row.state,
            selected: row.id === selected,
            offset:
              (siblings.findIndex((other) => other.id === row.id) -
                (siblings.length - 1) / 2) *
              6,
          },
          geometry: { type: "LineString" as const, coordinates: [start, end] },
        },
      ];
    }),
  };
}
export function nextOverlappingConnection(ids: string[], selected?: string) {
  const stable = [...new Set(ids)].sort();
  return stable[(stable.indexOf(selected ?? "") + 1) % stable.length];
}
// Relative display positions only; never stored or used as real coordinates,
// distances, navigation destinations or provider viewports.
export function schematicPositions(locations: readonly MapLocation[]) {
  const points = locations.flatMap((location) => {
    const point = mapboxCoordinates(location);
    return point ? [{ id: location.id, x: point[0], y: -point[1] }] : [];
  });
  const xs = points.map((point) => point.x),
    ys = points.map((point) => point.y);
  const minX = Math.min(...xs),
    maxX = Math.max(...xs);
  const minY = Math.min(...ys),
    maxY = Math.max(...ys);
  return points.map((point, index) => ({
    id: point.id,
    x:
      maxX === minX
        ? points.length === 1
          ? 50
          : 20 + (60 * index) / (points.length - 1)
        : 12 + (76 * (point.x - minX)) / (maxX - minX),
    y: maxY === minY ? 50 : 12 + (76 * (point.y - minY)) / (maxY - minY),
  }));
}
