import {
  organizationScope,
  userScope,
  type GuardOptions,
} from "../repositories/lifecycle.repository.js";
import { managedMemberSchema as memberSchema } from "../schemas/lifecycle.js";
import { randomUUID } from "node:crypto";
import {
  CognitoIdentityProviderClient,
  AdminCreateUserCommand,
  AdminGetUserCommand,
} from "@aws-sdk/client-cognito-identity-provider";
import { z } from "zod";
import { getEnvironment } from "../config/env.js";
import {
  provisionUserSchema,
  operationSchema,
  managementOperationRecordSchema,
  acceptedOperationSchema,
  retryOperationSchema,
  editUserSchema,
  managementMutationSchema,
  type ManagementOperation,
} from "../schemas/management.js";
import { userProfileSchema } from "../schemas/profile.js";
import {
  getOrganizationById,
  activeOrganizationCheck,
} from "../repositories/organization.repository.js";
import { readCommittedResult } from "../repositories/idempotency.repository.js";
import {
  conditionalPut,
  commitTransaction,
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
  conflict,
  managementList,
} from "../repositories/management.repository.js";
import { validateRequest } from "../utils/request.js";
import { hash } from "../utils/cursor.js";
import { DatabaseOperationError } from "../utils/errors.js";
import type { Actor } from "../types/profile.js";

// Disable SDK retries for externally visible create/resend side effects.
export const provisioningCognito = new CognitoIdentityProviderClient({
  maxAttempts: 1,
});
const poolId = () => z.string().min(1).parse(process.env.USER_POOL_ID);
export async function getStoredManagementOperation(actor: Actor, id: string) {
  await managementActor(actor);
  const raw = await managementGet(managementPartition("MGMT"), id);
  if (!raw) throw notFound();
  const op = managementOperationRecordSchema.parse(raw);
  if (
    op.PK !== managementPartition("MGMT") ||
    op.SK !== id ||
    op.campaignId !== actor.campaignId
  )
    throw new DatabaseOperationError();
  return op;
}
export async function getManagementOperation(
  actor: Actor,
  id: string,
): Promise<ManagementOperation> {
  const op = await getStoredManagementOperation(actor, id);
  // Lifecycle APIs/retry remain unavailable in this foundation phase.
  if (op.kind !== undefined && op.kind !== "PROVISION_USER") throw notFound();
  return operationSchema.parse(op);
}
export function operationDto(op: ManagementOperation) {
  return {
    ...(op.kind === "RESEND_INVITATION" ? { kind: op.kind } : {}),
    operationId: op.SK,
    stage: op.stage,
    version: op.version,
    userId: op.userId,
    updatedAt: op.updatedAt,
    displayName: op.intent.displayName,
    role: op.intent.role,
    retryAllowed: [
      "RESERVED",
      "IDENTITY_RECORDED",
      "PROFILE_CREATED",
      "INVITE_QUEUED",
    ].includes(op.stage),
    reviewRequired: [
      "CREATE_REQUESTED",
      "INVITE_REQUESTED",
      "REQUIRES_REVIEW",
    ].includes(op.stage),
  };
}
export async function managementOperations(
  actor: Actor,
  query: { limit: number; cursor?: string },
) {
  const result = await managementList(actor, "MGMT", query, "operations");
  return {
    data: result.items
      .map((raw) => {
        const op = managementOperationRecordSchema.parse(raw);
        if (
          op.PK !== managementPartition("MGMT") ||
          op.campaignId !== actor.campaignId
        )
          throw new DatabaseOperationError();
        return op;
      })
      .filter((op) => "intent" in op)
      .map((op) => operationDto(operationSchema.parse(op))),
    nextCursor: result.nextCursor,
  };
}
async function associationCheck(
  op: ManagementOperation,
): Promise<TransactionItem[]> {
  if (op.intent.role === "VOLUNTEER") return [];
  const org = await getOrganizationById(op.intent.organizationId);
  if (
    !org ||
    org.type !== (op.intent.role === "CENTRE_MANAGER" ? "CENTRE" : "SHELTER") ||
    org.version !== op.intent.expectedOrganizationVersion
  )
    throw conflict();
  return [activeOrganizationCheck(org, org.type, false)];
}
function provisioningGuards(
  op: ManagementOperation,
  stage?: ManagementOperation["stage"],
): GuardOptions {
  const scopes =
    op.intent.role === "VOLUNTEER"
      ? []
      : [organizationScope(op.intent.organizationId)];
  const hasProfile = [
    "PROFILE_CREATED",
    "INVITE_REQUESTED",
    "INVITE_QUEUED",
    "READY",
  ].includes(op.stage);
  if (hasProfile && op.userId) scopes.push(userScope(op.userId));
  return {
    scopes,
    createScopes:
      stage === "PROFILE_CREATED" && op.userId ? [userScope(op.userId)] : [],
    management: true,
    operationId: op.SK,
  };
}
async function advance(
  actor: Actor,
  op: ManagementOperation,
  stage: ManagementOperation["stage"],
  requestId: string,
  extra: Partial<Pick<ManagementOperation, "username" | "userId">> = {},
  items: TransactionItem[] = [],
) {
  const next = operationSchema.parse({
    ...op,
    ...extra,
    stage,
    version: op.version + 1,
    updatedAt: new Date().toISOString(),
  });
  await commitTransaction(
    [
      await managementActor(actor),
      replaceVersioned(next, op.version),
      ...items,
      managementAudit(
        actor,
        op.SK,
        "USER_PROVISIONING_ADVANCED",
        requestId,
        next.updatedAt,
      ),
    ],
    provisioningGuards(op, stage),
  );
  return next;
}
// Every external side effect is preceded by a durable CAS. A lost outcome is never replayed.
// GET status does not advance work. Explicit retries resume only safe stages.
export async function runProvisioning(
  actor: Actor,
  initial: ManagementOperation,
  requestId: string,
) {
  if (initial.kind === "RESEND_INVITATION") throw conflict();
  let op = initial;
  if (op.stage === "RESERVED") {
    const checks = await associationCheck(op);
    op = await advance(actor, op, "CREATE_REQUESTED", requestId, {}, checks);
    let result;
    try {
      result = await provisioningCognito.send(
        new AdminCreateUserCommand({
          UserPoolId: poolId(),
          Username: op.intent.email,
          MessageAction: "SUPPRESS",
          DesiredDeliveryMediums: ["EMAIL"],
          ForceAliasCreation: false,
          UserAttributes: [
            { Name: "email", Value: op.intent.email },
            { Name: "name", Value: op.intent.displayName },
          ],
        }),
      );
    } catch {
      // Includes UsernameExists: matching email never proves ownership.
      return advance(actor, op, "REQUIRES_REVIEW", requestId);
    }
    const user = result.User;
    const sub = user?.Attributes?.find((attr) => attr.Name === "sub")?.Value;
    const email = user?.Attributes?.find(
      (attr) => attr.Name === "email",
    )?.Value;
    if (
      !sub ||
      !user?.Username ||
      user.UserStatus !== "FORCE_CHANGE_PASSWORD" ||
      email?.toLowerCase() !== op.intent.email
    )
      return advance(actor, op, "REQUIRES_REVIEW", requestId);
    op = await advance(actor, op, "IDENTITY_RECORDED", requestId, {
      userId: sub,
      username: user.Username,
    });
  }
  if (op.stage === "IDENTITY_RECORDED") {
    if (!op.userId || !op.username) throw new DatabaseOperationError();
    const profile = userProfileSchema.parse({
      PK: `USER#${op.userId}`,
      SK: "PROFILE",
      entityType: "PROFILE",
      userId: op.userId,
      displayName: op.intent.displayName,
      role: op.intent.role,
      campaignId: actor.campaignId,
      active: false,
      version: 1,
      createdAt: op.createdAt,
      updatedAt: op.createdAt,
      ...(op.intent.role !== "VOLUNTEER"
        ? { organizationId: op.intent.organizationId }
        : {}),
    });
    const member = memberSchema.parse({
      PK: managementPartition("MEMBER"),
      SK: op.userId,
      entityType: "MEMBER",
      campaignId: actor.campaignId,
      operationId: op.SK,
      profile,
    });
    op = await advance(actor, op, "PROFILE_CREATED", requestId, {}, [
      ...(await associationCheck(op)),
      conditionalPut(profile),
      conditionalPut(member),
    ]);
  }
  if (op.stage === "PROFILE_CREATED") {
    if (!op.userId || !op.username) throw new DatabaseOperationError();
    const observed = await provisioningCognito.send(
      new AdminGetUserCommand({ UserPoolId: poolId(), Username: op.username }),
    );
    if (
      observed.Username !== op.username ||
      observed.UserAttributes?.find((attr) => attr.Name === "sub")?.Value !==
        op.userId ||
      observed.UserStatus !== "FORCE_CHANGE_PASSWORD" ||
      observed.Enabled !== true
    )
      return advance(actor, op, "REQUIRES_REVIEW", requestId);
    op = await advance(
      actor,
      op,
      "INVITE_REQUESTED",
      requestId,
      {},
      await associationCheck(op),
    );
    try {
      await provisioningCognito.send(
        new AdminCreateUserCommand({
          UserPoolId: poolId(),
          Username: op.username,
          MessageAction: "RESEND",
          DesiredDeliveryMediums: ["EMAIL"],
          ForceAliasCreation: false,
        }),
      );
    } catch {
      return advance(actor, op, "REQUIRES_REVIEW", requestId);
    }
    op = await advance(actor, op, "INVITE_QUEUED", requestId);
  }
  if (op.stage === "INVITE_QUEUED") {
    if (!op.userId) throw new DatabaseOperationError();
    const member = memberSchema.parse(
      await managementGet(managementPartition("MEMBER"), op.userId),
    );
    const rawProfile = userProfileSchema.parse(
      await managementGet(`USER#${op.userId}`, "PROFILE"),
    );
    if (
      !("operationId" in member) ||
      member.operationId !== op.SK ||
      member.profile.userId !== op.userId ||
      JSON.stringify(member.profile) !== JSON.stringify(rawProfile) ||
      rawProfile.active
    )
      throw conflict();
    const profile = {
      ...rawProfile,
      active: true,
      version: rawProfile.version + 1,
      updatedAt: new Date().toISOString(),
    };
    const memberNext = { ...member, profile };
    // Member CAS uses the profile version; no association or role changes are offered.
    const memberPut: TransactionItem = {
      Put: {
        TableName: getEnvironment().TABLE_NAME,
        Item: memberNext,
        ConditionExpression: "operationId = :op AND #p.#v = :v",
        ExpressionAttributeNames: { "#p": "profile", "#v": "version" },
        ExpressionAttributeValues: { ":op": op.SK, ":v": rawProfile.version },
      },
    };
    op = await advance(actor, op, "READY", requestId, {}, [
      ...(await associationCheck(op)),
      replaceVersioned(profile, rawProfile.version),
      memberPut,
    ]);
  }
  return op;
}
export async function provisionManagedUser(
  actor: Actor,
  raw: unknown,
  key: unknown,
  requestId: string,
) {
  await managementActor(actor);
  const body = validateRequest(provisionUserSchema, raw);
  const scope = mutationScope(actor, "POST /users", "new", body, key);
  const replay = await readCommittedResult(scope, acceptedOperationSchema, 202);
  if (replay) return replay;
  const now = new Date().toISOString();
  const operationId = randomUUID();
  const op = operationSchema.parse({
    PK: managementPartition("MGMT"),
    SK: operationId,
    entityType: "MANAGEMENT_OPERATION",
    campaignId: actor.campaignId,
    actorId: actor.userId,
    intent: body,
    stage: "RESERVED",
    version: 1,
    createdAt: now,
    updatedAt: now,
  });
  const response = await managementCommit(
    actor,
    scope,
    acceptedOperationSchema,
    202,
    { operationId },
    [
      ...(await associationCheck(op)),
      conditionalPut(op),
      conditionalPut({
        PK: `IDENTITY#${poolId()}`,
        SK: `EMAIL#${hash(body.email)}`,
        entityType: "IDENTITY_CLAIM",
        campaignId: actor.campaignId,
        operationId,
        createdAt: now,
      }),
      managementAudit(
        actor,
        operationId,
        "USER_PROVISIONING_RESERVED",
        requestId,
        now,
      ),
    ],
    provisioningGuards(op),
  );
  // All progress is durable; failures leave an inspectable operation and stable accepted response.
  try {
    await runProvisioning(
      actor,
      await getManagementOperation(actor, response.data.operationId),
      requestId,
    );
  } catch {
    /* Explicit status/retry is required. Never log provider responses. */
  }
  return response;
}
export async function retryProvisioning(
  actor: Actor,
  id: string,
  raw: unknown,
  key: unknown,
  requestId: string,
) {
  await managementActor(actor);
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
  const op = await getManagementOperation(actor, id);
  if (op.version !== body.expectedVersion || !operationDto(op).retryAllowed)
    throw conflict();
  const response = await managementCommit(
    actor,
    scope,
    acceptedOperationSchema,
    202,
    { operationId: id },
    [
      managementAudit(
        actor,
        id,
        "USER_PROVISIONING_ADVANCED",
        requestId,
        new Date().toISOString(),
      ),
    ],
    { scopes: [] }, // Accepting a retry alone does not change blockers; advance() participates.
  );
  try {
    await runProvisioning(actor, op, requestId);
  } catch {
    /* Inspect durable status before retry. */
  }
  return response;
}
function storedMember(raw: unknown, actor: Actor) {
  const member = memberSchema.parse(raw);
  if (
    member.PK !== managementPartition("MEMBER") ||
    member.SK !== member.profile.userId ||
    member.campaignId !== actor.campaignId ||
    member.profile.campaignId !== actor.campaignId ||
    !["VOLUNTEER", "CENTRE_MANAGER", "SHELTER_MANAGER"].includes(
      member.profile.role,
    )
  )
    throw new DatabaseOperationError();
  return member;
}
function memberDto(member: z.infer<typeof memberSchema>) {
  const { userId, displayName, role, active, version, createdAt, updatedAt } =
    member.profile;
  return {
    userId,
    displayName,
    role,
    active,
    version,
    createdAt,
    updatedAt,
    ...("operationId" in member
      ? { operationId: member.operationId }
      : {
          provenance: {
            kind: member.provenance.kind,
            reconciliationReference: member.provenance.reconciliationReference,
            reviewedAt: member.provenance.reviewedAt,
          },
        }),
    ...(member.profile.role === "CENTRE_MANAGER" ||
    member.profile.role === "SHELTER_MANAGER"
      ? { organizationId: member.profile.organizationId }
      : {}),
  };
}
export async function managedUserDetails(actor: Actor, id: string) {
  await managementActor(actor);
  const raw = await managementGet(managementPartition("MEMBER"), id);
  if (!raw) throw notFound();
  return memberDto(storedMember(raw, actor));
}
export async function managedUsers(
  actor: Actor,
  query: { limit: number; cursor?: string },
  role?: string,
  organizationId?: string,
) {
  const result = await managementList(
    actor,
    "MEMBER",
    query,
    JSON.stringify([role, organizationId]),
  );
  return {
    data: result.items
      .map((raw) => storedMember(raw, actor))
      .filter(
        (row) =>
          (!role || row.profile.role === role) &&
          (!organizationId ||
            ("organizationId" in row.profile &&
              row.profile.organizationId === organizationId)),
      )
      .map(memberDto),
    nextCursor: result.nextCursor,
  };
}
export async function editManagedUser(
  actor: Actor,
  id: string,
  raw: unknown,
  key: unknown,
  requestId: string,
) {
  await managementActor(actor);
  const body = validateRequest(editUserSchema, raw);
  const scope = mutationScope(actor, "PATCH /users/{id}", id, body, key);
  const replay = await readCommittedResult(
    scope,
    managementMutationSchema,
    200,
  );
  if (replay) return replay;
  const memberRaw = await managementGet(managementPartition("MEMBER"), id);
  if (!memberRaw) throw notFound();
  const member = storedMember(memberRaw, actor);
  if (member.profile.version !== body.expectedVersion || !member.profile.active)
    throw conflict();
  const profile = {
    ...member.profile,
    displayName: body.displayName,
    version: body.expectedVersion + 1,
    updatedAt: new Date().toISOString(),
  };
  const memberPut: TransactionItem = {
    Put: {
      TableName: getEnvironment().TABLE_NAME,
      Item: { ...member, profile },
      ConditionExpression:
        "#p.#v = :v AND " +
        ("operationId" in member
          ? "operationId = :op"
          : "#provenance.#reference = :op"),
      ExpressionAttributeNames: {
        "#p": "profile",
        "#v": "version",
        ...("operationId" in member
          ? {}
          : {
              "#provenance": "provenance",
              "#reference": "reconciliationReference",
            }),
      },
      ExpressionAttributeValues: {
        ":v": body.expectedVersion,
        ":op":
          "operationId" in member
            ? member.operationId
            : member.provenance.reconciliationReference,
      },
    },
  };
  return managementCommit(
    actor,
    scope,
    managementMutationSchema,
    200,
    { id, version: profile.version, active: profile.active },
    [
      replaceVersioned(profile, body.expectedVersion),
      memberPut,
      managementAudit(
        actor,
        "operationId" in member
          ? member.operationId
          : member.provenance.reconciliationReference,
        "MANAGED_USER_UPDATED",
        requestId,
        profile.updatedAt,
      ),
    ],
    {
      scopes: [
        userScope(id),
        ...(profile.role === "VOLUNTEER"
          ? []
          : "organizationId" in profile
            ? [organizationScope(profile.organizationId!)]
            : []),
      ],
    },
  );
}
