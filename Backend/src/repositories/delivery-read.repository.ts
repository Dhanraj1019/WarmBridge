import { addDeliveryLocations } from "./organization-map.repository.js";
import { GetCommand, QueryCommand } from "@aws-sdk/lib-dynamodb";
import { documentClient } from "../config/dynamodb.js";
import { getEnvironment } from "../config/env.js";
import {
  deliverySchema,
  toDeliveryDto,
  availableDeliveryDtoSchema,
  type Delivery,
} from "../schemas/delivery.js";
import { requirementSchema } from "../schemas/requirement.js";
import { domainIdSchema } from "../schemas/donation.js";
import type { Actor } from "../types/profile.js";
import type { AllocationsQuery } from "../utils/request.js";
import { decodeCursor, encodeCursor, hash } from "../utils/cursor.js";
import { databaseFailure } from "../utils/database.js";
import {
  DatabaseOperationError,
  forbidden,
  HttpError,
} from "../utils/errors.js";
import { invalidRequest } from "../utils/request.js";
import { deliveryPartition, getDelivery } from "./delivery.repository.js";
import { getOrganizationById } from "./organization.repository.js";
import type { Organization } from "../schemas/organization.js";
function locationDto(org: Organization) {
  return {
    id: org.id,
    name: org.name,
    publicAddress: org.publicAddress,
    ...(org.latitude === undefined
      ? {}
      : { latitude: org.latitude, longitude: org.longitude }),
  };
}
export function assertDeliveryReader(actor: Actor) {
  if (
    !actor.active ||
    actor.campaignId !== getEnvironment().CAMPAIGN_ID ||
    actor.role === "DONOR"
  )
    throw forbidden();
}
export async function checkReaderOrganization(actor: Actor) {
  assertDeliveryReader(actor);
  if (actor.role !== "CENTRE_MANAGER" && actor.role !== "SHELTER_MANAGER")
    return;
  const organization = await getOrganizationById(actor.organizationId);
  if (
    !organization ||
    !organization.active ||
    organization.type !==
      (actor.role === "CENTRE_MANAGER" ? "CENTRE" : "SHELTER")
  )
    throw forbidden();
}
export function deliveryInScope(actor: Actor, row: Delivery) {
  return (
    row.campaignId === actor.campaignId &&
    (actor.role === "ADMIN" ||
      (actor.role === "CENTRE_MANAGER" &&
        row.centreId === actor.organizationId) ||
      (actor.role === "SHELTER_MANAGER" &&
        row.shelterId === actor.organizationId) ||
      (actor.role === "VOLUNTEER" && row.volunteerId === actor.userId))
  );
}
type ProjectionContext = {
  organizations: Map<string, ReturnType<typeof getOrganizationById>>;
  requirements: Map<string, Promise<Requirement>>;
};
import type { Requirement } from "../schemas/requirement.js";
const projectionContext = (): ProjectionContext => ({
  organizations: new Map(),
  requirements: new Map(),
});
async function availableDto(row: Delivery, context = projectionContext()) {
  const organization = (id: string) => {
    if (!context.organizations.has(id))
      context.organizations.set(id, getOrganizationById(id));
    return context.organizations.get(id)!;
  };
  const [centre, shelter] = await Promise.all([
    organization(row.centreId),
    organization(row.shelterId),
  ]);
  if (
    !centre ||
    !shelter ||
    centre.type !== "CENTRE" ||
    shelter.type !== "SHELTER"
  )
    throw new DatabaseOperationError();
  if (!centre.active || !shelter.active) return null;
  // Cached, strongly consistent lookups are bounded by the <=50-item delivery page.
  if (!context.requirements.has(row.requirementId))
    context.requirements.set(
      row.requirementId,
      (async () => {
        let response;
        try {
          response = await documentClient.send(
            new GetCommand({
              TableName: getEnvironment().TABLE_NAME,
              Key: {
                PK: `CAMP#${getEnvironment().CAMPAIGN_ID}#REQ`,
                SK: row.requirementId,
              },
              ConsistentRead: true,
            }),
          );
        } catch (error) {
          throw databaseFailure(error, "GetItem");
        }
        const requirement = requirementSchema.safeParse(response.Item);
        if (
          !requirement.success ||
          requirement.data.id !== row.requirementId ||
          requirement.data.campaignId !== row.campaignId
        )
          throw new DatabaseOperationError();
        return requirement.data;
      })(),
    );
  const requirement = await context.requirements.get(row.requirementId)!;
  if (
    requirement.shelterId !== row.shelterId ||
    requirement.category !== row.category
  )
    throw new DatabaseOperationError();
  return availableDeliveryDtoSchema.parse({
    id: row.id,
    centreId: row.centreId,
    shelterId: row.shelterId,
    category: row.category,
    unit: toDeliveryDto(row).unit,
    quantity: row.quantity,
    state: row.state,
    urgency: requirement.urgency,
    version: row.version,
  });
}
export async function deliveryDetail(actor: Actor, id: string) {
  await checkReaderOrganization(actor);
  const row = await getDelivery(id);
  if (deliveryInScope(actor, row)) {
    const [centre, shelter] = await Promise.all([
      getOrganizationById(row.centreId),
      getOrganizationById(row.shelterId),
    ]);
    if (
      !centre ||
      !shelter ||
      centre.type !== "CENTRE" ||
      shelter.type !== "SHELTER"
    )
      throw new DatabaseOperationError();
    return {
      ...toDeliveryDto(row, actor.role === "ADMIN"),
      centre: locationDto(centre),
      shelter: locationDto(shelter),
    };
  }
  if (
    actor.role === "VOLUNTEER" &&
    row.state === "AVAILABLE" &&
    row.volunteerId === undefined
  ) {
    const projected = await availableDto(row);
    if (projected) return projected;
  }
  throw new HttpError(404, "NOT_FOUND", "Delivery not found.");
}
export async function listDeliveries(
  actor: Actor,
  query: AllocationsQuery,
  available = false,
) {
  await checkReaderOrganization(actor);
  if (query.discrepancyStatus && actor.role !== "ADMIN") throw forbidden();
  if (available && actor.role !== "VOLUNTEER") throw forbidden();
  if ((query.centreId || query.shelterId) && actor.role !== "ADMIN")
    throw invalidRequest();
  if (available && query.includeLocations) throw invalidRequest();
  if (available && query.state && query.state !== "AVAILABLE")
    throw invalidRequest();
  const state = available ? "AVAILABLE" : query.state;
  const scope = hash(
    JSON.stringify([
      available ? "available-deliveries" : "deliveries",
      actor.campaignId,
      actor.userId,
      actor.role,
      actor.organizationId ?? null,
      query.category ?? null,
      state ?? null,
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
  if (available) filters.push("attribute_not_exists(volunteerId)");
  const scoped =
    actor.role === "VOLUNTEER" && !available
      ? ["volunteerId", actor.userId]
      : actor.role === "CENTRE_MANAGER"
        ? ["centreId", actor.organizationId]
        : actor.role === "SHELTER_MANAGER"
          ? ["shelterId", actor.organizationId]
          : undefined;
  const entries = [
    ...Object.entries({
      category: query.category,
      state,
      discrepancyStatus: query.discrepancyStatus,
      centreId: query.centreId,
      shelterId: query.shelterId,
    }).filter(([, value]) => value !== undefined),
    ...(scoped ? [scoped] : []),
  ];
  for (const [field, value] of entries) {
    names[`#${field}`] = field!;
    values[`:${field}`] = value;
    filters.push(`#${field} = :${field}`);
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
  const rows = (result.Items ?? [])
    .map((raw) => {
      const parsed = deliverySchema.safeParse(raw);
      if (!parsed.success || parsed.data.campaignId !== actor.campaignId)
        throw new DatabaseOperationError();
      return parsed.data;
    })
    .filter(
      (row) =>
        (available
          ? row.state === "AVAILABLE" && row.volunteerId === undefined
          : deliveryInScope(actor, row)) &&
        (!query.category || row.category === query.category) &&
        (!state || row.state === state) &&
        (!query.discrepancyStatus ||
          row.discrepancyStatus === query.discrepancyStatus) &&
        (!query.centreId || row.centreId === query.centreId) &&
        (!query.shelterId || row.shelterId === query.shelterId),
    );
  const context = projectionContext();
  const data = available
    ? (await Promise.all(rows.map((row) => availableDto(row, context)))).filter(
        (row) => row !== null,
      )
    : query.includeLocations
      ? await addDeliveryLocations(
          rows.map((row) => toDeliveryDto(row, actor.role === "ADMIN")),
        )
      : rows.map((row) => toDeliveryDto(row, actor.role === "ADMIN"));
  return {
    data,
    nextCursor: result.LastEvaluatedKey
      ? encodeCursor(domainIdSchema.parse(result.LastEvaluatedKey.SK), scope)
      : null,
  };
}
