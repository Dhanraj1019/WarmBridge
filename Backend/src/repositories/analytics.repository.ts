import { QueryCommand } from "@aws-sdk/lib-dynamodb";
import { z } from "zod";
import { documentClient } from "../config/dynamodb.js";
import { getEnvironment } from "../config/env.js";
import { donationSchema } from "../schemas/donation.js";
import { inventorySchema } from "../schemas/inventory.js";
import { requirementSchema } from "../schemas/requirement.js";
import { deliverySchema } from "../schemas/delivery.js";
import { organizationSchema } from "../schemas/organization.js";
import { managedMemberSchema as memberSchema } from "../schemas/lifecycle.js";
import { HttpError } from "../utils/errors.js";
import { databaseFailure } from "../utils/database.js";

export const ANALYTICS_RECORD_LIMIT = 2000;
const unavailable = () =>
  new HttpError(
    503,
    "ANALYTICS_INCOMPLETE",
    "Complete analytics could not be calculated. Retry or contact your coordinator.",
  );
// Retain strict counter/identity validation but report conservation differences explicitly.
// The business inventory validator is unchanged and still enforces conservation.
const inventoryReadSchema = z
  .strictObject(inventorySchema.shape)
  .refine(
    (r) =>
      r.PK === `CAMP#${r.campaignId}#INV` &&
      r.SK === `${r.centreId}#${r.category}`,
  );
async function partition<T>(
  suffix: string,
  schema: z.ZodType<T>,
  deadline: number,
) {
  const env = getEnvironment(),
    PK = `CAMP#${env.CAMPAIGN_ID}#${suffix}`;
  const records: T[] = [],
    seen = new Set<string>(),
    cursors = new Set<string>();
  let after: string | undefined;
  for (let page = 0; page < 100; page++) {
    if (Date.now() >= deadline) throw unavailable();
    let response;
    try {
      response = await documentClient.send(
        new QueryCommand({
          TableName: env.TABLE_NAME,
          KeyConditionExpression: "PK = :pk",
          ExpressionAttributeValues: { ":pk": PK },
          ConsistentRead: true,
          Limit: Math.min(50, ANALYTICS_RECORD_LIMIT + 1 - records.length),
          ...(after ? { ExclusiveStartKey: { PK, SK: after } } : {}),
        }),
        {
          abortSignal: AbortSignal.timeout(
            Math.max(1, Math.min(3000, deadline - Date.now())),
          ),
        },
      );
    } catch (error) {
      throw databaseFailure(error, "Query");
    }
    for (const row of response.Items ?? []) {
      const parsed = schema.safeParse(row);
      if (
        !parsed.success ||
        row.PK !== PK ||
        typeof row.SK !== "string" ||
        seen.has(row.SK)
      )
        throw unavailable();
      seen.add(row.SK);
      records.push(parsed.data);
      if (records.length > ANALYTICS_RECORD_LIMIT) throw unavailable();
    }
    if (!response.LastEvaluatedKey) return records;
    const key = response.LastEvaluatedKey;
    if (
      key.PK !== PK ||
      typeof key.SK !== "string" ||
      !key.SK ||
      cursors.has(key.SK)
    )
      throw unavailable();
    cursors.add(key.SK);
    after = key.SK;
  }
  throw unavailable();
}
export async function loadAnalyticsSources(deadline = Date.now() + 7000) {
  // Sequential partitions reduce bursts against the existing read capacity.
  const organizations = await partition("ORG", organizationSchema, deadline);
  const donations = await partition("DONATION", donationSchema, deadline);
  const inventory = await partition("INV", inventoryReadSchema, deadline);
  const requirements = await partition("REQ", requirementSchema, deadline);
  const deliveries = await partition("DEL", deliverySchema, deadline);
  const members = await partition("MEMBER", memberSchema, deadline);
  return {
    organizations,
    donations,
    inventory,
    requirements,
    deliveries,
    members,
  };
}
export type AnalyticsSources = Awaited<ReturnType<typeof loadAnalyticsSources>>;
