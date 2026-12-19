import { quantityLabel, receiptLabel, discrepancyLabels } from "./contracts";
import { Link } from "react-router-dom";
import { CheckCircle2, Circle } from "lucide-react";
import { Card } from "../../components/ui/Card";
import { InfoGrid, RecordDetails, shortReference } from "../../components/shared/RecordDetails";
import { StatusBadge } from "../../components/shared/StatusBadge";
import { stateLabels } from "../allocations/contracts";
import { requirementDate } from "../requirements/contracts";
import type { AvailableDeliveryDto, DeliveryDto } from "./contracts";
export function DeliveryState({ state }: { state: DeliveryDto["state"] }) {
  return <StatusBadge tone={state === "VERIFIED" ? "success" : state === "CANCELLED" ? "neutral" : "info"}>{stateLabels[state]}</StatusBadge>;
}
export function deliveryLocationNames(row: Pick<AvailableDeliveryDto, "centreId" | "shelterId"> & Partial<Pick<DeliveryDto, "centre" | "shelter">>) {
  return {
    centre: ("centre" in row && row.centre?.name) || `Centre ${shortReference(row.centreId)}`,
    shelter: ("shelter" in row && row.shelter?.name) || `Shelter ${shortReference(row.shelterId)}`,
  };
}
export function DeliveryInfo({ row, base, details = false }: {
  row: AvailableDeliveryDto | DeliveryDto; base: string; details?: boolean;
}) {
  const names = deliveryLocationNames(row);
  const full = "createdAt" in row ? row : undefined;
  const items = [
    { label: "Collection centre", value: names.centre },
    { label: "Destination shelter", value: names.shelter },
    { label: "Assigned volunteer", value: full?.volunteerId ? `Volunteer ${shortReference(full.volunteerId)}` : "Unassigned" },
    { label: "Allocated", value: quantityLabel(row.quantity, row.unit) },
    ...(full?.dispatchedQty !== undefined || ["IN_TRANSIT", "AWAITING_VERIFICATION", "VERIFIED"].includes(row.state)
      ? [{ label: "Dispatched", value: quantityLabel(full?.dispatchedQty ?? row.quantity, row.unit) }] : []),
    ...(full?.state === "VERIFIED" ? [
      { label: "Verified receipt", value: `${full.actualReceivedQty ?? full.quantity} of ${quantityLabel(full.dispatchedQty ?? full.quantity, full.unit)}` },
      { label: "Missing quantity", value: quantityLabel(full.missingQty ?? 0, full.unit) },
      { label: "Discrepancy", value: discrepancyLabels[full.discrepancyStatus ?? "NONE"] },
    ] : []),
    ...("urgency" in row ? [{ label: "Requirement urgency", value: row.urgency[0] + row.urgency.slice(1).toLowerCase() }] : []),
  ];
  return <div className="space-y-4" data-delivery-summary>
    <div className="flex flex-wrap items-start justify-between gap-2">
      <div><h2 className="text-lg/7 font-semibold">{quantityLabel(row.quantity, row.unit)}</h2>
        <p className="mt-1 text-sm/6 text-muted-foreground">Delivery {shortReference(row.id)}</p>
      </div><DeliveryState state={row.state} />
    </div>
    {full?.state === "VERIFIED" && <p className={full.missingQty ? "text-sm/6 font-medium text-warning" : "text-sm/6 font-medium text-success"}>{receiptLabel(full)}</p>}
    <InfoGrid items={items} />
    {full?.discrepancyReason && <p className="break-words text-sm/6"><span className="font-medium">Observation: </span>{full.discrepancyReason}</p>}
    {full && <p className="text-sm/6 text-muted-foreground">Updated <time dateTime={full.updatedAt}>{requirementDate(full.updatedAt)} IST</time></p>}
    {!details && <Link className="inline-flex min-h-11 items-center font-medium underline" to={`${base}/deliveries/${encodeURIComponent(row.id)}`}>
      {row.state === "AVAILABLE" ? "Review delivery" : full?.discrepancyStatus === "PENDING_REVIEW" && base === "/admin" ? "Review discrepancy" : "View delivery"}
    </Link>}
    <RecordDetails items={[
      { label: "Delivery reference", value: row.id },
      { label: "Centre reference", value: row.centreId },
      { label: "Shelter reference", value: row.shelterId },
      ...(full ? [{ label: "Requirement reference", value: full.requirementId }, ...(full.volunteerId ? [{ label: "Volunteer reference", value: full.volunteerId }] : [])] : []),
      { label: "Record version", value: row.version },
    ]} />
  </div>;
}
export function DeliverySummary(props: Parameters<typeof DeliveryInfo>[0]) {
  return <Card className="min-w-0"><DeliveryInfo {...props} /></Card>;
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
    <details className="record-details mt-6 rounded-lg border border-border bg-card p-4 sm:p-6">
      <summary className="font-semibold text-foreground">Recorded delivery timeline</summary>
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
    </details>
  );
}
