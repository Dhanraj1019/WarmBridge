import { Link } from "react-router-dom";
import { Directions } from "../locations/Directions";
import { DeliveryState } from "../deliveries/DeliverySummary";
import { deliveryLocationNames } from "../deliveries/presentation";
import { categoryLabel } from "../donations/contracts";
import { quantityLabel, type DeliveryDto } from "../deliveries/contracts";
import { shortReference } from "../../lib/format-reference";
import { Label } from "../../components/ui/Label";
import { Select } from "../../components/ui/Select";
import { prioritizeShelterDeliveries } from "./delivery-view";

import { directionsUrl } from "../locations/location";
import { CoordinateStatus } from "../locations/LocationDetails";
export function ShelterDeliveryLocations({
  rows,
  selected,
  onSelect,
}: {
  rows: DeliveryDto[];
  selected?: string;
  onSelect: (id: string) => void;
}) {
  const connections = prioritizeShelterDeliveries(
    rows.filter((row) => row.state !== "CANCELLED"),
  );
  const active =
    connections.find((row) => row.id === selected) ?? connections[0];
  if (!active) return null;
  const names = deliveryLocationNames(active);
  return (
    <section
      className="mt-5 rounded-lg border border-border bg-card p-4"
      aria-label="Delivery locations"
    >
      <h2 className="mb-3 font-semibold">Delivery locations</h2>
      <div className="space-y-3">
        <div>
          <Label htmlFor="shelter-location-delivery">Selected delivery</Label>
          <Select
            id="shelter-location-delivery"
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
            {!active[key] && (
              <p className="text-muted-foreground">
                Coordinates unavailable. Authorized location details
                unavailable.
              </p>
            )}
            {active[key] && (
              <>
                <p>{active[key].publicAddress}</p>
                <CoordinateStatus location={active[key]} />
                <Directions
                  location={active[key]}
                  label={
                    index
                      ? "Directions to shelter"
                      : "Directions to collection centre"
                  }
                />
              </>
            )}
          </div>
        ))}
        {[active.centre, active.shelter].some(
          (location) => location && directionsUrl(location),
        ) && (
          <p className="text-xs text-muted-foreground">
            Directions open Google Maps and share the selected destination only
            when selected.
          </p>
        )}
        <Link
          className="shelter-text-link"
          to={`/shelter/deliveries/${encodeURIComponent(active.id)}`}
        >
          View delivery
        </Link>
      </div>
    </section>
  );
}
