import type { APIGatewayProxyStructuredResultV2 } from "aws-lambda";
import {
  DatabaseUnavailableError,
  HttpError,
  InvalidProfileError,
  dependencyUnavailable,
  forbidden,
  internalError,
} from "./errors.js";

const headers = {
  "Content-Type": "application/json",
  "Cache-Control": "no-store",
  Pragma: "no-cache",
};

export function successResponse<T>(
  data: T,
  requestId: string,
  statusCode = 200,
): APIGatewayProxyStructuredResultV2 {
  return {
    statusCode,
    headers,
    body: JSON.stringify({ success: true, data, requestId }),
  };
}

export function listResponse<T>(
  data: T[],
  nextCursor: string | null,
  requestId: string,
) {
  return {
    ...successResponse(data, requestId),
    body: JSON.stringify({
      success: true,
      data,
      meta: { nextCursor },
      requestId,
    }),
  };
}

export function errorResponse(
  error: unknown,
  requestId: string,
): APIGatewayProxyStructuredResultV2 {
  const safeError =
    error instanceof HttpError
      ? error
      : error instanceof InvalidProfileError
        ? forbidden()
        : error instanceof DatabaseUnavailableError
          ? dependencyUnavailable()
          : internalError();
  return {
    statusCode: safeError.statusCode,
    headers,
    body: JSON.stringify({
      success: false,
      error: { code: safeError.code, message: safeError.message },
      requestId,
    }),
  };
}
