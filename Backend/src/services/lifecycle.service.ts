import { randomUUID } from "node:crypto";
import { z } from "zod";
import {
  CognitoIdentityProviderClient,
  AdminGetUserCommand,
  AdminEnableUserCommand,
  AdminDisableUserCommand,
  AdminUserGlobalSignOutCommand,
} from "@aws-sdk/client-cognito-identity-provider";
import { getEnvironment } from "../config/env.js";
import {
  lifecycleOperationSchema,
  lifecycleRequestSchema,
  combinedLifecycleRequestSchema,
  type LifecycleOperation,
  type ManagedMember,
  type LifecycleGuard,
} from "../schemas/lifecycle.js";
import {
  acceptedOperationSchema,
  retryOperationSchema,
  operationSchema,
} from "../schemas/management.js";
import { userProfileSchema } from "../schemas/profile.js";
import { organizationSchema } from "../schemas/organization.js";
import {
  lifecycleEnforced,
  readGuard,
  guardRevisionUpdate,
} from "../repositories/lifecycle.repository.js";
import {
  commitTransaction,
  conditionalPut,
  type TransactionItem,
} from "../repositories/transaction.js";
import {
  managementActor,
  managementGet,
  managementPartition,
  managementAudit,
  managementCommit,
  mutationScope,
  replaceVersioned,
  notFound,
} from "../repositories/management.repository.js";
import { readCommittedResult } from "../repositories/idempotency.repository.js";
import {
  inspectLifecycle,
  operationScopes,
  organizationAction,
  targetUser,
  targetOrganization,
  checkDeadline,
  type Inspection,
} from "./lifecycle-inspection.service.js";
import { validateRequest } from "../utils/request.js";
import { HttpError } from "../utils/errors.js";
import type { Actor, UserProfile } from "../types/profile.js";

export const lifecycleCognito = new CognitoIdentityProviderClient({
  maxAttempts: 1,
  requestHandler: {
    connectionTimeout: 300,
    requestTimeout: 1500,
    socketTimeout: 1500,
    throwOnRequestTimeout: true,
  },
});
const poolId = () => z.string().min(1).parse(process.env.USER_POOL_ID);
const requested = (stage: string) =>
  ["SIGNOUT_REQUESTED", "DISABLE_REQUESTED", "ENABLE_REQUESTED"].includes(
    stage,
  );
const terminal = (op: LifecycleOperation) =>
  ["SUCCEEDED", "BLOCKED"].includes(op.state);
const conflict = () =>
  new HttpError(
    409,
    "MANAGEMENT_CONFLICT",
    "The target or inspection changed. Refresh and retry the same operation.",
  );
export function requireLifecycleEnabled() {
  const flag = process.env.LIFECYCLE_ACTIONS_ENABLED ?? "false";
  if (flag !== "false" && flag !== "true")
    throw new Error("Invalid lifecycle action configuration.");
  if (flag !== "true" || !lifecycleEnforced()) throw notFound();
}
export async function getLifecycleOperation(actor: Actor, id: string) {
  await managementActor(actor);
  const parsed = lifecycleOperationSchema.safeParse(
    await managementGet(managementPartition("MGMT"), id),
  );
  if (
    !parsed.success ||
    parsed.data.SK !== id ||
    parsed.data.PK !== managementPartition("MGMT") ||
    parsed.data.campaignId !== actor.campaignId
  )
    throw notFound();
  return parsed.data;
}
export function lifecycleOperationDto(op: LifecycleOperation) {
  return {
    operationId: op.SK,
    kind: op.kind,
    targetId: op.targetId,
    ...(op.managerId ? { managerId: op.managerId } : {}),
    state: op.state,
    stage: op.stage,
    version: op.version,
    updatedAt: op.updatedAt,
    retryAllowed:
      !terminal(op) && op.state !== "REQUIRES_REVIEW" && !requested(op.stage),
    reviewRequired: op.state === "REQUIRES_REVIEW" || requested(op.stage),
    ...(op.blockers ? { blockers: op.blockers } : {}),
    ...(op.errorCode ? { errorCode: op.errorCode } : {}),
  };
}
function audit(
  actor: Actor,
  op: LifecycleOperation,
  requestId: string,
  action = "LIFECYCLE_ADVANCED",
): TransactionItem {
  const item = managementAudit(actor, op.SK, action, requestId, op.updatedAt);
  item.Put!.Item!.metadata = {
    management: true,
    operationId: op.SK,
    kind: op.kind,
    stage: op.stage,
    state: op.state,
    targetId: op.targetId,
    ...(op.managerId ? { managerId: op.managerId } : {}),
  };
  return item;
}
function ownedGuardWrite(
  guard: LifecycleGuard,
  id: string,
  mode: "CLAIM" | "KEEP" | "RELEASE",
): TransactionItem {
  const item = guardRevisionUpdate(guard, {
    management: true,
    operationId: id,
  });
  item.Update!.ConditionExpression +=
    mode === "CLAIM"
      ? " AND attribute_not_exists(pendingOperationId)"
      : " AND pendingOperationId = :operation";
  if (mode === "CLAIM")
    item.Update!.UpdateExpression += ", pendingOperationId = :operation";
  if (mode === "RELEASE")
    item.Update!.UpdateExpression += " REMOVE pendingOperationId";
  return item;
}
function nextOperation(
  op: LifecycleOperation,
  patch: Partial<LifecycleOperation>,
) {
  return lifecycleOperationSchema.parse({
    ...op,
    ...patch,
    version: op.version + 1,
    updatedAt: new Date().toISOString(),
  });
}
function coverageCheck(snapshot: Inspection): TransactionItem {
  const c = snapshot.coverage;
  return {
    ConditionCheck: {
      TableName: getEnvironment().TABLE_NAME,
      Key: { PK: c.PK, SK: c.SK },
      ConditionExpression:
        "#v = :v AND #state = :verified AND campaignId = :campaign AND protocol = :protocol AND entityType = :entity",
      ExpressionAttributeNames: { "#v": "version", "#state": "state" },
      ExpressionAttributeValues: {
        ":v": c.version,
        ":verified": "VERIFIED",
        ":campaign": c.campaignId,
        ":protocol": 1,
        ":entity": "LIFECYCLE_COVERAGE",
      },
    },
  };
}
function memberPut(
  member: ManagedMember,
  profile: UserProfile,
): TransactionItem {
  return {
    Put: {
      TableName: getEnvironment().TABLE_NAME,
      Item: { ...member, profile },
      ConditionExpression:
        "#p.#v = :v AND campaignId = :campaign AND entityType = :entity" +
        ("operationId" in member
          ? " AND operationId = :source"
          : " AND #source.#reference = :source"),
      ExpressionAttributeNames: {
        "#p": "profile",
        "#v": "version",
        ...("operationId" in member
          ? {}
          : {
              "#source": "provenance",
              "#reference": "reconciliationReference",
            }),
      },
      ExpressionAttributeValues: {
        ":v": member.profile.version,
        ":campaign": member.campaignId,
        ":entity": "MEMBER",
        ":source":
          "operationId" in member
            ? member.operationId
            : member.provenance.reconciliationReference,
      },
    },
  };
}
function changeProfile(profile: UserProfile, active: boolean): UserProfile {
  return userProfileSchema.parse({
    ...profile,
    active,
    version: profile.version + 1,
    updatedAt: new Date().toISOString(),
    tokensValidAfter: Math.max(
      Math.floor(Date.now() / 1000) + 1,
      (profile.tokensValidAfter ?? 0) + 1,
    ),
    authorizationEpoch: (profile.authorizationEpoch ?? 0) + 1,
  });
}
function targetPut(
  record: UserProfile | NonNullable<Inspection["org"]>,
  next: UserProfile | NonNullable<Inspection["org"]>,
): TransactionItem {
  const item = replaceVersioned(next, record.version);
  item.Put!.ConditionExpression +=
    " AND active = :active AND campaignId = :campaign";
  item.Put!.ExpressionAttributeValues = {
    ...item.Put!.ExpressionAttributeValues,
    ":active": record.active,
    ":campaign": record.campaignId,
  };
  return item;
}
async function transition(
  actor: Actor,
  op: LifecycleOperation,
  patch: Partial<LifecycleOperation>,
  requestId: string,
  snapshot?: Inspection,
  extra: TransactionItem[] = [],
  actions: string[] = ["LIFECYCLE_ADVANCED"],
) {
  const next = nextOperation(op, patch);
  const guards =
    snapshot?.guards ?? (await Promise.all(operationScopes(op).map(readGuard)));
  await commitTransaction(
    [
      await managementActor(actor),
      replaceVersioned(next, op.version),
      ...guards.map((guard) =>
        ownedGuardWrite(guard, op.SK, terminal(next) ? "RELEASE" : "KEEP"),
      ),
      ...(snapshot ? [coverageCheck(snapshot)] : []),
      ...extra,
      ...actions.map((action) => audit(actor, next, requestId, action)),
    ],
    { scopes: [] },
  );
  return next;
}

// Identity linkage must predate this operation. Never look up/adopt by matching email.
async function ownedUsername(member: ManagedMember): Promise<string> {
  if ("operationId" in member) {
    const source = operationSchema.safeParse(
      await managementGet(managementPartition("MGMT"), member.operationId),
    );
    if (
      source.success &&
      source.data.kind !== "RESEND_INVITATION" &&
      source.data.stage === "READY" &&
      source.data.userId === member.profile.userId &&
      source.data.username &&
      source.data.campaignId === member.campaignId &&
      source.data.intent.role === member.profile.role &&
      (source.data.intent.role === "VOLUNTEER" ||
        source.data.intent.organizationId === member.profile.organizationId)
    )
      return source.data.username;
  } else {
    const identity = member.provenance.identity;
    if (
      identity &&
      identity.sub === member.profile.userId &&
      identity.userPoolId === poolId()
    )
      return identity.username;
  }
  throw new HttpError(
    409,
    "IDENTITY_REVIEW_REQUIRED",
    "The identity linkage requires verified operator reconciliation.",
  );
}
async function observeIdentity(member: ManagedMember, deadline: number) {
  checkDeadline(deadline);
  const username = await ownedUsername(member);
  const response = await lifecycleCognito.send(
    new AdminGetUserCommand({ UserPoolId: poolId(), Username: username }),
    {
      abortSignal: AbortSignal.timeout(
        Math.max(1, Math.min(1500, deadline - Date.now())),
      ),
    },
  );
  if (
    response.Username !== username ||
    response.UserAttributes?.find((a) => a.Name === "sub")?.Value !==
      member.profile.userId ||
    typeof response.Enabled !== "boolean"
  )
    throw new HttpError(
      409,
      "IDENTITY_REVIEW_REQUIRED",
      "The identity linkage requires verified operator reconciliation.",
    );
  return {
    username,
    userId: member.profile.userId,
    enabled: response.Enabled,
    status: response.UserStatus,
  };
}
async function readiness(
  snapshot: Inspection,
  op: LifecycleOperation,
  deadline: number,
) {
  if (
    op.kind === "ACTIVATE_ORGANIZATION" ||
    (op.kind === "DEACTIVATE_USER" && snapshot.org?.active)
  ) {
    let eligible = 0;
    for (const manager of snapshot.managers) {
      if (
        op.kind === "DEACTIVATE_USER" &&
        manager.profile.userId === op.targetId
      )
        continue;
      const identity = await observeIdentity(manager.member, deadline);
      if (identity.enabled && identity.status === "CONFIRMED") eligible++;
    }
    if (!eligible)
      snapshot.blockers.push({
        code:
          op.kind === "ACTIVATE_ORGANIZATION"
            ? "ACCOUNT_NOT_READY"
            : "LAST_MANAGER_HANDOVER_REQUIRED",
        count: 1,
      });
  }
  if (op.kind === "DEACTIVATE_ORGANIZATION_AND_LAST_MANAGER" && snapshot.user) {
    const identity = await observeIdentity(snapshot.user.member, deadline);
    if (!identity.enabled || identity.status !== "CONFIRMED")
      snapshot.blockers.push({ code: "ACCOUNT_NOT_READY", count: 1 });
  }
}
async function inspectAndValidate(op: LifecycleOperation, deadline: number) {
  const snapshot = await inspectLifecycle(op, deadline);
  if (!snapshot.blockers.length) await readiness(snapshot, op, deadline);
  checkDeadline(deadline);
  return snapshot;
}

export async function beginLifecycle(
  actor: Actor,
  kind: LifecycleOperation["kind"],
  targetId: string,
  raw: unknown,
  key: unknown,
  requestId: string,
  deadline = Date.now() + 8000,
) {
  await managementActor(actor);
  requireLifecycleEnabled();
  const combined = kind === "DEACTIVATE_ORGANIZATION_AND_LAST_MANAGER";
  const body = combined
    ? validateRequest(combinedLifecycleRequestSchema, raw)
    : validateRequest(lifecycleRequestSchema, raw);
  const route =
    kind === "ACTIVATE_ORGANIZATION"
      ? "POST /organizations/{id}/activate"
      : kind === "DEACTIVATE_ORGANIZATION"
        ? "POST /organizations/{id}/deactivate"
        : combined
          ? "POST /organizations/{id}/deactivate-with-last-manager"
          : kind === "ACTIVATE_USER"
            ? "POST /users/{id}/activate"
            : "POST /users/{id}/deactivate";
  const scope = mutationScope(actor, route, targetId, body, key);
  const replay = await readCommittedResult(scope, acceptedOperationSchema, 202);
  if (replay) return replay;
  const orgAction = kind.endsWith("ORGANIZATION") || combined;
  const managerId = "managerId" in body ? body.managerId : undefined;
  const user = orgAction
    ? managerId
      ? await targetUser(managerId)
      : undefined
    : await targetUser(targetId);
  const organizationId = orgAction ? undefined : user?.profile.organizationId;
  const org = orgAction
    ? await targetOrganization(targetId)
    : organizationId
      ? await targetOrganization(organizationId)
      : undefined;
  if (
    (orgAction ? org?.version : user?.profile.version) !==
      body.expectedVersion ||
    ("expectedManagerVersion" in body &&
      user?.profile.version !== body.expectedManagerVersion)
  )
    throw conflict();
  if (combined && user?.profile.organizationId !== targetId) throw notFound();
  const timestamp = new Date().toISOString();
  const op = lifecycleOperationSchema.parse({
    PK: managementPartition("MGMT"),
    SK: randomUUID(),
    entityType: "MANAGEMENT_OPERATION",
    campaignId: actor.campaignId,
    actorId: actor.userId,
    kind,
    targetId,
    ...(organizationId ? { organizationId } : {}),
    ...(managerId
      ? {
          managerId,
          expectedManagerVersion:
            "expectedManagerVersion" in body
              ? body.expectedManagerVersion
              : undefined,
        }
      : {}),
    expectedVersion: body.expectedVersion,
    reason: body.reason,
    state: "PENDING",
    stage: "RESERVED",
    version: 1,
    createdAt: timestamp,
    updatedAt: timestamp,
    providerOutcome: "NOT_REQUESTED",
  });
  const guards = await Promise.all(operationScopes(op).map(readGuard));
  const accepted = await managementCommit(
    actor,
    scope,
    acceptedOperationSchema,
    202,
    { operationId: op.SK },
    [
      conditionalPut(op),
      ...guards.map((g) => ownedGuardWrite(g, op.SK, "CLAIM")),
      audit(actor, op, requestId, "LIFECYCLE_RESERVED"),
    ],
    { scopes: [] },
  );
  await runLifecycle(
    actor,
    await getLifecycleOperation(actor, accepted.data.operationId),
    requestId,
    deadline,
  );
  return accepted;
}

async function providerMutation(
  actor: Actor,
  op: LifecycleOperation,
  action: "ENABLE" | "DISABLE" | "SIGNOUT",
  requestId: string,
  deadline: number,
) {
  checkDeadline(deadline);
  await managementActor(actor);
  const target = await targetUser(op.userId!);
  const owned = await observeIdentity(target.member, deadline);
  if (
    target.profile.active ||
    owned.username !== op.username ||
    owned.userId !== op.userId
  )
    throw new HttpError(
      409,
      "IDENTITY_REVIEW_REQUIRED",
      "The identity or application state requires review.",
    );
  const current = op.stage;
  const stage =
    action === "ENABLE"
      ? "ENABLE_REQUESTED"
      : action === "DISABLE"
        ? "DISABLE_REQUESTED"
        : "SIGNOUT_REQUESTED";
  op = await transition(
    actor,
    op,
    {
      stage,
      state: "RUNNING",
      providerOutcome: "UNKNOWN",
      errorCode: undefined,
    },
    requestId,
  );
  const input = {
    UserPoolId: poolId(),
    Username: z.string().min(1).parse(op.username),
  };
  try {
    checkDeadline(deadline);
    const command =
      action === "ENABLE"
        ? new AdminEnableUserCommand(input)
        : action === "DISABLE"
          ? new AdminDisableUserCommand(input)
          : new AdminUserGlobalSignOutCommand(input);
    await lifecycleCognito.send(command, {
      abortSignal: AbortSignal.timeout(
        Math.max(1, Math.min(1500, deadline - Date.now())),
      ),
    });
  } catch (error) {
    const name =
      error && typeof error === "object" && "name" in error ? error.name : "";
    const knownNotExecuted =
      [
        "TooManyRequestsException",
        "LimitExceededException",
        "NotAuthorizedException",
        "InvalidParameterException",
        "ResourceNotFoundException",
        "UserNotFoundException",
      ].includes(String(name)) ||
      (error instanceof HttpError &&
        error.code === "LIFECYCLE_INSPECTION_INCOMPLETE");
    return transition(
      actor,
      op,
      knownNotExecuted
        ? {
            stage: current,
            state: "RETRYABLE",
            providerOutcome: "NOT_REQUESTED",
            errorCode: "DEPENDENCY_UNAVAILABLE",
          }
        : {
            state: "REQUIRES_REVIEW",
            providerOutcome: "UNKNOWN",
            errorCode: "PROVIDER_OUTCOME_UNKNOWN",
          },
      requestId,
    );
  }
  return transition(
    actor,
    op,
    {
      stage:
        action === "ENABLE"
          ? "ENABLE_CONFIRMED"
          : action === "DISABLE"
            ? "DISABLE_CONFIRMED"
            : "SIGNOUT_CONFIRMED",
      state: "RUNNING",
      providerOutcome: "CONFIRMED",
    },
    requestId,
  );
}

export async function runLifecycle(
  actor: Actor,
  initial: LifecycleOperation,
  requestId: string,
  deadline = Date.now() + 8000,
): Promise<void> {
  let op = initial;
  try {
    await managementActor(actor);
    requireLifecycleEnabled();
    if (terminal(op) || op.state === "REQUIRES_REVIEW" || requested(op.stage))
      return;
    if (op.stage === "RESERVED") {
      const snapshot = await inspectAndValidate(op, deadline);
      if (snapshot.blockers.length) {
        await transition(
          actor,
          op,
          {
            state: "BLOCKED",
            stage: "BLOCKERS_FOUND",
            blockers: snapshot.blockers,
            errorCode: undefined,
          },
          requestId,
          snapshot,
        );
        return;
      }
      if (organizationAction(op) && !op.managerId) {
        const org = snapshot.org!;
        const active = op.kind === "ACTIVATE_ORGANIZATION";
        const next = organizationSchema.parse({
          ...org,
          active,
          version: org.version + 1,
          updatedAt: new Date().toISOString(),
        });
        await transition(
          actor,
          op,
          {
            state: "SUCCEEDED",
            stage: active ? "ORGANIZATION_ACTIVATED" : "ORGANIZATION_DISABLED",
          },
          requestId,
          snapshot,
          [targetPut(org, next)],
          [active ? "ORGANIZATION_ACTIVATED" : "ORGANIZATION_DEACTIVATED"],
        );
        return;
      }
      const user = snapshot.user!;
      const identity = await observeIdentity(user.member, deadline);
      if (op.kind === "ACTIVATE_USER") {
        if (
          !["CONFIRMED", "FORCE_CHANGE_PASSWORD"].includes(
            identity.status ?? "",
          )
        ) {
          await transition(
            actor,
            op,
            {
              state: "BLOCKED",
              stage: "BLOCKERS_FOUND",
              blockers: [{ code: "ACCOUNT_NOT_READY", count: 1 }],
            },
            requestId,
            snapshot,
          );
          return;
        }
        op = await transition(
          actor,
          op,
          {
            stage: "IDENTITY_VERIFIED",
            state: "RUNNING",
            username: identity.username,
            userId: identity.userId,
          },
          requestId,
          snapshot,
        );
      } else {
        const profile = changeProfile(user.profile, false);
        const changes = [
          targetPut(user.profile, profile),
          memberPut(user.member, profile),
        ];
        if (op.managerId) {
          const org = snapshot.org!;
          changes.push(
            targetPut(
              org,
              organizationSchema.parse({
                ...org,
                active: false,
                version: org.version + 1,
                updatedAt: new Date().toISOString(),
              }),
            ),
          );
        }
        op = await transition(
          actor,
          op,
          {
            stage: "LOCAL_DISABLED",
            state: "RUNNING",
            username: identity.username,
            userId: identity.userId,
          },
          requestId,
          snapshot,
          changes,
          op.managerId
            ? ["ORGANIZATION_DEACTIVATED", "MANAGED_USER_DEACTIVATED"]
            : ["MANAGED_USER_DEACTIVATED"],
        );
      }
    }
    if (op.stage === "IDENTITY_VERIFIED") {
      op = await providerMutation(actor, op, "ENABLE", requestId, deadline);
      if (op.stage !== "ENABLE_CONFIRMED") return;
    }
    if (op.stage === "ENABLE_CONFIRMED") {
      const snapshot = await inspectAndValidate(op, deadline);
      // Do not release the operation binding after provider enable if final local readiness fails.
      if (snapshot.blockers.length) {
        await transition(
          actor,
          op,
          { state: "REQUIRES_REVIEW", blockers: snapshot.blockers },
          requestId,
        );
        return;
      }
      const user = snapshot.user!;
      const identity = await observeIdentity(user.member, deadline);
      if (
        identity.username !== op.username ||
        identity.userId !== op.userId ||
        !["CONFIRMED", "FORCE_CHANGE_PASSWORD"].includes(identity.status ?? "")
      )
        throw new HttpError(
          409,
          "IDENTITY_REVIEW_REQUIRED",
          "Provider readiness requires review.",
        );
      if (!identity.enabled) {
        await transition(
          actor,
          op,
          { state: "RETRYABLE", errorCode: "DEPENDENCY_UNAVAILABLE" },
          requestId,
        );
        return;
      }
      checkDeadline(deadline);
      const profile = changeProfile(user.profile, true);
      await transition(
        actor,
        op,
        { stage: "LOCAL_ACTIVATED", state: "SUCCEEDED", errorCode: undefined },
        requestId,
        snapshot,
        [targetPut(user.profile, profile), memberPut(user.member, profile)],
        ["MANAGED_USER_ACTIVATED"],
      );
      return;
    }
    if (op.stage === "LOCAL_DISABLED") {
      op = await providerMutation(actor, op, "SIGNOUT", requestId, deadline);
      if (op.stage !== "SIGNOUT_CONFIRMED") return;
    }
    if (op.stage === "SIGNOUT_CONFIRMED") {
      op = await providerMutation(actor, op, "DISABLE", requestId, deadline);
      if (op.stage !== "DISABLE_CONFIRMED") return;
    }
    if (op.stage === "DISABLE_CONFIRMED") {
      const user = await targetUser(op.userId!);
      const identity = await observeIdentity(user.member, deadline);
      if (
        user.profile.active ||
        identity.username !== op.username ||
        identity.userId !== op.userId
      )
        throw new HttpError(
          409,
          "IDENTITY_REVIEW_REQUIRED",
          "Provider disablement requires review.",
        );
      if (identity.enabled) {
        await transition(
          actor,
          op,
          { state: "RETRYABLE", errorCode: "DEPENDENCY_UNAVAILABLE" },
          requestId,
        );
        return;
      }
      checkDeadline(deadline);
      // No opposite lifecycle operation can change this target while the binding remains owned.
      const check: TransactionItem = {
        ConditionCheck: {
          TableName: getEnvironment().TABLE_NAME,
          Key: { PK: user.profile.PK, SK: user.profile.SK },
          ConditionExpression:
            "active = :inactive AND #v = :v AND authorizationEpoch = :epoch AND campaignId = :campaign",
          ExpressionAttributeNames: { "#v": "version" },
          ExpressionAttributeValues: {
            ":inactive": false,
            ":v": user.profile.version,
            ":epoch": user.profile.authorizationEpoch,
            ":campaign": user.profile.campaignId,
          },
        },
      };
      await transition(
        actor,
        op,
        { state: "SUCCEEDED", errorCode: undefined },
        requestId,
        undefined,
        [check],
      );
    }
  } catch (error) {
    // Never assume a failed response means a failed transaction or repeat a dispatched provider action.
    try {
      const fresh = await getLifecycleOperation(actor, initial.SK);
      if (terminal(fresh) || fresh.state === "REQUIRES_REVIEW") return;
      const code =
        error instanceof HttpError
          ? error.code
          : error instanceof z.ZodError
            ? "DATA_REVIEW_REQUIRED"
            : "";
      if (requested(fresh.stage)) {
        await transition(
          actor,
          fresh,
          { state: "REQUIRES_REVIEW", errorCode: "PROVIDER_OUTCOME_UNKNOWN" },
          requestId,
        );
        return;
      }
      if (["DATA_REVIEW_REQUIRED", "IDENTITY_REVIEW_REQUIRED"].includes(code)) {
        const noProviderEffect = fresh.stage === "RESERVED";
        await transition(
          actor,
          fresh,
          {
            state: noProviderEffect ? "BLOCKED" : "REQUIRES_REVIEW",
            ...(noProviderEffect ? { stage: "BLOCKERS_FOUND" as const } : {}),
            blockers: [
              {
                code:
                  code === "IDENTITY_REVIEW_REQUIRED"
                    ? "IDENTITY_REVIEW_REQUIRED"
                    : "DATA_REVIEW_REQUIRED",
                count: 1,
              },
            ],
            errorCode:
              code === "IDENTITY_REVIEW_REQUIRED"
                ? "IDENTITY_REVIEW_REQUIRED"
                : undefined,
          },
          requestId,
        );
        return;
      }
      await transition(
        actor,
        fresh,
        {
          state: "RETRYABLE",
          errorCode:
            code === "LIFECYCLE_INSPECTION_INCOMPLETE"
              ? "INSPECTION_INCOMPLETE"
              : error &&
                  typeof error === "object" &&
                  "name" in error &&
                  error.name === "TransactionCanceledException"
                ? "CONCURRENT_CHANGE"
                : "DEPENDENCY_UNAVAILABLE",
        },
        requestId,
      );
    } catch {
      /* Durable stage/binding remains authoritative; explicit status/recovery required. */
    }
  }
}

export async function retryLifecycle(
  actor: Actor,
  id: string,
  raw: unknown,
  key: unknown,
  requestId: string,
  deadline = Date.now() + 8000,
) {
  await managementActor(actor);
  requireLifecycleEnabled();
  const body = validateRequest(retryOperationSchema, raw);
  const scope = mutationScope(
    actor,
    "POST /management-operations/{id}/retry",
    id,
    body,
    key,
  );
  const replay = await readCommittedResult(scope, acceptedOperationSchema, 202);
  if (replay) return replay;
  const op = await getLifecycleOperation(actor, id);
  if (
    op.version !== body.expectedVersion ||
    !lifecycleOperationDto(op).retryAllowed
  )
    throw conflict();
  const response = await managementCommit(
    actor,
    scope,
    acceptedOperationSchema,
    202,
    { operationId: id },
    [audit(actor, op, requestId)],
    { scopes: [] },
  );
  await runLifecycle(actor, op, requestId, deadline);
  return response;
}
