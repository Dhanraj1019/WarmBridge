import { addDeliveryLocations } from "./organization-map.repository.js";
import { GetCommand, QueryCommand } from "@aws-sdk/lib-dynamodb";
import { documentClient } from "../config/dynamodb.js";
import { getEnvironment } from "../config/env.js";
import {
  deliverySchema,
  toDeliveryDto,
  type Delivery,
} from "../schemas/delivery.js";
import { domainIdSchema } from "../schemas/donation.js";
import { databaseFailure } from "../utils/database.js";
import {
  DatabaseOperationError,
  forbidden,
  HttpError,
} from "../utils/errors.js";
import { decodeCursor, encodeCursor, hash } from "../utils/cursor.js";
import type { Actor } from "../types/profile.js";
import type { AllocationsQuery } from "../utils/request.js";
import type { TransactionItem } from "./transaction.js";
export const deliveryPartition = () =>
  `CAMP#${getEnvironment().CAMPAIGN_ID}#DEL`;
export function assertAdmin(actor: Actor) {
  if (
    !actor.active ||
    actor.role !== "ADMIN" ||
    actor.campaignId !== getEnvironment().CAMPAIGN_ID
  )
    throw forbidden();
}
function stored(raw: unknown) {
  const parsed = deliverySchema.safeParse(raw);
  if (
    !parsed.success ||
    parsed.data.campaignId !== getEnvironment().CAMPAIGN_ID
  )
    throw new DatabaseOperationError();
  return parsed.data;
}
export async function getDelivery(id: string) {
  if (!domainIdSchema.safeParse(id).success)
    throw new HttpError(404, "NOT_FOUND", "Delivery not found.");
  let result;
  try {
    result = await documentClient.send(
      new GetCommand({
        TableName: getEnvironment().TABLE_NAME,
        Key: { PK: deliveryPartition(), SK: id },
        ConsistentRead: true,
      }),
    );
  } catch (error) {
    throw databaseFailure(error, "GetItem");
  }
  if (!result.Item)
    throw new HttpError(404, "NOT_FOUND", "Delivery not found.");
  const record = stored(result.Item);
  if (record.id !== id) throw new DatabaseOperationError();
  return record;
}
export async function listAllocations(actor: Actor, query: AllocationsQuery) {
  assertAdmin(actor);
  const scope = hash(
    JSON.stringify([
      "allocations",
      actor.campaignId,
      actor.userId,
      query.category ?? null,
      query.state ?? null,
      query.centreId ?? null,
      query.shelterId ?? null,
      query.discrepancyStatus ?? null,
      ...(query.includeLocations ? ["locations-v1"] : []),
    ]),
  );
  const after = decodeCursor(query.cursor, scope),
    values: Record<string, unknown> = {
      ":pk": deliveryPartition(),
      ":entity": "DELIVERY",
    },
    names: Record<string, string> = {};
  const filters = ["entityType = :entity"];
  for (const key of [
    "category",
    "state",
    "centreId",
    "shelterId",
    "discrepancyStatus",
  ] as const)
    if (query[key]) {
      names[`#${key}`] = key;
      values[`:${key}`] = query[key];
      filters.push(`#${key} = :${key}`);
    }
  let result;
  try {
    result = await documentClient.send(
      new QueryCommand({
        TableName: getEnvironment().TABLE_NAME,
        KeyConditionExpression: "PK = :pk",
        FilterExpression: filters.join(" AND "),
        ExpressionAttributeValues: values,
        ...(Object.keys(names).length
          ? { ExpressionAttributeNames: names }
          : {}),
        ConsistentRead: true,
        Limit: query.limit,
        ...(after
          ? { ExclusiveStartKey: { PK: deliveryPartition(), SK: after } }
          : {}),
      }),
    );
  } catch (error) {
    throw databaseFailure(error, "Query");
  }
  if (
    result.LastEvaluatedKey &&
    result.LastEvaluatedKey.PK !== deliveryPartition()
  )
    throw new DatabaseOperationError();
  const records = (result.Items ?? [])
    .map(stored)
    .filter((row) =>
      (
        [
          "category",
          "state",
          "centreId",
          "shelterId",
          "discrepancyStatus",
        ] as const
      ).every((key) => !query[key] || row[key] === query[key]),
    );
  return {
    data: query.includeLocations
      ? await addDeliveryLocations(
          records.map((row) => toDeliveryDto(row, true)),
        )
      : records.map((row) => toDeliveryDto(row, true)),
    nextCursor: result.LastEvaluatedKey
      ? encodeCursor(domainIdSchema.parse(result.LastEvaluatedKey.SK), scope)
      : null,
  };
}
export function prepareDeliveryCancellation(
  current: Delivery,
  now: string,
): TransactionItem {
  return {
    Update: {
      TableName: getEnvironment().TABLE_NAME,
      Key: { PK: current.PK, SK: current.SK },
      ConditionExpression:
        "#version = :version AND #state = :available AND attribute_not_exists(volunteerId) AND centreId = :centre AND shelterId = :shelter AND requirementId = :requirement AND category = :category AND #quantity = :quantity AND campaignId = :campaign AND entityType = :entity AND id = :id",
      UpdateExpression:
        "SET #state = :cancelled, #version = :nextVersion, updatedAt = :now, cancelledAt = :now",
      ExpressionAttributeNames: {
        "#version": "version",
        "#state": "state",
        "#quantity": "quantity",
      },
      ExpressionAttributeValues: {
        ":version": current.version,
        ":available": "AVAILABLE",
        ":centre": current.centreId,
        ":shelter": current.shelterId,
        ":requirement": current.requirementId,
        ":category": current.category,
        ":quantity": current.quantity,
        ":campaign": current.campaignId,
        ":entity": "DELIVERY",
        ":id": current.id,
        ":cancelled": "CANCELLED",
        ":nextVersion": current.version + 1,
        ":now": now,
      },
    },
  };
}
