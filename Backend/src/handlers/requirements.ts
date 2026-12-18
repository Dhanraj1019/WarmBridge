import type { APIGatewayProxyHandlerV2WithJWTAuthorizer } from "aws-lambda";
import { authenticate, requireRole } from "../middleware/auth.js";
import {
  getRequirement,
  listRequirements,
} from "../repositories/requirement.repository.js";
import {
  createRequirement,
  updateRequirement,
} from "../services/requirement.service.js";
import { header, jsonBody, requirementsQuery } from "../utils/request.js";
import {
  errorResponse,
  listResponse,
  successResponse,
} from "../utils/response.js";
import { HttpError } from "../utils/errors.js";
export const lambdaHandler: APIGatewayProxyHandlerV2WithJWTAuthorizer = async (
  event,
) => {
  const requestId = event.requestContext.requestId;
  try {
    if (
      ![
        "POST /requirements",
        "GET /requirements",
        "GET /requirements/{id}",
        "PATCH /requirements/{id}",
      ].includes(event.routeKey)
    )
      throw new HttpError(404, "NOT_FOUND", "Resource not found.");
    const actor = await authenticate(event);
    if (
      event.routeKey === "POST /requirements" ||
      event.routeKey === "PATCH /requirements/{id}"
    ) {
      requireRole(actor, ["SHELTER_MANAGER"]);
      const result =
        event.routeKey === "POST /requirements"
          ? await createRequirement(
              actor,
              jsonBody(event),
              header(event, "Idempotency-Key"),
              requestId,
            )
          : await updateRequirement(
              actor,
              event.pathParameters?.id ?? "",
              jsonBody(event),
              header(event, "Idempotency-Key"),
              requestId,
            );
      return successResponse(result.data, requestId, result.statusCode);
    }
    requireRole(actor, ["SHELTER_MANAGER", "ADMIN"]);
    if (event.routeKey === "GET /requirements") {
      const result = await listRequirements(actor, requirementsQuery(event));
      return listResponse(result.data, result.nextCursor, requestId);
    }
    return successResponse(
      await getRequirement(actor, event.pathParameters?.id ?? ""),
      requestId,
    );
  } catch (error) {
    const result = errorResponse(error, requestId);
    if ((result.statusCode ?? 500) >= 500)
      console.error(
        JSON.stringify({
          action: "requirements.request",
          result: "error",
          requestId,
          statusCode: result.statusCode,
        }),
      );
    return result;
  }
};
