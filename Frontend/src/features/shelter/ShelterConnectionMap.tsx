import { Link } from "react-router-dom";
import { MapPanel } from "../maps/MapPanel";
import { Directions } from "../maps/Directions";
import { coordinates, directionsUrl, type MapLocation } from "../maps/location";
import { useMapCampaign } from "../maps/useMapCampaign";
import {
  DeliveryState,
  deliveryLocationNames,
} from "../deliveries/DeliverySummary";
import { categoryLabel } from "../donations/contracts";
import { quantityLabel, type DeliveryDto } from "../deliveries/contracts";
import { shortReference } from "../../components/shared/RecordDetails";
import { Label } from "../../components/ui/Label";
import { Select } from "../../components/ui/Select";
import { prioritizeShelterDeliveries } from "./delivery-view";

export function ShelterConnectionMap({
  rows,
  selected,
  onSelect,
}: {
  rows: DeliveryDto[];
  selected?: string;
  onSelect: (id: string) => void;
}) {
  const campaignId = useMapCampaign();
  const connections = prioritizeShelterDeliveries(
    rows.filter((row) => row.state !== "CANCELLED"),
  );
  const active =
    connections.find((row) => row.id === selected) ?? connections[0];
  if (!active) return null;
  // All snapshots reach the privacy policy, including repeated endpoints.
  const locations: MapLocation[] = connections.flatMap((row) =>
    row.centre && row.shelter
      ? [
          { ...row.centre, type: "CENTRE" as const },
          { ...row.shelter, type: "SHELTER" as const },
        ]
      : [],
  );
  if (!locations.some((location) => coordinates(location)))
    return (
      <section
        className="shelter-map-fallback"
        aria-label="Delivery connection map"
      >
        <h2 className="font-semibold">Delivery connection map</h2>
        <p className="mt-2 text-sm text-muted-foreground">
          Coordinates unavailable. Authorized addresses and delivery actions
          remain available in delivery details.
        </p>
        <Link
          className="shelter-text-link"
          to={`/shelter/deliveries/${encodeURIComponent(active.id)}`}
        >
          View delivery
        </Link>
      </section>
    );
  const names = deliveryLocationNames(active);
  return (
    <section
      className="shelter-connection-map"
      aria-label="Optional delivery map"
    >
      <MapPanel
        title="Delivery connection map"
        campaignId={campaignId}
        locations={locations}
        connections={connections.map((row) => ({
          id: row.id,
          sourceId: row.centreId,
          destinationId: row.shelterId,
          state: row.state,
        }))}
        selectedConnection={active.id}
        onConnectionSelect={onSelect}
        aside={
          <div className="space-y-3">
            <div>
              <Label htmlFor="shelter-map-delivery">Selected delivery</Label>
              <Select
                id="shelter-map-delivery"
                value={active.id}
                onChange={(event) => onSelect(event.target.value)}
              >
                {connections.map((row, index) => (
                  <option key={row.id} value={row.id}>
                    {index + 1}. {categoryLabel(row.category)} ·{" "}
                    {shortReference(row.id)}
                  </option>
                ))}
              </Select>
            </div>
            <div className="flex flex-wrap items-center justify-between gap-2">
              <p className="font-semibold">
                {categoryLabel(active.category)} ·{" "}
                {quantityLabel(active.quantity, active.unit)} allocated
              </p>
              <DeliveryState state={active.state} />
            </div>
            {(["centre", "shelter"] as const).map((key, index) => (
              <div className="text-sm" key={key}>
                <p className="text-xs text-muted-foreground">
                  {index ? "Destination shelter" : "Collection centre"}
                </p>
                <p className="font-medium">{names[key]}</p>
                {active[key] && (
                  <>
                    <p>{active[key].publicAddress}</p>
                    <Directions
                      location={active[key]}
                      label={
                        index
                          ? "Directions to shelter"
                          : "Directions to collection centre"
                      }
                      quiet
                    />
                  </>
                )}
              </div>
            ))}
            {[active.centre, active.shelter].some(
              (location) => location && directionsUrl(location),
            ) && (
              <p className="text-xs text-muted-foreground">
                Directions open Google Maps and share the selected destination
                only when selected.
              </p>
            )}
            <p className="text-xs text-muted-foreground">
              Lines show delivery relationships, not road routes or live
              tracking.
            </p>
            <Link
              className="shelter-text-link"
              to={`/shelter/deliveries/${encodeURIComponent(active.id)}`}
            >
              View delivery
            </Link>
          </div>
        }
      />
    </section>
  );
}
