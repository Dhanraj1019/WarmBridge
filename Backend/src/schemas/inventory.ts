import { z } from "zod";
import {
  categorySchema,
  domainIdSchema,
  expectedVersionSchema,
} from "./donation.js";
import { categoryUnits } from "../types/donations.js";
import type { InventoryDto } from "../types/inventory.js";
export const stockQuantitySchema = z
  .number()
  .int()
  .min(0)
  .max(Number.MAX_SAFE_INTEGER);
export const inventorySortKeySchema = z.string().refine((value) => {
  const parts = value.split("#");
  return (
    parts.length === 2 &&
    domainIdSchema.safeParse(parts[0]).success &&
    categorySchema.safeParse(parts[1]).success
  );
});
export const inventorySchema = z
  .strictObject({
    PK: z.string(),
    SK: inventorySortKeySchema,
    entityType: z.literal("INVENTORY"),
    campaignId: z.string().min(1),
    centreId: domainIdSchema,
    category: categorySchema,
    receivedTotal: stockQuantitySchema,
    available: stockQuantitySchema,
    reserved: stockQuantitySchema,
    inTransit: stockQuantitySchema,
    deliveredTotal: stockQuantitySchema,
    unaccountedQty: stockQuantitySchema.default(0),
    writtenOffTotal: stockQuantitySchema.default(0),
    version: expectedVersionSchema,
    createdAt: z.iso.datetime(),
    updatedAt: z.iso.datetime(),
  })
  .superRefine((record, context) => {
    if (
      record.PK !== `CAMP#${record.campaignId}#INV` ||
      record.SK !== `${record.centreId}#${record.category}` ||
      BigInt(record.receivedTotal) !==
        BigInt(record.available) +
          BigInt(record.reserved) +
          BigInt(record.inTransit) +
          BigInt(record.deliveredTotal) +
          BigInt(record.unaccountedQty) +
          BigInt(record.writtenOffTotal)
    )
      context.addIssue({
        code: "custom",
        message: "Invalid inventory identity or conservation invariant.",
      });
  });
export type Inventory = z.infer<typeof inventorySchema>;
export function toInventoryDto(record: Inventory): InventoryDto {
  return {
    centreId: record.centreId,
    category: record.category,
    unit: categoryUnits[record.category],
    receivedTotal: record.receivedTotal,
    available: record.available,
    reserved: record.reserved,
    inTransit: record.inTransit,
    deliveredTotal: record.deliveredTotal,
    unaccountedQty: record.unaccountedQty,
    writtenOffTotal: record.writtenOffTotal,
    version: record.version,
    updatedAt: record.updatedAt,
  };
}
