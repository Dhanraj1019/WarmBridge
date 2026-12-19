import { MapErrorBoundary } from "./MapErrorBoundary";
import { lazy, Suspense, useState, type ReactNode } from "react";
import { Button } from "../../components/ui/Button";
import { Card } from "../../components/ui/Card";
import {
  coordinates,
  directionsUrl,
  isDemoLocation,
  type MapLocation,
} from "./location";
import { getMapConfig, type MapConfig } from "./config";
import { MapPin } from "lucide-react";
import { RecordDetails } from "../../components/shared/RecordDetails";
import { Directions } from "./Directions";
import { connectionLegend } from "./styles";
import { approvesDemoBasemap } from "./basemap-policy";
import type { DeliveryDto } from "../deliveries/contracts";
const MapCanvas = lazy(() => import("./MapCanvas"));
export interface Connection {
  id: string;
  sourceId: string;
  destinationId: string;
  state: DeliveryDto["state"];
}
export interface CanvasProps {
  locations: MapLocation[];
  connections?: Connection[];
  selectedLocation?: string;
  selectedConnection?: string;
  onLocationSelect?: (id: string) => void;
  onConnectionSelect?: (id: string) => void;
  config?: MapConfig;
  onProviderError: () => void;
}
export function MapPanel({
  title,
  publicTiles = false,
  campaignId,
  aside,
  children,
  locationActions,
  ...props
}: Omit<CanvasProps, "config" | "onProviderError"> & {
  title: string;
  publicTiles?: boolean;
  campaignId?: string;
  aside?: ReactNode;
  children?: ReactNode;
  locationActions?: (location: MapLocation) => ReactNode;
}) {
  const [expanded, setExpanded] = useState(false),
    [failedScope, setFailedScope] = useState<string>();
  const [localSelected, setLocalSelected] = useState<string>();
  const selectedLocation =
    props.selectedLocation ?? localSelected ?? props.locations[0]?.id;
  const selectLocation = props.onLocationSelect ?? setLocalSelected;
  const locations = [
    ...new Map(
      props.locations.map((location) => [location.id, location]),
    ).values(),
  ];
  const mapped = locations.filter((location) => coordinates(location));
  const demoTiles = approvesDemoBasemap(
    campaignId,
    props.locations,
    props.connections,
  );
  // The existing public-directory opt-in cannot enable a shelter or connection map.
  const directoryTiles =
    publicTiles &&
    props.locations.length > 0 &&
    props.locations.every((location) => location.type === "CENTRE") &&
    !props.connections?.length;
  const tilesAllowed = directoryTiles || demoTiles;
  const scope = JSON.stringify([
    campaignId,
    directoryTiles,
    demoTiles,
    // Check all raw snapshots above, then key only the approved geography.
    // New deliveries or state/selection changes reuse the same provider map.
    locations
      .map(({ id, type, latitude, longitude }) =>
        JSON.stringify([id, type, latitude, longitude]),
      )
      .sort(),
  ]);
  const failure = failedScope === scope;
  // Policy is evaluated on every raw snapshot before deduplication. A changed
  // scope replaces the canvas before any protected viewport can be applied.
  const config =
    expanded && tilesAllowed && !failure ? getMapConfig() : undefined;
  const chosen =
    locations.find((location) => location.id === selectedLocation) ??
    locations[0];
  const demo = demoTiles || props.locations.some(isDemoLocation);
  return (
    <Card className="mt-5 min-w-0 space-y-4" aria-label={title}>
      <header className="flex flex-wrap items-center justify-between gap-3">
        <h2 className="text-lg/7 font-semibold">{title}</h2>
        {mapped.length > 0 && (
          <Button
            variant="secondary"
            aria-expanded={expanded}
            onClick={() => {
              setExpanded(!expanded);
              if (expanded) setFailedScope(undefined);
            }}
          >
            {expanded ? "Hide map" : `Show ${title.toLowerCase()}`}
          </Button>
        )}
      </header>
      {expanded && demo && (
        <p className="text-sm/6 text-warning">
          Demo locations are illustrative. External directions are disabled;
          confirm real locations with your coordinator.
        </p>
      )}
      <div
        className={
          expanded || !mapped.length
            ? "map-workspace-grid"
            : "map-workspace-closed"
        }
      >
        {(expanded || !mapped.length) && (
          <div className="map-workspace-visual space-y-3">
            {expanded && mapped.length > 0 ? (
              <>
                <p className="text-sm/6 text-muted-foreground">
                  {tilesAllowed
                    ? "Opening this map shares the viewed area with the map provider."
                    : "Private map: external map tiles are disabled. Local schematic only."}
                </p>
                {tilesAllowed && !config && (
                  <p role="status" className="text-sm/6">
                    Mapbox unavailable. A local schematic, authorized addresses
                    and delivery actions remain available. Hide and reopen the
                    map to retry.
                  </p>
                )}
                <div
                  className="isolate overflow-hidden rounded-md border border-border"
                  aria-label={`${title} canvas`}
                >
                  <MapErrorBoundary>
                    <Suspense
                      fallback={<p className="min-h-80 p-4">Loading map...</p>}
                    >
                      <MapCanvas
                        key={scope}
                        {...props}
                        selectedLocation={selectedLocation}
                        onLocationSelect={selectLocation}
                        locations={mapped}
                        config={failure ? undefined : config}
                        onProviderError={() => setFailedScope(scope)}
                      />
                    </Suspense>
                  </MapErrorBoundary>
                </div>
                {config && (
                  <p className="text-sm/6">
                    <a
                      href="https://www.mapbox.com/about/maps/"
                      target="_blank"
                      rel="noopener noreferrer"
                      className="underline"
                    >
                      Mapbox
                    </a>{" "}
                    |{" "}
                    <a
                      href="https://www.openstreetmap.org/copyright"
                      target="_blank"
                      rel="noopener noreferrer"
                      className="underline"
                    >
                      OpenStreetMap contributors
                    </a>
                  </p>
                )}
                <p className="text-sm/6 text-muted-foreground">
                  C: centre (circle). S: shelter (square).{" "}
                  {props.connections &&
                    "Dashed: available. Dotted: arrival submitted. Selected connection is thicker."}
                </p>
              </>
            ) : (
              <div className="flex min-h-28 items-start gap-3 rounded-md border border-dashed border-border bg-secondary/40 p-4 text-sm/6 text-muted-foreground">
                <MapPin
                  size={20}
                  className="mt-1 shrink-0"
                  aria-hidden="true"
                />
                <p>
                  {mapped.length
                    ? "Location details are ready. Open the map to see the selected connection or place."
                    : "Coordinates unavailable. Use the authorized address details and existing actions."}
                </p>
              </div>
            )}
            {props.connections && (
              <p className="text-sm/6 text-muted-foreground">
                {connectionLegend}
              </p>
            )}
          </div>
        )}
        <aside
          className="map-workspace-aside space-y-4"
          aria-label="Selected map information"
        >
          {aside ??
            (chosen ? (
              <>
                <div>
                  <p className="text-sm/6 text-muted-foreground">
                    {chosen.type === "CENTRE" ? "Collection centre" : "Shelter"}
                  </p>
                  <h3 className="mt-1 text-lg/7 font-semibold">
                    {chosen.name}
                  </h3>
                  <p className="mt-2 break-words text-sm/6">
                    {chosen.publicAddress}
                  </p>
                </div>
                {locationActions?.(chosen)}
                <Directions
                  location={chosen}
                  publicAddress={publicTiles}
                  label={
                    chosen.type === "CENTRE"
                      ? "Directions to collection centre"
                      : "Directions to shelter"
                  }
                  quiet
                />
                {directionsUrl(chosen, publicTiles) && (
                  <p className="text-sm/6 text-muted-foreground">
                    Directions open Google Maps and share the selected
                    destination.
                  </p>
                )}
                {locations.length > 1 && (
                  <div
                    className="location-picker"
                    aria-label="Choose a location"
                  >
                    {locations.map((location) => (
                      <button
                        key={location.id}
                        type="button"
                        aria-pressed={selectedLocation === location.id}
                        aria-label={`${location.type === "CENTRE" ? "C - Collection centre" : "S - Shelter"}: ${location.name}`}
                        onClick={() => selectLocation(location.id)}
                      >
                        {location.name}
                      </button>
                    ))}
                  </div>
                )}
                <RecordDetails
                  title="Location references"
                  items={[
                    { label: "Organization reference", value: chosen.id },
                    {
                      label: "Coordinates",
                      value:
                        coordinates(chosen)?.join(", ") ??
                        "Coordinates unavailable",
                    },
                  ]}
                />
              </>
            ) : (
              <p className="text-sm/6 text-muted-foreground">
                No locations on this page.
              </p>
            ))}
        </aside>
      </div>
      {children}
      {(expanded || !mapped.length) && (
        <details className="record-details">
          <summary>Map details</summary>
          <p className="text-sm/6 text-muted-foreground">
            {mapped.length} of {locations.length} locations on this page have
            valid coordinates. No device location is collected. External changes
            appear after refresh.
          </p>
        </details>
      )}
    </Card>
  );
}
