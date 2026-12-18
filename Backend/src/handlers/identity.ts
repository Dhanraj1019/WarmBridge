import type { APIGatewayProxyHandlerV2WithJWTAuthorizer } from "aws-lambda";
import { authenticate } from "../middleware/auth.js";
import { errorResponse, successResponse } from "../utils/response.js";

export const lambdaHandler: APIGatewayProxyHandlerV2WithJWTAuthorizer = async (
  event,
) => {
  const requestId = event.requestContext.requestId;
  try {
    const actor = await authenticate(event);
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
