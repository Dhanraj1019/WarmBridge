import { randomUUID } from "node:crypto";
import {
  AdminCreateUserCommand,
  AdminGetUserCommand,
} from "@aws-sdk/client-cognito-identity-provider";
import { getEnvironment } from "../config/env.js";
import {
  managedMemberSchema,
  lifecycleGuardSchema,
} from "../schemas/lifecycle.js";
import { userProfileSchema } from "../schemas/profile.js";
import {
  operationSchema,
  resendInvitationSchema,
  retryOperationSchema,
  acceptedOperationSchema,
  type ManagementOperation,
} from "../schemas/management.js";
import {
  managementActor,
  managementGet,
  managementPartition,
  mutationScope,
  managementCommit,
  conflict,
  notFound,
  managementAudit,
  replaceVersioned,
} from "../repositories/management.repository.js";
import {
  conditionalPut,
  commitTransaction,
  type TransactionItem,
} from "../repositories/transaction.js";
import { readCommittedResult } from "../repositories/idempotency.repository.js";
import {
  lifecycleEnforced,
  readGuard,
  guardRevisionUpdate,
  userScope,
  organizationScope,
  guardKey,
} from "../repositories/lifecycle.repository.js";
import {
  getOrganizationById,
  activeOrganizationCheck,
} from "../repositories/organization.repository.js";
import { validateRequest } from "../utils/request.js";
import { provisioningCognito } from "./provisioning.service.js";
import type { Actor } from "../types/profile.js";

const pool = () => {
  if (!process.env.USER_POOL_ID) throw conflict();
  return process.env.USER_POOL_ID;
};
function invitationAudit(
  actor: Actor,
  op: ManagementOperation,
  requestId: string,
  action: string,
) {
  const item = managementAudit(actor, op.SK, action, requestId, op.updatedAt);
  item.Put!.Item!.metadata = {
    management: true,
    operationId: op.SK,
    kind: "RESEND_INVITATION",
    stage: op.stage,
    targetId: op.userId,
    expectedVersion: op.intentVersion,
    version: op.version,
  };
  return item;
}
async function target(actor: Actor, id: string, allowOwnedBinding = false) {
  const member = managedMemberSchema.parse(
    await managementGet(managementPartition("MEMBER"), id),
  );
  const profile = userProfileSchema.parse(
    await managementGet(`USER#${id}`, "PROFILE"),
  );
  if (
    member.SK !== id ||
    member.campaignId !== actor.campaignId ||
    profile.userId !== id ||
    JSON.stringify(member.profile) !== JSON.stringify(profile) ||
    !profile.active
  )
    throw conflict();
  let username: string;
  let intent: ManagementOperation["intent"] | undefined;
  if ("operationId" in member) {
    const source = operationSchema.parse(
      await managementGet(managementPartition("MGMT"), member.operationId),
    );
    if (
      source.kind === "RESEND_INVITATION" ||
      source.SK !== member.operationId ||
      source.stage !== "READY" ||
      source.campaignId !== actor.campaignId ||
      source.userId !== id ||
      !source.username ||
      source.intent.role !== profile.role ||
      (source.intent.role !== "VOLUNTEER" &&
        source.intent.organizationId !== profile.organizationId)
    )
      throw conflict();
    username = source.username;
    intent = source.intent;
  } else {
    const identity = member.provenance.identity;
    if (!identity || identity.sub !== id || identity.userPoolId !== pool())
      throw conflict();
    username = identity.username;
    // The email is only fetched after reviewed canonical identity linkage is established.
  }
  const org =
    profile.role === "VOLUNTEER"
      ? undefined
      : await getOrganizationById(profile.organizationId!);
  if (
    profile.role !== "VOLUNTEER" &&
    (!org ||
      !org.active ||
      org.type !== (profile.role === "CENTRE_MANAGER" ? "CENTRE" : "SHELTER"))
  )
    throw conflict();
  // Existing bindings remain authoritative during a dark rollout or halted operation.
  // This read never creates a guard or relaxes ENFORCED's mandatory guard checks.
  for (const scope of [
    userScope(id),
    ...(org ? [organizationScope(org.id)] : []),
  ]) {
    const key = guardKey(scope),
      raw = await managementGet(key.PK, key.SK);
    if (raw) {
      const guard = lifecycleGuardSchema.parse(raw);
      if (
        guard.PK !== key.PK ||
        guard.SK !== key.SK ||
        guard.targetId !== scope.targetId ||
        guard.targetType !== scope.targetType ||
        guard.campaignId !== actor.campaignId
      )
        throw conflict();
      // Our own binding is checked against invitationOperationId by each transition.
      if (
        guard.pendingOperationId &&
        (!allowOwnedBinding ||
          guard.pendingOperationId !== member.invitationOperationId)
      )
        throw conflict();
    }
  }
  return { member, profile, username, intent, org };
}
async function observe(t: Awaited<ReturnType<typeof target>>) {
  const observed = await provisioningCognito.send(
    new AdminGetUserCommand({ UserPoolId: pool(), Username: t.username }),
  );
  const attrs = observed.UserAttributes ?? [];
  if (
    observed.Username !== t.username ||
    observed.Enabled !== true ||
    observed.UserStatus !== "FORCE_CHANGE_PASSWORD" ||
    attrs.filter((a) => a.Name === "sub").length !== 1 ||
    attrs.find((a) => a.Name === "sub")?.Value !== t.profile.userId
  )
    throw conflict();
  return observed;
}
async function prior(t: Awaited<ReturnType<typeof target>>) {
  const id = t.member.invitationOperationId;
  if (!id) return;
  const op = operationSchema.parse(
    await managementGet(managementPartition("MGMT"), id),
  );
  if (
    op.kind !== "RESEND_INVITATION" ||
    op.userId !== t.profile.userId ||
    op.campaignId !== t.profile.campaignId ||
    op.SK !== id
  )
    throw conflict();
  return op;
}
export async function invitationStatus(actor: Actor, id: string) {
  await managementActor(actor);
  try {
    const t = await target(actor, id, true),
      previous = await prior(t);
    if (previous && previous.stage !== "READY")
      return {
        eligible: false,
        reason:
          "An invitation operation is pending or requires operator review.",
        operationId: previous.SK,
      };
    if (lifecycleEnforced())
      for (const scope of [
        userScope(id),
        ...(t.org ? [organizationScope(t.org.id)] : []),
      ])
        if ((await readGuard(scope)).pendingOperationId) throw conflict();
    await observe(t);
    return {
      eligible: true,
      reason: "The linked account is awaiting its first password change.",
      ...(previous ? { operationId: previous.SK } : {}),
    };
  } catch {
    return {
      eligible: false,
      reason:
        "Account readiness, active organization and exact identity must be verified. Confirmed, disabled, incomplete or conflicting accounts cannot receive an invitation.",
    };
  }
}
function memberWrite(
  t: Awaited<ReturnType<typeof target>>,
  operationId: string,
): TransactionItem {
  const old = t.member.invitationOperationId;
  return {
    Put: {
      TableName: getEnvironment().TABLE_NAME,
      Item: { ...t.member, invitationOperationId: operationId },
      ConditionExpression:
        "#p.#v = :v AND " +
        (old
          ? "invitationOperationId = :old"
          : "attribute_not_exists(invitationOperationId)"),
      ExpressionAttributeNames: { "#p": "profile", "#v": "version" },
      ExpressionAttributeValues: {
        ":v": t.profile.version,
        ...(old ? { ":old": old } : {}),
      },
    },
  };
}
async function guardWrites(
  t: Awaited<ReturnType<typeof target>>,
  id: string,
  mode: "CLAIM" | "KEEP" | "RELEASE",
) {
  if (!lifecycleEnforced()) return [];
  return Promise.all(
    [
      userScope(t.profile.userId),
      ...(t.org ? [organizationScope(t.org.id)] : []),
    ].map(async (scope) => {
      const guard = await readGuard(scope);
      const write = guardRevisionUpdate(guard, {
        management: true,
        operationId: id,
      });
      write.Update!.ConditionExpression +=
        mode === "CLAIM"
          ? " AND attribute_not_exists(pendingOperationId)"
          : " AND pendingOperationId = :operation";
      write.Update!.UpdateExpression +=
        mode === "CLAIM"
          ? ", pendingOperationId = :operation"
          : mode === "RELEASE"
            ? " REMOVE pendingOperationId"
            : "";
      return write;
    }),
  );
}
async function advance(
  actor: Actor,
  op: ManagementOperation,
  stage: ManagementOperation["stage"],
  requestId: string,
) {
  const t = await target(actor, op.userId!, true);
  if (
    t.profile.version !== op.intentVersion ||
    t.member.invitationOperationId !== op.SK ||
    t.username !== op.username
  )
    throw conflict();
  const next = operationSchema.parse({
    ...op,
    stage,
    version: op.version + 1,
    updatedAt: new Date().toISOString(),
  });
  await commitTransaction(
    [
      await managementActor(actor),
      replaceVersioned(next, op.version),
      memberWrite(t, op.SK),
      {
        ConditionCheck: {
          TableName: getEnvironment().TABLE_NAME,
          Key: { PK: t.profile.PK, SK: "PROFILE" },
          ConditionExpression: "#v = :v AND active = :active",
          ExpressionAttributeNames: { "#v": "version" },
          ExpressionAttributeValues: {
            ":v": t.profile.version,
            ":active": true,
          },
        },
      },
      ...(t.org ? [activeOrganizationCheck(t.org, t.org.type, false)] : []),
      ...(await guardWrites(t, op.SK, stage === "READY" ? "RELEASE" : "KEEP")),
      invitationAudit(actor, next, requestId, "INVITATION_RESEND_ADVANCED"),
    ],
    { scopes: [] },
  );
  return next;
}
async function run(actor: Actor, op: ManagementOperation, requestId: string) {
  if (op.stage !== "RESERVED") return;
  const t = await target(actor, op.userId!, true);
  await observe(t);
  op = await advance(actor, op, "INVITE_REQUESTED", requestId);
  try {
    await provisioningCognito.send(
      new AdminCreateUserCommand({
        UserPoolId: pool(),
        Username: op.username!,
        MessageAction: "RESEND",
        DesiredDeliveryMediums: ["EMAIL"],
        ForceAliasCreation: false,
      }),
    );
  } catch {
    // Every dispatched failure is conservatively quarantined. Never automatically resend.
    await advance(actor, op, "REQUIRES_REVIEW", requestId);
    return;
  }
  await advance(actor, op, "READY", requestId);
}
export async function resendInvitation(
  actor: Actor,
  id: string,
  raw: unknown,
  key: unknown,
  requestId: string,
) {
  await managementActor(actor);
  const body = validateRequest(resendInvitationSchema, raw),
    scope = mutationScope(actor, "POST /users/{id}/invitation", id, body, key);
  const replay = await readCommittedResult(scope, acceptedOperationSchema, 202);
  if (replay) return replay;
  const t = await target(actor, id),
    previous = await prior(t);
  if (
    t.profile.version !== body.expectedVersion ||
    (previous && previous.stage !== "READY")
  )
    throw conflict();
  const observed = await observe(t);
  const now = new Date().toISOString(),
    operationId = randomUUID();
  const intent =
    "operationId" in t.member
      ? t.intent
      : {
          displayName: t.profile.displayName,
          email: observed.UserAttributes?.find((a) => a.Name === "email")
            ?.Value,
          role: t.profile.role,
          ...(t.org
            ? {
                organizationId: t.org.id,
                expectedOrganizationVersion: t.org.version,
              }
            : {}),
        };
  const op = operationSchema.parse({
    PK: managementPartition("MGMT"),
    SK: operationId,
    entityType: "MANAGEMENT_OPERATION",
    kind: "RESEND_INVITATION",
    campaignId: actor.campaignId,
    actorId: actor.userId,
    intent,
    intentVersion: body.expectedVersion,
    stage: "RESERVED",
    version: 1,
    createdAt: now,
    updatedAt: now,
    userId: id,
    username: t.username,
  });
  const result = await managementCommit(
    actor,
    scope,
    acceptedOperationSchema,
    202,
    { operationId },
    [
      conditionalPut(op),
      memberWrite(t, operationId),
      {
        ConditionCheck: {
          TableName: getEnvironment().TABLE_NAME,
          Key: { PK: t.profile.PK, SK: "PROFILE" },
          ConditionExpression: "#v = :v AND active = :active",
          ExpressionAttributeNames: { "#v": "version" },
          ExpressionAttributeValues: {
            ":v": body.expectedVersion,
            ":active": true,
          },
        },
      },
      ...(t.org ? [activeOrganizationCheck(t.org, t.org.type, false)] : []),
      ...(await guardWrites(t, operationId, "CLAIM")),
      invitationAudit(actor, op, requestId, "INVITATION_RESEND_RESERVED"),
    ],
    { scopes: [] },
  );
  try {
    await run(actor, op, requestId);
  } catch {
    /* Status remains durable, including an unacknowledged dispatch. */
  }
  return result;
}
export async function retryInvitation(
  actor: Actor,
  id: string,
  raw: unknown,
  key: unknown,
  requestId: string,
) {
  await managementActor(actor);
  const body = validateRequest(retryOperationSchema, raw),
    scope = mutationScope(
      actor,
      "POST /management-operations/{id}/retry",
      id,
      body,
      key,
    );
  const replay = await readCommittedResult(scope, acceptedOperationSchema, 202);
  if (replay) return replay;
  const op = operationSchema.parse(
    await managementGet(managementPartition("MGMT"), id),
  );
  if (
    op.kind !== "RESEND_INVITATION" ||
    op.campaignId !== actor.campaignId ||
    op.SK !== id
  )
    throw notFound();
  if (op.version !== body.expectedVersion || op.stage !== "RESERVED")
    throw conflict();
  // The durable stage CAS in run elects a single dispatcher even for concurrent retry keys.
  const result = await managementCommit(
    actor,
    scope,
    acceptedOperationSchema,
    202,
    { operationId: id },
    [invitationAudit(actor, op, requestId, "INVITATION_RESEND_ADVANCED")],
    { scopes: [] },
  );
  try {
    await run(actor, op, requestId);
  } catch {
    /* Inspect status before retry. */
  }
  return result;
}
