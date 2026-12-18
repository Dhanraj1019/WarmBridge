import { GetCommand, QueryCommand } from "@aws-sdk/lib-dynamodb";
import { documentClient } from "../config/dynamodb.js";
import { getEnvironment } from "../config/env.js";
import type { Actor } from "../types/profile.js";
import {
  donationSchema,
  domainIdSchema,
  toDonationDto,
  type Donation,
} from "../schemas/donation.js";
import { decodeCursor, encodeCursor, hash } from "../utils/cursor.js";
import { databaseFailure } from "../utils/database.js";
import {
  DatabaseOperationError,
  forbidden,
  HttpError,
} from "../utils/errors.js";
import type { ListQuery } from "../utils/request.js";
import { conditionalPut, type TransactionItem } from "./transaction.js";

export const donationPartition = () =>
  `CAMP#${getEnvironment().CAMPAIGN_ID}#DONATION`;
export function assertDonationReader(actor: Actor) {
  if (
    !actor.active ||
    actor.campaignId !== getEnvironment().CAMPAIGN_ID ||
    !["DONOR", "CENTRE_MANAGER", "ADMIN"].includes(actor.role)
  )
    throw forbidden();
}
function authorized(record: Donation, actor: Actor) {
  return (
    record.campaignId === actor.campaignId &&
    (actor.role === "ADMIN" ||
      (actor.role === "DONOR" && record.donorId === actor.userId) ||
      (actor.role === "CENTRE_MANAGER" &&
        record.centreId === actor.organizationId))
  );
}
function storedDonation(item: unknown) {
  const record = donationSchema.safeParse(item);
  if (
    !record.success ||
    record.data.campaignId !== getEnvironment().CAMPAIGN_ID
  )
    throw new DatabaseOperationError();
  return record.data;
}
export async function getDonationRecordById(
  actor: Actor,
  id: string,
): Promise<Donation> {
  assertDonationReader(actor);
  if (!domainIdSchema.safeParse(id).success)
    throw new HttpError(404, "NOT_FOUND", "Donation not found.");
  let item: unknown;
  try {
    item = (
      await documentClient.send(
        new GetCommand({
          TableName: getEnvironment().TABLE_NAME,
          Key: { PK: donationPartition(), SK: id },
          ConsistentRead: true,
        }),
      )
    ).Item;
  } catch (error) {
    throw databaseFailure(error, "GetItem");
  }
  if (item === undefined)
    throw new HttpError(404, "NOT_FOUND", "Donation not found.");
  const parsed = donationSchema.safeParse(item);
  if (
    !parsed.success ||
    parsed.data.id !== id ||
    !authorized(parsed.data, actor)
  )
    throw new HttpError(404, "NOT_FOUND", "Donation not found.");
  return parsed.data;
}
export async function getDonationById(actor: Actor, id: string) {
  return toDonationDto(await getDonationRecordById(actor, id));
}
export function prepareDonationTransition(
  current: Donation,
  next: Donation,
): TransactionItem {
  donationSchema.parse(next);
  const receiving = next.status === "RECEIVED";
  if (
    current.origin !== "PLEDGE" ||
    current.status !== "PLEDGED" ||
    next.id !== current.id ||
    next.campaignId !== current.campaignId ||
    next.centreId !== current.centreId ||
    next.donorId !== current.donorId ||
    next.pledgedQty !== current.pledgedQty ||
    next.category !== current.category ||
    next.condition !== current.condition ||
    next.origin !== current.origin ||
    next.createdAt !== current.createdAt ||
    next.version !== current.version + 1 ||
    (!receiving && next.status !== "CANCELLED")
  )
    throw new DatabaseOperationError();
  return {
    Update: {
      TableName: getEnvironment().TABLE_NAME,
      Key: { PK: current.PK, SK: current.SK },
      ConditionExpression:
        "#status = :pledged AND #version = :expected AND origin = :origin AND campaignId = :campaign AND centreId = :centre AND donorId = :donor AND pledgedQty = :pledgedQty AND receivedQty = :zero AND entityType = :entity",
      UpdateExpression:
        "SET #status = :nextStatus, #version = :nextVersion, updatedAt = :now, " +
        (receiving
          ? "receivedQty = :quantity, receivedAt = :now"
          : "cancelledAt = :now"),
      ExpressionAttributeNames: { "#status": "status", "#version": "version" },
      ExpressionAttributeValues: {
        ":pledged": "PLEDGED",
        ":expected": current.version,
        ":origin": "PLEDGE",
        ":campaign": current.campaignId,
        ":centre": current.centreId,
        ":donor": current.donorId,
        ":pledgedQty": current.pledgedQty,
        ":zero": 0,
        ":entity": "DONATION",
        ":nextStatus": next.status,
        ":nextVersion": next.version,
        ":now": next.updatedAt,
        ...(receiving ? { ":quantity": next.receivedQty } : {}),
      },
    },
  };
}
export async function listDonations(actor: Actor, query: ListQuery) {
  assertDonationReader(actor);
  const scope = hash(
    JSON.stringify([
      "donations",
      actor.campaignId,
      actor.userId,
      actor.role,
      actor.role === "CENTRE_MANAGER" ? actor.organizationId : null,
      query.category ?? null,
      query.status ?? null,
    ]),
  );
  const after = decodeCursor(query.cursor, scope);
  const values: Record<string, unknown> = {
    ":pk": donationPartition(),
    ":entity": "DONATION",
  };
  const names: Record<string, string> = {};
  const filters = ["entityType = :entity"];
  if (actor.role === "DONOR") {
    filters.push("donorId = :owner");
    values[":owner"] = actor.userId;
  }
  if (actor.role === "CENTRE_MANAGER") {
    filters.push("centreId = :centre");
    values[":centre"] = actor.organizationId;
  }
  if (query.category) {
    filters.push("category = :category");
    values[":category"] = query.category;
  }
  if (query.status) {
    filters.push("#status = :status");
    names["#status"] = "status";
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
        ...(Object.keys(names).length
          ? { ExpressionAttributeNames: names }
          : {}),
        Limit: query.limit,
        ConsistentRead: true,
        ...(after
          ? { ExclusiveStartKey: { PK: donationPartition(), SK: after } }
          : {}),
      }),
    );
  } catch (error) {
    throw databaseFailure(error, "Query");
  }
  const data = (result.Items ?? [])
    .map(storedDonation)
    .filter(
      (record) =>
        authorized(record, actor) &&
        (!query.category || record.category === query.category) &&
        (!query.status || record.status === query.status),
    )
    .map(toDonationDto);
  if (
    result.LastEvaluatedKey &&
    result.LastEvaluatedKey.PK !== donationPartition()
  )
    throw new DatabaseOperationError();
  return {
    data,
    nextCursor: result.LastEvaluatedKey
      ? encodeCursor(domainIdSchema.parse(result.LastEvaluatedKey.SK), scope)
      : null,
  };
}
export function prepareDonationCreation(record: Donation) {
  return conditionalPut(donationSchema.parse(record));
}
