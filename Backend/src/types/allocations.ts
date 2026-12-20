import type { Category, categoryUnits } from "./donations.js";
import type { Urgency } from "./requirements.js";
export const deliveryStates = [
  "AVAILABLE",
  "ASSIGNED",
  "IN_TRANSIT",
  "AWAITING_VERIFICATION",
  "VERIFIED",
  "CANCELLED",
] as const;
export interface DeliveryDto {
  id: string;
  centreId: string;
  shelterId: string;
  requirementId: string;
  category: Category;
  unit: (typeof categoryUnits)[Category];
  quantity: number;
  state: (typeof deliveryStates)[number];
  volunteerId?: string;
  version: number;
  createdAt: string;
  updatedAt: string;
  assignedAt?: string;
  releasedAt?: string;
  pickedUpAt?: string;
  arrivedAt?: string;
  verifiedAt?: string;
  cancelledAt?: string;
  dispatchedQty?: number;
  actualReceivedQty?: number;
  missingQty?: number;
  discrepancyReason?: string;
  discrepancyStatus?: "NONE" | "PENDING_REVIEW" | "RESOLVED";
  verifiedBy?: string;
  resolutionNotes?: string;
  resolvedBy?: string;
  resolvedAt?: string;
  centre?: DeliveryLocation;
  shelter?: DeliveryLocation;
}
/** Optional authorized operational details, projected on detail reads only. */
export interface DeliveryLocation {
  externalNavigationEligible?: boolean;
  id: string;
  name: string;
  publicAddress: string;
  latitude?: number;
  longitude?: number;
}
export interface DeliveryDetailDto extends DeliveryDto {
  centre: DeliveryLocation;
  shelter: DeliveryLocation;
}
export interface AvailableDeliveryDto {
  id: string;
  centreId: string;
  shelterId: string;
  category: Category;
  unit: (typeof categoryUnits)[Category];
  quantity: number;
  state: "AVAILABLE";
  urgency: Urgency;
  version: number;
}
export type DeliveryAction =
  "claim" | "release" | "pickup" | "arrive" | "verify";
export interface DeliveryActionRequest {
  expectedVersion: number;
  actualQuantity?: number;
  discrepancyReason?: string;
}
export interface ConfirmAllocationRequest {
  centreId: string;
  requirementId: string;
  quantity: number;
  expectedInventoryVersion: number;
  expectedRequirementVersion: number;
}
export interface AllocationProposal extends ConfirmAllocationRequest {
  shelterId: string;
  category: Category;
  unit: (typeof categoryUnits)[Category];
  urgency: Urgency;
  distanceKm: number | null;
  reason: string;
  centre?: DeliveryLocation;
  shelter?: DeliveryLocation;
}
export interface AllocationPlan {
  proposals: AllocationProposal[];
  remainingUnallocated: {
    requirementId: string;
    shelterId: string;
    category: Category;
    unit: (typeof categoryUnits)[Category];
    quantity: number;
  }[];
}
export interface AllocationPreview extends AllocationPlan {
  generatedAt: string;
}

/** Quantity consistency shared by strict API validators; old exact VERIFIED DTOs remain valid. */
export function validDeliveryReceipt(
  d: Pick<
    DeliveryDto,
    | "quantity"
    | "state"
    | "dispatchedQty"
    | "actualReceivedQty"
    | "missingQty"
    | "discrepancyStatus"
    | "discrepancyReason"
  >,
) {
  if (d.dispatchedQty !== undefined && d.dispatchedQty !== d.quantity)
    return false;
  if (d.actualReceivedQty === undefined)
    return d.missingQty === undefined && d.discrepancyStatus === undefined;
  return (
    d.state === "VERIFIED" &&
    d.dispatchedQty === d.quantity &&
    d.actualReceivedQty <= d.dispatchedQty &&
    d.missingQty === d.dispatchedQty - d.actualReceivedQty &&
    (d.missingQty === 0
      ? d.discrepancyStatus === "NONE"
      : !!d.discrepancyReason &&
        ["PENDING_REVIEW", "RESOLVED"].includes(d.discrepancyStatus ?? ""))
  );
}
