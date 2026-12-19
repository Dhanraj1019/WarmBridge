import type { DeliveryDto } from "../deliveries/contracts";
export function connectionStyle(state: DeliveryDto["state"], selected = false) {
  return {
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
  "Delivery connection \u2014 not live tracking or a road route.";
