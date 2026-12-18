import { QueryCommand } from "@aws-sdk/lib-dynamodb";
import { z } from "zod";
import { documentClient } from "../config/dynamodb.js";
import { getEnvironment } from "../config/env.js";
import { PLANNER_PARTITION_LIMIT } from "../algorithms/allocation.js";
import {
  inventorySchema,
  inventorySortKeySchema,
} from "../schemas/inventory.js";
import { requirementSchema } from "../schemas/requirement.js";
import { organizationSchema } from "../schemas/organization.js";
import { domainIdSchema } from "../schemas/donation.js";
import { databaseFailure } from "../utils/database.js";
import { DatabaseOperationError, HttpError } from "../utils/errors.js";
export const plannerLimitFailure = () =>
  new HttpError(
    413,
    "PROCESSING_LIMIT_EXCEEDED",
    "Allocation planning supports at most 2000 records in each inventory, requirements and organizations partition. Contact your coordinator; no partial plan was generated.",
  );
async function partition<T>(
  suffix: string,
  schema: z.ZodType<T>,
  sortKey: z.ZodType<string>,
) {
  const environment = getEnvironment(),
    PK = `CAMP#${environment.CAMPAIGN_ID}#${suffix}`;
  const records: T[] = [],
    seen = new Set<string>();
  let after: string | undefined;
  // A final one-record probe distinguishes an exact-limit partition from overflow.
  for (let page = 0; page <= PLANNER_PARTITION_LIMIT; page++) {
    let result;
    try {
      result = await documentClient.send(
        new QueryCommand({
          TableName: environment.TABLE_NAME,
          KeyConditionExpression: "PK = :pk",
          ExpressionAttributeValues: { ":pk": PK },
          ConsistentRead: true,
          Limit: Math.min(50, PLANNER_PARTITION_LIMIT + 1 - records.length),
          ...(after ? { ExclusiveStartKey: { PK, SK: after } } : {}),
        }),
      );
    } catch (error) {
      throw databaseFailure(error, "Query");
    }
    for (const item of result.Items ?? []) {
      const parsed = schema.safeParse(item);
      if (!parsed.success || item.PK !== PK || seen.has(String(item.SK)))
        throw new DatabaseOperationError();
      seen.add(String(item.SK));
      records.push(parsed.data);
      if (records.length > PLANNER_PARTITION_LIMIT) throw plannerLimitFailure();
    }
    if (!result.LastEvaluatedKey) return records;
    const key = result.LastEvaluatedKey,
      parsedKey = sortKey.safeParse(key.SK);
    if (key.PK !== PK || !parsedKey.success || parsedKey.data === after)
      throw new DatabaseOperationError();
    after = parsedKey.data;
  }
  throw plannerLimitFailure();
}
export async function loadAllocationInputs() {
  const [inventory, requirements, organizations] = await Promise.all([
    partition("INV", inventorySchema, inventorySortKeySchema),
    partition("REQ", requirementSchema, domainIdSchema),
    partition("ORG", organizationSchema, domainIdSchema),
  ]);
  return {
    campaignId: getEnvironment().CAMPAIGN_ID,
    inventory,
    requirements,
    organizations,
  };
}
