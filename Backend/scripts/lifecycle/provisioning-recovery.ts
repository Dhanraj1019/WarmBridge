import { z } from "zod";
import { operationSchema } from "../../src/schemas/management.js";
import {
  managedMemberSchema,
  lifecycleGuardSchema,
} from "../../src/schemas/lifecycle.js";
import { userProfileSchema } from "../../src/schemas/profile.js";
import { organizationSchema } from "../../src/schemas/organization.js";
import { auditSchema } from "../../src/repositories/audit.repository.js";
import {
  targetSchema,
  digestSchema,
  text,
  type Target,
  type Port,
  type Tx,
  hash,
  same,
  newId,
  requireSafe,
  attest,
  opPartition,
  lifePartition,
  put,
  check,
  audit,
  validateTransaction,
} from "./contracts.js";

export const provisioningProofSchema = z.strictObject({
  reference: z.uuid(),
  receiptHash: digestSchema,
  reason: z.string().trim().min(5).max(500),
  outcome: z.enum([
    "CREATE_CONFIRMED",
    "CREATE_NOT_EXECUTED",
    "INVITE_CONFIRMED",
    "INVITE_NOT_EXECUTED",
  ]),
  operationId: z.uuid(),
  poolId: text,
  requestId: text,
  requestHash: digestSchema,
  username: text.optional(),
  sub: text.optional(),
});
export const provisioningRecoverySchema = z.strictObject({
  format: z.literal(1),
  id: z.uuid(),
  createdAt: z.iso.datetime(),
  target: targetSchema,
  operation: operationSchema,
  proof: provisioningProofSchema,
  organization: organizationSchema.optional(),
  profile: userProfileSchema.optional(),
  member: managedMemberSchema.optional(),
  guards: z.array(lifecycleGuardSchema).max(2),
});
export type ProvisioningRecovery = z.infer<typeof provisioningRecoverySchema>;
export const dispatchHash = (
  target: Target,
  op: z.infer<typeof operationSchema>,
) =>
  hash({
    operationId: op.SK,
    poolId: target.poolId,
    intent: op.intent,
    dispatch: op.userId ? "RESEND" : "CREATE_SUPPRESSED",
  });
async function current(
  port: Port,
  t: Target,
  id: string,
  proof: ProvisioningRecovery["proof"],
) {
  const op = operationSchema.parse(
    await port.get(t, { PK: `CAMP#${t.campaignId}#MGMT`, SK: id }),
  );
  requireSafe(
    op.SK === id &&
      op.PK === `CAMP#${t.campaignId}#MGMT` &&
      op.campaignId === t.campaignId &&
      ["CREATE_REQUESTED", "INVITE_REQUESTED", "REQUIRES_REVIEW"].includes(
        op.stage,
      ),
    "UNSUPPORTED_PROVISIONING_RECOVERY",
  );
  requireSafe(
    proof.operationId === id &&
      proof.poolId === t.poolId &&
      proof.requestHash === dispatchHash(t, op),
    "DISPATCH_PROOF_NOT_BOUND",
  );
  const create = proof.outcome.startsWith("CREATE");
  requireSafe(
    create
      ? !op.userId && !op.username && op.stage !== "INVITE_REQUESTED"
      : !!op.userId && !!op.username && op.stage !== "CREATE_REQUESTED",
    "DISPATCH_PHASE_MISMATCH",
  );
  const organization =
    op.intent.role === "VOLUNTEER"
      ? undefined
      : organizationSchema.parse(
          await port.get(t, {
            PK: `CAMP#${t.campaignId}#ORG`,
            SK: op.intent.organizationId,
          }),
        );
  if (organization)
    requireSafe(
      op.intent.role !== "VOLUNTEER" &&
        organization.id === op.intent.organizationId &&
        organization.campaignId === t.campaignId &&
        organization.type ===
          (op.intent.role === "CENTRE_MANAGER" ? "CENTRE" : "SHELTER"),
      "PROVISIONING_ASSOCIATION_CHANGED",
    );
  const profile = op.userId
    ? userProfileSchema.parse(
        await port.get(t, { PK: `USER#${op.userId}`, SK: "PROFILE" }),
      )
    : undefined;
  const member = op.userId
    ? managedMemberSchema.parse(
        await port.get(t, { PK: `CAMP#${t.campaignId}#MEMBER`, SK: op.userId }),
      )
    : undefined;
  if (profile)
    requireSafe(
      member &&
        same(profile, member.profile) &&
        (op.kind === "RESEND_INVITATION"
          ? member.invitationOperationId === op.SK &&
            profile.active &&
            profile.version === op.intentVersion
          : "operationId" in member &&
            member.operationId === op.SK &&
            !profile.active) &&
        profile.userId === op.userId &&
        profile.campaignId === t.campaignId &&
        profile.role === op.intent.role &&
        (op.intent.role === "VOLUNTEER" ||
          profile.organizationId === op.intent.organizationId),
      "PROVISIONING_PROFILE_OWNERSHIP",
    );
  const guards = [];
  if (op.kind === "RESEND_INVITATION") {
    requireSafe(
      !create && profile && member && (!organization || organization.active),
      "RESEND_RECOVERY_NOT_READY",
    );
    if ("operationId" in member) {
      const source = operationSchema.parse(
        await port.get(t, { PK: op.PK, SK: member.operationId }),
      );
      requireSafe(
        source.kind !== "RESEND_INVITATION" &&
          source.stage === "READY" &&
          source.SK === member.operationId &&
          source.campaignId === t.campaignId &&
          source.userId === op.userId &&
          source.username === op.username &&
          source.intent.role === op.intent.role &&
          (source.intent.role === "VOLUNTEER" ||
            (op.intent.role !== "VOLUNTEER" &&
              source.intent.organizationId === op.intent.organizationId)),
        "RESEND_SOURCE_OWNERSHIP",
      );
    } else {
      requireSafe(
        member.provenance.identity &&
          member.provenance.identity.sub === op.userId &&
          member.provenance.identity.username === op.username &&
          member.provenance.identity.userPoolId === t.poolId,
        "RESEND_LEGACY_IDENTITY",
      );
    }
  }
  for (const SK of [
    ...(organization ? [`ORG#${organization.id}`] : []),
    ...(profile ? [`USER#${profile.userId}`] : []),
  ]) {
    const row = await port.get(t, { PK: lifePartition(t), SK });
    if (row) {
      const g = lifecycleGuardSchema.parse(row);
      requireSafe(
        g.SK === SK &&
          g.campaignId === t.campaignId &&
          (op.kind === "RESEND_INVITATION"
            ? g.pendingOperationId === op.SK
            : !g.pendingOperationId) &&
          g.revision < Number.MAX_SAFE_INTEGER,
        "PROVISIONING_GUARD_CONFLICT",
      );
      guards.push(g);
    }
  }
  return { operation: op, organization, profile, member, guards };
}
export async function planProvisioningRecovery(
  port: Port,
  t: Target,
  id: string,
  rawProof: unknown,
) {
  const proof = provisioningProofSchema.parse(rawProof);
  return provisioningRecoverySchema.parse({
    format: 1,
    id: newId(),
    createdAt: port.now(),
    target: t,
    proof,
    ...(await current(port, t, id, proof)),
  });
}
export async function recoverProvisioning(
  raw: unknown,
  port: Port,
  approval?: unknown,
) {
  const m = provisioningRecoverySchema.parse(raw),
    digest = hash(m),
    t = m.target;
  if (approval === undefined)
    return { mode: "DRY_RUN", manifestHash: digest, providerMutation: false };
  const evidence = await attest(port, approval, t, digest);
  const key = { PK: opPartition(t), SK: `${m.id}#PROVISIONING_RECOVER` };
  const proof = {
    ...key,
    entityType: "OPERATOR_CHECKPOINT",
    manifestHash: digest,
    reference: m.id,
    step: "PROVISIONING_RECOVER",
  };
  const done = await port.get(t, key);
  if (done) {
    requireSafe(same(done, proof), "PROVISIONING_RECOVERY_CHECKPOINT_CONFLICT");
    return {
      mode: "ALREADY_APPLIED",
      manifestHash: digest,
      providerMutation: false,
    };
  }
  requireSafe(
    same(await current(port, t, m.operation.SK, m.proof), {
      operation: m.operation,
      organization: m.organization,
      profile: m.profile,
      member: m.member,
      guards: m.guards,
    }),
    "PROVISIONING_RECOVERY_CHANGED",
  );
  if (evidence.revisionMode === "ENFORCED")
    requireSafe(
      m.guards.length === (m.organization ? 1 : 0) + (m.profile ? 1 : 0),
      "MISSING_ENFORCED_GUARD",
    );
  const op = m.operation,
    outcome = m.proof.outcome,
    confirmed = outcome.endsWith("CONFIRMED");
  const snapshot = await port.snapshot(t);
  if (op.kind === "RESEND_INVITATION") {
    const identity = snapshot.identities.find((i) => i.sub === op.userId);
    requireSafe(
      identity &&
        identity.username === op.username &&
        identity.enabled &&
        identity.status === "FORCE_CHANGE_PASSWORD",
      "RESEND_IDENTITY_NOT_READY",
    );
  }
  if (confirmed) {
    requireSafe(
      m.proof.username && m.proof.sub,
      "SUCCESS_RECEIPT_REQUIRES_IDENTITY",
    );
    const identity = snapshot.identities.find((i) => i.sub === m.proof.sub);
    requireSafe(
      identity &&
        identity.username === m.proof.username &&
        identity.enabled &&
        identity.status === "FORCE_CHANGE_PASSWORD",
      "PROVISIONING_IDENTITY_NOT_READY",
    );
    if (outcome === "CREATE_CONFIRMED") {
      requireSafe(
        !snapshot.records.some(
          (r) =>
            (r.PK === `USER#${m.proof.sub}` && r.SK === "PROFILE") ||
            (r.PK === `CAMP#${t.campaignId}#MEMBER` && r.SK === m.proof.sub),
        ),
        "EXISTING_ACCOUNT_MUST_NOT_BE_ADOPTED",
      );
    } else
      requireSafe(
        op.userId === m.proof.sub && op.username === m.proof.username,
        "INVITATION_OWNERSHIP_MISMATCH",
      );
  }
  const next = operationSchema.parse({
    ...op,
    stage:
      op.kind === "RESEND_INVITATION"
        ? outcome === "INVITE_CONFIRMED"
          ? "READY"
          : "RESERVED"
        : outcome === "CREATE_CONFIRMED"
          ? "IDENTITY_RECORDED"
          : outcome === "CREATE_NOT_EXECUTED"
            ? "RESERVED"
            : outcome === "INVITE_CONFIRMED"
              ? "INVITE_QUEUED"
              : "PROFILE_CREATED",
    ...(outcome === "CREATE_CONFIRMED"
      ? { userId: m.proof.sub, username: m.proof.username }
      : {}),
    version: op.version + 1,
    updatedAt: m.createdAt,
  });
  const items: Tx[] = [put(t, next, op), put(t, proof)];
  if (m.organization) items.push(check(t, m.organization));
  if (m.profile) items.push(check(t, m.profile));
  if (m.member) items.push(check(t, m.member));
  if (outcome === "CREATE_CONFIRMED")
    items.push(
      {
        ConditionCheck: {
          TableName: t.tableName,
          Key: { PK: `USER#${m.proof.sub}`, SK: "PROFILE" },
          ConditionExpression: "attribute_not_exists(PK)",
        },
      },
      {
        ConditionCheck: {
          TableName: t.tableName,
          Key: { PK: `CAMP#${t.campaignId}#MEMBER`, SK: m.proof.sub },
          ConditionExpression: "attribute_not_exists(PK)",
        },
      },
    );
  for (const g of m.guards) {
    const nextGuard = {
      ...g,
      revision: g.revision + 1,
      updatedAt: next.updatedAt,
    };
    if (op.kind === "RESEND_INVITATION" && confirmed)
      delete nextGuard.pendingOperationId;
    items.push(put(t, nextGuard, g));
  }
  const event = audit(
    t,
    m.id,
    "PROVISIONING_RECOVER",
    digest,
    evidence.operatorArn,
    m.createdAt,
    "LIFECYCLE_OPERATOR_RECOVERED",
  );
  auditSchema.parse(event);
  items.push(put(t, event));
  validateTransaction(items);
  try {
    await port.transact(
      t,
      items,
      hash([digest, evidence.operatorArn]).slice(0, 36),
    );
  } catch {
    requireSafe(
      same(await port.get(t, key), proof),
      "PROVISIONING_RECOVERY_NOT_CONFIRMED",
    );
  }
  return { mode: "APPLIED", manifestHash: digest, providerMutation: false };
}
