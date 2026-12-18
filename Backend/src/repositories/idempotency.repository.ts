import { GetCommand } from "@aws-sdk/lib-dynamodb";
import { z } from "zod";
import { documentClient } from "../config/dynamodb.js";
import { getEnvironment } from "../config/env.js";
import { databaseFailure } from "../utils/database.js";
import { DatabaseOperationError, HttpError } from "../utils/errors.js";
import { conditionalPut } from "./transaction.js";

const idempotencySchema = z.strictObject({
  PK: z.string(),
  SK: z.string(),
  entityType: z.literal("IDEMPOTENCY"),
  campaignId: z.string(),
  routeHash: z.string().regex(/^[a-f0-9]{64}$/),
  requestHash: z.string().regex(/^[a-f0-9]{64}$/),
  responseStatus: z.number().int().min(200).max(299),
  responseSummary: z.record(z.string(), z.unknown()),
  createdAt: z.iso.datetime(),
  expiresAt: z.number().int().nonnegative(),
});
export interface IdempotencyScope {
  sub: string;
  routeHash: string;
  key: string;
  requestHash: string;
}
const physicalKey = (scope: IdempotencyScope) => ({
  PK: `IDEMP#${scope.sub}`,
  SK: `${scope.routeHash}#${scope.key}`,
});
export async function readCommittedResult<T>(
  scope: IdempotencyScope,
  responseSchema: z.ZodType<T>,
  expectedStatus: number,
) {
  let item: unknown;
  try {
    item = (
      await documentClient.send(
        new GetCommand({
          TableName: getEnvironment().TABLE_NAME,
          Key: physicalKey(scope),
          ConsistentRead: true,
        }),
      )
    ).Item;
  } catch (error) {
    throw databaseFailure(error, "GetItem");
  }
  if (item === undefined) return null;
  const parsed = idempotencySchema.safeParse(item);
  const key = physicalKey(scope);
  if (
    !parsed.success ||
    parsed.data.PK !== key.PK ||
    parsed.data.SK !== key.SK ||
    parsed.data.campaignId !== getEnvironment().CAMPAIGN_ID ||
    parsed.data.routeHash !== scope.routeHash
  )
    throw new DatabaseOperationError();
  // TTL expiry is asynchronous. Every existing record remains authoritative.
  if (parsed.data.requestHash !== scope.requestHash)
    throw new HttpError(
      409,
      "IDEMPOTENCY_KEY_REUSED",
      "This submission key was already used for a different donation.",
    );
  const summary = responseSchema.safeParse(parsed.data.responseSummary);
  if (!summary.success || parsed.data.responseStatus !== expectedStatus)
    throw new DatabaseOperationError();
  return { statusCode: parsed.data.responseStatus, data: summary.data };
}
export function prepareIdempotencyResult(
  scope: IdempotencyScope,
  summary: object,
  now: string,
  statusCode: number,
) {
  return conditionalPut(
    idempotencySchema.parse({
      ...physicalKey(scope),
      entityType: "IDEMPOTENCY",
      campaignId: getEnvironment().CAMPAIGN_ID,
      routeHash: scope.routeHash,
      requestHash: scope.requestHash,
      responseStatus: statusCode,
      responseSummary: summary,
      createdAt: now,
      expiresAt: Math.floor(Date.parse(now) / 1000) + 7 * 24 * 60 * 60,
    }),
  );
}
