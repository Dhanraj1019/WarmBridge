import { GetCommand } from "@aws-sdk/lib-dynamodb";
import { documentClient } from "../config/dynamodb.js";
import { getEnvironment } from "../config/env.js";
import {
  lifecycleGuardSchema,
  lifecycleCoverageSchema,
  type LifecycleGuard,
} from "../schemas/lifecycle.js";
import { DatabaseUnavailableError } from "../utils/errors.js";
import { databaseFailure } from "../utils/database.js";
import type { TransactionItem } from "./transaction.js";

export type LifecycleScope = {
  targetType: "ORGANIZATION" | "USER";
  targetId: string;
};
export type GuardOptions = {
  scopes: LifecycleScope[];
  createScopes?: LifecycleScope[];
  management?: boolean;
  operationId?: string;
};
export const organizationScope = (targetId: string): LifecycleScope => ({
  targetType: "ORGANIZATION",
  targetId,
});
export const userScope = (targetId: string): LifecycleScope => ({
  targetType: "USER",
  targetId,
});
export function guardKey(scope: LifecycleScope) {
  if (
    !["ORGANIZATION", "USER"].includes(scope.targetType) ||
    !scope.targetId ||
    scope.targetId.trim() !== scope.targetId ||
    /\p{Cc}/u.test(scope.targetId)
  )
    throw new Error("Invalid lifecycle scope.");
  return {
    PK: `CAMP#${getEnvironment().CAMPAIGN_ID}#LIFECYCLE`,
    SK: `${scope.targetType === "USER" ? "USER" : "ORG"}#${scope.targetId}`,
  };
}
export function lifecycleEnforced(): boolean {
  const mode = process.env.LIFECYCLE_REVISION_MODE ?? "DISABLED";
  if (mode !== "DISABLED" && mode !== "ENFORCED")
    throw new Error("Invalid lifecycle revision mode.");
  return mode === "ENFORCED";
}
const unavailable = () => new DatabaseUnavailableError();
export function newGuard(scope: LifecycleScope): LifecycleGuard {
  return lifecycleGuardSchema.parse({
    ...guardKey(scope),
    entityType: "LIFECYCLE_GUARD",
    campaignId: getEnvironment().CAMPAIGN_ID,
    ...scope,
    protocol: 1,
    revision: 1,
    updatedAt: new Date().toISOString(),
  });
}
export async function readGuard(
  scope: LifecycleScope,
): Promise<LifecycleGuard> {
  const key = guardKey(scope);
  let item: unknown;
  try {
    item = (
      await documentClient.send(
        new GetCommand({
          TableName: getEnvironment().TABLE_NAME,
          Key: key,
          ConsistentRead: true,
        }),
      )
    ).Item;
  } catch (error) {
    throw databaseFailure(error, "GetItem");
  }
  const parsed = lifecycleGuardSchema.safeParse(item);
  if (
    !parsed.success ||
    parsed.data.PK !== key.PK ||
    parsed.data.SK !== key.SK ||
    parsed.data.revision === Number.MAX_SAFE_INTEGER
  )
    throw unavailable();
  return parsed.data;
}
export async function readLifecycleCoverage() {
  const PK = `CAMP#${getEnvironment().CAMPAIGN_ID}#LIFECYCLE`;
  let item: unknown;
  try {
    item = (
      await documentClient.send(
        new GetCommand({
          TableName: getEnvironment().TABLE_NAME,
          Key: { PK, SK: "COVERAGE" },
          ConsistentRead: true,
        }),
      )
    ).Item;
  } catch (error) {
    throw databaseFailure(error, "GetItem");
  }
  const parsed = lifecycleCoverageSchema.safeParse(item);
  if (
    !parsed.success ||
    parsed.data.PK !== PK ||
    parsed.data.state !== "VERIFIED"
  )
    throw unavailable();
  return parsed.data;
}
export function guardRevisionUpdate(
  guard: LifecycleGuard,
  options: Pick<GuardOptions, "management" | "operationId"> = {},
): TransactionItem {
  if (guard.revision === Number.MAX_SAFE_INTEGER) throw unavailable();
  return {
    Update: {
      TableName: getEnvironment().TABLE_NAME,
      Key: { PK: guard.PK, SK: guard.SK },
      UpdateExpression: "SET revision = :next, updatedAt = :now",
      ConditionExpression:
        "entityType = :entity AND campaignId = :campaign AND protocol = :protocol AND targetType = :type AND targetId = :id AND revision = :revision" +
        (options.management
          ? " AND (attribute_not_exists(pendingOperationId) OR pendingOperationId = :operation)"
          : ""),
      ExpressionAttributeValues: {
        ":entity": "LIFECYCLE_GUARD",
        ":campaign": guard.campaignId,
        ":protocol": 1,
        ":type": guard.targetType,
        ":id": guard.targetId,
        ":revision": guard.revision,
        ":next": guard.revision + 1,
        ":now": new Date().toISOString(),
        ...(options.management
          ? { ":operation": options.operationId ?? "NO_OPERATION" }
          : {}),
      },
    },
  };
}
export async function prepareGuardWrites(
  options: GuardOptions,
): Promise<TransactionItem[]> {
  // No reads, bootstrap writes or altered transaction shape before separately approved rollout.
  if (!lifecycleEnforced()) return [];
  const scopes = new Map<string, { scope: LifecycleScope; create: boolean }>();
  for (const scope of options.scopes)
    scopes.set(JSON.stringify(guardKey(scope)), { scope, create: false });
  for (const scope of options.createScopes ?? []) {
    const key = JSON.stringify(guardKey(scope));
    if (scopes.has(key) && !scopes.get(key)!.create)
      throw new Error("Cannot create and advance the same guard.");
    scopes.set(key, { scope, create: true });
  }
  return Promise.all(
    [...scopes.values()].map(async ({ scope, create }) =>
      create
        ? {
            Put: {
              TableName: getEnvironment().TABLE_NAME,
              Item: newGuard(scope),
              ConditionExpression:
                "attribute_not_exists(PK) AND attribute_not_exists(SK)",
            },
          }
        : guardRevisionUpdate(await readGuard(scope), options),
    ),
  );
}
