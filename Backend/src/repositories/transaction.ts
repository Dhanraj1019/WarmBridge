import {
  TransactWriteCommand,
  type TransactWriteCommandInput,
} from "@aws-sdk/lib-dynamodb";
import {
  prepareGuardWrites,
  type GuardOptions,
} from "./lifecycle.repository.js";
import { documentClient } from "../config/dynamodb.js";
import { getEnvironment } from "../config/env.js";
export type TransactionItem = NonNullable<
  TransactWriteCommandInput["TransactItems"]
>[number];
export function conditionalPut(item: Record<string, unknown>): TransactionItem {
  return {
    Put: {
      TableName: getEnvironment().TABLE_NAME,
      Item: item,
      ConditionExpression:
        "attribute_not_exists(PK) AND attribute_not_exists(SK)",
    },
  };
}
export async function commitTransaction(
  items: TransactionItem[],
  guards: GuardOptions,
) {
  // Append guards so all existing domain cancellation positions remain stable.
  const writes = [...items, ...(await prepareGuardWrites(guards))];
  const keys = writes.map((entry) => {
    const op =
      entry.Put ?? entry.Update ?? entry.ConditionCheck ?? entry.Delete;
    if (!op) throw new Error("Missing transaction operation.");
    const key = "Item" in op ? op.Item! : op.Key!;
    return JSON.stringify([op.TableName, key.PK, key.SK]);
  });
  if (
    new Set(keys).size !== keys.length ||
    writes.length > 100 ||
    writes.length === 0
  )
    throw new Error("Invalid or duplicate transaction target.");
  try {
    await documentClient.send(
      new TransactWriteCommand({ TransactItems: writes }),
    );
  } catch (error) {
    const codes = transactionCancellationCodes(error);
    if (codes.slice(items.length).includes("ConditionalCheckFailed")) {
      // Domain callers must receive a dependency/conflict result, never false success.
      throw Object.assign(
        new Error("Scoped revision changed. Retry the original request."),
        { name: "TransactionConflictException" },
      );
    }
    throw error;
  }
}
export function transactionCancellationCodes(error: unknown): string[] {
  if (
    !error ||
    typeof error !== "object" ||
    !("name" in error) ||
    error.name !== "TransactionCanceledException"
  )
    return [];
  const reasons =
    "CancellationReasons" in error ? error.CancellationReasons : undefined;
  return Array.isArray(reasons)
    ? reasons.map((reason: unknown) =>
        reason &&
        typeof reason === "object" &&
        "Code" in reason &&
        typeof reason.Code === "string"
          ? reason.Code
          : "Unknown",
      )
    : [];
}
