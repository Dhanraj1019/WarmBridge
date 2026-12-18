import { z } from "zod";
import {
  categories,
  categoryUnits,
  conditions,
  donationStatuses,
} from "../../../../Backend/src/types/donations";
export { categories, categoryUnits, conditions, donationStatuses };
export type {
  DonationDto,
  PublicCentre,
  PledgeRequest,
  Category,
  ListResponse,
  ApiResponse,
} from "../../../../Backend/src/types/donations";
export const publicCentreSchema = z.strictObject({
  id: z.string().min(1),
  name: z.string().min(1),
  publicAddress: z.string().min(1),
  latitude: z.number().min(-90).max(90).optional(),
  longitude: z.number().min(-180).max(180).optional(),
});
export const pledgeFormSchema = z.strictObject({
  centreId: z.string().min(1, "Choose a collection centre."),
  category: z.enum(categories, "Choose an item category."),
  quantity: z
    .number("Enter a quantity.")
    .int("Use a whole number.")
    .min(1, "Enter at least 1.")
    .max(1000, "Enter at most 1000."),
  condition: z.enum(conditions, "Choose the item condition."),
});
export const donationDtoSchema = z
  .strictObject({
    id: z.string().min(1),
    centreId: z.string().min(1),
    origin: z.enum(["PLEDGE", "WALK_IN"]),
    category: z.enum(categories),
    unit: z.enum(Object.values(categoryUnits)),
    pledgedQty: z.number().int().min(0).max(1000),
    receivedQty: z.number().int().min(0).max(1000),
    condition: z.enum(conditions),
    status: z.enum(donationStatuses),
    version: z.number().int().positive(),
    createdAt: z.iso.datetime(),
    updatedAt: z.iso.datetime(),
    receivedAt: z.iso.datetime().optional(),
    cancelledAt: z.iso.datetime().optional(),
  })
  .refine((value) => value.unit === categoryUnits[value.category]);
const response = <T extends z.ZodType>(data: T) =>
  z.strictObject({
    success: z.literal(true),
    data,
    requestId: z.string().min(1),
  });
const list = <T extends z.ZodType>(data: T) =>
  response(z.array(data)).extend({
    meta: z.strictObject({ nextCursor: z.string().nullable() }),
  });
export const centresResponseSchema = list(publicCentreSchema);
export const donationsResponseSchema = list(donationDtoSchema);
export const donationResponseSchema = response(donationDtoSchema);
export const categoryLabel = (value: (typeof categories)[number]) =>
  ({
    BLANKET: "Blankets",
    JACKET: "Jackets",
    SWEATER: "Sweaters",
    SOCKS: "Socks",
  })[value];
export const donationDate = (value: string) =>
  new Intl.DateTimeFormat("en-IN", {
    dateStyle: "medium",
    timeZone: "Asia/Kolkata",
  }).format(new Date(value));
export function donationError(
  error: unknown,
  operation: "read" | "create" = "read",
) {
  const status =
    error && typeof error === "object" && "status" in error
      ? error.status
      : undefined;
  if (status === 400)
    return "Check the donation details and select an active collection centre.";
  if (status === 404)
    return "This donation is unavailable or you do not have access.";
  if (status === 409)
    return "This action conflicts with an earlier submission or changed data. Check My donations before starting a different pledge.";
  if (status === 429)
    return "Too many requests. Please wait before trying again.";
  return operation === "create"
    ? "We could not confirm the result. Check your connection and retry this same submission, or check My donations. It may already have been saved."
    : "We could not load this donation. Check your connection and try again.";
}
