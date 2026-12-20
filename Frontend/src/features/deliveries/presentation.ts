import { shortReference } from "../../lib/format-reference";
import type { AvailableDeliveryDto, DeliveryDto } from "./contracts";

export function deliveryLocationNames(row: Pick<AvailableDeliveryDto, "centreId" | "shelterId"> & Partial<Pick<DeliveryDto, "centre" | "shelter">>) {
  return {
    centre: ("centre" in row && row.centre?.name) || `Centre ${shortReference(row.centreId)}`,
    shelter: ("shelter" in row && row.shelter?.name) || `Shelter ${shortReference(row.shelterId)}`,
  };
}
