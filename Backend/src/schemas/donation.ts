import { z } from "zod";
import {
  categories,
  categoryUnits,
  conditions,
  donationStatuses,
  type DonationDto,
} from "../types/donations.js";

// Domain references allow UUIDs and explicit non-personal seed IDs. Not Cognito subjects.
export const domainIdSchema = z
  .string()
  .regex(/^[A-Za-z0-9][A-Za-z0-9_-]{0,127}$/);
export const categorySchema = z.enum(categories);
export const conditionSchema = z.enum(conditions);
export const donationStatusSchema = z.enum(donationStatuses);
export const quantitySchema = z.number().int().min(1).max(1000);
export const pledgeRequestSchema = z.strictObject({
  centreId: domainIdSchema,
  category: categorySchema,
  quantity: quantitySchema,
  condition: conditionSchema,
});
export const expectedVersionSchema = z
  .number()
  .int()
  .min(1)
  .max(Number.MAX_SAFE_INTEGER);
export const receivePledgeSchema = z.strictObject({
  expectedVersion: expectedVersionSchema,
  actualQuantity: quantitySchema,
});
export const cancelPledgeSchema = z.strictObject({
  expectedVersion: expectedVersionSchema,
});
export const walkInSchema = pledgeRequestSchema.omit({ centreId: true });
const fields = {
  id: domainIdSchema,
  centreId: domainIdSchema,
  category: categorySchema,
  pledgedQty: z.number().int().min(0).max(1000),
  receivedQty: z.number().int().min(0).max(1000),
  condition: conditionSchema,
  status: donationStatusSchema,
  version: z.number().int().min(1).max(Number.MAX_SAFE_INTEGER),
  createdAt: z.iso.datetime(),
  updatedAt: z.iso.datetime(),
  receivedAt: z.iso.datetime().optional(),
  cancelledAt: z.iso.datetime().optional(),
};
export const donationSchema = z
  .strictObject({
    PK: z.string(),
    SK: domainIdSchema,
    entityType: z.literal("DONATION"),
    campaignId: z.string().min(1),
    donorId: z.string().min(1).optional(),
    origin: z.enum(["PLEDGE", "WALK_IN"]),
    ...fields,
  })
  .superRefine((record, ctx) => {
    const valid =
      record.PK === `CAMP#${record.campaignId}#DONATION` &&
      record.SK === record.id &&
      (record.origin === "PLEDGE"
        ? Boolean(record.donorId?.trim()) &&
          record.pledgedQty >= 1 &&
          record.receivedQty <= record.pledgedQty
        : record.donorId === undefined &&
          record.pledgedQty === 0 &&
          record.status === "RECEIVED") &&
      (record.status === "RECEIVED"
        ? record.receivedAt !== undefined &&
          record.receivedQty >= 1 &&
          record.cancelledAt === undefined
        : record.receivedAt === undefined && record.receivedQty === 0) &&
      (record.status === "CANCELLED"
        ? record.cancelledAt !== undefined
        : record.cancelledAt === undefined);
    if (!valid)
      ctx.addIssue({ code: "custom", message: "Invalid donation invariants." });
  });
export type Donation = z.infer<typeof donationSchema>;
export const donationDtoSchema = z
  .strictObject({
    ...fields,
    origin: z.enum(["PLEDGE", "WALK_IN"]),
    unit: z.enum(Object.values(categoryUnits)),
  })
  .refine((record) => record.unit === categoryUnits[record.category]);
export function toDonationDto(record: Donation): DonationDto {
  return {
    id: record.id,
    centreId: record.centreId,
    origin: record.origin,
    category: record.category,
    unit: categoryUnits[record.category],
    pledgedQty: record.pledgedQty,
    receivedQty: record.receivedQty,
    condition: record.condition,
    status: record.status,
    version: record.version,
    createdAt: record.createdAt,
    updatedAt: record.updatedAt,
    ...(record.receivedAt === undefined ? {} : { receivedAt: record.receivedAt }),
    ...(record.cancelledAt === undefined ? {} : { cancelledAt: record.cancelledAt }),
  };
}
