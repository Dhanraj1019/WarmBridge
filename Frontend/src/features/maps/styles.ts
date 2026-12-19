import type { DeliveryDto } from "../deliveries/contracts";
export function connectionStyle(state: DeliveryDto["state"], selected = false) {
  return {
    color: selected
      ? "#172B3A"
      : state === "IN_TRANSIT"
        ? "#1D4ED8"
        : state === "VERIFIED"
          ? "#166534"
          : state === "CANCELLED"
            ? "#526474"
            : "#527A94",
    className: `wb-connection wb-connection-${state.toLowerCase()}${selected ? " wb-connection-selected" : ""}`,
    weight: selected ? 6 : 3,
    opacity: selected ? 1 : 0.65,
    dashArray:
      state === "AVAILABLE"
        ? "7 7"
        : state === "AWAITING_VERIFICATION"
          ? "3 7"
          : state === "CANCELLED"
            ? "2 10"
            : undefined,
  };
}
export const connectionLegend =
  "Delivery connection \u2014 not a road route or live tracking.";
