import { organizationScope } from "../repositories/lifecycle.repository.js";
import { randomUUID } from "node:crypto";
import type { Actor } from "../types/profile.js";
import {
  organizationSchema,
  type Organization,
} from "../schemas/organization.js";
import {
  createOrganizationSchema,
  editOrganizationSchema,
  managementMutationSchema,
} from "../schemas/management.js";
import { validateRequest } from "../utils/request.js";
import { readCommittedResult } from "../repositories/idempotency.repository.js";
import { getOrganizationById } from "../repositories/organization.repository.js";
import { conditionalPut } from "../repositories/transaction.js";
import {
  managementActor,
  managementAudit,
  managementCommit,
  managementList,
  managementPartition,
  mutationScope,
  notFound,
  conflict,
  replaceVersioned,
} from "../repositories/management.repository.js";
import { HttpError, DatabaseOperationError } from "../utils/errors.js";
import {
  authorizeLocation,
  resolveSubmittedLocation,
  consumeResolution,
  type ResolvedLocation,
} from "./location.service.js";

export function organizationManagementDto(org: Organization) {
  return {
    id: org.id,
    type: org.type,
    name: org.name,
    publicAddress: org.publicAddress,
    active: org.active,
    version: org.version,
    createdAt: org.createdAt,
    updatedAt: org.updatedAt,
    locationPrivacy: org.locationPrivacy ?? "UNREVIEWED",
    locationSource: org.locationSource ?? "LEGACY_UNKNOWN",
    ...(org.latitude === undefined
      ? {}
      : { latitude: org.latitude, longitude: org.longitude }),
  };
}
export async function organizationDetails(actor: Actor, id: string) {
  await managementActor(actor);
  const org = await getOrganizationById(id);
  if (!org) throw notFound();
  return organizationManagementDto(org);
}
export async function organizationManagementList(
  actor: Actor,
  query: { limit: number; cursor?: string },
  type?: "CENTRE" | "SHELTER",
) {
  const result = await managementList(actor, "ORG", query, type ?? "ALL");
  const rows = result.items.map((raw) => {
    const parsed = organizationSchema.safeParse(raw);
    if (!parsed.success || parsed.data.campaignId !== actor.campaignId)
      throw new DatabaseOperationError();
    return parsed.data;
  });
  return {
    data: rows
      .filter((org) => !type || org.type === type)
      .map(organizationManagementDto),
    nextCursor: result.nextCursor,
  };
}
export async function saveOrganization(
  actor: Actor,
  id: string | undefined,
  raw: unknown,
  key: unknown,
  requestId: string,
) {
  await managementActor(actor);
  const body = id
    ? validateRequest(editOrganizationSchema, raw)
    : validateRequest(createOrganizationSchema, raw);
  const scope = mutationScope(
    actor,
    id ? "PATCH /organizations/{id}" : "POST /organizations",
    id ?? "new",
    body,
    key,
  );
  const replay = await readCommittedResult(
    scope,
    managementMutationSchema,
    id ? 200 : 201,
  );
  if (replay) return replay;
  const old = id ? await getOrganizationById(id) : null;
  if (id && !old) throw notFound();
  if (
    old &&
    (!("expectedVersion" in body) || body.expectedVersion !== old.version)
  )
    throw conflict();
  const configuration = "location" in body ? body : null;
  let resolved: ResolvedLocation | undefined;
  if (configuration?.location.mode === "MAPBOX") {
    if (old?.active) throw conflict();
    const context = await authorizeLocation(actor, {
      type: old?.type ?? ("type" in body ? body.type : undefined),
      ...(old ? { organizationId: old.id, expectedVersion: old.version } : {}),
      locationPrivacy: configuration.locationPrivacy,
      confirmPublicDisclosure: configuration.confirmPublicDisclosure,
    });
    resolved = await resolveSubmittedLocation(
      actor,
      context,
      configuration.location.ticket,
      requestId,
    );
    if (resolved.operation.stage === "COMMITTED") {
      if (resolved.operation.submissionHash !== scope.requestHash)
        throw conflict();
      return {
        data: {
          id: resolved.operation.organizationId!,
          version: resolved.operation.organizationVersion!,
          active: false,
        },
        statusCode: id ? 200 : 201,
      };
    }
  }
  const coordinates = resolved
    ? {
        latitude: resolved.location.latitude,
        longitude: resolved.location.longitude,
      }
    : configuration?.location.mode === "MANUAL"
      ? configuration.location.coordinates
      : old?.latitude === undefined
        ? null
        : { latitude: old.latitude, longitude: old.longitude! };
  const address =
    resolved?.location.publicAddress ??
    (configuration?.location.mode === "MANUAL"
      ? configuration.location.publicAddress
      : old!.publicAddress);
  const privacy = configuration?.locationPrivacy ?? old?.locationPrivacy;
  const locationChanged =
    old &&
    (old.publicAddress !== address ||
      old.latitude !== coordinates?.latitude ||
      old.longitude !== coordinates?.longitude ||
      old.locationPrivacy !== privacy);
  // No active location movement without the separately approved lifecycle safeguard.
  if (old?.active && locationChanged)
    throw new HttpError(
      409,
      "LOCATION_REVIEW_REQUIRED",
      "Location changes for active organizations await the lifecycle concurrency review.",
    );
  if (old?.locationPrivacy === "DEMONSTRATION" && privacy !== "DEMONSTRATION")
    throw conflict();
  const now = new Date().toISOString();
  const orgId = id ?? randomUUID();
  const next = organizationSchema.parse({
    PK: managementPartition("ORG"),
    SK: orgId,
    entityType: "ORGANIZATION",
    id: orgId,
    campaignId: actor.campaignId,
    type: old?.type ?? ("type" in body ? body.type : undefined),
    name: body.name,
    publicAddress: address,
    active: old?.active ?? false,
    version: (old?.version ?? 0) + 1,
    createdAt: old?.createdAt ?? now,
    updatedAt: now,
    locationPrivacy: privacy,
    ...(configuration
      ? {
          locationSource: resolved ? "MAPBOX" : "MANUAL",
          ...(resolved
            ? { geocodingProvenance: resolved.location.provenance }
            : {}),
          locationReviewedBy: actor.userId,
          locationReviewedAt: now,
        }
      : {
          locationSource: old?.locationSource,
          locationReviewedBy: old?.locationReviewedBy,
          locationReviewedAt: old?.locationReviewedAt,
          geocodingProvenance: old?.geocodingProvenance,
        }),
    ...(coordinates ?? {}),
  });
  const data = { id: orgId, version: next.version, active: next.active };
  return managementCommit(
    actor,
    scope,
    managementMutationSchema,
    id ? 200 : 201,
    data,
    [
      ...(resolved
        ? [consumeResolution(resolved, orgId, next.version, scope.requestHash)]
        : []),
      old ? replaceVersioned(next, old.version) : conditionalPut(next),
      managementAudit(
        actor,
        orgId,
        id ? "ORGANIZATION_UPDATED" : "ORGANIZATION_CREATED",
        requestId,
        now,
      ),
    ],
    {
      scopes: old ? [organizationScope(orgId)] : [],
      createScopes: old ? [] : [organizationScope(orgId)],
    },
  );
}
