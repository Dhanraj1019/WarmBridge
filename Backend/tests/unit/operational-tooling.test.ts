import { beforeEach, describe, expect, it, vi } from "vitest";
import { randomUUID } from "node:crypto";
import {
  planBootstrap,
  applyBootstrap,
  inventory,
  sourceHash,
  verifyBootstrap,
} from "../../scripts/lifecycle/bootstrap.js";
import {
  planRecovery,
  recoverLifecycle,
} from "../../scripts/lifecycle/recovery.js";
import {
  prepareIntegration,
  runPreparedIntegration,
  integrationCases,
} from "../../scripts/lifecycle/integration.js";
import { integrationFixtures } from "../../scripts/lifecycle/local-integration.js";
import { parseToolArgs } from "../../scripts/lifecycle-tool.js";
import { createAwsPort } from "../../scripts/lifecycle/aws-port.js";
import {
  planProvisioningRecovery,
  recoverProvisioning,
  dispatchHash,
} from "../../scripts/lifecycle/provisioning-recovery.js";
import { operationSchema } from "../../src/schemas/management.js";
import {
  type Item,
  type Port,
  type Target,
  type Snapshot,
  type Tx,
  type Evidence,
  hash,
  same,
  keyOf,
  lifePartition,
  validateTransaction,
} from "../../scripts/lifecycle/contracts.js";
import { auditSchema } from "../../src/repositories/audit.repository.js";
import {
  org,
  profile,
  now,
  campaignId,
  stock,
} from "../helpers/allocation-fixtures.js";
import { lifecycleOperationSchema } from "../../src/schemas/lifecycle.js";

const target: Target = {
  accountId: "123456789012",
  region: "ap-south-1",
  campaignId: "winter-demo-2026",
  stackName: "warmbridge-dev",
  stackArn:
    "arn:aws:cloudformation:ap-south-1:123456789012:stack/warmbridge-dev/fixture",
  tableName: "fixture-data",
  tableArn: "arn:aws:dynamodb:ap-south-1:123456789012:table/fixture-data",
  poolId: "ap-south-1_Fixture",
};
const operatorArn = "arn:aws:sts::123456789012:assumed-role/Fixture/operator";
const prefix = `CAMP#${campaignId}#`;
let records: Map<string, Item>, identities: Snapshot["identities"], port: Port;
let before: ((items: Tx[]) => void) | undefined,
  after: (() => void) | undefined;
let committed: number, mode: "DISABLED" | "ENFORCED";
const save = (r: Item) => records.set(keyOf(r), structuredClone(r));
const read = (PK: string, SK: string) =>
  structuredClone(records.get(keyOf({ PK, SK })));
const review = () => ({
  bindings: identities
    .filter((i) => ["manager-a", "volunteer-a"].includes(i.sub))
    .map((i) => ({
      sub: i.sub,
      username: i.username,
      userPoolId: target.poolId,
      reviewReference: "00000000-0000-4000-8000-000000000001",
    })),
  exclusions: [],
});
const snap = (): Snapshot => ({
  target,
  capturedAt: now,
  records: structuredClone([...records.values()]),
  identities: structuredClone(identities),
  tableComplete: true,
  poolComplete: true,
});
const approve = (manifest: unknown): Evidence => ({
  reference: randomUUID(),
  operatorArn,
  target,
  manifestHash: hash(manifest),
  templateHash: hash("template"),
  revisionMode: mode,
  reviewedAt: now,
  expiresAt: "2026-12-18T00:30:00.000Z",
  runtimeWritersStopped: true,
  operatorWritersExcluded: true,
  providerRequestsDrained: true,
});
const evalCondition = (item: Tx) => {
  const op = item.ConditionCheck ?? item.Put!;
  const key = "Item" in op ? op.Item! : op.Key!;
  const row = records.get(keyOf(key));
  if (op.ConditionExpression === "attribute_not_exists(PK)") return !row;
  return op.ConditionExpression!.split(" AND ").every((term) => {
    const [name, , value] = term.split(" ");
    return same(
      row?.[op.ExpressionAttributeNames![name!]!],
      op.ExpressionAttributeValues![value!],
    );
  });
};
beforeEach(() => {
  records = new Map();
  committed = 0;
  before = undefined;
  after = undefined;
  mode = "DISABLED";
  save(org("centre-a", "CENTRE", { latitude: 0, longitude: 0 }));
  save(org("shelter-a", "SHELTER", { active: false }));
  save(
    profile({
      PK: "USER#manager-a",
      userId: "manager-a",
      role: "CENTRE_MANAGER",
      organizationId: "centre-a",
    }),
  );
  save(
    profile({
      PK: "USER#volunteer-a",
      userId: "volunteer-a",
      role: "VOLUNTEER",
      active: false,
    }),
  );
  identities = [
    {
      sub: "manager-a",
      username: "canonical-manager",
      enabled: true,
      status: "CONFIRMED",
    },
    {
      sub: "volunteer-a",
      username: "canonical-volunteer",
      enabled: false,
      status: "CONFIRMED",
    },
  ];
  port = {
    now: () => now,
    pause: vi.fn(async () => {}),
    inspect: vi.fn(async () => ({
      operatorArn,
      templateHash: hash("template"),
      revisionMode: mode,
    })),
    snapshot: vi.fn(async () => snap()),
    get: vi.fn(async (_, key) => read(key.PK, key.SK)),
    transact: vi.fn(async (_, items) => {
      validateTransaction(items);
      before?.(items);
      if (!items.every(evalCondition))
        throw Error("synthetic conditional failure");
      for (const item of items) if (item.Put) save(item.Put.Item!);
      committed++;
      after?.();
    }),
  };
});
it("plans an offline default dry-run with no service reads or writes", async () => {
  const m = planBootstrap(snap(), review());
  const result = await applyBootstrap(m, port);
  expect(result).toMatchObject({ mode: "DRY_RUN", guards: 4, members: 2 });
  expect(port.inspect).not.toHaveBeenCalled();
  expect(committed).toBe(0);
  expect(parseToolArgs([]).command).toBe("help");
  expect(() => parseToolArgs(["--apply"])).toThrow();
});
it("bootstraps active/inactive organizations and users, preserves source profiles/coordinates and certifies last", async () => {
  const initial = snap(),
    m = planBootstrap(initial, review());
  const result = await applyBootstrap(m, port, approve(m));
  expect(result.mode).toBe("APPLIED");
  expect(read(lifePartition(target), "COVERAGE")).toMatchObject({
    state: "VERIFIED",
    version: 2,
    reconciliationReference: m.id,
  });
  expect(read(lifePartition(target), "USER#volunteer-a")).toMatchObject({
    revision: 1,
  });
  for (const row of initial.records)
    expect(read(String(row.PK), String(row.SK))).toEqual(row);
  for (const row of [...records.values()].filter(
    (r) => r.entityType === "AUDIT",
  ))
    expect(auditSchema.safeParse(row).success).toBe(true);
  expect(committed).toBe(6);
});
it("replays a completed reviewed manifest without duplicate writes or audit", async () => {
  const m = planBootstrap(snap(), review()),
    approval = approve(m);
  await applyBootstrap(m, port, approval);
  const count = records.size,
    writes = committed;
  await applyBootstrap(m, port, approval);
  expect(committed).toBe(writes);
  expect(records.size).toBe(count);
});
it.each([1, 2, 4, 5])(
  "resumes interruption after transaction %i without premature coverage",
  async (count) => {
    const m = planBootstrap(snap(), review()),
      approval = approve(m);
    port.pause = async () => {
      if (committed === count) throw Error("synthetic interruption");
    };
    await expect(applyBootstrap(m, port, approval)).rejects.toThrow();
    expect(read(lifePartition(target), "COVERAGE")?.state).toBe(
      "REQUIRES_REVIEW",
    );
    port.pause = async () => {};
    await applyBootstrap(m, port, approval);
    expect(committed).toBe(6);
    expect(read(lifePartition(target), "COVERAGE")?.state).toBe("VERIFIED");
  },
);
it("reconciles a lost transaction acknowledgment through its durable checkpoint", async () => {
  const m = planBootstrap(snap(), review());
  let lost = false;
  after = () => {
    if (!lost) {
      lost = true;
      throw Error("lost acknowledgment");
    }
  };
  await applyBootstrap(m, port, approve(m));
  expect(committed).toBe(6);
});
it("does not certify when a completed batch is subsequently missing a guard", async () => {
  const m = planBootstrap(snap(), review());
  after = () => {
    if (committed === 5)
      records.delete(
        keyOf({ PK: lifePartition(target), SK: "USER#volunteer-a" }),
      );
  };
  await expect(applyBootstrap(m, port, approve(m))).rejects.toThrow(
    "INCOMPLETE_COVERAGE",
  );
  expect(read(lifePartition(target), "COVERAGE")?.state).toBe(
    "REQUIRES_REVIEW",
  );
});
it("atomically rejects a changed coverage certificate at final commit", async () => {
  const m = planBootstrap(snap(), review());
  before = (items) => {
    if (items.some((i) => i.Put?.Item?.state === "VERIFIED"))
      save({ ...read(lifePartition(target), "COVERAGE")!, version: 9 });
  };
  await expect(applyBootstrap(m, port, approve(m))).rejects.toThrow(
    "BATCH_NOT_CONFIRMED",
  );
  expect(read(lifePartition(target), "COVERAGE")?.state).toBe(
    "REQUIRES_REVIEW",
  );
  expect(
    [...records.values()].some(
      (r) => r.action === "LIFECYCLE_COVERAGE_CERTIFIED",
    ),
  ).toBe(false);
});
it.each([0, 2, Number.MAX_SAFE_INTEGER])(
  "rejects malformed/exhausted guard protocol or revision %i",
  (value) => {
    save({
      PK: lifePartition(target),
      SK: "ORG#centre-a",
      entityType: "LIFECYCLE_GUARD",
      campaignId,
      targetType: "ORGANIZATION",
      targetId: "centre-a",
      revision: value === Number.MAX_SAFE_INTEGER ? value : 1,
      protocol: value === Number.MAX_SAFE_INTEGER ? 1 : value,
      updatedAt: now,
    });
    expect(() => planBootstrap(snap(), review())).toThrow();
  },
);
it("conditionally rolls back a raced profile/member/guard batch and leaves coverage unverified", async () => {
  const m = planBootstrap(snap(), review());
  before = (items) => {
    if (items.some((i) => i.Put?.Item?.entityType === "MEMBER")) {
      const p = read("USER#manager-a", "PROFILE")!;
      save({ ...p, version: 2 });
    }
  };
  await expect(applyBootstrap(m, port, approve(m))).rejects.toThrow(
    "BATCH_NOT_CONFIRMED",
  );
  expect(read(prefix + "MEMBER", "manager-a")).toBeUndefined();
  expect(read(lifePartition(target), "USER#manager-a")).toBeUndefined();
  expect(read(lifePartition(target), "COVERAGE")?.state).toBe(
    "REQUIRES_REVIEW",
  );
});
it.each([
  "expired",
  "wrong-target",
  "wrong-hash",
  "not-frozen",
  "wrong-operator",
  "wrong-release",
  "enforced",
])("refuses invalid approval %s before any write", async (kind) => {
  const m = planBootstrap(snap(), review()),
    approval = approve(m);
  if (kind === "expired") approval.expiresAt = now;
  if (kind === "wrong-target")
    approval.target = {
      ...target,
      tableName: "other",
      tableArn: target.tableArn.replace("fixture-data", "other"),
    };
  if (kind === "wrong-hash") approval.manifestHash = hash("other");
  if (kind === "not-frozen")
    Object.assign(approval, { runtimeWritersStopped: false });
  if (kind === "wrong-operator") approval.operatorArn = "other";
  if (kind === "wrong-release") approval.templateHash = hash("other");
  if (kind === "enforced") {
    mode = "ENFORCED";
    approval.revisionMode = "ENFORCED";
  }
  await expect(applyBootstrap(m, port, approval)).rejects.toThrow();
  expect(committed).toBe(0);
});
it.each([
  "profile-conflict",
  "association",
  "incomplete",
  "duplicate",
  "identity",
  "unlinked",
  "pending",
  "accounting",
  "orphan-guard",
])("rejects unsafe inventory %s", (kind) => {
  let s = snap();
  if (kind === "profile-conflict")
    s.records.push({
      PK: prefix + "MEMBER",
      SK: "manager-a",
      entityType: "MEMBER",
      campaignId,
      operationId: randomUUID(),
      profile: { ...read("USER#manager-a", "PROFILE"), version: 8 },
    });
  if (kind === "association")
    s.records = s.records.filter((r) => r.SK !== "centre-a");
  if (kind === "incomplete") s = { ...s, tableComplete: false as true };
  if (kind === "duplicate") s.records.push(s.records[0]!);
  if (kind === "identity")
    s.identities[0] = {
      ...s.identities[0]!,
      username: "email-matched-stranger",
    };
  if (kind === "unlinked")
    s.identities.push({
      sub: "orphan",
      username: "orphan-user",
      enabled: true,
      status: "CONFIRMED",
    });
  if (kind === "pending")
    s.records.push({
      PK: prefix + "MGMT",
      SK: randomUUID(),
      entityType: "MANAGEMENT_OPERATION",
      campaignId,
      actorId: "admin-sub",
      intent: {
        displayName: "Synthetic",
        email: "synthetic@example.test",
        role: "VOLUNTEER",
      },
      stage: "CREATE_REQUESTED",
      version: 1,
      createdAt: now,
      updatedAt: now,
    });
  if (kind === "accounting") s.records.push(stock());
  if (kind === "orphan-guard")
    s.records.push({
      PK: lifePartition(target),
      SK: "USER#missing",
      entityType: "LIFECYCLE_GUARD",
      campaignId,
      targetType: "USER",
      targetId: "missing",
      revision: 1,
      protocol: 1,
      updatedAt: now,
    });
  expect(() => inventory(s, review())).toThrow();
  expect(committed).toBe(0);
});
it("refuses source changes and forged source digest on apply", async () => {
  const m = planBootstrap(snap(), review());
  save({ ...read("USER#manager-a", "PROFILE")!, version: 2 });
  await expect(applyBootstrap(m, port, approve(m))).rejects.toThrow(
    "SOURCE_CHANGED",
  );
  await expect(
    applyBootstrap({ ...m, sourceHash: hash("forged") }, port),
  ).rejects.toThrow("MANIFEST_SOURCE_CHANGED");
  expect(committed).toBe(0);
});
it("preserves existing valid revisions and refuses conflicting or bound guards", async () => {
  save({
    PK: lifePartition(target),
    SK: "ORG#centre-a",
    entityType: "LIFECYCLE_GUARD",
    campaignId,
    targetType: "ORGANIZATION",
    targetId: "centre-a",
    revision: 9,
    protocol: 1,
    updatedAt: now,
  });
  const m = planBootstrap(snap(), review());
  await applyBootstrap(m, port, approve(m));
  expect(read(lifePartition(target), "ORG#centre-a")?.revision).toBe(9);
  save({
    ...read(lifePartition(target), "ORG#centre-a")!,
    pendingOperationId: randomUUID(),
  });
  expect(() => planBootstrap(snap(), review())).toThrow(
    "BOUND_OR_EXHAUSTED_GUARD",
  );
});
it("never permits excluding a managed subject from identity review", () => {
  expect(() =>
    planBootstrap(snap(), {
      ...review(),
      exclusions: [{ sub: "manager-a", reason: "Attempted exclusion" }],
    }),
  ).toThrow("MANAGED_ACCOUNT_EXCLUDED");
});
it("retains genuine original provisioning provenance when restoring a missing MEMBER", async () => {
  const id = randomUUID();
  save({
    PK: prefix + "MGMT",
    SK: id,
    entityType: "MANAGEMENT_OPERATION",
    campaignId,
    actorId: "admin-sub",
    intent: {
      displayName: "Synthetic",
      email: "synthetic@example.test",
      role: "VOLUNTEER",
    },
    stage: "READY",
    version: 4,
    createdAt: now,
    updatedAt: now,
    userId: "volunteer-a",
    username: "canonical-volunteer",
  });
  const m = planBootstrap(snap(), review());
  await applyBootstrap(m, port, approve(m));
  expect(read(prefix + "MEMBER", "volunteer-a")?.operationId).toBe(id);
});
it("rejects duplicate physical keys and oversized transaction demand", () => {
  const item: Tx = {
    Put: { TableName: target.tableName, Item: { PK: "same", SK: "same" } },
  };
  expect(() => validateTransaction([item, item])).toThrow("TRANSACTION_BOUND");
  expect(() =>
    validateTransaction(
      Array.from({ length: 101 }, (_, i) => ({
        Put: { TableName: target.tableName, Item: { PK: String(i), SK: "x" } },
      })),
    ),
  ).toThrow();
});

async function recoverySetup(
  stage:
    | "ENABLE_REQUESTED"
    | "DISABLE_REQUESTED"
    | "SIGNOUT_REQUESTED" = "DISABLE_REQUESTED",
) {
  const m = planBootstrap(snap(), review());
  await applyBootstrap(m, port, approve(m));
  mode = "ENFORCED";
  const p = read("USER#volunteer-a", "PROFILE")!;
  save({ ...p, tokensValidAfter: 1, authorizationEpoch: 2 });
  const member = read(prefix + "MEMBER", "volunteer-a")!;
  save({ ...member, profile: read("USER#volunteer-a", "PROFILE") });
  const id = randomUUID();
  const op = lifecycleOperationSchema.parse({
    PK: prefix + "MGMT",
    SK: id,
    entityType: "MANAGEMENT_OPERATION",
    campaignId,
    actorId: "admin-sub",
    kind: stage === "ENABLE_REQUESTED" ? "ACTIVATE_USER" : "DEACTIVATE_USER",
    targetId: "volunteer-a",
    expectedVersion: 1,
    reason: "Reviewed synthetic operation",
    state: "REQUIRES_REVIEW",
    stage,
    version: 3,
    createdAt: now,
    updatedAt: now,
    username: "canonical-volunteer",
    userId: "volunteer-a",
    providerOutcome: "UNKNOWN",
    errorCode: "PROVIDER_OUTCOME_UNKNOWN",
  });
  save(op);
  save({
    ...read(lifePartition(target), "USER#volunteer-a")!,
    pendingOperationId: id,
  });
  if (stage === "ENABLE_REQUESTED")
    identities[1] = { ...identities[1]!, enabled: true };
  return {
    id,
    op,
    evidence: {
      reference: randomUUID(),
      reason: "Reviewed exact provider dispatch",
      outcome: "CONFIRM_OBSERVED_STATE" as const,
      receiptHash: hash("private external receipt"),
    },
  };
}
describe("operator recovery", () => {
  it("retains identical recovery transaction bytes and token after a known rejected commit", async () => {
    const { id, evidence } = await recoverySetup();
    const m = await planRecovery(port, target, id, evidence),
      approval = approve(m);
    let failOnce = true;
    before = () => {
      if (failOnce) {
        failOnce = false;
        throw Error("synthetic rejected write");
      }
    };
    await expect(recoverLifecycle(m, port, approval)).rejects.toThrow(
      "RECOVERY_NOT_CONFIRMED",
    );
    const first = vi.mocked(port.transact).mock.calls.at(-1)!;
    port.now = () => "2026-12-18T00:00:01.000Z";
    await recoverLifecycle(m, port, approval);
    const second = vi.mocked(port.transact).mock.calls.at(-1)!;
    expect(second).toEqual(first);
  });
  it("preserves both inactive combined targets and advances both owned guards", async () => {
    const bootstrap = planBootstrap(snap(), review());
    await applyBootstrap(bootstrap, port, approve(bootstrap));
    mode = "ENFORCED";
    const id = randomUUID();
    const p = {
      ...read("USER#manager-a", "PROFILE")!,
      active: false,
      version: 2,
      tokensValidAfter: 1,
      authorizationEpoch: 1,
    };
    save(p);
    save({ ...read(prefix + "MEMBER", "manager-a")!, profile: p });
    save({ ...read(prefix + "ORG", "centre-a")!, active: false, version: 2 });
    save(
      lifecycleOperationSchema.parse({
        PK: prefix + "MGMT",
        SK: id,
        entityType: "MANAGEMENT_OPERATION",
        campaignId,
        actorId: "admin-sub",
        kind: "DEACTIVATE_ORGANIZATION_AND_LAST_MANAGER",
        targetId: "centre-a",
        managerId: "manager-a",
        expectedVersion: 1,
        expectedManagerVersion: 1,
        reason: "Combined idle transition",
        state: "REQUIRES_REVIEW",
        stage: "DISABLE_REQUESTED",
        version: 4,
        createdAt: now,
        updatedAt: now,
        userId: "manager-a",
        username: "canonical-manager",
        providerOutcome: "UNKNOWN",
      }),
    );
    for (const SK of ["ORG#centre-a", "USER#manager-a"])
      save({ ...read(lifePartition(target), SK)!, pendingOperationId: id });
    identities[0] = { ...identities[0]!, enabled: false };
    const m = await planRecovery(port, target, id, {
      reference: randomUUID(),
      reason: "Exact reviewed provider result",
      outcome: "CONFIRM_OBSERVED_STATE",
      receiptHash: hash("receipt"),
    });
    await recoverLifecycle(m, port, approve(m));
    expect(read(prefix + "ORG", "centre-a")?.active).toBe(false);
    expect(read("USER#manager-a", "PROFILE")).toEqual(p);
    for (const SK of ["ORG#centre-a", "USER#manager-a"])
      expect(read(lifePartition(target), SK)).toMatchObject({
        revision: 2,
        pendingOperationId: id,
      });
  });
  it.each(["ENABLE_REQUESTED", "DISABLE_REQUESTED"] as const)(
    "advances confirmed %s to safe retry without provider command or local activation",
    async (stage) => {
      const { id, evidence } = await recoverySetup(stage);
      const m = await planRecovery(port, target, id, evidence);
      const beforeProfile = read("USER#volunteer-a", "PROFILE"),
        binding = read(lifePartition(target), "USER#volunteer-a")!;
      const dry = await recoverLifecycle(m, port);
      expect(dry.mode).toBe("DRY_RUN");
      const writes = committed;
      await recoverLifecycle(m, port, approve(m));
      expect(read(prefix + "MGMT", id)).toMatchObject({
        state: "RETRYABLE",
        stage: stage.replace("REQUESTED", "CONFIRMED"),
        version: 4,
      });
      expect(read("USER#volunteer-a", "PROFILE")).toEqual(beforeProfile);
      expect(read(lifePartition(target), "USER#volunteer-a")).toMatchObject({
        pendingOperationId: id,
        revision: Number(binding.revision) + 1,
      });
      await recoverLifecycle(m, port, approve(m));
      expect(committed).toBe(writes + 1);
    },
  );
  it("requires external dispatch receipt for unknown global sign-out", async () => {
    const { id, evidence } = await recoverySetup("SIGNOUT_REQUESTED");
    const m = await planRecovery(port, target, id, evidence);
    const writes = committed;
    await expect(recoverLifecycle(m, port, approve(m))).rejects.toThrow(
      "OBSERVATION_CANNOT_CONFIRM_COMMAND",
    );
    expect(committed).toBe(writes);
    const withReceipt = {
      ...m,
      evidence: { ...evidence, outcome: "CONFIRM_SIGNOUT_RECEIPT" },
    };
    await recoverLifecycle(withReceipt, port, approve(withReceipt));
    expect(read(prefix + "MGMT", id)?.stage).toBe("SIGNOUT_CONFIRMED");
  });
  it("can restore a prior safe stage only with separately reviewed not-executed proof", async () => {
    const { id, evidence } = await recoverySetup();
    const m = await planRecovery(port, target, id, {
      ...evidence,
      outcome: "PROVE_NOT_EXECUTED",
    });
    await recoverLifecycle(m, port, approve(m));
    expect(read(prefix + "MGMT", id)).toMatchObject({
      stage: "SIGNOUT_CONFIRMED",
      state: "RETRYABLE",
      providerOutcome: "NOT_REQUESTED",
    });
  });
  it("refuses a changed identity or active local profile and retains binding", async () => {
    const { id, evidence } = await recoverySetup();
    const m = await planRecovery(port, target, id, evidence);
    identities[1] = { ...identities[1]!, username: "different-canonical-user" };
    const writes = committed;
    await expect(recoverLifecycle(m, port, approve(m))).rejects.toThrow(
      "PROVIDER_OWNERSHIP_CHANGED",
    );
    expect(committed).toBe(writes);
    save({ ...read("USER#volunteer-a", "PROFILE")!, active: true });
    await expect(planRecovery(port, target, id, evidence)).rejects.toThrow(
      "LOCAL_ACCESS_MUST_REMAIN_CLOSED",
    );
    expect(
      read(lifePartition(target), "USER#volunteer-a")?.pendingOperationId,
    ).toBe(id);
  });
  it("detects a concurrent guard change atomically without changing the durable operation", async () => {
    const { id, evidence } = await recoverySetup();
    const m = await planRecovery(port, target, id, evidence);
    before = () =>
      save({
        ...read(lifePartition(target), "USER#volunteer-a")!,
        revision: 99,
      });
    await expect(recoverLifecycle(m, port, approve(m))).rejects.toThrow(
      "RECOVERY_NOT_CONFIRMED",
    );
    expect(read(prefix + "MGMT", id)?.version).toBe(3);
  });
  it("leaves ambiguous provisioning/create outcomes in quarantine rather than adopting by email", async () => {
    const id = randomUUID();
    save({
      PK: prefix + "MGMT",
      SK: id,
      entityType: "MANAGEMENT_OPERATION",
      campaignId,
      actorId: "admin-sub",
      intent: {
        displayName: "Synthetic",
        email: "synthetic@example.test",
        role: "VOLUNTEER",
      },
      stage: "REQUIRES_REVIEW",
      version: 1,
      createdAt: now,
      updatedAt: now,
    });
    await expect(
      planRecovery(port, target, id, {
        reference: randomUUID(),
        reason: "Unproven original create",
        outcome: "CONFIRM_OBSERVED_STATE",
        receiptHash: hash("email-only"),
      }),
    ).rejects.toThrow("PROVISIONING_OR_OPERATION_REQUIRES_MANUAL_REVIEW");
    expect(committed).toBe(0);
  });
});
it("prepares a target-specific isolated runner and fails closed on target/case/budget errors", async () => {
  const plan = prepareIntegration({
    target,
    approvalReference: randomUUID(),
    isolated: true,
    releaseHash: hash("release"),
    budgets: { maxWrites: 100, maxProviderMutations: 20, maxSeconds: 200 },
    retentionOwner: "Synthetic operator",
  });
  const execute = vi.fn(async () => ({
    passed: true,
    writes: 1,
    providerMutations: 0,
    seconds: 1,
  }));
  const fixtures = integrationFixtures(plan);
  expect(fixtures.snapshot.records).toHaveLength(5);
  expect(
    fixtures.snapshot.records.every(
      (r) =>
        String(r.PK).includes(plan.fixturePrefix) ||
        String(r.SK).startsWith(plan.fixturePrefix),
    ),
  ).toBe(true);
  expect(integrationFixtures(plan).snapshot).toEqual(fixtures.snapshot);
  expect(
    (await runPreparedIntegration(plan, target, execute)).results,
  ).toHaveLength(integrationCases.length);
  await expect(
    runPreparedIntegration(plan, { ...target, tableName: "other" }, execute),
  ).rejects.toThrow("INTEGRATION_TARGET_OR_CASES");
  await expect(
    runPreparedIntegration(
      { ...plan, cases: plan.cases.map(() => plan.cases[0]) },
      target,
      execute,
    ),
  ).rejects.toThrow();
  await expect(
    runPreparedIntegration(
      { ...plan, budgets: { ...plan.budgets, maxWrites: 1 } },
      target,
      execute,
    ),
  ).rejects.toThrow("INTEGRATION_BUDGET_EXCEEDED");
});
it("uses a bounded collector that rejects repeated table pagination without certifying completion", async () => {
  const template = {
    Resources: Object.fromEntries(
      [
        "DonationsFunction",
        "OperationsFunction",
        "DeliveriesFunction",
        "RequirementsFunction",
        "AdminManagementFunction",
      ].map((name) => [
        name,
        {
          Properties: {
            Environment: {
              Variables: {
                CAMPAIGN_ID: campaignId,
                LIFECYCLE_REVISION_MODE: "DISABLED",
                ...(name === "AdminManagementFunction"
                  ? { LIFECYCLE_ACTIONS_ENABLED: "false" }
                  : {}),
              },
            },
          },
        },
      ]),
    ),
  };
  const clients = {
    sts: {
      send: vi.fn(async () => ({
        Account: target.accountId,
        Arn: operatorArn,
      })),
    },
    cfn: {
      send: vi.fn(async (command: unknown) =>
        (command as { constructor: { name: string } }).constructor.name ===
        "GetTemplateCommand"
          ? { TemplateBody: JSON.stringify(template) }
          : {
              Stacks: [
                {
                  StackId: target.stackArn,
                  StackName: target.stackName,
                  StackStatus: "UPDATE_COMPLETE",
                  Outputs: [
                    { OutputKey: "TableName", OutputValue: target.tableName },
                    { OutputKey: "TableArn", OutputValue: target.tableArn },
                    { OutputKey: "UserPoolId", OutputValue: target.poolId },
                  ],
                },
              ],
            },
      ),
    },
    ddb: {
      send: vi.fn(async () => ({
        Table: { TableArn: target.tableArn, TableStatus: "ACTIVE" },
      })),
    },
    doc: {
      send: vi.fn(async () => ({
        Items: [],
        ScannedCount: 0,
        LastEvaluatedKey: { PK: "same", SK: "same" },
      })),
    },
    cognito: {
      send: vi.fn(async () => ({
        UserPool: {
          Arn: `arn:aws:cognito-idp:ap-south-1:${target.accountId}:userpool/${target.poolId}`,
        },
      })),
    },
  };
  const aws = createAwsPort(
    clients as unknown as Parameters<typeof createAwsPort>[0],
    async () => {},
  );
  await expect(aws.snapshot(target)).rejects.toThrow(
    "TABLE_PAGINATION_INCOMPLETE",
  );
  expect(clients.doc.send).toHaveBeenCalledTimes(2);
});
it("hashes complete relevant source independent of scan order", () => {
  const s = snap();
  expect(sourceHash(s)).toBe(
    sourceHash({ ...s, records: [...s.records].reverse() }),
  );
});
it("verifies complete bootstrap read-only and detects a missing checkpoint", async () => {
  const manifest = planBootstrap(snap(), review());
  await expect(verifyBootstrap(manifest, port)).rejects.toThrow();
  await applyBootstrap(manifest, port, approve(manifest));
  const count = committed;
  expect((await verifyBootstrap(manifest, port)).mode).toBe(
    "VERIFIED_READ_ONLY",
  );
  expect(committed).toBe(count);
  records.delete(keyOf({ PK: prefix + "OPS", SK: `${manifest.id}#SCOPE-0` }));
  await expect(verifyBootstrap(manifest, port)).rejects.toThrow(
    "CHECKPOINT_CONFLICT",
  );
});
describe("receipt-backed provisioning recovery", () => {
  it.each(["INVITE_CONFIRMED", "INVITE_NOT_EXECUTED"] as const)(
    "recovers a managed resend %s with exact provenance and bound guard",
    async (outcome) => {
      const sourceId = randomUUID(),
        id = randomUUID();
      const source = operationSchema.parse({
        PK: prefix + "MGMT",
        SK: sourceId,
        entityType: "MANAGEMENT_OPERATION",
        campaignId,
        actorId: "admin-sub",
        intent: {
          displayName: "Synthetic",
          email: "synthetic@example.test",
          role: "VOLUNTEER",
        },
        stage: "READY",
        version: 4,
        createdAt: now,
        updatedAt: now,
        username: "canonical-volunteer",
        userId: "volunteer-a",
      });
      save(source);
      const p = { ...read("USER#volunteer-a", "PROFILE")!, active: true };
      save(p);
      save({
        PK: prefix + "MEMBER",
        SK: "volunteer-a",
        entityType: "MEMBER",
        campaignId,
        profile: p,
        operationId: sourceId,
        invitationOperationId: id,
      });
      const op = operationSchema.parse({
        ...source,
        SK: id,
        kind: "RESEND_INVITATION",
        intentVersion: 1,
        stage: "REQUIRES_REVIEW",
        version: 3,
      });
      save(op);
      const guard = {
        PK: lifePartition(target),
        SK: "USER#volunteer-a",
        entityType: "LIFECYCLE_GUARD",
        campaignId,
        targetType: "USER",
        targetId: "volunteer-a",
        protocol: 1,
        revision: 8,
        updatedAt: now,
        pendingOperationId: id,
      };
      save(guard);
      identities[1] = {
        ...identities[1]!,
        enabled: true,
        status: "FORCE_CHANGE_PASSWORD",
      };
      const proof = {
        reference: randomUUID(),
        receiptHash: hash("independent receipt with drained dispatch"),
        reason: "Review original dispatch receipt",
        outcome,
        operationId: id,
        poolId: target.poolId,
        requestId: "aws-request",
        requestHash: dispatchHash(target, op),
        username: "canonical-volunteer",
        sub: "volunteer-a",
      };
      const m = await planProvisioningRecovery(port, target, id, proof);
      expect((await recoverProvisioning(m, port)).mode).toBe("DRY_RUN");
      await recoverProvisioning(m, port, approve(m));
      expect(read(prefix + "MGMT", id)?.stage).toBe(
        outcome === "INVITE_CONFIRMED" ? "READY" : "RESERVED",
      );
      expect(read("USER#volunteer-a", "PROFILE")).toEqual(p);
      expect(read(guard.PK, guard.SK)?.revision).toBe(9);
      expect(read(guard.PK, guard.SK)?.pendingOperationId).toBe(
        outcome === "INVITE_CONFIRMED" ? undefined : id,
      );
      expect((await recoverProvisioning(m, port, approve(m))).mode).toBe(
        "ALREADY_APPLIED",
      );
    },
  );
  function pending(invite = false) {
    const id = randomUUID();
    const op = operationSchema.parse({
      PK: prefix + "MGMT",
      SK: id,
      entityType: "MANAGEMENT_OPERATION",
      campaignId,
      actorId: "admin-sub",
      intent: {
        displayName: "Synthetic",
        email: "synthetic@example.test",
        role: "VOLUNTEER",
      },
      stage: "REQUIRES_REVIEW",
      version: 2,
      createdAt: now,
      updatedAt: now,
      ...(invite
        ? { userId: "volunteer-a", username: "canonical-volunteer" }
        : {}),
    });
    save(op);
    if (invite)
      save({
        PK: prefix + "MEMBER",
        SK: "volunteer-a",
        entityType: "MEMBER",
        campaignId,
        operationId: id,
        profile: read("USER#volunteer-a", "PROFILE"),
      });
    return { id, op };
  }
  it("records a proved successful original create without adopting an existing profile", async () => {
    const { id, op } = pending();
    identities.push({
      sub: "new-sub",
      username: "new-canonical",
      enabled: true,
      status: "FORCE_CHANGE_PASSWORD",
    });
    const proof = {
      reference: randomUUID(),
      receiptHash: hash("reviewed original create response"),
      reason: "Receipt confirms exact original dispatch",
      outcome: "CREATE_CONFIRMED",
      operationId: id,
      poolId: target.poolId,
      requestId: "aws-request-fixture",
      requestHash: dispatchHash(target, op),
      username: "new-canonical",
      sub: "new-sub",
    };
    const m = await planProvisioningRecovery(port, target, id, proof);
    await recoverProvisioning(m, port, approve(m));
    expect(read(prefix + "MGMT", id)).toMatchObject({
      stage: "IDENTITY_RECORDED",
      userId: "new-sub",
    });
    expect(read("USER#new-sub", "PROFILE")).toBeUndefined();
    expect((await recoverProvisioning(m, port, approve(m))).mode).toBe(
      "ALREADY_APPLIED",
    );
  });
  it("refuses receipt identity adoption when an application profile already exists", async () => {
    const { id, op } = pending();
    identities[1] = {
      ...identities[1]!,
      enabled: true,
      status: "FORCE_CHANGE_PASSWORD",
    };
    const proof = {
      reference: randomUUID(),
      receiptHash: hash("receipt"),
      reason: "Review exact account",
      outcome: "CREATE_CONFIRMED",
      operationId: id,
      poolId: target.poolId,
      requestId: "request",
      requestHash: dispatchHash(target, op),
      username: "canonical-volunteer",
      sub: "volunteer-a",
    };
    const m = await planProvisioningRecovery(port, target, id, proof);
    await expect(recoverProvisioning(m, port, approve(m))).rejects.toThrow(
      "EXISTING_ACCOUNT_MUST_NOT_BE_ADOPTED",
    );
    expect(committed).toBe(0);
  });
  it.each(["INVITE_CONFIRMED", "INVITE_NOT_EXECUTED"] as const)(
    "resolves %s to a safe explicit-admin retry stage without sending mail",
    async (outcome) => {
      const { id, op } = pending(true);
      identities[1] = {
        ...identities[1]!,
        enabled: true,
        status: "FORCE_CHANGE_PASSWORD",
      };
      const proof = {
        reference: randomUUID(),
        receiptHash: hash("reviewed invitation dispatch"),
        reason: "Independent dispatch evidence",
        outcome,
        operationId: id,
        poolId: target.poolId,
        requestId: "request",
        requestHash: dispatchHash(target, op),
        username: "canonical-volunteer",
        sub: "volunteer-a",
      };
      const m = await planProvisioningRecovery(port, target, id, proof);
      await recoverProvisioning(m, port, approve(m));
      expect(read(prefix + "MGMT", id)?.stage).toBe(
        outcome === "INVITE_CONFIRMED" ? "INVITE_QUEUED" : "PROFILE_CREATED",
      );
      expect(read("USER#volunteer-a", "PROFILE")?.active).toBe(false);
    },
  );
  it("does not infer create ownership from email or accept an unbound receipt", async () => {
    const { id } = pending();
    const proof = {
      reference: randomUUID(),
      receiptHash: hash("email matched"),
      reason: "Unbound claimed receipt",
      outcome: "CREATE_CONFIRMED",
      operationId: id,
      poolId: target.poolId,
      requestId: "request",
      requestHash: hash("wrong original request"),
      username: "canonical-volunteer",
      sub: "volunteer-a",
    };
    await expect(
      planProvisioningRecovery(port, target, id, proof),
    ).rejects.toThrow("DISPATCH_PROOF_NOT_BOUND");
    expect(committed).toBe(0);
  });
});
