import { GetCommand, QueryCommand } from "@aws-sdk/lib-dynamodb";
import type { PublicCentre } from "../types/donations.js";
import { documentClient } from "../config/dynamodb.js";
import { getEnvironment } from "../config/env.js";
import {
  organizationSchema,
  type Organization,
} from "../schemas/organization.js";
import { domainIdSchema } from "../schemas/donation.js";
import { databaseFailure } from "../utils/database.js";
import { decodeCursor, encodeCursor, hash } from "../utils/cursor.js";
import { DatabaseOperationError } from "../utils/errors.js";
import type { ListQuery } from "../utils/request.js";
import type { TransactionItem } from "./transaction.js";
import { externalNavigationEligible } from "../lib/location-policy.js";

export const organizationPartition = () =>
  `CAMP#${getEnvironment().CAMPAIGN_ID}#ORG`;
function storedOrganization(item: unknown): Organization {
  const record = organizationSchema.safeParse(item);
  if (
    !record.success ||
    record.data.campaignId !== getEnvironment().CAMPAIGN_ID
  )
    throw new DatabaseOperationError();
  return record.data;
}
export async function getOrganizationById(id: string) {
  domainIdSchema.parse(id);
  let item: unknown;
  try {
    item = (
      await documentClient.send(
        new GetCommand({
          TableName: getEnvironment().TABLE_NAME,
          Key: { PK: organizationPartition(), SK: id },
          ConsistentRead: true,
        }),
      )
    ).Item;
  } catch (error) {
    throw databaseFailure(error, "GetItem");
  }
  if (item === undefined) return null;
  const record = storedOrganization(item);
  if (record.id !== id) throw new DatabaseOperationError();
  return record;
}
export async function listPublicCentres(query: ListQuery) {
  const scope = hash(
    JSON.stringify(["public-centres", getEnvironment().CAMPAIGN_ID]),
  );
  const after = decodeCursor(query.cursor, scope);
  let result;
  try {
    result = await documentClient.send(
      new QueryCommand({
        TableName: getEnvironment().TABLE_NAME,
        KeyConditionExpression: "PK = :pk",
        FilterExpression:
          "#type = :centre AND active = :active AND entityType = :entity",
        ExpressionAttributeNames: { "#type": "type" },
        ExpressionAttributeValues: {
          ":pk": organizationPartition(),
          ":centre": "CENTRE",
          ":active": true,
          ":entity": "ORGANIZATION",
        },
        Limit: query.limit,
        ConsistentRead: true,
        ...(after
          ? { ExclusiveStartKey: { PK: organizationPartition(), SK: after } }
          : {}),
      }),
    );
  } catch (error) {
    throw databaseFailure(error, "Query");
  }
  const data: PublicCentre[] = (result.Items ?? [])
    .map(storedOrganization)
    .filter((record) => record.active && record.type === "CENTRE")
    .filter((record) => record.locationPrivacy !== "PROTECTED")
    .map((record) => ({
      id: record.id,
      name: record.name,
      publicAddress: record.publicAddress,
      externalNavigationEligible: externalNavigationEligible(record),
      ...(record.latitude !== undefined && record.longitude !== undefined
        ? { latitude: record.latitude, longitude: record.longitude }
        : {}),
    }));
  if (
    result.LastEvaluatedKey &&
    result.LastEvaluatedKey.PK !== organizationPartition()
  )
    throw new DatabaseOperationError();
  return {
    data,
    nextCursor: result.LastEvaluatedKey
      ? encodeCursor(domainIdSchema.parse(result.LastEvaluatedKey.SK), scope)
      : null,
  };
}
export function activeCentreCheck(org: Organization): TransactionItem {
  return activeOrganizationCheck(org, "CENTRE");
}
export function activeOrganizationCheck(
  org: Organization,
  type: Organization["type"],
  requireActive = true,
): TransactionItem {
  return {
    ConditionCheck: {
      TableName: getEnvironment().TABLE_NAME,
      Key: { PK: org.PK, SK: org.SK },
      ConditionExpression:
        "active = :yes AND #type = :centre AND campaignId = :campaign AND #version = :version AND id = :id AND entityType = :entity",
      ExpressionAttributeNames: { "#type": "type", "#version": "version" },
      ExpressionAttributeValues: {
        ":yes": requireActive ? true : org.active,
        ":centre": type,
        ":campaign": org.campaignId,
        ":version": org.version,
        ":id": org.id,
        ":entity": "ORGANIZATION",
      },
    },
  };
}
