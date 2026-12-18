import { GetCommand, QueryCommand } from "@aws-sdk/lib-dynamodb";
import { documentClient } from "../config/dynamodb.js";
import {
  discrepancyCounterCondition,
  discrepancyCounterValues,
} from "./inventory-conditions.js";
import { getEnvironment } from "../config/env.js";
import {
  inventorySchema,
  inventorySortKeySchema,
  toInventoryDto,
  type Inventory,
} from "../schemas/inventory.js";
import {
  categorySchema,
  domainIdSchema,
  quantitySchema,
} from "../schemas/donation.js";
import type { Actor } from "../types/profile.js";
import type { Category } from "../types/donations.js";
import type { InventoryQuery } from "../utils/request.js";
import { decodeCursor, encodeCursor, hash } from "../utils/cursor.js";
import { databaseFailure } from "../utils/database.js";
import {
  DatabaseOperationError,
  forbidden,
  HttpError,
} from "../utils/errors.js";
import { conditionalPut, type TransactionItem } from "./transaction.js";
import { getOrganizationById } from "./organization.repository.js";

export const inventoryPartition = () =>
  `CAMP#${getEnvironment().CAMPAIGN_ID}#INV`;
function storedInventory(item: unknown) {
  const parsed = inventorySchema.safeParse(item);
  if (
    !parsed.success ||
    parsed.data.campaignId !== getEnvironment().CAMPAIGN_ID
  )
    throw new DatabaseOperationError();
  return parsed.data;
}
export async function getInventory(centreId: string, category: Category) {
  domainIdSchema.parse(centreId);
  categorySchema.parse(category);
  let item: unknown;
  try {
    item = (
      await documentClient.send(
        new GetCommand({
          TableName: getEnvironment().TABLE_NAME,
          Key: { PK: inventoryPartition(), SK: `${centreId}#${category}` },
          ConsistentRead: true,
        }),
      )
    ).Item;
  } catch (error) {
    throw databaseFailure(error, "GetItem");
  }
  if (item === undefined) return null;
  const record = storedInventory(item);
  if (record.centreId !== centreId || record.category !== category)
    throw new DatabaseOperationError();
  return record;
}
export function prepareStockIncrease(
  current: Inventory | null,
  centreId: string,
  category: Category,
  quantity: number,
  now: string,
): TransactionItem {
  quantitySchema.parse(quantity);
  if (
    current &&
    (current.centreId !== centreId ||
      current.category !== category ||
      current.campaignId !== getEnvironment().CAMPAIGN_ID)
  )
    throw new DatabaseOperationError();
  if (current) inventorySchema.parse(current);
  const receivedTotal = (current?.receivedTotal ?? 0) + quantity;
  const available = (current?.available ?? 0) + quantity;
  const version = (current?.version ?? 0) + 1;
  if (![receivedTotal, available, version].every(Number.isSafeInteger))
    throw new HttpError(
      409,
      "QUANTITY_MISMATCH",
      "The stock quantity exceeds the supported limit. Contact your coordinator.",
    );
  const next = inventorySchema.parse({
    ...(current ?? {
      PK: inventoryPartition(),
      SK: `${centreId}#${category}`,
      entityType: "INVENTORY",
      campaignId: getEnvironment().CAMPAIGN_ID,
      centreId,
      category,
      reserved: 0,
      inTransit: 0,
      deliveredTotal: 0,
      createdAt: now,
    }),
    receivedTotal,
    available,
    version,
    updatedAt: now,
  });
  if (!current) return conditionalPut(next);
  return {
    Update: {
      TableName: getEnvironment().TABLE_NAME,
      Key: { PK: current.PK, SK: current.SK },
      ConditionExpression:
        "#version = :expected AND #received = :received AND #available = :available AND #reserved = :reserved AND #transit = :transit AND #delivered = :delivered AND campaignId = :campaign AND centreId = :centre AND category = :category AND entityType = :entity" +
        " AND " +
        discrepancyCounterCondition(current),
      UpdateExpression:
        "SET #received = :nextReceived, #available = :nextAvailable, #version = :nextVersion, updatedAt = :now",
      ExpressionAttributeNames: {
        "#version": "version",
        "#received": "receivedTotal",
        "#available": "available",
        "#reserved": "reserved",
        "#transit": "inTransit",
        "#delivered": "deliveredTotal",
      },
      ExpressionAttributeValues: {
        ":expected": current.version,
        ":received": current.receivedTotal,
        ":available": current.available,
        ...discrepancyCounterValues(current),
        ":reserved": current.reserved,
        ":transit": current.inTransit,
        ":delivered": current.deliveredTotal,
        ":campaign": current.campaignId,
        ":centre": centreId,
        ":category": category,
        ":entity": "INVENTORY",
        ":nextReceived": next.receivedTotal,
        ":nextAvailable": next.available,
        ":nextVersion": next.version,
        ":now": now,
      },
    },
  };
}
export async function listInventory(actor: Actor, query: InventoryQuery) {
  if (
    !actor.active ||
    actor.campaignId !== getEnvironment().CAMPAIGN_ID ||
    (actor.role !== "ADMIN" && actor.role !== "CENTRE_MANAGER")
  )
    throw forbidden();
  if (
    actor.role === "CENTRE_MANAGER" &&
    query.centreId &&
    query.centreId !== actor.organizationId
  )
    throw forbidden();
  const centreId =
    actor.role === "CENTRE_MANAGER" ? actor.organizationId : query.centreId;
  if (centreId) {
    const org = await getOrganizationById(centreId);
    if (!org || org.type !== "CENTRE") {
      if (actor.role === "ADMIN")
        throw new HttpError(404, "NOT_FOUND", "Collection centre not found.");
      throw forbidden();
    }
    if (actor.role === "CENTRE_MANAGER" && !org.active) throw forbidden();
  }
  const scope = hash(
    JSON.stringify([
      "inventory",
      actor.campaignId,
      actor.userId,
      actor.role,
      centreId ?? null,
      query.category ?? null,
    ]),
  );
  const after = decodeCursor(query.cursor, scope, inventorySortKeySchema);
  if (after && centreId && !after.startsWith(`${centreId}#`))
    throw new HttpError(
      400,
      "VALIDATION_ERROR",
      "The inventory cursor is invalid for this centre.",
    );
  const values: Record<string, unknown> = {
    ":pk": inventoryPartition(),
    ":entity": "INVENTORY",
    ...(centreId ? { ":prefix": `${centreId}#` } : {}),
    ...(query.category ? { ":category": query.category } : {}),
  };
  let result;
  try {
    result = await documentClient.send(
      new QueryCommand({
        TableName: getEnvironment().TABLE_NAME,
        KeyConditionExpression:
          "PK = :pk" + (centreId ? " AND begins_with(SK, :prefix)" : ""),
        FilterExpression:
          "entityType = :entity" +
          (query.category ? " AND category = :category" : ""),
        ExpressionAttributeValues: values,
        Limit: query.limit,
        ConsistentRead: true,
        ...(after
          ? { ExclusiveStartKey: { PK: inventoryPartition(), SK: after } }
          : {}),
      }),
    );
  } catch (error) {
    throw databaseFailure(error, "Query");
  }
  const records = (result.Items ?? [])
    .map(storedInventory)
    .filter(
      (record) =>
        (!centreId || record.centreId === centreId) &&
        (!query.category || record.category === query.category),
    );
  // Bounded by one page (at most 50 distinct centres); never hide orphan stock as zero.
  for (const id of new Set(records.map((record) => record.centreId))) {
    const org = await getOrganizationById(id);
    if (!org || org.type !== "CENTRE") throw new DatabaseOperationError();
  }
  if (
    result.LastEvaluatedKey &&
    result.LastEvaluatedKey.PK !== inventoryPartition()
  )
    throw new DatabaseOperationError();
  return {
    data: records.map(toInventoryDto),
    nextCursor: result.LastEvaluatedKey
      ? encodeCursor(
          inventorySortKeySchema.parse(result.LastEvaluatedKey.SK),
          scope,
          inventorySortKeySchema,
        )
      : null,
  };
}
