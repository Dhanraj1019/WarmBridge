import type { PostConfirmationTriggerHandler } from "aws-lambda";
import { z } from "zod";
import { createDocumentClient } from "../config/dynamodb.js";
import { getEnvironment } from "../config/env.js";
import { createProfileIfAbsent } from "../repositories/profile.repository.js";
import { donorProfileFromVerifiedAttributes } from "../services/donor-registration.js";
import {
  DatabaseOperationError,
  DatabaseUnavailableError,
  InvalidProfileError,
  ProfileConflictError,
} from "../utils/errors.js";

// Cognito has a fixed five-second synchronous deadline, separate from HTTP Lambdas.
export const confirmationClientConfig = {
  maxAttempts: 1,
  requestHandler: {
    connectionTimeout: 250,
    requestTimeout: 1000,
    throwOnRequestTimeout: true,
    socketTimeout: 1000,
  },
};
const client = createDocumentClient(confirmationClientConfig);
const validationFields = new Set([
  "TABLE_NAME",
  "CAMPAIGN_ID",
  "sub",
  "email",
  "email_verified",
  "name",
  "PK",
  "SK",
  "entityType",
  "userId",
  "displayName",
  "role",
  "campaignId",
  "active",
  "organizationId",
  "version",
  "createdAt",
  "updatedAt",
]);

export const lambdaHandler: PostConfirmationTriggerHandler = async (
  event,
  context,
) => {
  if (event.triggerSource !== "PostConfirmation_ConfirmSignUp") return event;
  let stage = "configuration";
  try {
    const environment = getEnvironment();
    stage = "profile_validation";
    const profile = donorProfileFromVerifiedAttributes(
      event.request.userAttributes,
      new Date().toISOString(),
      environment.CAMPAIGN_ID,
    );
    stage = "deadline_check";
    const remaining = context.getRemainingTimeInMillis();
    if (remaining < 750) throw new Error("Insufficient execution time.");
    stage = "profile_creation";
    await createProfileIfAbsent(profile, {
      client,
      abortSignal: AbortSignal.timeout(Math.min(3000, remaining - 500)),
      environment,
    });
    return event;
  } catch (error) {
    const databaseDiagnostic =
      error instanceof DatabaseOperationError ||
      error instanceof DatabaseUnavailableError
        ? error.diagnostic
        : undefined;
    const fields =
      error instanceof z.ZodError
        ? [
            ...new Set(
              error.issues
                .map((issue) => issue.path[0])
                .filter(
                  (field): field is string =>
                    typeof field === "string" && validationFields.has(field),
                ),
            ),
          ]
        : undefined;
    const errorCode =
      databaseDiagnostic?.errorCode ??
      (error instanceof z.ZodError
        ? "VALIDATION_FAILED"
        : error instanceof ProfileConflictError
          ? "PROFILE_CONFLICT"
          : error instanceof InvalidProfileError
            ? "INVALID_PROFILE"
            : stage === "deadline_check"
              ? "INSUFFICIENT_EXECUTION_TIME"
              : "UNEXPECTED_ERROR");
    // Never log attributes, event, sub, email, codes, credentials or raw AWS errors.
    console.error(
      JSON.stringify({
        action: "donor.confirm",
        result: "error",
        requestId: context.awsRequestId,
        stage,
        errorCode,
        operation: databaseDiagnostic?.operation,
        fields,
        reason:
          error instanceof ProfileConflictError
            ? "PROFILE_CONFLICT"
            : "PROVISIONING_FAILED",
      }),
    );
    throw new Error(
      "Account setup could not be completed. Contact WarmBridge support before trying again.",
    );
  }
};
