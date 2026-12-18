import { quantityLabel, receiptLabel, discrepancyLabels } from "./contracts";
import { Link } from "react-router-dom";
import { ArrowRight, CheckCircle2, Circle, Truck } from "lucide-react";
import { Card } from "../../components/ui/Card";
import { categoryLabel } from "../donations/contracts";
import { stateLabels } from "../allocations/contracts";
import { requirementDate } from "../requirements/contracts";
import type { AvailableDeliveryDto, DeliveryDto } from "./contracts";
export function DeliverySummary({
  row,
  base,
  details = false,
}: {
  row: AvailableDeliveryDto | DeliveryDto;
  base: string;
  details?: boolean;
}) {
  const colors =
    row.state === "VERIFIED"
      ? "bg-success-bg text-success"
      : row.state === "IN_TRANSIT" ||
          row.state === "AWAITING_VERIFICATION" ||
          row.state === "ASSIGNED"
        ? "bg-info-bg text-info"
        : "bg-neutral-bg text-neutral";
  return (
    <Card className="min-w-0 space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <h2 className="flex items-center gap-2 font-semibold">
          <Truck size={20} aria-hidden="true" />
          {categoryLabel(row.category)} ·{" "}
          {quantityLabel(row.quantity, row.unit)}
        </h2>
        <span className={`rounded-md px-3 py-1 text-sm font-medium ${colors}`}>
          {stateLabels[row.state]}
        </span>
      </div>
      <div className="flex flex-wrap items-center gap-2 text-sm/6">
        <span className="break-all">Centre {row.centreId}</span>
        <ArrowRight size={16} aria-hidden="true" />
        <span className="break-all">Shelter {row.shelterId}</span>
      </div>
      <p className="break-all text-xs/5 text-muted-foreground">
        Delivery {row.id} · version {row.version}
      </p>
      {"createdAt" in row && row.state === "VERIFIED" && (
        <div className="space-y-2 text-sm/6">
          <p className="font-medium">{receiptLabel(row)}</p>
          <p>
            Dispatched:{" "}
            {quantityLabel(row.dispatchedQty ?? row.quantity, row.unit)}
          </p>
          <p>
            Actual verified receipt:{" "}
            {quantityLabel(row.actualReceivedQty ?? row.quantity, row.unit)}
          </p>
          <p>
            Missing quantity: {quantityLabel(row.missingQty ?? 0, row.unit)}
          </p>
          <p>
            Review status: {discrepancyLabels[row.discrepancyStatus ?? "NONE"]}
          </p>
          {row.discrepancyReason && (
            <p className="whitespace-pre-wrap break-words">
              Observation: {row.discrepancyReason}
            </p>
          )}
        </div>
      )}
      {"urgency" in row && (
        <p className="text-sm/6">Requirement urgency: {row.urgency}</p>
      )}
      {"volunteerId" in row && row.volunteerId && (
        <p className="break-all text-sm/6">
          Assigned volunteer reference: {row.volunteerId}
        </p>
      )}
      {!details && (
        <Link
          className="inline-flex min-h-11 items-center underline"
          to={`${base}/deliveries/${encodeURIComponent(row.id)}`}
        >
          View delivery
        </Link>
      )}
    </Card>
  );
}
export function DeliveryTimeline({
  row,
}: {
  row: AvailableDeliveryDto | DeliveryDto;
}) {
  if (!("createdAt" in row))
    return (
      <Card>
        <h2 className="font-semibold">Delivery progress</h2>
        <p className="mt-3 text-sm/6">
          Available to claim. Stock is already reserved. Pickup, arrival and
          shelter verification have not been recorded for this task.
        </p>
      </Card>
    );
  const entries: [
    [string, string | undefined],
    ...[string, string | undefined][],
  ] = [
    ["Allocation created", row.createdAt],
    ["Last claimed", row.assignedAt],
    ["Last released before pickup", row.releasedAt],
    ["Physical pickup · in transit", row.pickedUpAt],
    ["Arrival submitted · awaiting shelter verification", row.arrivedAt],
    ["Physical receipt verified by shelter", row.verifiedAt],
    ["Reservation cancelled", row.cancelledAt],
    ["Discrepancy resolved", row.resolvedAt],
  ];
  const stored = entries
    .filter((entry): entry is [string, string] => !!entry[1])
    .sort((a, b) => Date.parse(a[1]) - Date.parse(b[1]));
  return (
    <Card>
      <h2 className="font-semibold">Recorded delivery timeline</h2>
      <ol className="mt-5 space-y-5">
        {stored.map(([label, time]) => (
          <li className="flex gap-3" key={label}>
            <CheckCircle2
              size={20}
              className="mt-1 shrink-0 text-success"
              aria-hidden="true"
            />
            <div>
              <p className="text-sm/6 font-medium">{label}</p>
              <time dateTime={time} className="text-xs/5 text-muted-foreground">
                {requirementDate(time)} IST
              </time>
            </div>
          </li>
        ))}
      </ol>
      {!["VERIFIED", "CANCELLED"].includes(row.state) && (
        <p className="mt-5 flex items-start gap-3 text-sm/6 text-muted-foreground">
          <Circle size={20} className="mt-1 shrink-0" aria-hidden="true" />
          Current state: {stateLabels[row.state]}. Only shelter verification
          records actual receipt.
        </p>
      )}
    </Card>
  );
}
