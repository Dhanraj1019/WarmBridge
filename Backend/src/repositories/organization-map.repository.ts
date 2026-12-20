import { BatchGetCommand, QueryCommand } from "@aws-sdk/lib-dynamodb";
import { documentClient } from "../config/dynamodb.js";
import { getEnvironment } from "../config/env.js";
import {
  organizationSchema,
  type Organization,
} from "../schemas/organization.js";
import { domainIdSchema } from "../schemas/donation.js";

import { organizationPartition } from "./organization.repository.js";
import { databaseFailure } from "../utils/database.js";
import {
  DatabaseOperationError,
  dependencyUnavailable,
  forbidden,
} from "../utils/errors.js";
import { decodeCursor, encodeCursor, hash } from "../utils/cursor.js";
import type { ListQuery } from "../utils/request.js";
import type { Actor } from "../types/profile.js";
import type { DeliveryDto } from "../types/allocations.js";
export function locationDto(org: Organization) {
  return {
    id: org.id,
    name: org.name,
    publicAddress: org.publicAddress,
    ...(org.latitude === undefined
      ? {}
      : { latitude: org.latitude, longitude: org.longitude }),
  };
}
/** Eligibility is derived from stored review evidence, never caller input or display text. */
export function deliveryLocationDto(org: Organization) {
  const paired =
    org.latitude !== undefined &&
    org.longitude !== undefined &&
    Number.isFinite(org.latitude) &&
    Math.abs(org.latitude) <= 90 &&
    Number.isFinite(org.longitude) &&
    Math.abs(org.longitude) <= 180;
  const address =
    org.latitude === undefined &&
    org.longitude === undefined &&
    !!org.publicAddress.trim() &&
    !Array.from(org.publicAddress).some(
      (character) =>
        character.charCodeAt(0) < 32 || character.charCodeAt(0) === 127,
    );
  return {
    ...locationDto(org),
    externalNavigationEligible:
      org.locationPrivacy === "PUBLIC" &&
      org.locationSource === "MANUAL" &&
      !!org.locationReviewedBy?.trim() &&
      !!org.locationReviewedAt &&
      Number.isFinite(Date.parse(org.locationReviewedAt)) &&
      (paired || address),
  };
}
function stored(raw: unknown) {
  const parsed = organizationSchema.safeParse(raw);
  if (
    !parsed.success ||
    parsed.data.campaignId !== getEnvironment().CAMPAIGN_ID
  )
    throw new DatabaseOperationError();
  return parsed.data;
}
export async function listOrganizations(actor: Actor, query: ListQuery) {
  if (
    !actor.active ||
    actor.role !== "ADMIN" ||
    actor.campaignId !== getEnvironment().CAMPAIGN_ID
  )
    throw forbidden();
  const scope = hash(
    JSON.stringify(["organizations", actor.campaignId, actor.userId]),
  );
  const after = decodeCursor(query.cursor, scope);
  let result;
  try {
    result = await documentClient.send(
      new QueryCommand({
        TableName: getEnvironment().TABLE_NAME,
        KeyConditionExpression: "PK = :pk",
        FilterExpression: "entityType = :entity AND active = :active",
        ExpressionAttributeValues: {
          ":pk": organizationPartition(),
          ":entity": "ORGANIZATION",
          ":active": true,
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
  if (
    result.LastEvaluatedKey &&
    result.LastEvaluatedKey.PK !== organizationPartition()
  )
    throw new DatabaseOperationError();
  return {
    data: (result.Items ?? [])
      .map(stored)
      .filter((row) => row.active)
      .map((org) => ({
        ...locationDto(org),
        type: org.type,
        active: org.active,
        version: org.version,
        updatedAt: org.updatedAt,
      })),
    nextCursor: result.LastEvaluatedKey
      ? encodeCursor(domainIdSchema.parse(result.LastEvaluatedKey.SK), scope)
      : null,
  };
}
/** One bounded batch for an already authorized page, never one read per delivery. */
export async function addDeliveryLocations(
  rows: DeliveryDto[],
): Promise<DeliveryDto[]> {
  if (!rows.length) return rows;
  if (rows.length > 50) throw new DatabaseOperationError();
  const ids = [
    ...new Set(rows.flatMap((row) => [row.centreId, row.shelterId])),
  ];
  const table = getEnvironment().TABLE_NAME;
  let result;
  try {
    result = await documentClient.send(
      new BatchGetCommand({
        RequestItems: {
          [table]: {
            Keys: ids.map((id) => ({ PK: organizationPartition(), SK: id })),
            ConsistentRead: true,
          },
        },
      }),
    );
  } catch (error) {
    throw databaseFailure(error, "BatchGetItem");
  }
  if (
    Object.values(result.UnprocessedKeys ?? {}).some(
      (value) => value.Keys?.length,
    )
  )
    throw dependencyUnavailable();
  const organizations = new Map<string, Organization>();
  for (const raw of result.Responses?.[table] ?? []) {
    const org = stored(raw);
    if (!ids.includes(org.id) || organizations.has(org.id))
      throw new DatabaseOperationError();
    organizations.set(org.id, org);
  }
  return rows.map((row) => {
    const centre = organizations.get(row.centreId),
      shelter = organizations.get(row.shelterId);
    if (
      !centre ||
      !shelter ||
      centre.type !== "CENTRE" ||
      shelter.type !== "SHELTER"
    )
      throw new DatabaseOperationError();
    return {
      ...row,
      centre: deliveryLocationDto(centre),
      shelter: deliveryLocationDto(shelter),
    };
  });
}
