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
  prepareDonationCreation,
  donationPartition,
} from "../repositories/donation.repository.js";
import { prepareDonationAudit } from "../repositories/audit.repository.js";
import {
  prepareIdempotencyResult,
  readCommittedResult,
  type IdempotencyScope,
} from "../repositories/idempotency.repository.js";
import { commitTransaction } from "../repositories/transaction.js";
import {
  pledgeRequestSchema,
  donationSchema,
  donationDtoSchema,
  toDonationDto,
} from "../schemas/donation.js";
import type { Actor } from "../types/profile.js";
import { databaseFailure, isTemporaryFailure } from "../utils/database.js";
import {
  forbidden,
  HttpError,
  dependencyUnavailable,
} from "../utils/errors.js";
import {
  idempotencyKeySchema,
  requestHash,
  routeHash,
} from "../utils/idempotency.js";
import { invalidRequest, validateRequest } from "../utils/request.js";

export async function createPledge(
  actor: Actor,
  raw: unknown,
  key: string | undefined,
  requestId: string,
) {
  const campaignId = getEnvironment().CAMPAIGN_ID;
  if (
    !actor.active ||
    actor.role !== "DONOR" ||
    actor.campaignId !== campaignId
  )
    throw forbidden();
  const body = validateRequest(pledgeRequestSchema, raw);
  const parsedKey = idempotencyKeySchema.safeParse(key);
  if (!parsedKey.success) throw invalidRequest();
  const profile = await getActorProfile(actor);
  if (
    !profile ||
    !profile.active ||
    profile.role !== "DONOR" ||
    profile.campaignId !== campaignId
  )
    throw forbidden();
  const scope: IdempotencyScope = {
    sub: actor.userId,
    routeHash: routeHash(campaignId, "POST", "/donations"),
    key: parsedKey.data,
    requestHash: requestHash(body),
  };
  const replay = await readCommittedResult(scope, donationDtoSchema, 201);
  if (replay) return replay;
  const org = await getOrganizationById(body.centreId);
  if (
    !org ||
    !org.active ||
    org.type !== "CENTRE" ||
    org.campaignId !== campaignId
  )
    throw invalidRequest();
  const now = new Date().toISOString();
  const id = randomUUID();
  const donation = donationSchema.parse({
    PK: donationPartition(),
    SK: id,
    entityType: "DONATION",
    id,
    campaignId,
    donorId: actor.userId,
    centreId: org.id,
    origin: "PLEDGE",
    category: body.category,
    condition: body.condition,
    pledgedQty: body.quantity,
    receivedQty: 0,
    status: "PLEDGED",
    version: 1,
    createdAt: now,
    updatedAt: now,
  });
  const data = toDonationDto(donation);
  const items = [
    prepareActorCheck(profile, actor),
    activeCentreCheck(org),
    prepareDonationCreation(donation),
    prepareDonationAudit(actor, id, requestId, now, {
      centreId: org.id,
      category: body.category,
      quantity: body.quantity,
    }),
    prepareIdempotencyResult(scope, data, now, 201),
  ];
  try {
    await commitTransaction(items, { scopes: [organizationScope(org.id)] });
  } catch (error) {
    // Covers a committed response lost in transit and concurrent identical submits.
    await getActorProfile(actor);
    const winner = await readCommittedResult(scope, donationDtoSchema, 201);
    if (winner) return winner;
    const failure = error as {
      name?: unknown;
      CancellationReasons?: { Code?: string }[];
    };
    if (failure?.name === "TransactionCanceledException") {
      const codes =
        failure.CancellationReasons?.map((reason) => reason.Code) ?? [];
      if (codes[0] === "ConditionalCheckFailed") throw forbidden();
      if (
        codes[1] === "ConditionalCheckFailed" ||
        codes[2] === "ConditionalCheckFailed" ||
        codes[3] === "ConditionalCheckFailed"
      )
        throw new HttpError(
          409,
          "STALE_VERSION",
          "The donation or collection centre changed. Refresh before trying again.",
        );
      if (
        codes.some((code) =>
          [
            "TransactionConflict",
            "ProvisionedThroughputExceeded",
            "ThrottlingError",
          ].includes(code ?? ""),
        ) ||
        codes.length === 0
      )
        throw dependencyUnavailable();
    }
    if (isTemporaryFailure(error)) throw dependencyUnavailable();
    throw databaseFailure(error, "TransactWriteItems");
  }
  return { statusCode: 201, data };
}
