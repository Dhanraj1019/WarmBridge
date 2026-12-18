import { GetCommand, QueryCommand } from "@aws-sdk/lib-dynamodb";
import { documentClient } from "../config/dynamodb.js";
import { getEnvironment } from "../config/env.js";
import { domainIdSchema } from "../schemas/donation.js";
import {
  requirementSchema,
  toRequirementDto,
  type Requirement,
} from "../schemas/requirement.js";
import type { Actor } from "../types/profile.js";
import { databaseFailure } from "../utils/database.js";
import {
  DatabaseOperationError,
  forbidden,
  HttpError,
} from "../utils/errors.js";
import { decodeCursor, encodeCursor, hash } from "../utils/cursor.js";
import type { RequirementsQuery } from "../utils/request.js";
import { getOrganizationById } from "./organization.repository.js";
import { conditionalPut, type TransactionItem } from "./transaction.js";
export const requirementPartition = () =>
  `CAMP#${getEnvironment().CAMPAIGN_ID}#REQ`;
export function assertRequirementReader(actor: Actor) {
  if (
    !actor.active ||
    actor.campaignId !== getEnvironment().CAMPAIGN_ID ||
    (actor.role !== "SHELTER_MANAGER" && actor.role !== "ADMIN")
  )
    throw forbidden();
}
export async function getAssignedShelter(actor: Actor) {
  if (
    actor.role !== "SHELTER_MANAGER" ||
    !actor.active ||
    actor.campaignId !== getEnvironment().CAMPAIGN_ID
  )
    throw forbidden();
  const org = await getOrganizationById(actor.organizationId);
  if (
    !org ||
    !org.active ||
    org.type !== "SHELTER" ||
    org.campaignId !== actor.campaignId
  )
    throw forbidden();
  return org;
}
function stored(item: unknown) {
  const parsed = requirementSchema.safeParse(item);
  if (
    !parsed.success ||
    parsed.data.campaignId !== getEnvironment().CAMPAIGN_ID
  )
    throw new DatabaseOperationError();
  return parsed.data;
}
function authorized(record: Requirement, actor: Actor) {
  return (
    actor.campaignId === record.campaignId &&
    (actor.role === "ADMIN" ||
      (actor.role === "SHELTER_MANAGER" &&
        record.shelterId === actor.organizationId))
  );
}
export async function getRequirementRecord(actor: Actor, id: string) {
  assertRequirementReader(actor);
  const missing = () =>
    new HttpError(404, "NOT_FOUND", "Requirement not found.");
  if (!domainIdSchema.safeParse(id).success) throw missing();
  let item;
  try {
    item = (
      await documentClient.send(
        new GetCommand({
          TableName: getEnvironment().TABLE_NAME,
          Key: { PK: requirementPartition(), SK: id },
          ConsistentRead: true,
        }),
      )
    ).Item;
  } catch (error) {
    throw databaseFailure(error, "GetItem");
  }
  if (item === undefined) throw missing();
  const record = stored(item);
  if (record.id !== id || !authorized(record, actor)) throw missing();
  return record;
}
export async function getRequirement(actor: Actor, id: string) {
  assertRequirementReader(actor);
  if (actor.role === "SHELTER_MANAGER") await getAssignedShelter(actor);
  return toRequirementDto(await getRequirementRecord(actor, id));
}
export async function listRequirements(actor: Actor, query: RequirementsQuery) {
  assertRequirementReader(actor);
  if (actor.role === "SHELTER_MANAGER") await getAssignedShelter(actor);
  const scope = hash(
    JSON.stringify([
      "requirements",
      actor.campaignId,
      actor.userId,
      actor.role,
      actor.role === "SHELTER_MANAGER" ? actor.organizationId : null,
      query.category ?? null,
      query.status ?? null,
    ]),
  );
  const after = decodeCursor(query.cursor, scope);
  const values: Record<string, unknown> = {
    ":pk": requirementPartition(),
    ":entity": "REQUIREMENT",
  };
  const filters = ["entityType = :entity"];
  if (actor.role === "SHELTER_MANAGER") {
    filters.push("shelterId = :shelter");
    values[":shelter"] = actor.organizationId;
  }
  if (query.category) {
    filters.push("category = :category");
    values[":category"] = query.category;
  }
  if (query.status) {
    filters.push("#status = :status");
    values[":status"] = query.status;
  }
  let result;
  try {
    result = await documentClient.send(
      new QueryCommand({
        TableName: getEnvironment().TABLE_NAME,
        KeyConditionExpression: "PK = :pk",
        FilterExpression: filters.join(" AND "),
        ExpressionAttributeValues: values,
        ...(query.status
          ? { ExpressionAttributeNames: { "#status": "status" } }
          : {}),
        Limit: query.limit,
        ConsistentRead: true,
        ...(after
          ? { ExclusiveStartKey: { PK: requirementPartition(), SK: after } }
          : {}),
      }),
    );
  } catch (error) {
    throw databaseFailure(error, "Query");
  }
  const records = (result.Items ?? [])
    .map(stored)
    .filter(
      (record) =>
        authorized(record, actor) &&
        (!query.category || record.category === query.category) &&
        (!query.status || record.status === query.status),
    );
  if (
    result.LastEvaluatedKey &&
    result.LastEvaluatedKey.PK !== requirementPartition()
  )
    throw new DatabaseOperationError();
  return {
    data: records.map(toRequirementDto),
    nextCursor: result.LastEvaluatedKey
      ? encodeCursor(domainIdSchema.parse(result.LastEvaluatedKey.SK), scope)
      : null,
  };
}
export const prepareRequirementCreation = (record: Requirement) =>
  conditionalPut(requirementSchema.parse(record));
export function prepareRequirementUpdate(
  current: Requirement,
  next: Requirement,
): TransactionItem {
  requirementSchema.parse(current);
  requirementSchema.parse(next);
  if (
    [
      "PK",
      "SK",
      "id",
      "campaignId",
      "shelterId",
      "category",
      "createdAt",
      "activeAllocatedQty",
      "deliveredQty",
    ].some(
      (key) =>
        current[key as keyof Requirement] !== next[key as keyof Requirement],
    ) ||
    next.version !== current.version + 1
  )
    throw new DatabaseOperationError();
  return {
    Update: {
      TableName: getEnvironment().TABLE_NAME,
      Key: { PK: current.PK, SK: current.SK },
      ConditionExpression:
        "#version = :expected AND requestedQty = :oldTarget AND activeAllocatedQty = :allocated AND deliveredQty = :delivered AND #status = :oldStatus AND shelterId = :shelter AND campaignId = :campaign AND category = :category AND entityType = :entity",
      UpdateExpression:
        "SET requestedQty = :target, urgency = :urgency, #status = :status, #version = :nextVersion, updatedAt = :now" +
        (next.reason === undefined ? " REMOVE #reason" : ", #reason = :reason"),
      ExpressionAttributeNames: {
        "#version": "version",
        "#status": "status",
        "#reason": "reason",
      },
      ExpressionAttributeValues: {
        ":expected": current.version,
        ":oldTarget": current.requestedQty,
        ":allocated": current.activeAllocatedQty,
        ":delivered": current.deliveredQty,
        ":oldStatus": current.status,
        ":shelter": current.shelterId,
        ":campaign": current.campaignId,
        ":category": current.category,
        ":entity": "REQUIREMENT",
        ":target": next.requestedQty,
        ":urgency": next.urgency,
        ":status": next.status,
        ":nextVersion": next.version,
        ":now": next.updatedAt,
        ...(next.reason === undefined ? {} : { ":reason": next.reason }),
      },
    },
  };
}
