import type { APIGatewayProxyHandlerV2 } from "aws-lambda";
import { listPublicCentres } from "../repositories/organization.repository.js";
import { listQuery } from "../utils/request.js";
import { errorResponse, listResponse } from "../utils/response.js";
import { HttpError } from "../utils/errors.js";

export const lambdaHandler: APIGatewayProxyHandlerV2 = async (event) => {
  if (event.routeKey !== "GET /health") {
    try {
      if (event.routeKey !== "GET /collection-centres")
        throw new HttpError(404, "NOT_FOUND", "Resource not found.");
      const result = await listPublicCentres(listQuery(event));
      return listResponse(
        result.data,
        result.nextCursor,
        event.requestContext.requestId,
      );
    } catch (error) {
      return errorResponse(error, event.requestContext.requestId);
    }
  }
  return {
    statusCode: 200,
    headers: {
      "Content-Type": "application/json",
    },
    body: JSON.stringify({
      success: true,
      data: {
        status: "ok",
      },
      requestId: event.requestContext.requestId,
    }),
  };
};
