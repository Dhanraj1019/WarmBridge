import type { APIGatewayProxyEventV2 } from "aws-lambda";
import { z } from "zod";
import { requirementStatusSchema } from "../schemas/requirement.js";
import { deliveryStateSchema } from "../schemas/delivery.js";
import {
  categorySchema,
  donationStatusSchema,
  domainIdSchema,
} from "../schemas/donation.js";
import { HttpError } from "./errors.js";

export const invalidRequest = () =>
  new HttpError(
    400,
    "VALIDATION_ERROR",
    "Check the request fields and try again.",
  );
export function validateRequest<T extends z.ZodType>(
  schema: T,
  input: unknown,
): z.output<T> {
  const result = schema.safeParse(input);
  if (!result.success) throw invalidRequest();
  return result.data;
}
export function header(event: APIGatewayProxyEventV2, name: string) {
  const values = Object.entries(event.headers).filter(
    ([key]) => key.toLowerCase() === name.toLowerCase(),
  );
  if (values.length > 1) throw invalidRequest();
  return values[0]?.[1];
}
export function jsonBody(event: APIGatewayProxyEventV2): unknown {
  if (
    header(event, "content-type")?.split(";")[0]?.trim().toLowerCase() !==
    "application/json"
  )
    throw invalidRequest();
  const body = event.body ?? "";
  if (Buffer.byteLength(body) > (event.isBase64Encoded ? 43692 : 32768))
    throw new HttpError(413, "PAYLOAD_TOO_LARGE", "The request is too large.");
  if (
    event.isBase64Encoded &&
    (!/^[A-Za-z0-9+/]*={0,2}$/.test(body) || body.length % 4 !== 0)
  )
    throw invalidRequest();
  const bytes = Buffer.from(body, event.isBase64Encoded ? "base64" : "utf8");
  if (bytes.length > 32768)
    throw new HttpError(413, "PAYLOAD_TOO_LARGE", "The request is too large.");
  try {
    return JSON.parse(new TextDecoder("utf-8", { fatal: true }).decode(bytes));
  } catch {
    throw invalidRequest();
  }
}
const directoryQuery = z.strictObject({
  limit: z
    .string()
    .regex(/^[1-9]\d?$/)
    .transform(Number)
    .pipe(z.number().max(50))
    .default(25),
  cursor: z.string().min(1).max(1024).optional(),
});
const donationQuery = directoryQuery.extend({
  category: categorySchema.optional(),
  status: donationStatusSchema.optional(),
});
const inventoryQuerySchema = directoryQuery.extend({
  category: categorySchema.optional(),
  centreId: domainIdSchema.optional(),
});
const requirementsQuerySchema = directoryQuery.extend({
  category: categorySchema.optional(),
  status: requirementStatusSchema.optional(),
});
const allocationsQuerySchema = directoryQuery.extend({
  category: categorySchema.optional(),
  state: deliveryStateSchema.optional(),
  includeLocations: z
    .literal("true")
    .transform(() => true as const)
    .optional(),
  discrepancyStatus: z.enum(["PENDING_REVIEW", "RESOLVED"]).optional(),
  centreId: domainIdSchema.optional(),
  shelterId: domainIdSchema.optional(),
});
export const allocationsQuery = (event: APIGatewayProxyEventV2) =>
  validateRequest(allocationsQuerySchema, queryParameters(event));
export type AllocationsQuery = z.infer<typeof allocationsQuerySchema>;
export const requirementsQuery = (event: APIGatewayProxyEventV2) =>
  validateRequest(requirementsQuerySchema, queryParameters(event));
export type RequirementsQuery = z.infer<typeof requirementsQuerySchema>;
function queryParameters(event: APIGatewayProxyEventV2) {
  const params: Record<string, string> = {};
  new URLSearchParams(event.rawQueryString ?? "").forEach((value, key) => {
    if (Object.hasOwn(params, key)) throw invalidRequest();
    Object.defineProperty(params, key, { value, enumerable: true });
  });
  if (!event.rawQueryString)
    Object.assign(params, event.queryStringParameters ?? {});
  return params;
}
export const inventoryQuery = (event: APIGatewayProxyEventV2) =>
  validateRequest(inventoryQuerySchema, queryParameters(event));
export type InventoryQuery = z.infer<typeof inventoryQuerySchema>;
export function listQuery(
  event: APIGatewayProxyEventV2,
  donations = false,
): ListQuery {
  return validateRequest(
    donations ? donationQuery : directoryQuery,
    queryParameters(event),
  );
}
export type ListQuery = z.infer<typeof donationQuery>;
