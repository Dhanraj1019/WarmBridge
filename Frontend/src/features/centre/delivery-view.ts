import type { DeliveryDto } from "../deliveries/contracts";
export const centreViews = [
  ["pending", "Pending pickup"],
  ["progress", "In progress"],
  ["history", "History"],
  ["all", "All deliveries"],
] as const;
export type CentreView = (typeof centreViews)[number][0];
export const centreGuidance: Record<DeliveryDto["state"], string> = {
  AVAILABLE: "Waiting for a volunteer to claim this delivery.",
  ASSIGNED: "Awaiting physical pickup by the assigned volunteer.",
  IN_TRANSIT: "Items have been dispatched to the shelter.",
  AWAITING_VERIFICATION:
    "Waiting for the shelter to verify the received quantity.",
  VERIFIED: "Shelter receipt has been recorded.",
  CANCELLED:
    "Reservation cancelled. This status does not record a physical delivery.",
};
export function centreViewMatches(row: DeliveryDto, view: CentreView) {
  return view === "pending"
    ? ["AVAILABLE", "ASSIGNED"].includes(row.state)
    : view === "progress"
      ? ["IN_TRANSIT", "AWAITING_VERIFICATION"].includes(row.state)
      : view === "history"
        ? ["VERIFIED", "CANCELLED"].includes(row.state)
        : true;
}
export function prioritizeCentreDeliveries(rows: DeliveryDto[]) {
  const rank = {
    ASSIGNED: 0,
    AVAILABLE: 1,
    IN_TRANSIT: 2,
    AWAITING_VERIFICATION: 3,
    VERIFIED: 4,
    CANCELLED: 5,
  };
  return [...rows].sort((a, b) => rank[a.state] - rank[b.state]);
}
