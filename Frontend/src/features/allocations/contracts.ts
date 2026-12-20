import { locationSchema } from "../locations/location";
import { z } from "zod";
import { categories, categoryUnits } from "../donations/contracts";
import { urgencies } from "../requirements/contracts";
import {
  validDeliveryReceipt,
  deliveryStates,
} from "../../../../Backend/src/types/allocations";
export { deliveryStates };
export type {
  AllocationProposal,
  AllocationPreview,
  ConfirmAllocationRequest,
  DeliveryDto,
} from "../../../../Backend/src/types/allocations";
const id = z.string().min(1),
  version = z.number().int().positive().max(Number.MAX_SAFE_INTEGER),
  quantity = z.number().int().min(1).max(1000);
const unit = z.enum(Object.values(categoryUnits));
const item = {
  centreId: id,
  shelterId: id,
  requirementId: id,
  category: z.enum(categories),
  unit,
  quantity,
};
export const deliveryDtoSchema = z
  .strictObject({
    ...item,
    id,
    state: z.enum(deliveryStates),
    volunteerId: id.optional(),
    version,
    createdAt: z.iso.datetime(),
    updatedAt: z.iso.datetime(),
    assignedAt: z.iso.datetime().optional(),
    releasedAt: z.iso.datetime().optional(),
    pickedUpAt: z.iso.datetime().optional(),
    arrivedAt: z.iso.datetime().optional(),
    verifiedAt: z.iso.datetime().optional(),
    cancelledAt: z.iso.datetime().optional(),
    centre: locationSchema.optional(),
    shelter: locationSchema.optional(),
    dispatchedQty: quantity.optional(),
    actualReceivedQty: z.number().int().min(0).max(1000).optional(),
    missingQty: z.number().int().min(0).max(1000).optional(),
    discrepancyStatus: z
      .enum(["NONE", "PENDING_REVIEW", "RESOLVED"])
      .optional(),
    discrepancyReason: z.string().trim().min(5).max(1000).optional(),
    verifiedBy: id.optional(),
    resolutionNotes: z.string().trim().min(5).max(2000).optional(),
    resolvedBy: id.optional(),
    resolvedAt: z.iso.datetime().optional(),
  })
  .refine((row) => row.unit === categoryUnits[row.category])
  .refine(validDeliveryReceipt)
  .refine(
    (row) =>
      (row.centre === undefined && row.shelter === undefined) ||
      (row.centre?.id === row.centreId && row.shelter?.id === row.shelterId),
  );
const proposal = z
  .strictObject({
    ...item,
    urgency: z.enum(urgencies),
    distanceKm: z.number().finite().nonnegative().nullable(),
    reason: z.string().min(1),
    centre: locationSchema.optional(),
    shelter: locationSchema.optional(),
    expectedInventoryVersion: version,
    expectedRequirementVersion: version,
  })
  .refine((row) => row.unit === categoryUnits[row.category])
  .refine(
    (row) =>
      (row.centre === undefined && row.shelter === undefined) ||
      (row.centre?.id === row.centreId && row.shelter?.id === row.shelterId),
  );
const remaining = z
  .strictObject({
    requirementId: id,
    shelterId: id,
    category: z.enum(categories),
    unit,
    quantity,
  })
  .refine((row) => row.unit === categoryUnits[row.category]);
export const previewSchema = z.strictObject({
  proposals: z.array(proposal),
  remainingUnallocated: z.array(remaining),
  generatedAt: z.iso.datetime(),
});
const response = { success: z.literal(true), requestId: z.string().min(1) };
export const deliveryResponseSchema = z.strictObject({
  ...response,
  data: deliveryDtoSchema,
});
export const allocationsResponseSchema = z.strictObject({
  ...response,
  data: z.array(deliveryDtoSchema),
  meta: z.strictObject({ nextCursor: z.string().nullable() }),
});
export const previewResponseSchema = z.strictObject({
  ...response,
  data: previewSchema,
});
export const stateLabels = {
  AVAILABLE: "Available",
  ASSIGNED: "Assigned",
  IN_TRANSIT: "In transit",
  AWAITING_VERIFICATION: "Awaiting verification",
  VERIFIED: "Verified",
  CANCELLED: "Cancelled",
};
export const allocationRejection = (error: unknown) =>
  !!error &&
  typeof error === "object" &&
  "status" in error &&
  [400, 403, 404, 409].includes(Number(error.status));
export function allocationError(error: unknown, preview = false) {
  const status =
    error && typeof error === "object" && "status" in error
      ? error.status
      : undefined;
  if (status === 413)
    return "The planner limit of 2,000 records per inventory, requirements or organizations partition was exceeded. No partial plan was generated. Contact your coordinator.";
  if (status === 409)
    return "Stock, demand or this task changed, or the submission key was reused. The preview is cleared. Review current records and explicitly generate a new preview.";
  if (status === 403)
    return "This action is unavailable for your account or the current organization state. Contact your coordinator.";
  if (status === 404)
    return "The required record is unavailable. Refresh current records before replanning.";
  if (status === 400) return "Check the reviewed fields before trying again.";
  if (preview)
    return "The preview could not be generated. Check your connection and explicitly generate it again. No stock was reserved by this request.";
  return "We could not confirm the result. Keep this page open and retry the same submission. It may already be saved.";
}
