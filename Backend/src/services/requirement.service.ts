import { organizationScope } from "../repositories/lifecycle.repository.js";
import { randomUUID } from "node:crypto";
import { getEnvironment } from "../config/env.js";
import { requirementQuantities } from "../lib/requirement-quantities.js";
import {
  createRequirementSchema,
  updateRequirementSchema,
  requirementDtoSchema,
  requirementSchema,
  toRequirementDto,
} from "../schemas/requirement.js";
import {
  getRequirementRecord,
  getAssignedShelter,
  prepareRequirementCreation,
  prepareRequirementUpdate,
  requirementPartition,
} from "../repositories/requirement.repository.js";
import { activeOrganizationCheck } from "../repositories/organization.repository.js";
import {
  getActorProfile,
  prepareActorCheck,
} from "../repositories/profile.repository.js";
import { prepareRequirementAudit } from "../repositories/audit.repository.js";
import {
  prepareIdempotencyResult,
  readCommittedResult,
  type IdempotencyScope,
} from "../repositories/idempotency.repository.js";
import {
  commitTransaction,
  transactionCancellationCodes,
} from "../repositories/transaction.js";
import {
  idempotencyKeySchema,
  requestHash,
  routeHash,
} from "../utils/idempotency.js";
import { databaseFailure, isTemporaryFailure } from "../utils/database.js";
import {
  dependencyUnavailable,
  forbidden,
  HttpError,
} from "../utils/errors.js";
import { invalidRequest, validateRequest } from "../utils/request.js";
import type { Actor } from "../types/profile.js";
async function mutate(
  actor: Actor,
  raw: unknown,
  key: string | undefined,
  requestId: string,
  target?: string,
) {
  if (
    !actor.active ||
    actor.role !== "SHELTER_MANAGER" ||
    actor.campaignId !== getEnvironment().CAMPAIGN_ID
  )
    throw forbidden();
  const create =
    target === undefined
      ? validateRequest(createRequirementSchema, raw)
      : undefined;
  const update =
    target !== undefined
      ? validateRequest(updateRequirementSchema, raw)
      : undefined;
  const parsedKey = idempotencyKeySchema.safeParse(key);
  if (!parsedKey.success) throw invalidRequest();
  const scope: IdempotencyScope = {
    sub: actor.userId,
    key: parsedKey.data,
    requestHash: requestHash(create ?? update!),
    routeHash: routeHash(
      actor.campaignId,
      create ? "POST" : "PATCH",
      create ? "/requirements" : "/requirements/{id}",
      target,
    ),
  };
  const statusCode = create ? 201 : 200;
  const authorize = async () => {
    const profile = await getActorProfile(actor);
    if (
      !profile ||
      !profile.active ||
      profile.role !== "SHELTER_MANAGER" ||
      profile.organizationId !== actor.organizationId ||
      profile.campaignId !== actor.campaignId
    )
      throw forbidden();
    const org = await getAssignedShelter(actor);
    const current =
      target === undefined
        ? undefined
        : await getRequirementRecord(actor, target);
    return { profile, org, current };
  };
  const checkVersion = (
    current: Awaited<ReturnType<typeof authorize>>["current"],
  ) => {
    if (
      current &&
      (current.version !== update!.expectedVersion ||
        current.version === Number.MAX_SAFE_INTEGER)
    )
      throw new HttpError(
        409,
        "STALE_VERSION",
        "The requirement changed. Refresh and review the current values.",
      );
  };
  const id = target ?? randomUUID();
  for (let attempt = 0; attempt < 2; attempt++) {
    const { profile, org, current } = await authorize();
    const replay = await readCommittedResult(
      scope,
      requirementDtoSchema,
      statusCode,
    );
    if (replay) return replay;
    checkVersion(current);
    const now = new Date().toISOString();
    const candidate = create
      ? {
          PK: requirementPartition(),
          SK: id,
          entityType: "REQUIREMENT",
          id,
          campaignId: actor.campaignId,
          shelterId: org.id,
          ...create,
          activeAllocatedQty: 0,
          deliveredQty: 0,
          status: "OPEN",
          version: 1,
          createdAt: now,
          updatedAt: now,
        }
      : {
          ...current!,
          ...update,
          version: current!.version + 1,
          updatedAt: now,
        };
    // expectedVersion is a precondition, never a stored entity attribute.
    if ("expectedVersion" in candidate) delete candidate.expectedVersion;
    if (candidate.reason === "") delete candidate.reason;
    try {
      candidate.status = requirementQuantities(candidate).status;
    } catch {
      throw new HttpError(
        409,
        "QUANTITY_MISMATCH",
        "The resulting commitment quantity exceeds the supported limit. Contact your coordinator.",
      );
    }
    const next = requirementSchema.parse(candidate),
      data = toRequirementDto(next);
    try {
      await commitTransaction(
        [
          prepareActorCheck(profile, actor),
          activeOrganizationCheck(org, "SHELTER"),
          current
            ? prepareRequirementUpdate(current, next)
            : prepareRequirementCreation(next),
          prepareRequirementAudit(
            actor,
            id,
            requestId,
            now,
            {
              shelterId: org.id,
              category: next.category,
              requestedQty: next.requestedQty,
              ...(current
                ? { previousRequestedQty: current.requestedQty }
                : {}),
              urgency: next.urgency,
              toStatus: next.status,
            },
            create ? "REQUIREMENT_CREATED" : "REQUIREMENT_UPDATED",
          ),
          prepareIdempotencyResult(scope, data, now, statusCode),
        ],
        { scopes: [organizationScope(org.id)] },
      );
      return { statusCode, data };
    } catch (error) {
      const fresh = await authorize();
      const winner = await readCommittedResult(
        scope,
        requirementDtoSchema,
        statusCode,
      );
      if (winner) return winner;
      checkVersion(fresh.current);
      const codes = transactionCancellationCodes(error);
      if (codes.slice(0, 3).includes("ConditionalCheckFailed"))
        throw new HttpError(
          409,
          "STALE_VERSION",
          "Authorization or requirement changed. Refresh before trying again.",
        );
      const transient =
        isTemporaryFailure(error) ||
        codes.some((code) =>
          [
            "TransactionConflict",
            "ProvisionedThroughputExceeded",
            "ThrottlingError",
          ].includes(code),
        );
      if (transient && attempt === 0) {
        await new Promise((resolve) =>
          setTimeout(resolve, 20 + Math.floor(Math.random() * 20)),
        );
        continue;
      }
      if (transient || codes.length) throw dependencyUnavailable();
      throw databaseFailure(error, "TransactWriteItems");
    }
  }
  throw dependencyUnavailable();
}
export const createRequirement = (
  actor: Actor,
  body: unknown,
  key: string | undefined,
  requestId: string,
) => mutate(actor, body, key, requestId);
export const updateRequirement = (
  actor: Actor,
  id: string,
  body: unknown,
  key: string | undefined,
  requestId: string,
) => mutate(actor, body, key, requestId, id);
