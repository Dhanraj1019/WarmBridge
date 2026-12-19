import type { DeliveryDto } from "../deliveries/contracts";

export const activeStates = [
  "ASSIGNED",
  "IN_TRANSIT",
  "AWAITING_VERIFICATION",
] as const;
export const isActiveDelivery = (row: DeliveryDto) =>
  activeStates.some((state) => state === row.state);
export const isHistoricalDelivery = (row: DeliveryDto) =>
  row.state === "VERIFIED" || row.state === "CANCELLED";
export function prioritizeDeliveries(rows: DeliveryDto[]) {
  return [
    ...rows.filter(isActiveDelivery),
    ...rows.filter((row) => !isActiveDelivery(row)),
  ];
}
export const nextSteps: Record<DeliveryDto["state"], string> = {
  AVAILABLE: "This task is unclaimed. Review the current delivery details.",
  ASSIGNED:
    "Collect the items from the collection centre. The centre manager must confirm pickup.",
  IN_TRANSIT: "Deliver the items to the shelter and submit your arrival.",
  AWAITING_VERIFICATION:
    "Waiting for the shelter manager to verify the received items.",
  VERIFIED: "The shelter has recorded the received quantity.",
  CANCELLED:
    "This delivery was cancelled. No further delivery action is required.",
};
