import {
  beginLifecycle,
  lifecycleOperationDto,
  retryLifecycle,
} from "../services/lifecycle.service.js";
import {
  locationPreview,
  locationProviderEnabled,
} from "../services/location.service.js";
import {
  invitationStatus,
  resendInvitation,
  retryInvitation,
} from "../services/invitation.service.js";
import type { APIGatewayProxyHandlerV2WithJWTAuthorizer } from "aws-lambda";
import { z } from "zod";
import { authenticate, requireRole } from "../middleware/auth.js";
import { header, jsonBody, validateRequest } from "../utils/request.js";
import { HttpError } from "../utils/errors.js";
import {
  successResponse,
  listResponse,
  errorResponse,
} from "../utils/response.js";
import {
  organizationDetails,
  organizationManagementList,
  saveOrganization,
} from "../services/organization-management.service.js";
import {
  provisionManagedUser,
  managedUsers,
  managedUserDetails,
  editManagedUser,
  getStoredManagementOperation,
  operationDto,
  retryProvisioning,
  managementOperations,
} from "../services/provisioning.service.js";

const querySchema = z.strictObject({
  limit: z
    .string()
    .regex(/^[1-9]\d?$/)
    .transform(Number)
    .pipe(z.number().max(50))
    .default(25),
  cursor: z.string().min(1).max(1024).optional(),
  type: z.enum(["CENTRE", "SHELTER"]).optional(),
  role: z.enum(["CENTRE_MANAGER", "SHELTER_MANAGER", "VOLUNTEER"]).optional(),
  organizationId: z.string().min(1).max(128).optional(),
});
export const lambdaHandler: APIGatewayProxyHandlerV2WithJWTAuthorizer = async (
  event,
  context,
) => {
  const requestId = event.requestContext.requestId;
  try {
    const actor = await authenticate(event);
    requireRole(actor, ["ADMIN"]);
    const id = event.pathParameters?.id;
    const remaining =
      typeof context?.getRemainingTimeInMillis === "function"
        ? context.getRemainingTimeInMillis()
        : 10000;
    const deadline = Date.now() + Math.max(0, Math.min(8000, remaining - 1000));
    const lifecycleRoutes = {
      "POST /organizations/{id}/activate": "ACTIVATE_ORGANIZATION",
      "POST /organizations/{id}/deactivate": "DEACTIVATE_ORGANIZATION",
      "POST /organizations/{id}/deactivate-with-last-manager":
        "DEACTIVATE_ORGANIZATION_AND_LAST_MANAGER",
      "POST /users/{id}/activate": "ACTIVATE_USER",
      "POST /users/{id}/deactivate": "DEACTIVATE_USER",
    } as const;
    const lifecycleKind =
      lifecycleRoutes[event.routeKey as keyof typeof lifecycleRoutes];
    const queryValues: Record<string, string> = {};
    for (const [key, value] of new URLSearchParams(
      event.rawQueryString ?? "",
    )) {
      if (key in queryValues)
        throw new HttpError(400, "VALIDATION_ERROR", "Duplicate query field.");
      queryValues[key] = value;
    }
    const query = validateRequest(querySchema, queryValues);
    if (event.routeKey === "GET /locations/config")
      return successResponse({ enabled: locationProviderEnabled() }, requestId);
    if (
      event.routeKey === "POST /locations/suggestions" ||
      event.routeKey === "POST /locations/preview-reverse"
    ) {
      if (Object.keys(queryValues).length)
        throw new HttpError(
          400,
          "VALIDATION_ERROR",
          "Location requests do not accept query fields.",
        );
      return successResponse(
        await locationPreview(
          actor,
          jsonBody(event),
          event.routeKey.endsWith("preview-reverse"),
        ),
        requestId,
      );
    }
    if (event.routeKey === "GET /users/{id}/invitation" && id)
      return successResponse(await invitationStatus(actor, id), requestId);
    if (event.routeKey === "POST /users/{id}/invitation" && id) {
      if (Object.keys(queryValues).length)
        throw new HttpError(
          400,
          "VALIDATION_ERROR",
          "Invitation requests do not accept query fields.",
        );
      const result = await resendInvitation(
        actor,
        id,
        jsonBody(event),
        header(event, "idempotency-key"),
        requestId,
      );
      return successResponse(result.data, requestId, result.statusCode);
    }
    if (lifecycleKind && id) {
      if (Object.keys(queryValues).length)
        throw new HttpError(
          400,
          "VALIDATION_ERROR",
          "Lifecycle actions do not accept query fields.",
        );
      const result = await beginLifecycle(
        actor,
        lifecycleKind,
        id,
        jsonBody(event),
        header(event, "idempotency-key"),
        requestId,
        deadline,
      );
      return successResponse(result.data, requestId, result.statusCode);
    }

    if (event.routeKey === "GET /management-operations") {
      const result = await managementOperations(actor, query);
      return listResponse(result.data, result.nextCursor, requestId);
    }
    if (event.routeKey === "GET /management/organizations") {
      const result = await organizationManagementList(actor, query, query.type);
      return listResponse(result.data, result.nextCursor, requestId);
    }
    if (event.routeKey === "GET /organizations/{id}" && id)
      return successResponse(await organizationDetails(actor, id), requestId);
    if (
      event.routeKey === "POST /organizations" ||
      (event.routeKey === "PATCH /organizations/{id}" && id)
    ) {
      const result = await saveOrganization(
        actor,
        id,
        jsonBody(event),
        header(event, "idempotency-key"),
        requestId,
      );
      return successResponse(result.data, requestId, result.statusCode);
    }
    if (event.routeKey === "GET /users") {
      const result = await managedUsers(
        actor,
        query,
        query.role,
        query.organizationId,
      );
      return listResponse(result.data, result.nextCursor, requestId);
    }
    if (event.routeKey === "GET /users/{id}" && id)
      return successResponse(await managedUserDetails(actor, id), requestId);
    if (event.routeKey === "PATCH /users/{id}" && id) {
      const result = await editManagedUser(
        actor,
        id,
        jsonBody(event),
        header(event, "idempotency-key"),
        requestId,
      );
      return successResponse(result.data, requestId, result.statusCode);
    }
    if (event.routeKey === "POST /users") {
      const result = await provisionManagedUser(
        actor,
        jsonBody(event),
        header(event, "idempotency-key"),
        requestId,
      );
      return successResponse(result.data, requestId, result.statusCode);
    }
    if (event.routeKey === "GET /management-operations/{id}" && id) {
      const stored = await getStoredManagementOperation(actor, id);
      return successResponse(
        "intent" in stored
          ? operationDto(stored)
          : lifecycleOperationDto(stored),
        requestId,
      );
    }
    if (event.routeKey === "POST /management-operations/{id}/retry" && id) {
      const stored = await getStoredManagementOperation(actor, id);
      const result =
        stored.kind === "RESEND_INVITATION"
          ? await retryInvitation(
              actor,
              id,
              jsonBody(event),
              header(event, "idempotency-key"),
              requestId,
            )
          : "intent" in stored
            ? await retryProvisioning(
                actor,
                id,
                jsonBody(event),
                header(event, "idempotency-key"),
                requestId,
              )
            : await retryLifecycle(
                actor,
                id,
                jsonBody(event),
                header(event, "idempotency-key"),
                requestId,
                deadline,
              );
      return successResponse(result.data, requestId, result.statusCode);
    }
    throw new HttpError(404, "NOT_FOUND", "Resource not found.");
  } catch (error) {
    return errorResponse(error, requestId);
  }
};
