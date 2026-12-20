import {
  organizationScope,
  userScope,
} from "../repositories/lifecycle.repository.js";
import {
  assertAdmin,
  getDelivery,
} from "../repositories/delivery.repository.js";
import { getInventory } from "../repositories/inventory.repository.js";
import {
  getActorProfile,
  prepareActorCheck,
} from "../repositories/profile.repository.js";
import { prepareDiscrepancyResolution } from "../repositories/discrepancy-write.repository.js";
import { prepareDeliveryAudit } from "../repositories/audit.repository.js";
import {
  readCommittedResult,
  prepareIdempotencyResult,
} from "../repositories/idempotency.repository.js";
import {
  commitTransaction,
  transactionCancellationCodes,
} from "../repositories/transaction.js";
import {
  deliveryDtoSchema,
  resolveDiscrepancySchema,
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
const conflict = () =>
  new HttpError(
    409,
    "STALE_VERSION",
    "This discrepancy or inventory changed. Refresh and review again.",
  );

export async function resolveDiscrepancy(
  actor: Actor,
  id: string,
  raw: unknown,
  key: string | undefined,
  requestId: string,
) {
  assertAdmin(actor);
  const body = validateRequest(resolveDiscrepancySchema, raw);
  const parsedKey = idempotencyKeySchema.safeParse(key);
  if (!parsedKey.success) throw invalidRequest();
  const scope = {
    sub: actor.userId,
    key: parsedKey.data,
    requestHash: requestHash(body),
    routeHash: routeHash(
      actor.campaignId,
      "POST",
      "/deliveries/{id}/resolve-discrepancy",
      id,
    ),
  };
  const authorize = async () => {
    const profile = await getActorProfile(actor);
    if (
      !profile ||
      !profile.active ||
      profile.role !== "ADMIN" ||
      profile.campaignId !== actor.campaignId
    )
      throw forbidden();
    const delivery = await getDelivery(id);
    return { profile, delivery };
  };
  for (let attempt = 0; attempt < 2; attempt++) {
    const { profile, delivery } = await authorize();
    const replay = await readCommittedResult(scope, deliveryDtoSchema, 200);
    if (replay) return replay;
    if (
      delivery.version !== body.expectedVersion ||
      delivery.state !== "VERIFIED" ||
      delivery.discrepancyStatus !== "PENDING_REVIEW" ||
      !delivery.missingQty ||
      delivery.version === Number.MAX_SAFE_INTEGER
    )
      throw conflict();
    const inventory = await getInventory(delivery.centreId, delivery.category);
    if (
      !inventory ||
      inventory.unaccountedQty < delivery.missingQty ||
      inventory.version === Number.MAX_SAFE_INTEGER ||
      !Number.isSafeInteger(inventory.writtenOffTotal + delivery.missingQty)
    )
      throw conflict();
    const now = new Date().toISOString();
    const resolution = prepareDiscrepancyResolution(
      delivery,
      inventory,
      actor.userId,
      body.resolutionNotes,
      now,
    );
    const next = resolution.next;
    const data = toDeliveryDto(next, true);
    try {
      await commitTransaction(
        [
          prepareActorCheck(profile, actor),
          ...resolution.items,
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
              actualReceivedQty: delivery.actualReceivedQty!,
              missingQty: delivery.missingQty,
              fromState: "VERIFIED",
              toState: "VERIFIED",
            },
            "DISCREPANCY_WRITTEN_OFF",
          ),
          prepareIdempotencyResult(scope, data, now, 200),
        ],
        {
          scopes: [
            organizationScope(delivery.centreId),
            organizationScope(delivery.shelterId),
            ...(delivery.volunteerId ? [userScope(delivery.volunteerId)] : []),
          ],
        },
      );
      return { statusCode: 200, data };
    } catch (error) {
      await authorize();
      const winner = await readCommittedResult(scope, deliveryDtoSchema, 200);
      if (winner) return winner;
      const codes = transactionCancellationCodes(error);
      if (codes.includes("ConditionalCheckFailed")) throw conflict();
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
