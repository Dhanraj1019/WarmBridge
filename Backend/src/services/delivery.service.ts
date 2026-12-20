import {
  organizationScope,
  userScope,
} from "../repositories/lifecycle.repository.js";
import { getEnvironment } from "../config/env.js";
import { getDelivery } from "../repositories/delivery.repository.js";
import {
  getActorProfile,
  prepareActorCheck,
} from "../repositories/profile.repository.js";
import {
  getOrganizationById,
  activeOrganizationCheck,
} from "../repositories/organization.repository.js";
import { getInventory } from "../repositories/inventory.repository.js";
import { getRequirementRecord } from "../repositories/requirement.repository.js";
import {
  prepareDeliveryTransition,
  prepareTransportStock,
  prepareVerifiedRequirement,
} from "../repositories/delivery-write.repository.js";
import { prepareDeliveryAudit } from "../repositories/audit.repository.js";
import {
  readCommittedResult,
  prepareIdempotencyResult,
  type IdempotencyScope,
} from "../repositories/idempotency.repository.js";
import {
  commitTransaction,
  transactionCancellationCodes,
} from "../repositories/transaction.js";
import {
  cancelDeliverySchema,
  deliveryCountSchema,
  verifyDeliverySchema,
  deliveryDtoSchema,
  toDeliveryDto,
} from "../schemas/delivery.js";
import {
  idempotencyKeySchema,
  requestHash,
  routeHash,
} from "../utils/idempotency.js";
import { validateRequest, invalidRequest } from "../utils/request.js";
import { databaseFailure, isTemporaryFailure } from "../utils/database.js";
import {
  dependencyUnavailable,
  forbidden,
  HttpError,
} from "../utils/errors.js";
import type { Actor } from "../types/profile.js";
import type {
  DeliveryAction,
  DeliveryActionRequest,
} from "../types/allocations.js";
const expectedRole = {
  claim: "VOLUNTEER",
  release: "VOLUNTEER",
  pickup: "CENTRE_MANAGER",
  arrive: "VOLUNTEER",
  verify: "SHELTER_MANAGER",
} as const;
const fromState = {
  claim: "AVAILABLE",
  release: "ASSIGNED",
  pickup: "ASSIGNED",
  arrive: "IN_TRANSIT",
  verify: "AWAITING_VERIFICATION",
} as const;
const auditActions = {
  claim: "DELIVERY_CLAIMED",
  release: "DELIVERY_RELEASED",
  pickup: "DELIVERY_PICKED_UP",
  arrive: "DELIVERY_ARRIVED",
  verify: "DELIVERY_VERIFIED",
} as const;
const conflict = (
  code = "STALE_VERSION",
  message = "This delivery or its related records changed. Refresh and review before trying again.",
) => new HttpError(409, code, message);
export async function transitionDelivery(
  actor: Actor,
  id: string,
  action: DeliveryAction,
  raw: unknown,
  key: string | undefined,
  requestId: string,
) {
  if (
    !actor.active ||
    actor.campaignId !== getEnvironment().CAMPAIGN_ID ||
    actor.role !== expectedRole[action]
  )
    throw forbidden();
  const body: DeliveryActionRequest = validateRequest(
    action === "verify"
      ? verifyDeliverySchema
      : action === "pickup"
        ? deliveryCountSchema
        : cancelDeliverySchema,
    raw,
  );
  const parsedKey = idempotencyKeySchema.safeParse(key);
  if (!parsedKey.success) throw invalidRequest();
  const scope: IdempotencyScope = {
    sub: actor.userId,
    key: parsedKey.data,
    requestHash: requestHash(body),
    routeHash: routeHash(
      actor.campaignId,
      "POST",
      `/deliveries/{id}/${action}`,
      id,
    ),
  };
  const authorize = async () => {
    const profile = await getActorProfile(actor);
    if (
      !profile ||
      !profile.active ||
      profile.role !== expectedRole[action] ||
      profile.campaignId !== actor.campaignId ||
      profile.organizationId !== actor.organizationId
    )
      throw forbidden();
    const delivery = await getDelivery(id);
    if (
      (actor.role === "CENTRE_MANAGER" &&
        delivery.centreId !== actor.organizationId) ||
      (actor.role === "SHELTER_MANAGER" &&
        delivery.shelterId !== actor.organizationId)
    )
      throw new HttpError(404, "NOT_FOUND", "Delivery not found.");
    if (actor.role === "CENTRE_MANAGER" || actor.role === "SHELTER_MANAGER") {
      const organization = await getOrganizationById(actor.organizationId);
      if (
        !organization ||
        !organization.active ||
        organization.type !==
          (actor.role === "CENTRE_MANAGER" ? "CENTRE" : "SHELTER")
      )
        throw forbidden();
    }
    return { profile, delivery };
  };
  const currentState = async (
    delivery: Awaited<ReturnType<typeof getDelivery>>,
  ) => {
    if (
      action !== "claim" &&
      actor.role === "VOLUNTEER" &&
      delivery.volunteerId !== actor.userId
    )
      throw new HttpError(404, "NOT_FOUND", "Delivery not found.");
    if (
      action === "claim" &&
      (delivery.state === "ASSIGNED" || delivery.volunteerId !== undefined)
    )
      throw conflict(
        "DELIVERY_ALREADY_CLAIMED",
        "This delivery is no longer available to claim. Refresh available tasks.",
      );
    if (
      delivery.state !== fromState[action] ||
      (action !== "claim" && delivery.volunteerId === undefined)
    )
      throw conflict(
        "INVALID_TRANSITION",
        "This action is unavailable in the current delivery state.",
      );
    if (
      delivery.version !== body.expectedVersion ||
      delivery.version === Number.MAX_SAFE_INTEGER
    )
      throw conflict();
    if (
      action === "pickup" &&
      typeof body.actualQuantity === "number" &&
      body.actualQuantity !== delivery.quantity
    ) {
      console.info(
        JSON.stringify({
          action: `delivery.${action}`,
          result: "rejected",
          reason: "QUANTITY_MISMATCH",
          requestId,
        }),
      );
      throw conflict(
        "QUANTITY_MISMATCH",
        "The physical count must exactly match this delivery. No stock changed. Contact your coordinator to resolve the discrepancy.",
      );
    }
    if (action === "verify" && typeof body.actualQuantity === "number") {
      if (body.actualQuantity > delivery.quantity) throw invalidRequest();
      if (
        body.actualQuantity < delivery.quantity &&
        !("discrepancyReason" in body && body.discrepancyReason)
      )
        throw invalidRequest();
    }
    const [centre, shelter] = await Promise.all([
      getOrganizationById(delivery.centreId),
      getOrganizationById(delivery.shelterId),
    ]);
    if (
      !centre ||
      !shelter ||
      centre.type !== "CENTRE" ||
      shelter.type !== "SHELTER" ||
      centre.id === shelter.id ||
      (action !== "release" && (!centre.active || !shelter.active))
    )
      throw forbidden();
    const inventory =
      action === "pickup" || action === "verify"
        ? await getInventory(delivery.centreId, delivery.category)
        : undefined;
    if (
      (action === "pickup" || action === "verify") &&
      (!inventory ||
        (action === "pickup" ? inventory.reserved : inventory.inTransit) <
          delivery.quantity)
    )
      throw conflict(
        "QUANTITY_MISMATCH",
        "The current stock counters cannot support this transition. Contact your coordinator.",
      );
    const requirement =
      action === "verify"
        ? await getRequirementRecord(actor, delivery.requirementId)
        : undefined;
    if (
      requirement &&
      (requirement.shelterId !== delivery.shelterId ||
        requirement.category !== delivery.category ||
        requirement.activeAllocatedQty < delivery.quantity ||
        !Number.isSafeInteger(
          requirement.deliveredQty + (body.actualQuantity ?? delivery.quantity),
        ))
    )
      throw conflict(
        "QUANTITY_MISMATCH",
        "The current requirement cannot support this verification. Contact your coordinator.",
      );
    if (
      inventory?.version === Number.MAX_SAFE_INTEGER ||
      requirement?.version === Number.MAX_SAFE_INTEGER
    )
      throw conflict();
    return { centre, shelter, inventory, requirement };
  };
  for (let attempt = 0; attempt < 2; attempt++) {
    const { profile, delivery } = await authorize();
    // Current role/scope precedes replay. A released task's original result stays replayable.
    const replay = await readCommittedResult(scope, deliveryDtoSchema, 200);
    if (replay) return replay;
    const { centre, shelter, inventory, requirement } =
      await currentState(delivery);
    const now = new Date().toISOString(),
      transition = prepareDeliveryTransition(
        delivery,
        action,
        actor.userId,
        now,
        action === "verify" && typeof body.actualQuantity === "number"
          ? {
              actualQuantity: body.actualQuantity,
              discrepancyReason: body.discrepancyReason,
            }
          : undefined,
      ),
      data = toDeliveryDto(transition.next);
    try {
      await commitTransaction(
        [
          prepareActorCheck(profile, actor),
          activeOrganizationCheck(centre, "CENTRE", action !== "release"),
          activeOrganizationCheck(shelter, "SHELTER", action !== "release"),
          transition.item,
          ...(inventory
            ? [
                prepareTransportStock(
                  inventory,
                  delivery.quantity,
                  action === "verify",
                  now,
                  typeof body.actualQuantity === "number"
                    ? body.actualQuantity
                    : delivery.quantity,
                ),
              ]
            : []),
          ...(requirement
            ? [
                prepareVerifiedRequirement(
                  requirement,
                  delivery.quantity,
                  now,
                  typeof body.actualQuantity === "number"
                    ? body.actualQuantity
                    : delivery.quantity,
                ),
              ]
            : []),
          prepareDeliveryAudit(
            actor,
            id,
            requestId,
            now,
            {
              centreId: delivery.centreId,
              shelterId: delivery.shelterId,
              requirementId: delivery.requirementId,
              category: delivery.category,
              quantity: delivery.quantity,
              ...(action === "verify" && typeof body.actualQuantity === "number"
                ? {
                    actualReceivedQty: body.actualQuantity,
                    missingQty: delivery.quantity - body.actualQuantity,
                  }
                : {}),
              fromState: delivery.state,
              toState: transition.next.state,
            },
            auditActions[action],
          ),
          prepareIdempotencyResult(scope, data, now, 200),
        ],
        {
          scopes: [
            organizationScope(delivery.centreId),
            organizationScope(delivery.shelterId),
            ...(action === "claim"
              ? [userScope(actor.userId)]
              : delivery.volunteerId
                ? [userScope(delivery.volunteerId)]
                : []),
          ],
        },
      );
      return { statusCode: 200, data };
    } catch (error) {
      const fresh = await authorize();
      const winner = await readCommittedResult(scope, deliveryDtoSchema, 200);
      if (winner) return winner;
      const codes = transactionCancellationCodes(error),
        businessItems = 4 + (inventory ? 1 : 0) + (requirement ? 1 : 0);
      if (codes.slice(0, businessItems).includes("ConditionalCheckFailed")) {
        await currentState(fresh.delivery);
        throw conflict();
      }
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
