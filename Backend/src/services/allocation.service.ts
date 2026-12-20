import { organizationScope } from "../repositories/lifecycle.repository.js";
import { deliveryLocationDto } from "../repositories/organization-map.repository.js";
import { randomUUID } from "node:crypto";
import { getEnvironment } from "../config/env.js";
import {
  planAllocations,
  PlannerLimitError,
} from "../algorithms/allocation.js";
import { requirementQuantities } from "../lib/requirement-quantities.js";
import {
  cancelDeliverySchema,
  confirmAllocationSchema,
  deliveryDtoSchema,
  deliverySchema,
  generateAllocationSchema,
  toDeliveryDto,
} from "../schemas/delivery.js";
import {
  assertAdmin,
  deliveryPartition,
  getDelivery,
  prepareDeliveryCancellation,
} from "../repositories/delivery.repository.js";
import {
  loadAllocationInputs,
  plannerLimitFailure,
} from "../repositories/allocation-input.repository.js";
import {
  getActorProfile,
  prepareActorCheck,
} from "../repositories/profile.repository.js";
import {
  activeOrganizationCheck,
  getOrganizationById,
} from "../repositories/organization.repository.js";
import { getRequirementRecord } from "../repositories/requirement.repository.js";
import { getInventory } from "../repositories/inventory.repository.js";
import {
  prepareCommitment,
  prepareReservation,
} from "../repositories/allocation-write.repository.js";
import { prepareAllocationAudit } from "../repositories/audit.repository.js";
import {
  prepareIdempotencyResult,
  readCommittedResult,
  type IdempotencyScope,
} from "../repositories/idempotency.repository.js";
import {
  commitTransaction,
  conditionalPut,
  transactionCancellationCodes,
} from "../repositories/transaction.js";
import {
  idempotencyKeySchema,
  requestHash,
  routeHash,
} from "../utils/idempotency.js";
import { invalidRequest, validateRequest } from "../utils/request.js";
import { databaseFailure, isTemporaryFailure } from "../utils/database.js";
import {
  dependencyUnavailable,
  forbidden,
  HttpError,
} from "../utils/errors.js";
import type { Actor } from "../types/profile.js";

async function currentAdmin(actor: Actor) {
  assertAdmin(actor);
  const profile = await getActorProfile(actor);
  if (
    !profile ||
    !profile.active ||
    profile.role !== "ADMIN" ||
    profile.campaignId !== actor.campaignId
  )
    throw forbidden();
  return profile;
}
export async function generateAllocations(actor: Actor, raw: unknown) {
  await currentAdmin(actor);
  const filter = validateRequest(generateAllocationSchema, raw);
  const inputs = await loadAllocationInputs();
  try {
    const plan = planAllocations({ ...inputs, ...filter });
    const organizations = new Map(
      inputs.organizations.map((org) => [org.id, org]),
    );
    return {
      ...plan,
      proposals: filter.includeLocations
        ? plan.proposals.map((row) => ({
            ...row,
            centre: deliveryLocationDto(organizations.get(row.centreId)!),
            shelter: deliveryLocationDto(organizations.get(row.shelterId)!),
          }))
        : plan.proposals,
      generatedAt: new Date().toISOString(),
    };
  } catch (error) {
    if (error instanceof PlannerLimitError) throw plannerLimitFailure();
    throw error;
  }
}
const conflict = (
  code = "STALE_VERSION",
  message = "The allocation inputs changed. Refresh and generate a new preview.",
) => new HttpError(409, code, message);
async function mutate(
  actor: Actor,
  raw: unknown,
  key: string | undefined,
  requestId: string,
  target?: string,
) {
  assertAdmin(actor);
  const confirmation =
    target === undefined
      ? validateRequest(confirmAllocationSchema, raw)
      : undefined;
  const cancellation =
    target !== undefined
      ? validateRequest(cancelDeliverySchema, raw)
      : undefined;
  const parsedKey = idempotencyKeySchema.safeParse(key);
  if (!parsedKey.success) throw invalidRequest();
  const scope: IdempotencyScope = {
    sub: actor.userId,
    key: parsedKey.data,
    requestHash: requestHash(confirmation ?? cancellation!),
    routeHash: routeHash(
      actor.campaignId,
      "POST",
      confirmation ? "/allocations/confirm" : "/deliveries/{id}/cancel",
      target,
    ),
  };
  const statusCode = confirmation ? 201 : 200,
    id = target ?? randomUUID();
  const authoritative = async () => {
    const delivery =
      target === undefined ? undefined : await getDelivery(target);
    if (
      delivery &&
      (delivery.version !== cancellation!.expectedVersion ||
        delivery.version === Number.MAX_SAFE_INTEGER)
    )
      throw conflict();
    if (
      delivery &&
      (delivery.state !== "AVAILABLE" || delivery.volunteerId !== undefined)
    )
      throw conflict(
        "INVALID_TRANSITION",
        "Only available, unclaimed tasks can be cancelled.",
      );
    const requirement = await getRequirementRecord(
      actor,
      confirmation?.requirementId ?? delivery!.requirementId,
    );
    const centreId = confirmation?.centreId ?? delivery!.centreId;
    if (
      delivery &&
      (delivery.shelterId !== requirement.shelterId ||
        delivery.category !== requirement.category)
    )
      throw conflict("REQUIREMENT_CHANGED");
    const [centre, shelter, inventory] = await Promise.all([
      getOrganizationById(centreId),
      getOrganizationById(requirement.shelterId),
      getInventory(centreId, requirement.category),
    ]);
    // Cancellation permits registered inactive organizations; their observed state is fenced at commit.
    if (
      !centre ||
      !shelter ||
      centre.type !== "CENTRE" ||
      shelter.type !== "SHELTER" ||
      centre.id === shelter.id ||
      centre.campaignId !== actor.campaignId ||
      shelter.campaignId !== actor.campaignId ||
      (confirmation && (!centre.active || !shelter.active))
    )
      throw forbidden();
    if (!inventory)
      throw conflict(
        "INSUFFICIENT_STOCK",
        "Required inventory is unavailable. Refresh before replanning.",
      );
    if (
      confirmation &&
      (inventory.version !== confirmation.expectedInventoryVersion ||
        requirement.version !== confirmation.expectedRequirementVersion)
    )
      throw conflict();
    if (
      [inventory.version, requirement.version].some(
        (v) => v === Number.MAX_SAFE_INTEGER,
      )
    )
      throw conflict();
    const quantity = confirmation?.quantity ?? delivery!.quantity;
    if (confirmation) {
      if (inventory.available < quantity)
        throw conflict(
          "INSUFFICIENT_STOCK",
          "Available stock is below the reviewed quantity. Generate a new preview.",
        );
      if (
        requirement.status === "CANCELLED" ||
        requirementQuantities(requirement).unallocatedNeed < quantity
      )
        throw conflict(
          "REQUIREMENT_CHANGED",
          "The requirement no longer needs the reviewed quantity. Generate a new preview.",
        );
    } else if (
      inventory.reserved < quantity ||
      requirement.activeAllocatedQty < quantity
    )
      throw conflict(
        "QUANTITY_MISMATCH",
        "Reserved stock or active commitments cannot support this release. Contact your coordinator.",
      );
    return {
      delivery,
      requirement,
      centreId,
      centre,
      shelter,
      inventory,
      quantity,
    };
  };
  for (let attempt = 0; attempt < 2; attempt++) {
    const profile = await currentAdmin(actor);
    // Authorization precedes replay; committed results precede stale business checks.
    const replay = await readCommittedResult(
      scope,
      deliveryDtoSchema,
      statusCode,
    );
    if (replay) return replay;
    const {
      delivery,
      requirement,
      centreId,
      centre,
      shelter,
      inventory,
      quantity,
    } = await authoritative();
    const now = new Date().toISOString();
    const next = deliverySchema.parse(
      delivery
        ? {
            ...delivery,
            state: "CANCELLED",
            version: delivery.version + 1,
            updatedAt: now,
            cancelledAt: now,
          }
        : {
            PK: deliveryPartition(),
            SK: id,
            entityType: "DELIVERY",
            id,
            campaignId: getEnvironment().CAMPAIGN_ID,
            centreId,
            shelterId: requirement.shelterId,
            requirementId: requirement.id,
            category: requirement.category,
            quantity,
            state: "AVAILABLE",
            version: 1,
            createdAt: now,
            updatedAt: now,
          },
    );
    const data = toDeliveryDto(next),
      delta = confirmation ? quantity : -quantity;
    try {
      await commitTransaction(
        [
          prepareActorCheck(profile, actor),
          activeOrganizationCheck(centre, "CENTRE", !!confirmation),
          activeOrganizationCheck(shelter, "SHELTER", !!confirmation),
          prepareReservation(inventory, delta, now),
          prepareCommitment(requirement, delta, now),
          delivery
            ? prepareDeliveryCancellation(delivery, now)
            : conditionalPut(next),
          prepareAllocationAudit(
            actor,
            id,
            requestId,
            now,
            {
              centreId,
              shelterId: requirement.shelterId,
              requirementId: requirement.id,
              category: requirement.category,
              quantity,
              toState: confirmation ? "AVAILABLE" : "CANCELLED",
            },
            confirmation ? "ALLOCATION_CONFIRMED" : "DELIVERY_CANCELLED",
          ),
          prepareIdempotencyResult(scope, data, now, statusCode),
        ],
        {
          scopes: [organizationScope(centre.id), organizationScope(shelter.id)],
        },
      );
      return { statusCode, data };
    } catch (error) {
      await currentAdmin(actor);
      const winner = await readCommittedResult(
        scope,
        deliveryDtoSchema,
        statusCode,
      );
      if (winner) return winner;
      const codes = transactionCancellationCodes(error);
      if (codes.slice(0, 6).includes("ConditionalCheckFailed")) {
        await authoritative();
        throw conflict();
      }
      const temporary =
        isTemporaryFailure(error) ||
        codes.some((code) =>
          [
            "TransactionConflict",
            "ProvisionedThroughputExceeded",
            "ThrottlingError",
          ].includes(code),
        );
      if (temporary && attempt === 0) {
        await new Promise((resolve) =>
          setTimeout(resolve, 20 + Math.floor(Math.random() * 20)),
        );
        continue;
      }
      if (temporary || codes.length) throw dependencyUnavailable();
      throw databaseFailure(error, "TransactWriteItems");
    }
  }
  throw dependencyUnavailable();
}
export const confirmAllocation = (
  actor: Actor,
  raw: unknown,
  key: string | undefined,
  requestId: string,
) => mutate(actor, raw, key, requestId);
export const cancelDelivery = (
  actor: Actor,
  id: string,
  raw: unknown,
  key: string | undefined,
  requestId: string,
) => mutate(actor, raw, key, requestId, id);
