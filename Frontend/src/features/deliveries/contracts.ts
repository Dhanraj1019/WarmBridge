import { z } from "zod";
import { deliveryDtoSchema } from "../allocations/contracts";
import { categories, categoryUnits } from "../donations/contracts";
import { urgencies } from "../requirements/contracts";
export const deliveryBase = (role: string) =>
  role === "VOLUNTEER"
    ? "/volunteer"
    : role === "CENTRE_MANAGER"
      ? "/centre"
      : role === "SHELTER_MANAGER"
        ? "/shelter"
        : "/admin";
export { deliveryDtoSchema };
export type {
  DeliveryDto,
  DeliveryDetailDto,
  AvailableDeliveryDto,
  DeliveryAction,
  DeliveryActionRequest,
} from "../../../../Backend/src/types/allocations";
const locationSchema = z
  .strictObject({
    id: z.string().min(1),
    name: z.string().min(1),
    publicAddress: z.string().min(1),
    latitude: z.number().finite().min(-90).max(90).optional(),
    longitude: z.number().finite().min(-180).max(180).optional(),
  })
  .refine(
    (location) =>
      (location.latitude === undefined) === (location.longitude === undefined),
  );
export const authorizedDeliveryDetailSchema = deliveryDtoSchema
  .safeExtend({
    centre: locationSchema.optional(),
    shelter: locationSchema.optional(),
  })
  .refine(
    (row) =>
      (row.centre === undefined && row.shelter === undefined) ||
      (row.centre?.id === row.centreId && row.shelter?.id === row.shelterId),
  );
export const availableDeliverySchema = z
  .strictObject({
    id: z.string().min(1),
    centreId: z.string().min(1),
    shelterId: z.string().min(1),
    category: z.enum(categories),
    unit: z.enum(Object.values(categoryUnits)),
    quantity: z.number().int().min(1).max(1000),
    state: z.literal("AVAILABLE"),
    urgency: z.enum(urgencies),
    version: z.number().int().positive().max(Number.MAX_SAFE_INTEGER),
  })
  .refine((row) => row.unit === categoryUnits[row.category]);
const response = { success: z.literal(true), requestId: z.string().min(1) };
export const deliveryDetailResponseSchema = z.strictObject({
  ...response,
  data: z.union([authorizedDeliveryDetailSchema, availableDeliverySchema]),
});
export const availableDeliveriesResponseSchema = z.strictObject({
  ...response,
  data: z.array(availableDeliverySchema),
  meta: z.strictObject({ nextCursor: z.string().nullable() }),
});
export const physicalCountSchema = z.strictObject({
  actualQuantity: z
    .number("Enter the physical count.")
    .int("Use a whole number.")
    .min(0, "Enter zero or more.")
    .max(1000, "Enter at most 1000."),
  discrepancyReason: z
    .string()
    .trim()
    .max(1000, "Use at most 1000 characters.")
    .optional(),
});
export const actionTitles = {
  claim: "Claim delivery",
  release: "Release delivery",
  pickup: "Confirm pickup",
  arrive: "Submit arrival",
  verify: "Verify physical receipt",
};
export function deliveryError(error: unknown, read = false) {
  const status =
    error && typeof error === "object" && "status" in error
      ? error.status
      : undefined;
  const code =
    error && typeof error === "object" && "data" in error
      ? (error.data as { error?: { code?: string } })?.error?.code
      : undefined;
  if (code === "QUANTITY_MISMATCH")
    return "The count or stock commitments do not match. Nothing was moved by this rejected action. Contact the coordinator; pickup must match the reserved quantity. Verification accepts actual receipt from zero through dispatched quantity.";
  if (code === "DELIVERY_ALREADY_CLAIMED")
    return "Another volunteer claimed this delivery or it is no longer available. The list has been refreshed. Choose an available task.";
  if (status === 409)
    return "This delivery or its stock changed. Current records have been refreshed. Review the current state before starting a new action.";
  if (status === 403)
    return "Your account or organization cannot perform this action. Contact your coordinator.";
  if (status === 404)
    return "This delivery is unavailable or outside your authorized scope.";
  if (status === 400)
    return "Check the physical count and reviewed fields before trying again.";
  return read
    ? "Deliveries could not be loaded. Check your connection and try again."
    : "We could not confirm the result. It may already be saved. Keep this page open and retry this same submission.";
}

export const quantityLabel = (quantity: number, unit: string) =>
  `${quantity} ${unit}${quantity === 1 ? "" : "s"}`;
export const receiptLabel = (
  row: import("../../../../Backend/src/types/allocations").DeliveryDto,
) => {
  if (row.state !== "VERIFIED") return undefined;
  const received = row.actualReceivedQty ?? row.quantity;
  return received === 0
    ? "Zero verified receipt"
    : received < (row.dispatchedQty ?? row.quantity)
      ? "Partial verified receipt"
      : "Fully received delivery";
};
export const discrepancyLabels = {
  NONE: "No discrepancy",
  PENDING_REVIEW: "Pending review",
  RESOLVED: "Resolved discrepancy",
};
export interface ResolveDiscrepancyRequest {
  expectedVersion: number;
  confirmWriteOff: true;
  resolutionNotes: string;
}
