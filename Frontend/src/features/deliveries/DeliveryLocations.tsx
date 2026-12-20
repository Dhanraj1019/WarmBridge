import { DeliveryInfo } from "./DeliverySummary";
import type { DeliveryDto } from "./contracts";
import { LocationDetails } from "../locations/LocationDetails";
import { Button } from "../../components/ui/Button";
export function DeliveryLocations({
  rows,
  base,
  history = false,
  details = false,
  onReviewCancellation,
}: {
  rows: DeliveryDto[];
  base: string;
  history?: boolean;
  details?: boolean;
  onReviewCancellation?: (row: DeliveryDto) => void;
}) {
  const scoped = rows.filter((row) => history || row.state !== "CANCELLED");
  if (!scoped.length) return null;
  return (
    <section aria-label="Delivery locations" className="mt-5 space-y-4">
      <h2 className="font-semibold">
        {details ? "Pickup and destination" : "Deliveries on this page"}
      </h2>
      {scoped.map((row) => (
        <div
          key={row.id}
          className="space-y-4 rounded-lg border border-border bg-card p-4"
        >
          {!details && <DeliveryInfo row={row} base={base} />}
          <div className="grid gap-4 sm:grid-cols-2">
            <LocationDetails location={row.centre} label="Collection centre" directions={base !== "/volunteer"} />
            <LocationDetails
              location={row.shelter}
              label="Destination shelter"
              directions={base !== "/volunteer"}
            />
          </div>
          {onReviewCancellation &&
            row.state === "AVAILABLE" &&
            !row.volunteerId && (
              <Button
                variant="secondary"
                onClick={() => onReviewCancellation(row)}
              >
                Review cancellation
              </Button>
            )}
        </div>
      ))}
    </section>
  );
}
