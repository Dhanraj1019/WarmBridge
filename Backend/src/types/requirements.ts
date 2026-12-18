import type { Category, categoryUnits } from "./donations.js";
export const urgencies = ["NORMAL", "HIGH", "CRITICAL"] as const;
export const requirementStatuses = [
  "OPEN",
  "PARTIALLY_FULFILLED",
  "FULFILLED",
  "CANCELLED",
] as const;
export type Urgency = (typeof urgencies)[number];
export type RequirementStatus = (typeof requirementStatuses)[number];
export interface CreateRequirementRequest {
  category: Category;
  requestedQty: number;
  urgency: Urgency;
  reason?: string;
}
export interface UpdateRequirementRequest {
  expectedVersion: number;
  requestedQty?: number;
  urgency?: Urgency;
  reason?: string;
}
export interface RequirementDto {
  id: string;
  shelterId: string;
  category: Category;
  unit: (typeof categoryUnits)[Category];
  urgency: Urgency;
  requestedQty: number;
  activeAllocatedQty: number;
  deliveredQty: number;
  remainingToDeliver: number;
  unallocatedNeed: number;
  overcommittedQty: number;
  status: RequirementStatus;
  reason?: string;
  version: number;
  updatedAt: string;
}
