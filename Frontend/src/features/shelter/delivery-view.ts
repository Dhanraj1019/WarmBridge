import type { DeliveryDto } from "../deliveries/contracts";
import type { RequirementDto } from "../requirements/contracts";
export const shelterViews = [
  ["awaiting", "Awaiting verification"],
  ["incoming", "Incoming"],
  ["history", "History"],
  ["all", "All deliveries"],
] as const;
export type ShelterView = (typeof shelterViews)[number][0];
export const shelterGuidance: Record<DeliveryDto["state"], string> = {
  AVAILABLE: "Waiting for a volunteer to claim this delivery.",
  ASSIGNED: "Waiting for collection centre pickup confirmation.",
  IN_TRANSIT: "The volunteer has collected the items for delivery.",
  AWAITING_VERIFICATION: "Count and verify the items physically received.",
  VERIFIED: "The shelter has recorded the received quantity.",
  CANCELLED:
    "Reservation cancelled. This status does not record a physical delivery.",
};
export function shelterViewMatches(row: DeliveryDto, view: ShelterView) {
  return view === "awaiting"
    ? row.state === "AWAITING_VERIFICATION"
    : view === "incoming"
      ? ["AVAILABLE", "ASSIGNED", "IN_TRANSIT"].includes(row.state)
      : view === "history"
        ? ["VERIFIED", "CANCELLED"].includes(row.state)
        : true;
}
export function prioritizeShelterDeliveries(rows: DeliveryDto[]) {
  const rank = {
    AWAITING_VERIFICATION: 0,
    IN_TRANSIT: 1,
    ASSIGNED: 2,
    AVAILABLE: 3,
    VERIFIED: 4,
    CANCELLED: 5,
  };
  return [...rows].sort((a, b) => rank[a.state] - rank[b.state]);
}
export function isOpenRequirement(row: RequirementDto) {
  return row.status === "OPEN" || row.status === "PARTIALLY_FULFILLED";
}
export function priorityRequirements(rows: RequirementDto[]) {
  const rank = { CRITICAL: 0, HIGH: 1, NORMAL: 2 };
  return rows
    .filter(isOpenRequirement)
    .sort((a, b) => rank[a.urgency] - rank[b.urgency])
    .slice(0, 3);
}
