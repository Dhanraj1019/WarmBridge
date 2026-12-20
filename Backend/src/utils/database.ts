import {
  DatabaseOperationError,
  DatabaseUnavailableError,
  type DatabaseDiagnostic,
} from "./errors.js";
const temporaryErrorNames = new Set([
  "ProvisionedThroughputExceededException",
  "ThrottlingException",
  "RequestLimitExceeded",
  "InternalServerError",
  "ServiceUnavailable",
  "ServiceUnavailableException",
  "RequestTimeout",
  "RequestTimeoutException",
  "TimeoutError",
  "NetworkingError",
  "TransactionConflictException",
  "TransactionInProgressException",
]);
const temporaryNetworkCodes = new Set([
  "ECONNRESET",
  "ETIMEDOUT",
  "EAI_AGAIN",
  "ENOTFOUND",
  "ECONNREFUSED",
]);
const diagnosticErrorCodes = new Set([
  ...temporaryErrorNames,
  ...temporaryNetworkCodes,
  "AccessDeniedException",
  "ResourceNotFoundException",
  "ValidationException",
  "UnrecognizedClientException",
  "InvalidSignatureException",
  "ExpiredTokenException",
  "CredentialsProviderError",
  "AbortError",
]);
export function isTemporaryFailure(error: unknown): boolean {
  if (error instanceof DatabaseUnavailableError) return true;
  if (!error || typeof error !== "object") return false;
  const failure = error as {
    name?: string;
    code?: string;
    $retryable?: unknown;
    $metadata?: { httpStatusCode?: number };
  };
  const status = failure.$metadata?.httpStatusCode;
  return (
    temporaryErrorNames.has(failure.name ?? "") ||
    temporaryNetworkCodes.has(failure.code ?? "") ||
    Boolean(failure.$retryable) ||
    status === 429 ||
    (typeof status === "number" && status >= 500)
  );
}
export function databaseFailure(
  error: unknown,
  operation: DatabaseDiagnostic["operation"],
) {
  const failure = error as { name?: unknown; code?: unknown } | null;
  const errorCode =
    [failure?.name, failure?.code].find(
      (value): value is string =>
        typeof value === "string" && diagnosticErrorCodes.has(value),
    ) ?? "UNKNOWN_DEPENDENCY_ERROR";
  return isTemporaryFailure(error)
    ? new DatabaseUnavailableError({ operation, errorCode })
    : new DatabaseOperationError({ operation, errorCode });
}
