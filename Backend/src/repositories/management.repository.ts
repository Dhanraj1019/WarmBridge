import type { GuardOptions } from "./lifecycle.repository.js";
import { randomUUID } from "node:crypto";
import { GetCommand, QueryCommand } from "@aws-sdk/lib-dynamodb";
import { z } from "zod";
import { documentClient } from "../config/dynamodb.js";
import { getEnvironment } from "../config/env.js";
import { getActorProfile, prepareActorCheck } from "./profile.repository.js";
import {
  conditionalPut,
  commitTransaction,
  type TransactionItem,
} from "./transaction.js";
import {
  prepareIdempotencyResult,
  readCommittedResult,
  type IdempotencyScope,
} from "./idempotency.repository.js";
import {
  idempotencyKeySchema,
  requestHash,
  routeHash,
} from "../utils/idempotency.js";
import { decodeCursor, encodeCursor, hash } from "../utils/cursor.js";
import { databaseFailure } from "../utils/database.js";
import { validateRequest } from "../utils/request.js";
import {
  HttpError,
  forbidden,
  DatabaseOperationError,
} from "../utils/errors.js";
import type { Actor } from "../types/profile.js";

export const managementPartition = (
  kind: "ORG" | "MEMBER" | "MGMT" | "AUDIT",
) => `CAMP#${getEnvironment().CAMPAIGN_ID}#${kind}`;
export const conflict = () =>
  new HttpError(
    409,
    "MANAGEMENT_CONFLICT",
    "The record changed or requires review. Refresh before trying again.",
  );
export const notFound = () =>
  new HttpError(404, "NOT_FOUND", "Resource not found.");
export async function managementActor(actor: Actor) {
  if (
    !actor.active ||
    actor.role !== "ADMIN" ||
    actor.campaignId !== getEnvironment().CAMPAIGN_ID
  )
    throw forbidden();
  const profile = await getActorProfile(actor);
  if (
    !profile ||
    !profile.active ||
    profile.role !== "ADMIN" ||
    profile.campaignId !== actor.campaignId
  )
    throw forbidden();
  return prepareActorCheck(profile, actor);
}
export async function managementGet(PK: string, SK: string) {
  try {
    return (
      await documentClient.send(
        new GetCommand({
          TableName: getEnvironment().TABLE_NAME,
          Key: { PK, SK },
          ConsistentRead: true,
        }),
      )
    ).Item;
  } catch (error) {
    throw databaseFailure(error, "GetItem");
  }
}
export function replaceVersioned(
  item: Record<string, unknown> & { PK: string; SK: string; version: number },
  previousVersion: number,
): TransactionItem {
  return {
    Put: {
      TableName: getEnvironment().TABLE_NAME,
      Item: item,
      ConditionExpression: "#v = :v AND entityType = :entity",
      ExpressionAttributeNames: { "#v": "version" },
      ExpressionAttributeValues: {
        ":v": previousVersion,
        ":entity": item.entityType,
      },
    },
  };
}
// No addresses, emails, passwords or raw provider messages in administrative audit records.
export function managementAudit(
  actor: Actor,
  entityId: string,
  action: string,
  requestId: string,
  now: string,
) {
  const id = randomUUID();
  return conditionalPut({
    PK: managementPartition("AUDIT"),
    SK: `${now}#${id}`,
    entityType: "AUDIT",
    id,
    campaignId: actor.campaignId,
    actorId: actor.userId,
    actorRole: "ADMIN",
    action,
    entityId,
    occurredAt: now,
    requestId,
    metadata: { management: true },
  });
}
export function mutationScope(
  actor: Actor,
  route: string,
  target: string,
  body: unknown,
  key: unknown,
): IdempotencyScope {
  return {
    sub: actor.userId,
    routeHash: routeHash(actor.campaignId, route.split(" ")[0]!, route, target),
    requestHash: requestHash(body),
    key: validateRequest(idempotencyKeySchema, key),
  };
}
export async function managementCommit<T extends object>(
  actor: Actor,
  scope: IdempotencyScope,
  schema: z.ZodType<T>,
  status: number,
  data: T,
  items: TransactionItem[],
  guards: GuardOptions,
) {
  try {
    await commitTransaction(
      [
        await managementActor(actor),
        ...items,
        prepareIdempotencyResult(scope, data, new Date().toISOString(), status),
      ],
      { ...guards, management: true },
    );
  } catch (error) {
    const replay = await readCommittedResult(scope, schema, status);
    if (replay) {
      await managementActor(actor);
      return replay;
    }
    if (
      error instanceof Error &&
      [
        "TransactionCanceledException",
        "ConditionalCheckFailedException",
      ].includes(error.name)
    )
      throw conflict();
    throw databaseFailure(error, "TransactWriteItems");
  }
  return { data, statusCode: status };
}
export async function managementList(
  actor: Actor,
  kind: "ORG" | "MEMBER" | "MGMT",
  query: { limit: number; cursor?: string },
  filter: string,
) {
  await managementActor(actor);
  const PK = managementPartition(kind);
  const scope = hash(JSON.stringify([actor.userId, PK, filter]));
  const after = decodeCursor(query.cursor, scope);
  let result;
  try {
    result = await documentClient.send(
      new QueryCommand({
        TableName: getEnvironment().TABLE_NAME,
        KeyConditionExpression: "PK = :pk",
        ExpressionAttributeValues: { ":pk": PK },
        Limit: query.limit,
        ConsistentRead: true,
        ...(after ? { ExclusiveStartKey: { PK, SK: after } } : {}),
      }),
    );
  } catch (error) {
    throw databaseFailure(error, "Query");
  }
  if (
    result.LastEvaluatedKey &&
    (result.LastEvaluatedKey.PK !== PK ||
      typeof result.LastEvaluatedKey.SK !== "string")
  )
    throw new DatabaseOperationError();
  return {
    items: result.Items ?? [],
    nextCursor: result.LastEvaluatedKey
      ? encodeCursor(result.LastEvaluatedKey.SK as string, scope)
      : null,
  };
}
