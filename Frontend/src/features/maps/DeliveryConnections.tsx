import { useState } from "react";
import { MapPanel } from "./MapPanel";
import { Directions } from "./Directions";
import { directionsUrl, coordinates, type MapLocation } from "./location";
import { quantityLabel, type DeliveryDto } from "../deliveries/contracts";
import { categoryLabel } from "../donations/contracts";
import { DeliveryInfo, DeliveryState, deliveryLocationNames } from "../deliveries/DeliverySummary";
import { RecordDetails, shortReference } from "../../components/shared/RecordDetails";
import { Button } from "../../components/ui/Button";
import { useMapCampaign } from "./useMapCampaign";
export function DeliveryConnections({ rows, base, history = false, details = false, onReviewCancellation }: {
  rows: DeliveryDto[]; base: string; history?: boolean; details?: boolean;
  onReviewCancellation?: (row: DeliveryDto) => void;
}) {
  const campaignId = useMapCampaign();
  const [selected, setSelected] = useState<string>();
  const scoped = rows.filter((row) => history || row.state !== "CANCELLED");
  const active = scoped.find((row) => row.id === selected) ?? scoped[0];
  const locations: MapLocation[] = [];
  for (const row of scoped) {
    // Preserve all snapshots until the privacy policy has checked them.
    if (row.centre && row.shelter) locations.push({ ...row.centre, type: "CENTRE" }, { ...row.shelter, type: "SHELTER" });
  }
  const route = active?.centre && active.shelter ? [active.centre, active.shelter] : [];
  return <section aria-label="Delivery connections" className="mt-5">
    <MapPanel title="Delivery connections" campaignId={campaignId} locations={locations}
      selectedConnection={active?.id} onConnectionSelect={setSelected}
      connections={scoped.map((row) => ({ id: row.id, sourceId: row.centreId, destinationId: row.shelterId, state: row.state }))}
      aside={active ? <div className="space-y-4">
        {!details && <DeliveryInfo row={active} base={base} />}
        {onReviewCancellation && active.state === "AVAILABLE" && !active.volunteerId && <Button variant="secondary" onClick={() => onReviewCancellation(active)}>Review cancellation</Button>}
        {details && <h3 className="font-semibold">Pickup and destination</h3>}
        {route.map((location, index) => <div key={location.id} className="space-y-1 text-sm/6">
          <p className="font-medium">{index === 0 ? "Pickup" : "Destination"} {details && `- ${location.name}`}</p>
          <p className="break-words">{location.publicAddress}</p>
          <Directions location={location} label={index === 0 ? "Directions to collection centre" : "Directions to shelter"} quiet />
        </div>)}
        {route.some((location) => directionsUrl(location)) && <p className="text-sm/6 text-muted-foreground">Directions open Google Maps and share the selected destination.</p>}
        {route.length > 0 && <RecordDetails title="Location references" items={route.flatMap((location, index) => [
          { label: `${index === 0 ? "Centre" : "Shelter"} reference`, value: location.id },
          { label: `${index === 0 ? "Centre" : "Shelter"} coordinates`, value: coordinates(location)?.join(", ") ?? "Coordinates unavailable" },
        ])} />}
      </div> : <p className="text-sm/6 text-muted-foreground">No active connections on this page. Choose another filter or refresh.</p>}
    >
      {!details && scoped.length > 0 && <section aria-label="Delivery list" className="space-y-3 border-t border-border pt-4">
        <h3 className="font-semibold">Deliveries on this page <span className="font-normal text-muted-foreground">({scoped.length})</span></h3>
        <ul className="delivery-picker">{scoped.map((row, index) => {
          const names = deliveryLocationNames(row);
          const short = shortReference(row.id);
          const duplicate = scoped.some((other) => other.id !== row.id && shortReference(other.id) === short);
          return <li key={row.id} className="min-w-0"><button type="button" aria-pressed={row.id === active?.id}
            aria-label={`Select delivery ${short}${duplicate ? `, record ${index + 1}` : ""}: ${quantityLabel(row.quantity, row.unit)}, ${categoryLabel(row.category)}`}
            onClick={() => setSelected(row.id)}>
            <span className="flex flex-wrap items-center justify-between gap-2"><span className="font-semibold">{quantityLabel(row.quantity, row.unit)}</span><DeliveryState state={row.state} /></span>
            <span className="mt-1 block text-sm/6">{names.centre} <span aria-hidden="true">→</span> {names.shelter}</span>
            <span className="mt-1 block text-sm/6 text-muted-foreground">{short}{duplicate ? ` - record ${index + 1}` : ""}</span>
          </button></li>;
        })}</ul>
      </section>}
    </MapPanel>
  </section>;
}
