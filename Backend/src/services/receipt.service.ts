import { organizationScope } from "../repositories/lifecycle.repository.js";
import { randomUUID } from "node:crypto";
import { getEnvironment } from "../config/env.js";
import {
  getActorProfile,
  prepareActorCheck,
} from "../repositories/profile.repository.js";
import {
  activeCentreCheck,
  getOrganizationById,
} from "../repositories/organization.repository.js";
import {
  donationPartition,
  getDonationRecordById,
  prepareDonationCreation,
  prepareDonationTransition,
} from "../repositories/donation.repository.js";
import {
  getInventory,
  prepareStockIncrease,
} from "../repositories/inventory.repository.js";
import { prepareDonationAudit } from "../repositories/audit.repository.js";
import {
  prepareIdempotencyResult,
  readCommittedResult,
  type IdempotencyScope,
} from "../repositories/idempotency.repository.js";
import {
  commitTransaction,
  transactionCancellationCodes,
  type TransactionItem,
} from "../repositories/transaction.js";
import {
  cancelPledgeSchema,
  donationDtoSchema,
  donationSchema,
  receivePledgeSchema,
  toDonationDto,
  walkInSchema,
} from "../schemas/donation.js";
import type { Actor } from "../types/profile.js";
import { databaseFailure, isTemporaryFailure } from "../utils/database.js";
import {
  dependencyUnavailable,
  forbidden,
  HttpError,
} from "../utils/errors.js";
import {
  idempotencyKeySchema,
  requestHash,
  routeHash,
} from "../utils/idempotency.js";
import { invalidRequest, validateRequest } from "../utils/request.js";

type Action = "receive" | "walk-in" | "cancel";
const conflict = (
  code: "STALE_VERSION" | "INVALID_TRANSITION" | "QUANTITY_MISMATCH",
  message: string,
) => new HttpError(409, code, message);
async function performAction(
  action: Action,
  actor: Actor,
  raw: unknown,
  key: string | undefined,
  requestId: string,
  target?: string,
) {
  const requiredRole = action === "cancel" ? "DONOR" : "CENTRE_MANAGER";
  if (
    !actor.active ||
    actor.role !== requiredRole ||
    actor.campaignId !== getEnvironment().CAMPAIGN_ID
  )
    throw forbidden();
  const receive =
    action === "receive"
      ? validateRequest(receivePledgeSchema, raw)
      : undefined;
  const walkIn =
    action === "walk-in" ? validateRequest(walkInSchema, raw) : undefined;
  const cancel =
    action === "cancel" ? validateRequest(cancelPledgeSchema, raw) : undefined;
  const body = receive ?? walkIn ?? cancel!;
  const parsedKey = idempotencyKeySchema.safeParse(key);
  if (!parsedKey.success) throw invalidRequest();
  const scope: IdempotencyScope = {
    sub: actor.userId,
    key: parsedKey.data,
    requestHash: requestHash(body),
    routeHash: routeHash(
      actor.campaignId,
      "POST",
      action === "walk-in" ? "/donations/walk-in" : `/donations/{id}/${action}`,
      action === "walk-in" ? undefined : target,
    ),
  };
  const responseStatus = action === "walk-in" ? 201 : 200;
  const authorize = async () => {
    const profile = await getActorProfile(actor);
    if (
      !profile ||
      !profile.active ||
      profile.role !== requiredRole ||
      profile.campaignId !== actor.campaignId ||
      (actor.role === "CENTRE_MANAGER" &&
        (profile.role !== "CENTRE_MANAGER" ||
          profile.organizationId !== actor.organizationId))
    )
      throw forbidden();
    const org =
      profile.role === "CENTRE_MANAGER"
        ? await getOrganizationById(profile.organizationId)
        : undefined;
    if (
      profile.role === "CENTRE_MANAGER" &&
      (!org ||
        !org.active ||
        org.type !== "CENTRE" ||
        org.campaignId !== actor.campaignId)
    )
      throw forbidden();
    const donation =
      action !== "walk-in"
        ? await getDonationRecordById(actor, target ?? "")
        : undefined;
    return { profile, org, donation };
  };
  const validateState = (current: Awaited<ReturnType<typeof authorize>>) => {
    if (!current.donation) return;
    if (
      current.donation.origin !== "PLEDGE" ||
      current.donation.status !== "PLEDGED"
    )
      throw conflict(
        "INVALID_TRANSITION",
        "This pledge is no longer awaiting receipt. Refresh the donation.",
      );
    if (
      current.donation.version !==
        (receive?.expectedVersion ?? cancel?.expectedVersion) ||
      current.donation.version === Number.MAX_SAFE_INTEGER
    )
      throw conflict(
        "STALE_VERSION",
        "The donation changed. Refresh and review the current version.",
      );
    if (receive && receive.actualQuantity > current.donation.pledgedQty)
      throw conflict(
        "QUANTITY_MISMATCH",
        "Received quantity cannot exceed the pledge. Record additional items as a separate walk-in donation.",
      );
  };
  // Preserve the same generated identity/time during this bounded attempt loop.
  const newId = action === "walk-in" ? randomUUID() : undefined;
  const now = new Date().toISOString();
  for (let attempt = 0; attempt < 2; attempt++) {
    const current = await authorize();
    // Authorization and ownership precede replay; terminal-state checks follow it.
    const replay = await readCommittedResult(
      scope,
      donationDtoSchema,
      responseStatus,
    );
    if (replay) return replay;
    validateState(current);
    const original = current.donation;
    const quantity =
      receive?.actualQuantity ?? walkIn?.quantity ?? original!.pledgedQty;
    const next = donationSchema.parse(
      walkIn
        ? {
            PK: donationPartition(),
            SK: newId,
            entityType: "DONATION",
            id: newId,
            campaignId: actor.campaignId,
            centreId: current.org!.id,
            origin: "WALK_IN",
            category: walkIn.category,
            condition: walkIn.condition,
            pledgedQty: 0,
            receivedQty: quantity,
            status: "RECEIVED",
            receivedAt: now,
            version: 1,
            createdAt: now,
            updatedAt: now,
          }
        : {
            ...original!,
            status: action === "cancel" ? "CANCELLED" : "RECEIVED",
            version: original!.version + 1,
            updatedAt: now,
            ...(action === "cancel"
              ? { cancelledAt: now }
              : { receivedQty: quantity, receivedAt: now }),
          },
    );
    const items: TransactionItem[] = [
      prepareActorCheck(current.profile, actor),
    ];
    if (current.org) items.push(activeCentreCheck(current.org));
    const donationIndex = items.length;
    items.push(
      walkIn
        ? prepareDonationCreation(next)
        : prepareDonationTransition(original!, next),
    );
    const inventoryIndex = action === "cancel" ? undefined : items.length;
    if (inventoryIndex !== undefined)
      items.push(
        prepareStockIncrease(
          await getInventory(next.centreId, next.category),
          next.centreId,
          next.category,
          quantity,
          now,
        ),
      );
    const data = toDonationDto(next);
    items.push(
      prepareDonationAudit(
        actor,
        next.id,
        requestId,
        now,
        {
          centreId: next.centreId,
          category: next.category,
          quantity,
          inventoryDelta: action === "cancel" ? 0 : quantity,
          ...(walkIn ? {} : { fromStatus: "PLEDGED" as const }),
          toStatus: action === "cancel" ? "CANCELLED" : "RECEIVED",
        },
        action === "cancel"
          ? "DONATION_CANCELLED"
          : walkIn
            ? "WALK_IN_RECEIVED"
            : "DONATION_RECEIVED",
      ),
      prepareIdempotencyResult(scope, data, now, responseStatus),
    );
    try {
      await commitTransaction(items, {
        scopes: [organizationScope(next.centreId)],
      });
      return { statusCode: responseStatus, data };
    } catch (error) {
      const fresh = await authorize();
      const winner = await readCommittedResult(
        scope,
        donationDtoSchema,
        responseStatus,
      );
      if (winner) return winner;
      validateState(fresh);
      const codes = transactionCancellationCodes(error);
      if (
        codes[0] === "ConditionalCheckFailed" ||
        (current.org && codes[1] === "ConditionalCheckFailed") ||
        codes[donationIndex] === "ConditionalCheckFailed"
      )
        throw conflict(
          "STALE_VERSION",
          "Authorization or donation state changed. Refresh and review again.",
        );
      const inventoryRace =
        inventoryIndex !== undefined &&
        codes[inventoryIndex] === "ConditionalCheckFailed";
      const transient =
        isTemporaryFailure(error) ||
        codes.some((code) =>
          [
            "TransactionConflict",
            "ProvisionedThroughputExceeded",
            "ThrottlingError",
          ].includes(code),
        );
      if (attempt === 0 && (inventoryRace || transient)) {
        await new Promise((resolve) =>
          setTimeout(resolve, 20 + Math.floor(Math.random() * 20)),
        );
        continue;
      }
      if (inventoryRace)
        throw conflict(
          "STALE_VERSION",
          "Stock changed during receipt. Retry the same action after refreshing.",
        );
      if (
        transient ||
        (error &&
          typeof error === "object" &&
          "name" in error &&
          error.name === "TransactionCanceledException")
      )
        throw dependencyUnavailable();
      throw databaseFailure(error, "TransactWriteItems");
    }
  }
  throw dependencyUnavailable();
}
export const receivePledge = (
  actor: Actor,
  id: string,
  body: unknown,
  key: string | undefined,
  requestId: string,
) => performAction("receive", actor, body, key, requestId, id);
export const recordWalkIn = (
  actor: Actor,
  body: unknown,
  key: string | undefined,
  requestId: string,
) => performAction("walk-in", actor, body, key, requestId);
export const cancelPledge = (
  actor: Actor,
  id: string,
  body: unknown,
  key: string | undefined,
  requestId: string,
) => performAction("cancel", actor, body, key, requestId, id);
