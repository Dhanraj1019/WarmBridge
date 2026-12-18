import type { APIGatewayProxyHandlerV2WithJWTAuthorizer } from "aws-lambda";
import { authenticate, requireRole } from "../middleware/auth.js";
import {
  getDonationById,
  listDonations,
} from "../repositories/donation.repository.js";
import { createPledge } from "../services/donation.service.js";
import {
  receivePledge,
  recordWalkIn,
  cancelPledge,
} from "../services/receipt.service.js";
import { HttpError } from "../utils/errors.js";
import { header, jsonBody, listQuery } from "../utils/request.js";
import {
  errorResponse,
  listResponse,
  successResponse,
} from "../utils/response.js";

export const lambdaHandler: APIGatewayProxyHandlerV2WithJWTAuthorizer = async (
  event,
) => {
  const requestId = event.requestContext.requestId;
  try {
    if (
      ![
        "GET /donations",
        "POST /donations",
        "GET /donations/{id}",
        "POST /donations/{id}/receive",
        "POST /donations/walk-in",
        "POST /donations/{id}/cancel",
      ].includes(event.routeKey)
    )
      throw new HttpError(404, "NOT_FOUND", "Resource not found.");
    const actor = await authenticate(event);
    switch (event.routeKey) {
      case "POST /donations/{id}/receive":
      case "POST /donations/walk-in":
      case "POST /donations/{id}/cancel": {
        const cancelling = event.routeKey === "POST /donations/{id}/cancel";
        requireRole(actor, cancelling ? ["DONOR"] : ["CENTRE_MANAGER"]);
        const body = jsonBody(event);
        const key = header(event, "Idempotency-Key");
        const id = event.pathParameters?.id ?? "";
        const result = cancelling
          ? await cancelPledge(actor, id, body, key, requestId)
          : event.routeKey === "POST /donations/walk-in"
            ? await recordWalkIn(actor, body, key, requestId)
            : await receivePledge(actor, id, body, key, requestId);
        return successResponse(result.data, requestId, result.statusCode);
      }
      case "POST /donations": {
        requireRole(actor, ["DONOR"]);
        const result = await createPledge(
          actor,
          jsonBody(event),
          header(event, "Idempotency-Key"),
          requestId,
        );
        return successResponse(result.data, requestId, result.statusCode);
      }
      case "GET /donations": {
        const result = await listDonations(actor, listQuery(event, true));
        return listResponse(result.data, result.nextCursor, requestId);
      }
      default:
        return successResponse(
          await getDonationById(actor, event.pathParameters?.id ?? ""),
          requestId,
        );
    }
  } catch (error) {
    const response = errorResponse(error, requestId);
    if ((response.statusCode ?? 500) >= 500)
      console.error(
        JSON.stringify({
          action: "donations.request",
          result: "error",
          requestId,
          statusCode: response.statusCode,
        }),
      );
    return response;
  }
};
