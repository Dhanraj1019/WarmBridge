import {
  TransactWriteCommand,
  type TransactWriteCommandInput,
} from "@aws-sdk/lib-dynamodb";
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
export async function commitTransaction(items: TransactionItem[]) {
  // Leave cancellation codes available to the service; never return/log raw SDK errors.
  await documentClient.send(new TransactWriteCommand({ TransactItems: items }));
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
