import type { APIGatewayProxyHandlerV2WithJWTAuthorizer } from "aws-lambda";
import { authenticate, requireRole } from "../middleware/auth.js";
import { getOrganizationById } from "../repositories/organization.repository.js";
import { forbidden, HttpError } from "../utils/errors.js";
import { invalidRequest } from "../utils/request.js";
import { errorResponse, successResponse } from "../utils/response.js";

export const lambdaHandler: APIGatewayProxyHandlerV2WithJWTAuthorizer = async (
  event,
) => {
  const requestId = event.requestContext.requestId;
  try {
    if (!["GET /me", "GET /me/organization"].includes(event.routeKey))
      throw new HttpError(404, "NOT_FOUND", "Resource not found.");
    const actor = await authenticate(event);
    if (event.routeKey === "GET /me/organization") {
      requireRole(actor, ["CENTRE_MANAGER", "SHELTER_MANAGER"]);
      if (event.rawQueryString || Object.keys(event.queryStringParameters ?? {}).length)
        throw invalidRequest();
      if (actor.role !== "CENTRE_MANAGER" && actor.role !== "SHELTER_MANAGER")
        throw forbidden();
      const organization = await getOrganizationById(actor.organizationId);
      if (!organization || organization.type !== (actor.role === "CENTRE_MANAGER" ? "CENTRE" : "SHELTER"))
        throw forbidden();
      const { id, type, name, active } = organization;
      return successResponse({ id, type, name, active }, requestId);
    }
    return successResponse(actor, requestId);
  } catch (error) {
    const response = errorResponse(error, requestId);
    if ((response.statusCode ?? 500) >= 500) {
      // No raw error, event, claims, token or stored profile is logged.
      console.error(
        JSON.stringify({
          action: "identity.read",
          result: "error",
          requestId,
          statusCode: response.statusCode,
        }),
      );
    }
    return response;
  }
};
