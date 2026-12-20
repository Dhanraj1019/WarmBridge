import { createHash, randomUUID } from "node:crypto";
import { z } from "zod";
import type { TransactWriteCommandInput } from "@aws-sdk/lib-dynamodb";

export const text = z
  .string()
  .min(1)
  .refine((s) => s.trim() === s && !/\p{Cc}/u.test(s));
export const digestSchema = z.string().regex(/^[a-f0-9]{64}$/);
export const targetSchema = z
  .strictObject({
    accountId: z.string().regex(/^\d{12}$/),
    region: z.literal("ap-south-1"),
    campaignId: z.literal("winter-demo-2026"),
    stackName: text,
    stackArn: text,
    tableName: text,
    tableArn: text,
    poolId: z.string().regex(/^ap-south-1_[A-Za-z0-9]+$/),
  })
  .superRefine((t, c) => {
    if (
      !t.stackArn.startsWith(
        `arn:aws:cloudformation:${t.region}:${t.accountId}:stack/${t.stackName}/`,
      ) ||
      t.tableArn !==
        `arn:aws:dynamodb:${t.region}:${t.accountId}:table/${t.tableName}`
    )
      c.addIssue({ code: "custom", message: "Target ARN mismatch" });
  });
export type Target = z.infer<typeof targetSchema>;
export const identitySchema = z.strictObject({
  username: text,
  sub: text,
  enabled: z.boolean(),
  status: text,
});
export const snapshotSchema = z.strictObject({
  target: targetSchema,
  capturedAt: z.iso.datetime(),
  records: z.array(z.record(z.string(), z.unknown())).max(10000),
  identities: z.array(identitySchema).max(10000),
  tableComplete: z.literal(true),
  poolComplete: z.literal(true),
});
export type Snapshot = z.infer<typeof snapshotSchema>;
export type Item = Record<string, unknown>;
export type Tx = NonNullable<
  TransactWriteCommandInput["TransactItems"]
>[number];
export const evidenceSchema = z.strictObject({
  reference: z.uuid(),
  operatorArn: text,
  target: targetSchema,
  manifestHash: digestSchema,
  reviewedAt: z.iso.datetime(),
  expiresAt: z.iso.datetime(),
  templateHash: digestSchema,
  revisionMode: z.enum(["DISABLED", "ENFORCED"]),
  runtimeWritersStopped: z.literal(true),
  operatorWritersExcluded: z.literal(true),
  providerRequestsDrained: z.literal(true),
});
export type Evidence = z.infer<typeof evidenceSchema>;
export interface Port {
  inspect(target: Target): Promise<{
    operatorArn: string;
    templateHash: string;
    revisionMode: "DISABLED" | "ENFORCED";
  }>;
  snapshot(target: Target): Promise<Snapshot>;
  get(
    target: Target,
    key: { PK: string; SK: string },
  ): Promise<Item | undefined>;
  transact(target: Target, items: Tx[], token: string): Promise<void>;
  pause(): Promise<void>;
  now(): string;
}
export class ToolError extends Error {
  constructor(public readonly code: string) {
    super(
      `Lifecycle tooling stopped: ${code}. Private service details are not logged.`,
    );
  }
}
export function requireSafe(value: unknown, code: string): asserts value {
  if (!value) throw new ToolError(code);
}
export function canonical(value: unknown): string {
  if (Array.isArray(value)) return "[" + value.map(canonical).join(",") + "]";
  if (value && typeof value === "object")
    return (
      "{" +
      Object.entries(value)
        .filter(([, v]) => v !== undefined)
        .sort(([a], [b]) => a.localeCompare(b))
        .map(([k, v]) => JSON.stringify(k) + ":" + canonical(v))
        .join(",") +
      "}"
    );
  return JSON.stringify(value);
}
export const hash = (value: unknown) =>
  createHash("sha256").update(canonical(value)).digest("hex");
export const same = (a: unknown, b: unknown) => canonical(a) === canonical(b);
export const keyOf = (r: Item) => `${String(r.PK)}\u0000${String(r.SK)}`;
export const opPartition = (t: Target) => `CAMP#${t.campaignId}#OPS`;
export const lifePartition = (t: Target) => `CAMP#${t.campaignId}#LIFECYCLE`;
export function condition(
  t: Target,
  record: Item | undefined,
  key: Item,
): NonNullable<Tx["ConditionCheck"]> {
  if (!record)
    return {
      TableName: t.tableName,
      Key: key,
      ConditionExpression: "attribute_not_exists(PK)",
    };
  const entries = Object.entries(record).filter(([, v]) => v !== undefined);
  return {
    TableName: t.tableName,
    Key: key,
    ConditionExpression: entries.map((_, i) => `#f${i} = :v${i}`).join(" AND "),
    ExpressionAttributeNames: Object.fromEntries(
      entries.map(([k], i) => [`#f${i}`, k]),
    ),
    ExpressionAttributeValues: Object.fromEntries(
      entries.map(([, v], i) => [`:v${i}`, v]),
    ),
  };
}
export function put(t: Target, after: Item, before?: Item): Tx {
  const { Key: _key, ...check } = condition(t, before, {
    PK: after.PK,
    SK: after.SK,
  });
  void _key;
  return { Put: { ...check, Item: after } };
}
export function check(t: Target, record: Item): Tx {
  return {
    ConditionCheck: condition(t, record, { PK: record.PK, SK: record.SK }),
  };
}
export async function attest(
  port: Port,
  raw: unknown,
  target: Target,
  manifestHash: string,
) {
  const e = evidenceSchema.parse(raw),
    now = Date.parse(port.now());
  requireSafe(
    same(e.target, target) && e.manifestHash === manifestHash,
    "APPROVAL_TARGET_OR_HASH",
  );
  requireSafe(
    Date.parse(e.reviewedAt) <= now &&
      Date.parse(e.expiresAt) > now &&
      Date.parse(e.expiresAt) - Date.parse(e.reviewedAt) <= 3600000,
    "APPROVAL_EXPIRED",
  );
  const actual = await port.inspect(target);
  requireSafe(
    actual.operatorArn === e.operatorArn &&
      actual.templateHash === e.templateHash &&
      actual.revisionMode === e.revisionMode,
    "OPERATOR_OR_RELEASE_CHANGED",
  );
  return e;
}
export function audit(
  t: Target,
  id: string,
  step: string,
  manifestHash: string,
  operatorArn: string,
  at: string,
  action:
    | "LIFECYCLE_BOOTSTRAP_APPLIED"
    | "LIFECYCLE_COVERAGE_CERTIFIED"
    | "LIFECYCLE_OPERATOR_RECOVERED",
): Item {
  // IDs/time are fixed by the reviewed manifest, including across lost acknowledgments.
  const uuid = hash([id, step]).slice(0, 32).split("");
  uuid[12] = "4";
  uuid[16] = "8";
  const h = uuid.join(""),
    auditId = `${h.slice(0, 8)}-${h.slice(8, 12)}-${h.slice(12, 16)}-${h.slice(16, 20)}-${h.slice(20)}`;
  return {
    PK: `CAMP#${t.campaignId}#AUDIT`,
    SK: `${at}#${auditId}`,
    entityType: "AUDIT",
    id: auditId,
    campaignId: t.campaignId,
    actorId: operatorArn,
    actorRole: "OPERATOR",
    action,
    entityId: id,
    occurredAt: at,
    requestId: id,
    metadata: { operatorTool: true, manifestHash, step },
  };
}
export const newId = () => randomUUID();
export function validateTransaction(items: Tx[]) {
  const keys = items.map((i) => {
    const op = i.Put ?? i.ConditionCheck ?? i.Update ?? i.Delete;
    requireSafe(op, "EMPTY_TRANSACTION_ITEM");
    return keyOf("Item" in op ? op.Item! : op.Key!);
  });
  requireSafe(
    items.length > 0 &&
      items.length <= 100 &&
      new Set(keys).size === keys.length &&
      Buffer.byteLength(canonical(items)) < 3500000,
    "TRANSACTION_BOUND",
  );
}
