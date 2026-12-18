import { z } from "zod";
import { api } from "../../services/api";
import {
  categories,
  categoryUnits,
  type Category,
  type ListResponse,
} from "../donations/contracts";
import type { InventoryDto } from "../../../../Backend/src/types/inventory";
export type { InventoryDto };
const count = z.number().int().nonnegative().max(Number.MAX_SAFE_INTEGER);
export const inventoryDtoSchema = z
  .strictObject({
    centreId: z.string().min(1),
    category: z.enum(categories),
    unit: z.enum(Object.values(categoryUnits)),
    receivedTotal: count,
    available: count,
    reserved: count,
    inTransit: count,
    deliveredTotal: count,
    unaccountedQty: count.default(0),
    writtenOffTotal: count.default(0),
    version: z.number().int().positive().max(Number.MAX_SAFE_INTEGER),
    updatedAt: z.iso.datetime(),
  })
  .refine(
    (row) =>
      row.unit === categoryUnits[row.category] &&
      BigInt(row.receivedTotal) ===
        BigInt(row.available) +
          BigInt(row.reserved) +
          BigInt(row.inTransit) +
          BigInt(row.deliveredTotal) +
          BigInt(row.unaccountedQty) +
          BigInt(row.writtenOffTotal),
  );
const inventoryResponseSchema = z.strictObject({
  success: z.literal(true),
  data: z.array(inventoryDtoSchema),
  requestId: z.string().min(1),
  meta: z.strictObject({ nextCursor: z.string().nullable() }),
});
export interface InventoryParams {
  centreId?: string;
  category?: Category;
  limit?: number;
  cursor?: string;
}
export const inventoryApi = api.injectEndpoints({
  endpoints: (builder) => ({
    getInventory: builder.query<ListResponse<InventoryDto>, InventoryParams>({
      query: (params) => ({ url: "/inventory", params }),
      transformResponse: (raw: unknown) => inventoryResponseSchema.parse(raw),
      providesTags: ["Inventory"],
      keepUnusedDataFor: 0,
    }),
  }),
});
export const { useGetInventoryQuery } = inventoryApi;
