import type { APIGatewayProxyHandlerV2WithJWTAuthorizer } from "aws-lambda";
import { authenticate, requireRole } from "../middleware/auth.js";
import { cancelDelivery } from "../services/allocation.service.js";
import { resolveDiscrepancy } from "../services/discrepancy.service.js";
import { transitionDelivery } from "../services/delivery.service.js";
import {
  deliveryDetail,
  listDeliveries,
} from "../repositories/delivery-read.repository.js";
import { allocationsQuery, header, jsonBody } from "../utils/request.js";
import type {
  AvailableDeliveryDto,
  DeliveryAction,
  DeliveryDto,
} from "../types/allocations.js";
import { HttpError } from "../utils/errors.js";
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
    const actions: DeliveryAction[] = [
      "claim",
      "release",
      "pickup",
      "arrive",
      "verify",
    ];
    if (
      ![
        "GET /deliveries",
        "GET /deliveries/available",
        "GET /deliveries/{id}",
        "POST /deliveries/{id}/cancel",
        "POST /deliveries/{id}/resolve-discrepancy",
        ...actions.map((action) => `POST /deliveries/{id}/${action}`),
      ].includes(event.routeKey)
    )
      throw new HttpError(404, "NOT_FOUND", "Resource not found.");
    const actor = await authenticate(event);
    requireRole(actor, [
      "ADMIN",
      "VOLUNTEER",
      "CENTRE_MANAGER",
      "SHELTER_MANAGER",
    ]);
    if (
      event.routeKey === "GET /deliveries" ||
      event.routeKey === "GET /deliveries/available"
    ) {
      const result = await listDeliveries(
        actor,
        allocationsQuery(event),
        event.routeKey === "GET /deliveries/available",
      );
      return listResponse<DeliveryDto | AvailableDeliveryDto>(
        result.data,
        result.nextCursor,
        requestId,
      );
    }
    if (event.routeKey === "GET /deliveries/{id}")
      return successResponse(
        await deliveryDetail(actor, event.pathParameters?.id ?? ""),
        requestId,
      );
    if (event.routeKey === "POST /deliveries/{id}/resolve-discrepancy") {
      const result = await resolveDiscrepancy(
        actor,
        event.pathParameters?.id ?? "",
        jsonBody(event),
        header(event, "idempotency-key"),
        requestId,
      );
      return successResponse(result.data, requestId, result.statusCode);
    }
    const action = actions.find(
      (value) => event.routeKey === `POST /deliveries/{id}/${value}`,
    );
    const result = action
      ? await transitionDelivery(
          actor,
          event.pathParameters?.id ?? "",
          action,
          jsonBody(event),
          header(event, "idempotency-key"),
          requestId,
        )
      : await cancelDelivery(
          actor,
          event.pathParameters?.id ?? "",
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
          action: "delivery.operation",
          result: "error",
          requestId,
          statusCode: response.statusCode,
        }),
      );
    return response;
  }
};
