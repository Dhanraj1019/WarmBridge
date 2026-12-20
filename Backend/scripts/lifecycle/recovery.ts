import { z } from "zod";
import {
  lifecycleOperationSchema,
  managedMemberSchema,
  lifecycleGuardSchema,
  lifecycleCoverageSchema,
} from "../../src/schemas/lifecycle.js";
import { operationSchema } from "../../src/schemas/management.js";
import { userProfileSchema } from "../../src/schemas/profile.js";
import { organizationSchema } from "../../src/schemas/organization.js";
import { auditSchema } from "../../src/repositories/audit.repository.js";
import {
  targetSchema,
  digestSchema,
  type Target,
  type Port,
  type Tx,
  hash,
  same,
  newId,
  requireSafe,
  attest,
  lifePartition,
  opPartition,
  put,
  check,
  audit,
  validateTransaction,
} from "./contracts.js";

export const recoveryManifestSchema = z.strictObject({
  format: z.literal(1),
  id: z.uuid(),
  target: targetSchema,
  createdAt: z.iso.datetime(),
  operation: lifecycleOperationSchema,
  evidence: z.strictObject({
    reference: z.uuid(),
    reason: z.string().trim().min(5).max(500),
    outcome: z.enum([
      "CONFIRM_OBSERVED_STATE",
      "CONFIRM_SIGNOUT_RECEIPT",
      "PROVE_NOT_EXECUTED",
    ]),
    // External reviewed dispatch/CloudTrail/support evidence; never passwords or request bodies.
    receiptHash: digestSchema,
  }),
  observedProfile: userProfileSchema,
  observedMember: managedMemberSchema,
  guards: z.array(lifecycleGuardSchema).min(1).max(2),
  coverage: lifecycleCoverageSchema,
  organization: organizationSchema.optional(),
  sourceOperation: operationSchema.optional(),
});
export type RecoveryManifest = z.infer<typeof recoveryManifestSchema>;
const supported = [
  "ENABLE_REQUESTED",
  "DISABLE_REQUESTED",
  "SIGNOUT_REQUESTED",
];
async function readRecovery(port: Port, target: Target, id: string) {
  const raw = await port.get(target, {
    PK: `CAMP#${target.campaignId}#MGMT`,
    SK: id,
  });
  const op = lifecycleOperationSchema.safeParse(raw);
  // Ambiguous provisioning CreateUser/RESEND cannot be proved from an email/GetUser.
  requireSafe(
    op.success && op.data.SK === id && op.data.campaignId === target.campaignId,
    "PROVISIONING_OR_OPERATION_REQUIRES_MANUAL_REVIEW",
  );
  requireSafe(
    supported.includes(op.data.stage) &&
      ["RUNNING", "REQUIRES_REVIEW"].includes(op.data.state),
    "UNSUPPORTED_RECOVERY_STAGE",
  );
  const operation = op.data;
  requireSafe(operation.userId && operation.username, "MISSING_OWNED_IDENTITY");
  const profile = userProfileSchema.parse(
    await port.get(target, { PK: `USER#${operation.userId}`, SK: "PROFILE" }),
  );
  const member = managedMemberSchema.parse(
    await port.get(target, {
      PK: `CAMP#${target.campaignId}#MEMBER`,
      SK: operation.userId,
    }),
  );
  requireSafe(
    profile.userId === operation.userId &&
      member.SK === profile.userId &&
      same(member.profile, profile) &&
      profile.campaignId === target.campaignId &&
      !profile.active,
    "LOCAL_ACCESS_MUST_REMAIN_CLOSED",
  );
  if (operation.kind !== "ACTIVATE_USER")
    requireSafe(
      profile.tokensValidAfter !== undefined &&
        (profile.authorizationEpoch ?? 0) > 0,
      "REVOCATION_FIELDS_MISSING",
    );
  let sourceOperation: z.infer<typeof operationSchema> | undefined;
  if ("operationId" in member) {
    sourceOperation = operationSchema.parse(
      await port.get(target, {
        PK: `CAMP#${target.campaignId}#MGMT`,
        SK: member.operationId,
      }),
    );
    requireSafe(
      sourceOperation.SK === member.operationId &&
        sourceOperation.campaignId === target.campaignId &&
        sourceOperation.stage === "READY" &&
        sourceOperation.kind !== "RESEND_INVITATION" &&
        sourceOperation.userId === profile.userId &&
        sourceOperation.username === operation.username &&
        sourceOperation.intent.role === profile.role &&
        (sourceOperation.intent.role === "VOLUNTEER" ||
          sourceOperation.intent.organizationId === profile.organizationId),
      "PROVIDER_OWNERSHIP_NOT_PROVEN",
    );
  } else
    requireSafe(
      same(member.provenance.identity, {
        sub: profile.userId,
        username: operation.username,
        userPoolId: target.poolId,
      }),
      "PROVIDER_OWNERSHIP_NOT_PROVEN",
    );
  const orgId = operation.managerId
    ? operation.targetId
    : operation.organizationId;
  const organization = orgId
    ? organizationSchema.parse(
        await port.get(target, {
          PK: `CAMP#${target.campaignId}#ORG`,
          SK: orgId,
        }),
      )
    : undefined;
  requireSafe(
    !organization ||
      (organization.id === orgId &&
        organization.campaignId === target.campaignId &&
        profile.organizationId === orgId),
    "ORGANIZATION_SCOPE_CHANGED",
  );
  if (operation.managerId)
    requireSafe(
      !organization?.active,
      "COMBINED_ORGANIZATION_MUST_STAY_INACTIVE",
    );
  const names = [`USER#${profile.userId}`, ...(orgId ? [`ORG#${orgId}`] : [])];
  const guards = [];
  for (const SK of names) {
    const g = lifecycleGuardSchema.parse(
      await port.get(target, { PK: lifePartition(target), SK }),
    );
    requireSafe(
      g.SK === SK &&
        g.campaignId === target.campaignId &&
        g.pendingOperationId === operation.SK &&
        g.revision < Number.MAX_SAFE_INTEGER,
      "OPERATION_BINDING_CHANGED",
    );
    guards.push(g);
  }
  const coverage = lifecycleCoverageSchema.parse(
    await port.get(target, { PK: lifePartition(target), SK: "COVERAGE" }),
  );
  requireSafe(
    coverage.campaignId === target.campaignId && coverage.state === "VERIFIED",
    "COVERAGE_UNVERIFIED",
  );
  return {
    operation,
    observedProfile: profile,
    observedMember: member,
    organization,
    guards,
    coverage,
    sourceOperation,
  };
}
export async function planRecovery(
  port: Port,
  target: Target,
  id: string,
  evidence: RecoveryManifest["evidence"],
): Promise<RecoveryManifest> {
  const current = await readRecovery(port, target, id);
  return recoveryManifestSchema.parse({
    format: 1,
    id: newId(),
    target,
    createdAt: port.now(),
    ...current,
    evidence,
  });
}
export async function recoverLifecycle(
  raw: unknown,
  port: Port,
  approval?: unknown,
) {
  const m = recoveryManifestSchema.parse(raw),
    digest = hash(m);
  if (approval === undefined)
    return {
      mode: "DRY_RUN",
      manifestHash: digest,
      operationId: m.operation.SK,
      providerMutation: false,
    };
  const e = await attest(port, approval, m.target, digest),
    t = m.target;
  requireSafe(
    e.revisionMode === "ENFORCED",
    "RECOVERY_REQUIRES_ENFORCED_WRITERS",
  );
  const checkpointKey = { PK: opPartition(t), SK: `${m.id}#RECOVER` };
  const checkpoint = {
    ...checkpointKey,
    entityType: "OPERATOR_CHECKPOINT",
    manifestHash: digest,
    reference: m.id,
    step: "RECOVER",
  };
  const done = await port.get(t, checkpointKey);
  if (done) {
    requireSafe(same(done, checkpoint), "RECOVERY_CHECKPOINT_CONFLICT");
    return {
      mode: "ALREADY_APPLIED",
      manifestHash: digest,
      providerMutation: false,
    };
  }
  const current = await readRecovery(port, t, m.operation.SK);
  requireSafe(
    same(current, {
      operation: m.operation,
      observedProfile: m.observedProfile,
      observedMember: m.observedMember,
      organization: m.organization,
      guards: m.guards,
      coverage: m.coverage,
      sourceOperation: m.sourceOperation,
    }),
    "RECOVERY_SOURCE_CHANGED",
  );
  const snapshot = await port.snapshot(t);
  const identity = snapshot.identities.find(
    (i) => i.sub === m.observedProfile.userId,
  );
  requireSafe(
    identity && identity.username === m.operation.username,
    "PROVIDER_OWNERSHIP_CHANGED",
  );
  const confirmed = {
    ENABLE_REQUESTED: "ENABLE_CONFIRMED",
    DISABLE_REQUESTED: "DISABLE_CONFIRMED",
    SIGNOUT_REQUESTED: "SIGNOUT_CONFIRMED",
  } as const;
  const before = {
    ENABLE_REQUESTED: "IDENTITY_VERIFIED",
    DISABLE_REQUESTED: "SIGNOUT_CONFIRMED",
    SIGNOUT_REQUESTED: "LOCAL_DISABLED",
  } as const;
  const stage = m.operation.stage as keyof typeof confirmed;
  if (m.evidence.outcome === "CONFIRM_OBSERVED_STATE")
    requireSafe(
      stage !== "SIGNOUT_REQUESTED" &&
        identity.enabled === (stage === "ENABLE_REQUESTED"),
      "OBSERVATION_CANNOT_CONFIRM_COMMAND",
    );
  if (m.evidence.outcome === "CONFIRM_SIGNOUT_RECEIPT")
    requireSafe(stage === "SIGNOUT_REQUESTED", "SIGNOUT_RECEIPT_WRONG_STAGE");
  // Evidence is a separately approved external receipt/proof, never inferred from email.
  const next = lifecycleOperationSchema.parse({
    ...m.operation,
    version: m.operation.version + 1,
    updatedAt: m.createdAt,
    stage:
      m.evidence.outcome === "PROVE_NOT_EXECUTED"
        ? before[stage]
        : confirmed[stage],
    state: "RETRYABLE",
    providerOutcome:
      m.evidence.outcome === "PROVE_NOT_EXECUTED"
        ? "NOT_REQUESTED"
        : "CONFIRMED",
    errorCode: undefined,
  });
  const writes: Tx[] = [
    put(t, next, m.operation),
    check(t, m.observedProfile),
    check(t, m.observedMember),
    check(t, m.coverage),
    put(t, checkpoint),
  ];
  if (m.organization) writes.push(check(t, m.organization));
  if (m.sourceOperation) writes.push(check(t, m.sourceOperation));
  for (const g of m.guards)
    writes.push(
      put(t, { ...g, revision: g.revision + 1, updatedAt: next.updatedAt }, g),
    );
  const event = audit(
    t,
    m.id,
    "RECOVER",
    digest,
    e.operatorArn,
    m.createdAt,
    "LIFECYCLE_OPERATOR_RECOVERED",
  );
  auditSchema.parse(event);
  writes.push(put(t, event));
  validateTransaction(writes);
  try {
    await port.transact(t, writes, hash([digest, e.operatorArn]).slice(0, 36));
  } catch {
    requireSafe(
      same(await port.get(t, checkpointKey), checkpoint),
      "RECOVERY_NOT_CONFIRMED",
    );
  }
  return {
    mode: "APPLIED",
    manifestHash: digest,
    operationId: m.operation.SK,
    providerMutation: false,
  };
}
