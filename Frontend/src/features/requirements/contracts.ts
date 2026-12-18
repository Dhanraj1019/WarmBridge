import { z } from "zod";
import {
  categories,
  categoryUnits,
  pledgeFormSchema,
} from "../donations/contracts";
import {
  urgencies,
  requirementStatuses,
} from "../../../../Backend/src/types/requirements";
import { requirementQuantities } from "../../../../Backend/src/lib/requirement-quantities";
export { urgencies, requirementStatuses, requirementQuantities };
export const requirementStatusLabels = {
  OPEN: "Open",
  PARTIALLY_FULFILLED: "Partially fulfilled",
  FULFILLED: "Fulfilled",
  CANCELLED: "Withdrawn",
};
export type {
  RequirementDto,
  CreateRequirementRequest,
  UpdateRequirementRequest,
} from "../../../../Backend/src/types/requirements";
export const createRequirementFormSchema = z.strictObject({
  category: z.enum(categories, "Choose an item category."),
  requestedQty: pledgeFormSchema.shape.quantity,
  urgency: z.enum(urgencies, "Choose an urgency."),
  reason: z.string().max(500, "Use at most 500 characters."),
});
export const editRequirementFormSchema = createRequirementFormSchema
  .omit({ category: true })
  .extend({
    requestedQty: z
      .number("Enter a target quantity.")
      .int("Use a whole number.")
      .min(0, "Enter at least 0.")
      .max(1000, "Enter at most 1000."),
  });
const count = z.number().int().nonnegative().max(Number.MAX_SAFE_INTEGER);
export const requirementDtoSchema = z
  .strictObject({
    id: z.string().min(1),
    shelterId: z.string().min(1),
    category: z.enum(categories),
    unit: z.enum(Object.values(categoryUnits)),
    urgency: z.enum(urgencies),
    requestedQty: count.max(1000),
    activeAllocatedQty: count,
    deliveredQty: count,
    remainingToDeliver: count,
    unallocatedNeed: count,
    overcommittedQty: count,
    status: z.enum(requirementStatuses),
    reason: z.string().max(500).optional(),
    version: z.number().int().positive().max(Number.MAX_SAFE_INTEGER),
    updatedAt: z.iso.datetime(),
  })
  .superRefine((row, context) => {
    try {
      const derived = requirementQuantities(row);
      if (
        row.unit !== categoryUnits[row.category] ||
        Object.entries(derived).some(
          ([field, value]) => row[field as keyof typeof row] !== value,
        )
      )
        throw new Error();
    } catch {
      context.addIssue({
        code: "custom",
        message: "Invalid requirement quantities.",
      });
    }
  });
export const requirementResponseSchema = z.strictObject({
  success: z.literal(true),
  data: requirementDtoSchema,
  requestId: z.string(),
});
export const requirementsResponseSchema = requirementResponseSchema.extend({
  data: z.array(requirementDtoSchema),
  meta: z.strictObject({ nextCursor: z.string().nullable() }),
});
export const requirementDate = (value: string) =>
  new Intl.DateTimeFormat("en-IN", {
    dateStyle: "medium",
    timeStyle: "short",
    timeZone: "Asia/Kolkata",
  }).format(new Date(value));
export function requirementError(
  error: unknown,
  operation: "read" | "write" = "write",
) {
  const status =
    error && typeof error === "object" && "status" in error
      ? error.status
      : undefined;
  if (status === 409)
    return "This requirement changed or the submission key was already used. Check the current values and review again before submitting.";
  if (status === 403)
    return "Your account does not have permission for this action. Check your assigned shelter or contact the coordinator.";
  if (status === 404)
    return "This requirement is unavailable or outside your authorized scope.";
  if (status === 400)
    return "Check the target, urgency and reason before reviewing again.";
  return operation === "read"
    ? "We could not load this requirement. Check your connection and try again."
    : "We could not confirm the result. It may already be saved. Keep this page open and retry this same submission.";
}
export const isRequirementRejection = (error: unknown) =>
  !!error &&
  typeof error === "object" &&
  "status" in error &&
  typeof error.status === "number" &&
  [400, 403, 404, 409].includes(error.status);
