import { z } from "zod";
import {
  categorySchema,
  domainIdSchema,
  expectedVersionSchema,
  quantitySchema,
} from "./donation.js";
import { stockQuantitySchema } from "./inventory.js";
import {
  requirementStatuses,
  urgencies,
  type RequirementDto,
} from "../types/requirements.js";
import { categoryUnits } from "../types/donations.js";
import { requirementQuantities } from "../lib/requirement-quantities.js";
export const urgencySchema = z.enum(urgencies);
export const requirementStatusSchema = z.enum(requirementStatuses);
export const reasonSchema = z.string().max(500);
export const createRequirementSchema = z.strictObject({
  category: categorySchema,
  requestedQty: quantitySchema,
  urgency: urgencySchema,
  reason: reasonSchema.optional(),
});
export const updateRequirementSchema = z
  .strictObject({
    expectedVersion: expectedVersionSchema,
    requestedQty: stockQuantitySchema.max(1000).optional(),
    urgency: urgencySchema.optional(),
    reason: reasonSchema.optional(),
  })
  .refine(
    (value) =>
      value.requestedQty !== undefined ||
      value.urgency !== undefined ||
      value.reason !== undefined,
  );
const requirementFieldsSchema = z.strictObject({
  PK: z.string(),
  SK: domainIdSchema,
  entityType: z.literal("REQUIREMENT"),
  id: domainIdSchema,
  campaignId: z.string().min(1),
  shelterId: domainIdSchema,
  category: categorySchema,
  requestedQty: stockQuantitySchema.max(1000),
  activeAllocatedQty: stockQuantitySchema,
  deliveredQty: stockQuantitySchema,
  urgency: urgencySchema,
  status: requirementStatusSchema,
  reason: reasonSchema.optional(),
  version: expectedVersionSchema,
  createdAt: z.iso.datetime(),
  updatedAt: z.iso.datetime(),
});
export const requirementSchema = requirementFieldsSchema.superRefine(
  (value, context) => {
    try {
      if (
        value.PK !== `CAMP#${value.campaignId}#REQ` ||
        value.SK !== value.id ||
        requirementQuantities(value).status !== value.status
      )
        throw new Error();
    } catch {
      context.addIssue({
        code: "custom",
        message: "Invalid requirement identity, quantities or status.",
      });
    }
  },
);
export type Requirement = z.infer<typeof requirementSchema>;
export function toRequirementDto(value: Requirement): RequirementDto {
  const {
    id,
    shelterId,
    category,
    urgency,
    requestedQty,
    activeAllocatedQty,
    deliveredQty,
    version,
    updatedAt,
    reason,
  } = value;
  return {
    id,
    shelterId,
    category,
    unit: categoryUnits[category],
    urgency,
    requestedQty,
    activeAllocatedQty,
    deliveredQty,
    ...requirementQuantities(value),
    version,
    updatedAt,
    ...(reason === undefined ? {} : { reason }),
  };
}
export const requirementDtoSchema = requirementFieldsSchema
  .omit({
    PK: true,
    SK: true,
    entityType: true,
    campaignId: true,
    createdAt: true,
  })
  .extend({
    unit: z.enum(Object.values(categoryUnits)),
    remainingToDeliver: stockQuantitySchema,
    unallocatedNeed: stockQuantitySchema,
    overcommittedQty: stockQuantitySchema,
  })
  .superRefine((value, context) => {
    try {
      const derived = requirementQuantities(value);
      if (
        value.unit !== categoryUnits[value.category] ||
        Object.entries(derived).some(
          ([key, count]) => value[key as keyof typeof value] !== count,
        )
      )
        throw new Error();
    } catch {
      context.addIssue({
        code: "custom",
        message: "Invalid requirement projection.",
      });
    }
  });
