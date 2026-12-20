import type { RequirementDto } from "../../src/features/requirements/contracts";
import { requirementQuantities } from "../../src/features/requirements/contracts";
export const updatedAt = "2026-12-18T04:00:00.000Z";
export function adminRequirement(
  changes: Partial<RequirementDto> = {},
): RequirementDto {
  const row = {
    id: "requirement-a",
    shelterId: "shelter-a",
    category: "BLANKET" as const,
    unit: "blanket" as const,
    requestedQty: 100,
    deliveredQty: 20,
    activeAllocatedQty: 30,
    urgency: "CRITICAL" as const,
    version: 2,
    updatedAt,
    ...changes,
  };
  return { ...row, ...requirementQuantities(row) };
}
export const adminRequirements = [
  adminRequirement(),
  adminRequirement({
    id: "requirement-b",
    category: "SOCKS",
    unit: "pair",
    deliveredQty: 0,
    activeAllocatedQty: 100,
    urgency: "HIGH",
  }),
  adminRequirement({
    id: "requirement-c",
    deliveredQty: 125,
    activeAllocatedQty: 10,
    urgency: "NORMAL",
  }),
  adminRequirement({
    id: "requirement-d",
    requestedQty: 0,
    deliveredQty: 25,
    activeAllocatedQty: 10,
    urgency: "NORMAL",
  }),
];
export const adminShelter = {
  id: "shelter-a",
  type: "SHELTER" as const,
  name: "Shastri Nagar community shelter",
  publicAddress: "Not displayed by this page",
  active: true,
  version: 1,
  createdAt: updatedAt,
  updatedAt,
  locationPrivacy: "PROTECTED" as const,
  locationSource: "MANUAL" as const,
};
