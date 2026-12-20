import {
  GetCommand,
  BatchGetCommand,
  QueryCommand,
  TransactWriteCommand,
  type TransactWriteCommandInput,
} from "@aws-sdk/lib-dynamodb";
type Item = Record<string, unknown>;
type TransactionItem = NonNullable<
  TransactWriteCommandInput["TransactItems"]
>[number];
const keyOf = (item: Item) => JSON.stringify([item.PK, item.SK]);
/** A small mocked expression evaluator, never an AWS integration-test substitute. */
export function memoryDatabase() {
  const records = new Map<string, Item>();
  const calls: (
    GetCommand | QueryCommand | BatchGetCommand | TransactWriteCommand
  )[] = [];
  const save = (item: Item) => records.set(keyOf(item), structuredClone(item));
  const read = (key: Item) => {
    const item = records.get(keyOf(key));
    return item ? structuredClone(item) : undefined;
  };
  const evaluate = (
    expression: string,
    stored: Item | undefined,
    names: Record<string, string> = {},
    values: Record<string, unknown> = {},
  ): boolean =>
    expression.split(/\s+AND\s+/).every((term) => {
      if (term.trim().startsWith("(")) {
        return term
          .trim()
          .slice(1, -1)
          .split(" OR ")
          .some((part) => evaluate(part, stored, names, values));
      }
      const missing = /^attribute_not_exists\(([^)]+)\)$/.exec(term.trim());
      if (missing)
        return stored?.[names[missing[1]!] ?? missing[1]!] === undefined;
      const equal = /^([^ ]+) = ([^ ]+)$/.exec(term.trim());
      if (!equal) throw Error("Unsupported expression in mocked database.");
      const actual = equal[1]!
        .split(".")
        .reduce<unknown>(
          (value, part) =>
            value && typeof value === "object"
              ? (value as Item)[names[part] ?? part]
              : undefined,
          stored,
        );
      return actual === values[equal[2]!];
    });
  const state = {
    records,
    calls,
    save,
    read,
    beforeCommit: undefined as
      undefined | ((command: TransactWriteCommand) => void | Promise<void>),
    afterCommit: undefined as undefined | (() => void),
    failure: undefined as unknown,
    queryResult: undefined as
      undefined | { Items?: Item[]; LastEvaluatedKey?: Item },
    send: async (
      command:
        GetCommand | QueryCommand | BatchGetCommand | TransactWriteCommand,
    ) => {
      calls.push(command);
      if (command instanceof BatchGetCommand)
        return {
          Responses: Object.fromEntries(
            Object.entries(command.input.RequestItems!).map(
              ([table, request]) => [
                table,
                (request.Keys ?? []).map((key) => read(key)).filter(Boolean),
              ],
            ),
          ),
        };
      if (command instanceof GetCommand)
        return { Item: read(command.input.Key!), $metadata: {} };
      if (command instanceof QueryCommand) {
        if (state.queryResult) return structuredClone(state.queryResult);
        const values = command.input.ExpressionAttributeValues!;
        const rows = [...records.values()].filter(
          (item) =>
            item.PK === values[":pk"] &&
            (!values[":prefix"] ||
              String(item.SK).startsWith(String(values[":prefix"]))),
        );
        const start = command.input.ExclusiveStartKey
          ? rows.findIndex(
              (row) => keyOf(row) === keyOf(command.input.ExclusiveStartKey!),
            ) + 1
          : 0;
        const page = rows.slice(start, start + command.input.Limit!);
        return {
          Items: page
            .filter(
              (item) =>
                !command.input.FilterExpression ||
                evaluate(
                  command.input.FilterExpression,
                  item,
                  command.input.ExpressionAttributeNames,
                  values,
                ),
            )
            .map((item) => structuredClone(item)),
          ...(start + page.length < rows.length
            ? { LastEvaluatedKey: { PK: page.at(-1)!.PK, SK: page.at(-1)!.SK } }
            : {}),
        };
      }
      await state.beforeCommit?.(command);
      if (state.failure) throw state.failure;
      const items = command.input.TransactItems!;
      const keys = items.map((entry) => {
        const operation = entry.ConditionCheck ?? entry.Update ?? entry.Put!;
        return keyOf("Item" in operation ? operation.Item! : operation.Key!);
      });
      if (new Set(keys).size !== keys.length)
        throw Error("Duplicate transaction target.");
      const failed = items.map((entry) => {
        const op = entry.ConditionCheck ?? entry.Update ?? entry.Put!;
        const key = "Item" in op ? op.Item! : op.Key!;
        return evaluate(
          op.ConditionExpression!,
          read(key),
          op.ExpressionAttributeNames,
          op.ExpressionAttributeValues,
        )
          ? "None"
          : "ConditionalCheckFailed";
      });
      if (failed.some((code) => code !== "None"))
        throw Object.assign(new Error("private cancellation details"), {
          name: "TransactionCanceledException",
          CancellationReasons: failed.map((Code) => ({ Code })),
        });
      const staged: Item[] = [];
      for (const entry of items) {
        if (entry.Put) staged.push(entry.Put.Item!);
        if (entry.Update) {
          const op = entry.Update;
          const next = read(op.Key!)!;
          const [setExpression, removeExpression] =
            op.UpdateExpression!.split(" REMOVE ");
          for (const assignment of setExpression!
            .replace(/^SET /, "")
            .split(",")) {
            const [name, value] = assignment.trim().split(/\s*=\s*/);
            next[op.ExpressionAttributeNames?.[name!] ?? name!] =
              op.ExpressionAttributeValues![value!];
          }
          for (const name of removeExpression?.split(",") ?? [])
            delete next[
              op.ExpressionAttributeNames?.[name.trim()] ?? name.trim()
            ];
          staged.push(next);
        }
      }
      staged.forEach(save);
      state.afterCommit?.();
      return {};
    },
  };
  return state;
}
export type MemoryDatabase = ReturnType<typeof memoryDatabase>;
export type MockTransactionItem = TransactionItem;
