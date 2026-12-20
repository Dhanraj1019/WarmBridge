import { listOrganizations } from "../repositories/organization-map.repository.js";
import { analyticsOverview } from "../services/analytics.service.js";
import { reportingPeriodSchema } from "../schemas/analytics.js";
import type { APIGatewayProxyHandlerV2WithJWTAuthorizer } from "aws-lambda";
import { authenticate, requireRole } from "../middleware/auth.js";
import { listInventory } from "../repositories/inventory.repository.js";
import {
  allocationsQuery,
  listQuery,
  header,
  inventoryQuery,
  jsonBody,
} from "../utils/request.js";
import {
  confirmAllocation,
  generateAllocations,
} from "../services/allocation.service.js";
import { listAllocations } from "../repositories/delivery.repository.js";
import { HttpError } from "../utils/errors.js";
import {
  errorResponse,
  listResponse,
  successResponse,
} from "../utils/response.js";
export const lambdaHandler: APIGatewayProxyHandlerV2WithJWTAuthorizer = async (
  event,
  context,
) => {
  const requestId = event.requestContext.requestId;
  try {
    if (
      ![
        "GET /analytics/overview",
        "GET /inventory",
        "GET /organizations",
        "GET /allocations",
        "POST /allocations/generate",
        "POST /allocations/confirm",
      ].includes(event.routeKey)
    )
      throw new HttpError(404, "NOT_FOUND", "Resource not found.");
    const actor = await authenticate(event);
    if (event.routeKey === "GET /inventory") {
      requireRole(actor, ["CENTRE_MANAGER", "ADMIN"]);
      const result = await listInventory(actor, inventoryQuery(event));
      return listResponse(result.data, result.nextCursor, requestId);
    }
    requireRole(actor, ["ADMIN"]);
    if (event.routeKey === "GET /analytics/overview") {
      const params = new URLSearchParams(event.rawQueryString ?? "");
      if ([...params.keys()].some(key => key !== "period") || params.getAll("period").length > 1)
        throw new HttpError(400, "VALIDATION_ERROR", "Only one reporting period is supported.");
      const period = reportingPeriodSchema.safeParse(params.get("period") ?? "campaign");
      if (!period.success) throw new HttpError(400, "VALIDATION_ERROR", "Unsupported reporting period.");
      const remaining = context?.getRemainingTimeInMillis?.() ?? 10000;
      return successResponse(await analyticsOverview(actor, period.data, Date.now() + Math.min(7000, Math.max(0, remaining - 1200))), requestId);
    }
    if (event.routeKey === "GET /organizations") {
      const result = await listOrganizations(actor, listQuery(event));
      return listResponse(result.data, result.nextCursor, requestId);
    }
    if (event.routeKey === "GET /allocations") {
      const result = await listAllocations(actor, allocationsQuery(event));
      return listResponse(result.data, result.nextCursor, requestId);
    }
    if (event.routeKey === "POST /allocations/generate")
      return successResponse(
        await generateAllocations(actor, jsonBody(event)),
        requestId,
      );
    const result = await confirmAllocation(
      actor,
      jsonBody(event),
      header(event, "idempotency-key"),
      requestId,
    );
    return successResponse(result.data, requestId, result.statusCode);
  } catch (error) {
    const response = errorResponse(error, requestId);
    if ((response.statusCode ?? 500) >= 500)
      console.error(
        JSON.stringify({
          action:
            event.routeKey === "GET /inventory"
              ? "inventory.read"
              : "allocation.operation",
          result: "error",
          requestId,
          statusCode: response.statusCode,
        }),
      );
    return response;
  }
};
