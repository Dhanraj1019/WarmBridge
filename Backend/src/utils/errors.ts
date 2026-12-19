// Repository errors carry no HTTP response or raw dependency details.
export class ProfileConflictError extends Error {
  constructor() {
    super("Existing account requires operator review.");
    this.name = "ProfileConflictError";
  }
}

export class InvalidProfileError extends Error {
  constructor() {
    super("Stored profile is not authorized.");
    this.name = "InvalidProfileError";
  }
}

export interface DatabaseDiagnostic {
  operation:
    "PutItem" | "GetItem" | "BatchGetItem" | "Query" | "TransactWriteItems";
  errorCode: string;
}

export class DatabaseUnavailableError extends Error {
  constructor(readonly diagnostic?: DatabaseDiagnostic) {
    super("Database temporarily unavailable.");
    this.name = "DatabaseUnavailableError";
  }
}

export class DatabaseOperationError extends Error {
  constructor(readonly diagnostic?: DatabaseDiagnostic) {
    super("Database operation failed.");
    this.name = "DatabaseOperationError";
  }
}

export class HttpError extends Error {
  constructor(
    readonly statusCode: 400 | 401 | 403 | 404 | 409 | 413 | 429 | 500 | 503,
    readonly code: string,
    message: string,
  ) {
    super(message);
    this.name = "HttpError";
  }
}

export function unauthorized() {
  return new HttpError(
    401,
    "UNAUTHORIZED",
    "A valid access token is required.",
  );
}

export function forbidden() {
  return new HttpError(
    403,
    "FORBIDDEN",
    "You do not have permission to access this resource.",
  );
}

export function internalError() {
  return new HttpError(500, "INTERNAL_ERROR", "An unexpected error occurred.");
}

export function dependencyUnavailable() {
  return new HttpError(
    503,
    "SERVICE_UNAVAILABLE",
    "The service is temporarily unavailable. Please retry later.",
  );
}
