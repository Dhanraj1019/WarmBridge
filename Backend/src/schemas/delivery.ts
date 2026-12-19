import { z } from "zod";
import {
  categorySchema,
  domainIdSchema,
  expectedVersionSchema,
  quantitySchema,
} from "./donation.js";
import { categoryUnits } from "../types/donations.js";
import {
  validDeliveryReceipt,
  deliveryStates,
  type DeliveryDto,
} from "../types/allocations.js";
import { urgencySchema } from "./requirement.js";
export const deliveryStateSchema = z.enum(deliveryStates);
export const generateAllocationSchema = z.strictObject({
  category: categorySchema.optional(),
  includeLocations: z.literal(true).optional(),
});
export const confirmAllocationSchema = z.strictObject({
  centreId: domainIdSchema,
  requirementId: domainIdSchema,
  quantity: quantitySchema,
  expectedInventoryVersion: expectedVersionSchema,
  expectedRequirementVersion: expectedVersionSchema,
});
export const cancelDeliverySchema = z.strictObject({
  expectedVersion: expectedVersionSchema,
});
export const deliveryCountSchema = cancelDeliverySchema.extend({
  actualQuantity: quantitySchema,
});
export const verifyDeliverySchema = cancelDeliverySchema.extend({
  actualQuantity: z.number().int().min(0).max(1000),
  discrepancyReason: z.string().trim().min(5).max(1000).optional(),
});
export const resolveDiscrepancySchema = cancelDeliverySchema.extend({
  confirmWriteOff: z.literal(true),
  resolutionNotes: z.string().trim().min(5).max(2000),
});
export const discrepancyFields = {
  dispatchedQty: quantitySchema.optional(),
  actualReceivedQty: z.number().int().min(0).max(1000).optional(),
  missingQty: z.number().int().min(0).max(1000).optional(),
  discrepancyReason: z.string().trim().min(5).max(1000).optional(),
  discrepancyStatus: z.enum(["NONE", "PENDING_REVIEW", "RESOLVED"]).optional(),
  verifiedBy: z.string().min(1).optional(),
  resolutionNotes: z.string().trim().min(5).max(2000).optional(),
  resolvedBy: z.string().min(1).optional(),
  resolvedAt: z.iso.datetime().optional(),
};
export const availableDeliveryDtoSchema = z
  .strictObject({
    id: domainIdSchema,
    centreId: domainIdSchema,
    shelterId: domainIdSchema,
    category: categorySchema,
    unit: z.enum(Object.values(categoryUnits)),
    quantity: quantitySchema,
    state: z.literal("AVAILABLE"),
    urgency: urgencySchema,
    version: expectedVersionSchema,
  })
  .refine((row) => row.unit === categoryUnits[row.category]);
const timeline = {
  assignedAt: z.iso.datetime().optional(),
  releasedAt: z.iso.datetime().optional(),
  pickedUpAt: z.iso.datetime().optional(),
  arrivedAt: z.iso.datetime().optional(),
  verifiedAt: z.iso.datetime().optional(),
  cancelledAt: z.iso.datetime().optional(),
};
const fields = z.strictObject({
  id: domainIdSchema,
  centreId: domainIdSchema,
  shelterId: domainIdSchema,
  requirementId: domainIdSchema,
  category: categorySchema,
  quantity: quantitySchema,
  state: deliveryStateSchema,
  volunteerId: z.string().min(1).optional(),
  version: expectedVersionSchema,
  createdAt: z.iso.datetime(),
  updatedAt: z.iso.datetime(),
  ...timeline,
  ...discrepancyFields,
});
export const deliverySchema = fields
  .extend({
    PK: z.string(),
    SK: domainIdSchema,
    campaignId: z.string().min(1),
    entityType: z.literal("DELIVERY"),
  })
  .refine((d) => d.PK === `CAMP#${d.campaignId}#DEL` && d.SK === d.id)
  .refine(validDeliveryReceipt);
export type Delivery = z.infer<typeof deliverySchema>;
export const deliveryDtoSchema = fields
  .extend({ unit: z.enum(Object.values(categoryUnits)) })
  .refine((d) => d.unit === categoryUnits[d.category])
  .refine(validDeliveryReceipt);
export function toDeliveryDto(record: Delivery, admin = false): DeliveryDto {
  const {
    id,
    centreId,
    shelterId,
    requirementId,
    category,
    quantity,
    state,
    volunteerId,
    version,
    createdAt,
    updatedAt,
  } = record;
  return deliveryDtoSchema.parse({
    id,
    centreId,
    shelterId,
    requirementId,
    category,
    unit: categoryUnits[category],
    quantity,
    state,
    ...(volunteerId === undefined ? {} : { volunteerId }),
    version,
    createdAt,
    updatedAt,
    ...deliveryReceiptFields(record, admin),
    ...Object.fromEntries(
      Object.keys(timeline)
        .filter((key) => record[key as keyof Delivery] !== undefined)
        .map((key) => [key, record[key as keyof Delivery]]),
    ),
  });
}

/** Only historical VERIFIED records establish exact receipt under the old schema. */
export function deliveryReceiptFields(record: Delivery, admin = false) {
  const fields = Object.fromEntries(
    Object.keys(discrepancyFields)
      .filter((key) => record[key as keyof Delivery] !== undefined)
      .map((key) => [key, record[key as keyof Delivery]]),
  );
  if (record.state === "VERIFIED" && record.actualReceivedQty === undefined) {
    Object.assign(fields, {
      dispatchedQty: record.quantity,
      actualReceivedQty: record.quantity,
      missingQty: 0,
      discrepancyStatus: "NONE",
    });
  }
  if (!admin) {
    delete fields.resolutionNotes;
    delete fields.resolvedBy;
  }
  return fields;
}
