import { resolveDiscrepancy } from "../../src/services/discrepancy.service.js";
import { updateRequirement } from "../../src/services/requirement.service.js";
import { randomUUID } from "node:crypto";
import {
  GetCommand,
  QueryCommand,
  TransactWriteCommand,
} from "@aws-sdk/lib-dynamodb";
import {
  AdminCreateUserCommand,
  AdminGetUserCommand,
  AdminEnableUserCommand,
  AdminDisableUserCommand,
  AdminUserGlobalSignOutCommand,
} from "@aws-sdk/client-cognito-identity-provider";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type {
  APIGatewayProxyEventV2WithJWTAuthorizer,
  Context,
} from "aws-lambda";
import {
  memoryDatabase,
  type MemoryDatabase,
} from "../helpers/memory-dynamodb.js";
import {
  admin,
  campaignId,
  now,
  org,
  profile,
  requirement,
} from "../helpers/allocation-fixtures.js";
import {
  newGuard,
  guardKey,
  organizationScope,
  userScope,
} from "../../src/repositories/lifecycle.repository.js";
import {
  beginLifecycle,
  getLifecycleOperation,
  lifecycleOperationDto,
  retryLifecycle,
} from "../../src/services/lifecycle.service.js";
import { lifecycleRows } from "../../src/services/lifecycle-inspection.service.js";
import {
  managedUserDetails,
  provisionManagedUser,
} from "../../src/services/provisioning.service.js";
import { createPledge } from "../../src/services/donation.service.js";
import { recordWalkIn } from "../../src/services/receipt.service.js";
import { confirmAllocation } from "../../src/services/allocation.service.js";
import { transitionDelivery } from "../../src/services/delivery.service.js";
import { authenticate } from "../../src/middleware/auth.js";
import { lambdaHandler } from "../../src/handlers/management.js";
import { auditSchema } from "../../src/repositories/audit.repository.js";
import type { Actor } from "../../src/types/profile.js";
import type { LifecycleOperation } from "../../src/schemas/lifecycle.js";

const { send, provider } = vi.hoisted(() => ({
  send: vi.fn(),
  provider: vi.fn(),
}));
vi.mock("../../src/config/dynamodb.js", () => ({ documentClient: { send } }));
vi.mock("@aws-sdk/client-cognito-identity-provider", async (original) => ({
  ...(await original<
    typeof import("@aws-sdk/client-cognito-identity-provider")
  >()),
  CognitoIdentityProviderClient: class {
    send = provider;
  },
}));
let db: MemoryDatabase;
let identities: Map<
  string,
  { sub: string; enabled: boolean; status: string; email?: string }
>;
const table = "mock-table",
  pool = "ap-south-1_TestPool";
const request = {
  expectedVersion: 1,
  reason: "Reviewed safe lifecycle action",
  confirm: true,
};
const centreScope = organizationScope("centre-a");
function currentProfile(id: string) {
  return db.read({ PK: `USER#${id}`, SK: "PROFILE" })!;
}
function currentOrg(id = "centre-a") {
  return db.read({ PK: `CAMP#${campaignId}#ORG`, SK: id })!;
}
function seedActor(actor: Actor) {
  db.save(profile({ ...actor, PK: `USER#${actor.userId}` }));
}
function seedUser(
  role: "VOLUNTEER" | "CENTRE_MANAGER" | "SHELTER_MANAGER" = "VOLUNTEER",
  id = "volunteer-a",
  active = true,
) {
  const organizationId =
    role === "CENTRE_MANAGER"
      ? "centre-a"
      : role === "SHELTER_MANAGER"
        ? "shelter-a"
        : undefined;
  const actor = {
    ...admin,
    userId: id,
    role,
    ...(organizationId ? { organizationId } : {}),
  } as Actor;
  const p = profile({ ...actor, PK: `USER#${id}`, active });
  const operationId = randomUUID();
  const username = `canonical-${id}`;
  seedActor(actor);
  db.save(p);
  db.save(newGuard(userScope(id)));
  db.save({
    PK: `CAMP#${campaignId}#MEMBER`,
    SK: id,
    entityType: "MEMBER",
    campaignId,
    operationId,
    profile: p,
  });
  db.save({
    PK: `CAMP#${campaignId}#MGMT`,
    SK: operationId,
    entityType: "MANAGEMENT_OPERATION",
    campaignId,
    actorId: admin.userId,
    intent: {
      role,
      email: `${id}@example.test`,
      displayName: "Managed account",
      ...(organizationId
        ? { organizationId, expectedOrganizationVersion: 1 }
        : {}),
    },
    stage: "READY",
    version: 7,
    createdAt: now,
    updatedAt: now,
    username,
    userId: id,
  });
  identities.set(username, { sub: id, enabled: active, status: "CONFIRMED" });
  return actor;
}
async function action(
  kind: LifecycleOperation["kind"],
  id: string,
  body: unknown = request,
  deadline?: number,
) {
  const result = await beginLifecycle(
    admin,
    kind,
    id,
    body,
    randomUUID(),
    "request",
    deadline,
  );
  return getLifecycleOperation(admin, result.data.operationId);
}
async function allocation() {
  const manager = seedUser("CENTRE_MANAGER", "centre-manager");
  db.save(requirement("req-a", { requestedQty: 5 }));
  await recordWalkIn(
    manager,
    { category: "BLANKET", quantity: 5, condition: "NEW" },
    randomUUID(),
    "receipt",
  );
  return (
    await confirmAllocation(
      admin,
      {
        centreId: "centre-a",
        requirementId: "req-a",
        quantity: 5,
        expectedInventoryVersion: 1,
        expectedRequirementVersion: 1,
      },
      randomUUID(),
      "allocate",
    )
  ).data;
}
function raceAt(stage: string, mutate: () => Promise<void>) {
  db.beforeCommit = async (command) => {
    if (
      !command.input.TransactItems!.some(
        (item) =>
          item.Put?.Item?.entityType === "MANAGEMENT_OPERATION" &&
          item.Put.Item.stage === stage,
      )
    )
      return;
    db.beforeCommit = undefined;
    await mutate();
  };
}
function event(
  routeKey: string,
  id: string,
  body: unknown = request,
  claims: Record<string, unknown> = {},
) {
  return {
    version: "2.0",
    routeKey,
    rawQueryString: "",
    pathParameters: { id },
    headers: {
      "content-type": "application/json",
      "idempotency-key": randomUUID(),
    },
    body: JSON.stringify(body),
    requestContext: {
      requestId: "test-request",
      authorizer: {
        jwt: { claims: { sub: admin.userId, token_use: "access", ...claims } },
      },
    },
  } as unknown as APIGatewayProxyEventV2WithJWTAuthorizer;
}
beforeEach(() => {
  vi.stubEnv("TABLE_NAME", table);
  vi.stubEnv("CAMPAIGN_ID", campaignId);
  vi.stubEnv("USER_POOL_ID", pool);
  vi.stubEnv("LIFECYCLE_REVISION_MODE", "ENFORCED");
  vi.stubEnv("LIFECYCLE_ACTIONS_ENABLED", "true");
  db = memoryDatabase();
  identities = new Map();
  send.mockReset().mockImplementation(db.send);
  provider.mockReset();
  seedActor(admin);
  for (const [id, type] of [
    ["centre-a", "CENTRE"],
    ["shelter-a", "SHELTER"],
  ] as const) {
    db.save(
      org(id, type, {
        locationPrivacy: "PROTECTED",
        locationSource: "MANUAL",
        locationReviewedBy: admin.userId,
        locationReviewedAt: now,
        latitude: 0,
        longitude: 0,
      }),
    );
    db.save(newGuard(organizationScope(id)));
  }
  db.save({
    PK: `CAMP#${campaignId}#LIFECYCLE`,
    SK: "COVERAGE",
    entityType: "LIFECYCLE_COVERAGE",
    campaignId,
    protocol: 1,
    version: 1,
    state: "VERIFIED",
    reviewedAt: now,
    reconciliationReference: "approved-test-reconciliation",
  });
  provider.mockImplementation(async (command: unknown) => {
    if (command instanceof AdminCreateUserCommand) {
      if (command.input.MessageAction === "RESEND") return {};
      const username = "canonical-created",
        sub = "created-user";
      identities.set(username, {
        sub,
        enabled: true,
        status: "FORCE_CHANGE_PASSWORD",
        email: command.input.Username,
      });
      return {
        User: {
          Username: username,
          UserStatus: "FORCE_CHANGE_PASSWORD",
          Attributes: [
            { Name: "sub", Value: sub },
            { Name: "email", Value: command.input.Username },
          ],
        },
      };
    }
    if (!(
      command instanceof AdminGetUserCommand ||
      command instanceof AdminEnableUserCommand ||
      command instanceof AdminDisableUserCommand ||
      command instanceof AdminUserGlobalSignOutCommand
    ))
      throw Error("Unexpected provider command");
    expect(command.input.UserPoolId).toBe(pool);
    const identity = identities.get(command.input.Username!);
    if (!identity)
      throw Object.assign(Error("Not found"), {
        name: "UserNotFoundException",
      });
    if (command instanceof AdminGetUserCommand)
      return {
        Username: command.input.Username,
        Enabled: identity.enabled,
        UserStatus: identity.status,
        UserAttributes: [
          { Name: "sub", Value: identity.sub },
          ...(identity.email ? [{ Name: "email", Value: identity.email }] : []),
        ],
      };
    if (command instanceof AdminEnableUserCommand) identity.enabled = true;
    if (command instanceof AdminDisableUserCommand) identity.enabled = false;
    return {};
  });
});
afterEach(() => {
  vi.unstubAllEnvs();
  vi.restoreAllMocks();
});

describe("organization lifecycle and conservative blockers", () => {
  it.each(["centre-a", "shelter-a"])(
    "safely disables idle %s without deleting history",
    async (id) => {
      const op = await action("DEACTIVATE_ORGANIZATION", id);
      expect(op).toMatchObject({
        state: "SUCCEEDED",
        stage: "ORGANIZATION_DISABLED",
      });
      expect(currentOrg(id)).toMatchObject({
        active: false,
        version: 2,
        latitude: 0,
        longitude: 0,
        locationPrivacy: "PROTECTED",
      });
      expect(
        db.read(guardKey(organizationScope(id)))?.pendingOperationId,
      ).toBeUndefined();
      expect(provider).not.toHaveBeenCalled();
      for (const item of db.records.values())
        if (item.entityType === "AUDIT")
          expect(auditSchema.safeParse(item).success).toBe(true);
    },
  );
  it.each(["CENTRE_MANAGER", "SHELTER_MANAGER"] as const)(
    "activates reviewed organization with a confirmed %s",
    async (role) => {
      const id = role === "CENTRE_MANAGER" ? "centre-a" : "shelter-a";
      db.save({ ...currentOrg(id), active: false });
      seedUser(role, "manager");
      const op = await action("ACTIVATE_ORGANIZATION", id);
      expect(op.state).toBe("SUCCEEDED");
      expect(currentOrg(id).active).toBe(true);
      expect(currentOrg(id).locationPrivacy).toBe("PROTECTED");
    },
  );
  it("requires reviewed metadata and does not reclassify an unreviewed shelter", async () => {
    const raw: Record<string, unknown> = {
      ...currentOrg("shelter-a"),
      active: false,
    };
    delete raw.locationPrivacy;
    db.save(raw);
    seedUser("SHELTER_MANAGER", "manager");
    const op = await action("ACTIVATE_ORGANIZATION", "shelter-a");
    expect(op).toMatchObject({
      state: "BLOCKED",
      blockers: [{ code: "DATA_REVIEW_REQUIRED" }],
    });
    expect(currentOrg("shelter-a").locationPrivacy).toBeUndefined();
  });
  it("does not count a pending first-login account as an operationally ready manager", async () => {
    db.save({ ...currentOrg(), active: false });
    seedUser("CENTRE_MANAGER", "manager");
    identities.get("canonical-manager")!.status = "FORCE_CHANGE_PASSWORD";
    expect(await action("ACTIVATE_ORGANIZATION", "centre-a")).toMatchObject({
      state: "BLOCKED",
      blockers: [{ code: "ACCOUNT_NOT_READY" }],
    });
    expect(currentOrg().active).toBe(false);
  });
  it("blocks active managers and missing eligible activation managers", async () => {
    seedUser("CENTRE_MANAGER", "manager");
    expect(await action("DEACTIVATE_ORGANIZATION", "centre-a")).toMatchObject({
      state: "BLOCKED",
      blockers: [{ code: "ACTIVE_MANAGERS" }],
    });
    db.save({ ...currentOrg("shelter-a"), active: false });
    expect(await action("ACTIVATE_ORGANIZATION", "shelter-a")).toMatchObject({
      state: "BLOCKED",
      blockers: [{ code: "ACCOUNT_NOT_READY" }],
    });
  });
  it("blocks pending pledges without cancelling them", async () => {
    const donor = { ...admin, role: "DONOR", userId: "donor" } as Actor;
    seedActor(donor);
    const donation = await createPledge(
      donor,
      {
        centreId: "centre-a",
        category: "BLANKET",
        quantity: 5,
        condition: "NEW",
      },
      randomUUID(),
      "r",
    );
    expect(await action("DEACTIVATE_ORGANIZATION", "centre-a")).toMatchObject({
      state: "BLOCKED",
      blockers: [{ code: "PENDING_PLEDGES" }],
    });
    expect(
      db.read({ PK: `CAMP#${campaignId}#DONATION`, SK: donation.data.id })
        ?.status,
    ).toBe("PLEDGED");
  });
  it("blocks open shelter needs and preserves withdrawn/fulfilled history", async () => {
    db.save(requirement());
    expect(await action("DEACTIVATE_ORGANIZATION", "shelter-a")).toMatchObject({
      state: "BLOCKED",
      blockers: [{ code: "OPEN_REQUIREMENTS" }],
    });
    db.save(requirement("req-a", { requestedQty: 0 }));
    expect((await action("DEACTIVATE_ORGANIZATION", "shelter-a")).state).toBe(
      "SUCCEEDED",
    );
    expect(
      db.read({ PK: `CAMP#${campaignId}#REQ`, SK: "req-a" }),
    ).toBeDefined();
  });
  it("blocks available stock and reserved deliveries under the combined policy", async () => {
    const manager = seedUser("CENTRE_MANAGER", "manager");
    await recordWalkIn(
      manager,
      { category: "BLANKET", condition: "NEW", quantity: 5 },
      randomUUID(),
      "r",
    );
    const body = {
      expectedVersion: 1,
      managerId: "manager",
      expectedManagerVersion: 1,
      reason: request.reason,
      confirmOrganization: true,
      confirmManager: true,
    };
    expect(
      await action(
        "DEACTIVATE_ORGANIZATION_AND_LAST_MANAGER",
        "centre-a",
        body,
      ),
    ).toMatchObject({
      state: "BLOCKED",
      blockers: expect.arrayContaining([{ code: "AVAILABLE_STOCK", count: 1 }]),
    });
    db.save(requirement("req-a", { requestedQty: 5 }));
    await confirmAllocation(
      admin,
      {
        centreId: "centre-a",
        requirementId: "req-a",
        quantity: 5,
        expectedInventoryVersion: 1,
        expectedRequirementVersion: 1,
      },
      randomUUID(),
      "r",
    );
    expect(
      await action(
        "DEACTIVATE_ORGANIZATION_AND_LAST_MANAGER",
        "centre-a",
        body,
      ),
    ).toMatchObject({
      state: "BLOCKED",
      blockers: expect.arrayContaining([
        { code: "NONTERMINAL_DELIVERIES", count: 1 },
        { code: "RESERVED_STOCK", count: 1 },
      ]),
    });
    expect(currentProfile("manager").active).toBe(true);
  });
  it("blocks unfinished manager provisioning without adopting the pending identity", async () => {
    const actor = seedUser("CENTRE_MANAGER", "manager");
    const member = db.read({
      PK: `CAMP#${campaignId}#MEMBER`,
      SK: actor.userId,
    })!;
    const source = db.read({
      PK: `CAMP#${campaignId}#MGMT`,
      SK: member.operationId,
    })!;
    db.save({ ...source, stage: "REQUIRES_REVIEW" });
    const op = await action("DEACTIVATE_ORGANIZATION", "centre-a");
    expect(op.blockers).toContainEqual({
      code: "PENDING_PROVISIONING",
      count: 1,
    });
    expect(provider).not.toHaveBeenCalled();
  });
});

describe("user lifecycle, last-manager protection and provider recovery", () => {
  it.each(["VOLUNTEER", "CENTRE_MANAGER", "SHELTER_MANAGER"] as const)(
    "enables %s only after provider success and raises cutoff/epoch",
    async (role) => {
      const target = seedUser(role, "target", false);
      const op = await action("ACTIVATE_USER", target.userId);
      expect(op).toMatchObject({
        state: "SUCCEEDED",
        stage: "LOCAL_ACTIVATED",
      });
      expect(currentProfile(target.userId)).toMatchObject({
        active: true,
        version: 2,
        authorizationEpoch: 1,
      });
      expect(currentProfile(target.userId).tokensValidAfter).toBeGreaterThan(
        Math.floor(Date.now() / 1000),
      );
      expect(
        provider.mock.calls.some(([c]) => c instanceof AdminEnableUserCommand),
      ).toBe(true);
      expect(JSON.stringify(lifecycleOperationDto(op))).not.toMatch(
        /canonical|username|password|email/i,
      );
    },
  );
  it.each(["CENTRE_MANAGER", "SHELTER_MANAGER"] as const)(
    "refuses standalone last-%s disable",
    async (role) => {
      const target = seedUser(role, "manager");
      expect(await action("DEACTIVATE_USER", target.userId)).toMatchObject({
        state: "BLOCKED",
        blockers: [{ code: "LAST_MANAGER_HANDOVER_REQUIRED" }],
      });
      expect(currentProfile(target.userId).active).toBe(true);
    },
  );
  it("allows an idle non-last manager to be disabled without changing association", async () => {
    seedUser("CENTRE_MANAGER", "other");
    seedUser("CENTRE_MANAGER", "target");
    expect((await action("DEACTIVATE_USER", "target")).state).toBe("SUCCEEDED");
    expect(currentProfile("target")).toMatchObject({
      active: false,
      organizationId: "centre-a",
      role: "CENTRE_MANAGER",
    });
    expect(currentOrg().active).toBe(true);
    expect(currentProfile("other").active).toBe(true);
  });
  it("atomically disables the explicitly named organization and last manager before provider dispatch", async () => {
    seedUser("CENTRE_MANAGER", "target");
    const original = provider.getMockImplementation()!;
    provider.mockImplementation(async (c: unknown) => {
      if (
        c instanceof AdminUserGlobalSignOutCommand ||
        c instanceof AdminDisableUserCommand
      ) {
        expect(currentOrg().active).toBe(false);
        expect(currentProfile("target").active).toBe(false);
      }
      return original(c);
    });
    const op = await action(
      "DEACTIVATE_ORGANIZATION_AND_LAST_MANAGER",
      "centre-a",
      {
        expectedVersion: 1,
        managerId: "target",
        expectedManagerVersion: 1,
        reason: request.reason,
        confirmOrganization: true,
        confirmManager: true,
      },
    );
    expect(op.state).toBe("SUCCEEDED");
    expect(currentOrg().version).toBe(2);
    expect(currentProfile("target")).toMatchObject({
      version: 2,
      authorizationEpoch: 1,
      active: false,
    });
  });
  it("never silently disables another manager in a combined action", async () => {
    seedUser("CENTRE_MANAGER", "target");
    seedUser("CENTRE_MANAGER", "other");
    const op = await action(
      "DEACTIVATE_ORGANIZATION_AND_LAST_MANAGER",
      "centre-a",
      {
        expectedVersion: 1,
        managerId: "target",
        expectedManagerVersion: 1,
        reason: request.reason,
        confirmOrganization: true,
        confirmManager: true,
      },
    );
    expect(op.state).toBe("BLOCKED");
    expect(currentProfile("other").active).toBe(true);
    expect(currentProfile("target").active).toBe(true);
    expect(currentOrg().active).toBe(true);
  });
  it("keeps local access denied after known disable failure and safely resumes the same operation", async () => {
    seedUser();
    const original = provider.getMockImplementation()!;
    let fail = true;
    provider.mockImplementation(async (c: unknown) => {
      if (c instanceof AdminDisableUserCommand && fail)
        throw Object.assign(Error("private provider details"), {
          name: "TooManyRequestsException",
        });
      return original(c);
    });
    let op = await action("DEACTIVATE_USER", "volunteer-a");
    expect(op).toMatchObject({
      state: "RETRYABLE",
      stage: "SIGNOUT_CONFIRMED",
    });
    expect(currentProfile("volunteer-a").active).toBe(false);
    expect(
      db.read(guardKey(userScope("volunteer-a")))?.pendingOperationId,
    ).toBe(op.SK);
    fail = false;
    const key = randomUUID();
    const body = { expectedVersion: op.version };
    const accepted = await retryLifecycle(admin, op.SK, body, key, "retry");
    op = await getLifecycleOperation(admin, op.SK);
    expect(op.state).toBe("SUCCEEDED");
    const calls = provider.mock.calls.length;
    expect(await retryLifecycle(admin, op.SK, body, key, "replay")).toEqual(
      accepted,
    );
    expect(provider.mock.calls).toHaveLength(calls);
  });
  it("quarantines an uncertain enable outcome and forbids replay/opposite activation", async () => {
    seedUser("VOLUNTEER", "target", false);
    const original = provider.getMockImplementation()!;
    provider.mockImplementation(async (c: unknown) => {
      if (c instanceof AdminEnableUserCommand) {
        await original(c);
        throw Object.assign(Error("lost provider response"), {
          name: "TimeoutError",
        });
      }
      return original(c);
    });
    const op = await action("ACTIVATE_USER", "target");
    expect(op).toMatchObject({
      state: "REQUIRES_REVIEW",
      stage: "ENABLE_REQUESTED",
      providerOutcome: "UNKNOWN",
    });
    expect(currentProfile("target").active).toBe(false);
    expect(identities.get("canonical-target")!.enabled).toBe(true);
    await expect(
      retryLifecycle(
        admin,
        op.SK,
        { expectedVersion: op.version },
        randomUUID(),
        "retry",
      ),
    ).rejects.toMatchObject({ statusCode: 409 });
    await expect(action("ACTIVATE_USER", "target")).rejects.toMatchObject({
      statusCode: 409,
    });
    expect(
      provider.mock.calls.filter(([c]) => c instanceof AdminEnableUserCommand),
    ).toHaveLength(1);
  });
  it("quarantines uncertain signout/disable while keeping the local profile inactive", async () => {
    seedUser();
    const original = provider.getMockImplementation()!;
    provider.mockImplementation(async (c: unknown) => {
      if (c instanceof AdminDisableUserCommand)
        throw Object.assign(Error("unknown result"), {
          name: "NetworkingError",
        });
      return original(c);
    });
    const op = await action("DEACTIVATE_USER", "volunteer-a");
    expect(op).toMatchObject({
      state: "REQUIRES_REVIEW",
      stage: "DISABLE_REQUESTED",
    });
    expect(currentProfile("volunteer-a").active).toBe(false);
    await expect(
      action("ACTIVATE_USER", "volunteer-a", {
        ...request,
        expectedVersion: 2,
      }),
    ).rejects.toMatchObject({ statusCode: 409 });
  });
  it("denies inactive and pre-cutoff JWTs after reactivation but accepts a fresh authentication", async () => {
    seedUser();
    await action("DEACTIVATE_USER", "volunteer-a");
    await expect(
      authenticate(event("GET /me", "", undefined, { sub: "volunteer-a" })),
    ).rejects.toMatchObject({ statusCode: 403 });
    await action("ACTIVATE_USER", "volunteer-a", {
      ...request,
      expectedVersion: 2,
    });
    const cutoff = currentProfile("volunteer-a").tokensValidAfter as number;
    vi.spyOn(Date, "now").mockReturnValue((cutoff + 1) * 1000);
    await expect(
      authenticate(
        event("GET /me", "", undefined, {
          sub: "volunteer-a",
          iat: cutoff,
          auth_time: cutoff - 1,
        }),
      ),
    ).rejects.toMatchObject({ statusCode: 403 });
    expect(
      await authenticate(
        event("GET /me", "", undefined, {
          sub: "volunteer-a",
          iat: cutoff,
          auth_time: cutoff,
        }),
      ),
    ).toMatchObject({ userId: "volunteer-a" });
    vi.restoreAllMocks();
  });
  it("rejects mismatching sub ownership without adopting by email", async () => {
    seedUser("VOLUNTEER", "target", false);
    identities.get("canonical-target")!.sub = "unowned-sub";
    expect(await action("ACTIVATE_USER", "target")).toMatchObject({
      state: "BLOCKED",
      blockers: [{ code: "IDENTITY_REVIEW_REQUIRED" }],
    });
    expect(
      provider.mock.calls.some(([c]) => c instanceof AdminEnableUserCommand),
    ).toBe(false);
  });
  it("requires explicit legacy identity evidence and never exposes it through directory DTOs", async () => {
    seedUser("VOLUNTEER", "target", false);
    const key = { PK: `CAMP#${campaignId}#MEMBER`, SK: "target" };
    const member = db.read(key)!;
    delete member.operationId;
    member.provenance = {
      kind: "REVIEWED_LEGACY",
      reconciliationReference: randomUUID(),
      reviewedAt: now,
    };
    db.save(member);
    expect(await action("ACTIVATE_USER", "target")).toMatchObject({
      state: "BLOCKED",
      blockers: [{ code: "IDENTITY_REVIEW_REQUIRED" }],
    });
    member.provenance = {
      ...(member.provenance as object),
      identity: {
        username: "canonical-target",
        sub: "target",
        userPoolId: pool,
      },
    };
    db.save(member);
    expect((await action("ACTIVATE_USER", "target")).state).toBe("SUCCEEDED");
    expect(
      JSON.stringify(await managedUserDetails(admin, "target")),
    ).not.toMatch(/canonical|userPoolId|identity/);
  });
});

describe("mocked transactional race verification", () => {
  it("rejects a final idle inspection when a concurrent real pledge commits", async () => {
    const donor = { ...admin, role: "DONOR", userId: "donor" } as Actor;
    seedActor(donor);
    raceAt("ORGANIZATION_DISABLED", async () => {
      await createPledge(
        donor,
        {
          centreId: "centre-a",
          category: "BLANKET",
          condition: "NEW",
          quantity: 2,
        },
        randomUUID(),
        "donate",
      );
    });
    const op = await action("DEACTIVATE_ORGANIZATION", "centre-a");
    expect(op).toMatchObject({
      state: "RETRYABLE",
      errorCode: "CONCURRENT_CHANGE",
    });
    expect(currentOrg().active).toBe(true);
    await retryLifecycle(
      admin,
      op.SK,
      { expectedVersion: op.version },
      randomUUID(),
      "retry",
    );
    expect(await getLifecycleOperation(admin, op.SK)).toMatchObject({
      state: "BLOCKED",
      blockers: [{ code: "PENDING_PLEDGES" }],
    });
  });
  it("rolls back both combined targets when concurrent receipt/allocation creates work", async () => {
    const manager = seedUser("CENTRE_MANAGER", "manager");
    db.save(requirement("req-a", { requestedQty: 5 }));
    raceAt("LOCAL_DISABLED", async () => {
      await recordWalkIn(
        manager,
        { category: "BLANKET", condition: "NEW", quantity: 5 },
        randomUUID(),
        "r",
      );
      await confirmAllocation(
        admin,
        {
          centreId: "centre-a",
          requirementId: "req-a",
          quantity: 5,
          expectedInventoryVersion: 1,
          expectedRequirementVersion: 1,
        },
        randomUUID(),
        "a",
      );
    });
    const op = await action(
      "DEACTIVATE_ORGANIZATION_AND_LAST_MANAGER",
      "centre-a",
      {
        expectedVersion: 1,
        managerId: "manager",
        expectedManagerVersion: 1,
        reason: request.reason,
        confirmOrganization: true,
        confirmManager: true,
      },
    );
    expect(op.state).toBe("RETRYABLE");
    expect(currentOrg().active).toBe(true);
    expect(currentProfile("manager").active).toBe(true);
    expect(
      provider.mock.calls.some(
        ([c]) =>
          c instanceof AdminDisableUserCommand ||
          c instanceof AdminUserGlobalSignOutCommand,
      ),
    ).toBe(false);
  });
  it("cannot disable a volunteer whose claim wins the final race", async () => {
    const task = await allocation();
    const volunteer = seedUser();
    raceAt("LOCAL_DISABLED", async () => {
      await transitionDelivery(
        volunteer,
        task.id,
        "claim",
        { expectedVersion: 1 },
        randomUUID(),
        "claim",
      );
    });
    const op = await action("DEACTIVATE_USER", volunteer.userId);
    expect(op.state).toBe("RETRYABLE");
    expect(currentProfile(volunteer.userId).active).toBe(true);
    expect(
      db.read({ PK: `CAMP#${campaignId}#DEL`, SK: task.id }),
    ).toMatchObject({ state: "ASSIGNED", volunteerId: volunteer.userId });
  });
  it.each(["pickup", "verify"])(
    "invalidates a blocked inspection when concurrent %s changes the assignee scope",
    async (transition) => {
      const task = await allocation();
      const volunteer = seedUser();
      await transitionDelivery(
        volunteer,
        task.id,
        "claim",
        { expectedVersion: 1 },
        randomUUID(),
        "claim",
      );
      const centreManager = {
        ...admin,
        userId: "centre-manager",
        role: "CENTRE_MANAGER",
        organizationId: "centre-a",
      } as Actor;
      if (transition === "verify") {
        await transitionDelivery(
          centreManager,
          task.id,
          "pickup",
          { expectedVersion: 2, actualQuantity: 5 },
          randomUUID(),
          "pick",
        );
        await transitionDelivery(
          volunteer,
          task.id,
          "arrive",
          { expectedVersion: 3 },
          randomUUID(),
          "arrive",
        );
      }
      const shelterManager = seedUser("SHELTER_MANAGER", "shelter-manager");
      raceAt("BLOCKERS_FOUND", async () => {
        if (transition === "pickup")
          await transitionDelivery(
            centreManager,
            task.id,
            "pickup",
            { expectedVersion: 2, actualQuantity: 5 },
            randomUUID(),
            "pick",
          );
        else
          await transitionDelivery(
            shelterManager,
            task.id,
            "verify",
            {
              expectedVersion: 4,
              actualQuantity: 0,
              discrepancyReason: "No items received",
            },
            randomUUID(),
            "verify",
          );
      });
      const op = await action("DEACTIVATE_USER", volunteer.userId);
      expect(op.state).toBe("RETRYABLE");
      expect(currentProfile(volunteer.userId).active).toBe(true);
      await retryLifecycle(
        admin,
        op.SK,
        { expectedVersion: op.version },
        randomUUID(),
        "retry",
      );
      expect(
        (await getLifecycleOperation(admin, op.SK)).blockers,
      ).toContainEqual({
        code:
          transition === "pickup"
            ? "NONTERMINAL_DELIVERIES"
            : "PENDING_DISCREPANCIES",
        count: 1,
      });
    },
  );
  it("cannot reserve lifecycle ownership over concurrently committed provisioning", async () => {
    raceAt("RESERVED", async () => {
      await provisionManagedUser(
        admin,
        {
          role: "CENTRE_MANAGER",
          email: "created@example.test",
          displayName: "Created manager",
          organizationId: "centre-a",
          expectedOrganizationVersion: 1,
        },
        randomUUID(),
        "provision",
      );
    });
    await expect(
      action("DEACTIVATE_ORGANIZATION", "centre-a"),
    ).rejects.toMatchObject({ statusCode: 409 });
    expect(currentOrg().active).toBe(true);
    expect(
      (await action("DEACTIVATE_ORGANIZATION", "centre-a")).blockers,
    ).toContainEqual({ code: "ACTIVE_MANAGERS", count: 1 });
  });
  it("detects coverage changes at final commit", async () => {
    raceAt("ORGANIZATION_DISABLED", async () => {
      const key = { PK: `CAMP#${campaignId}#LIFECYCLE`, SK: "COVERAGE" };
      db.save({ ...db.read(key)!, version: 2, state: "REQUIRES_REVIEW" });
    });
    expect((await action("DEACTIVATE_ORGANIZATION", "centre-a")).state).toBe(
      "RETRYABLE",
    );
    expect(currentOrg().active).toBe(true);
  });
});

describe("bounds, authorization, routes and replay", () => {
  it("keeps all lifecycle actions off by default without side effects", async () => {
    vi.stubEnv("LIFECYCLE_ACTIONS_ENABLED", "false");
    const before = JSON.stringify([...db.records]);
    await expect(
      action("DEACTIVATE_ORGANIZATION", "centre-a"),
    ).rejects.toMatchObject({ statusCode: 404 });
    expect(JSON.stringify([...db.records])).toBe(before);
    expect(provider).not.toHaveBeenCalled();
  });
  it("requires enforcement as well as the action flag", async () => {
    vi.stubEnv("LIFECYCLE_REVISION_MODE", "DISABLED");
    await expect(
      action("DEACTIVATE_ORGANIZATION", "centre-a"),
    ).rejects.toMatchObject({ statusCode: 404 });
  });
  it.each(["guard", "coverage", "malformed coverage"])(
    "fails closed on missing %s",
    async (missing) => {
      if (missing === "guard")
        db.records.delete(JSON.stringify(Object.values(guardKey(centreScope))));
      else if (missing === "coverage")
        db.records.delete(
          JSON.stringify([`CAMP#${campaignId}#LIFECYCLE`, "COVERAGE"]),
        );
      else
        db.save({
          PK: `CAMP#${campaignId}#LIFECYCLE`,
          SK: "COVERAGE",
          state: "VERIFIED",
        });
      if (missing === "guard")
        await expect(
          action("DEACTIVATE_ORGANIZATION", "centre-a"),
        ).rejects.toThrow();
      else
        expect(
          (await action("DEACTIVATE_ORGANIZATION", "centre-a")).state,
        ).toBe("RETRYABLE");
      expect(currentOrg().active).toBe(true);
    },
  );
  it("does not treat inspection deadline or cap exhaustion as zero blockers", async () => {
    expect(
      await action(
        "DEACTIVATE_ORGANIZATION",
        "centre-a",
        request,
        Date.now() - 1,
      ),
    ).toMatchObject({ state: "RETRYABLE", errorCode: "INSPECTION_INCOMPLETE" });
    expect(currentOrg().active).toBe(true);
    db.queryResult = {
      Items: [],
      LastEvaluatedKey: { PK: `CAMP#${campaignId}#DEL`, SK: "repeat" },
    };
    await expect(lifecycleRows("DEL", Date.now() + 1000)).rejects.toMatchObject(
      { statusCode: 503 },
    );
  });
  it("continues empty pages and inspects a later-page blocker", async () => {
    const donor = { ...admin, role: "DONOR", userId: "donor" } as Actor;
    seedActor(donor);
    await createPledge(
      donor,
      {
        centreId: "centre-a",
        quantity: 1,
        category: "BLANKET",
        condition: "NEW",
      },
      randomUUID(),
      "r",
    );
    let empty = true;
    send.mockImplementation(async (command: unknown) => {
      if (
        command instanceof QueryCommand &&
        command.input.ExpressionAttributeValues?.[":pk"] ===
          `CAMP#${campaignId}#DONATION` &&
        empty
      ) {
        empty = false;
        return {
          Items: [],
          ScannedCount: 1,
          LastEvaluatedKey: {
            PK: `CAMP#${campaignId}#DONATION`,
            SK: "empty-page",
          },
        };
      }
      if (
        command instanceof QueryCommand &&
        command.input.ExclusiveStartKey?.SK === "empty-page"
      )
        command.input.ExclusiveStartKey = undefined;
      return db.send(
        command as GetCommand | QueryCommand | TransactWriteCommand,
      );
    });
    expect(
      (await action("DEACTIVATE_ORGANIZATION", "centre-a")).blockers,
    ).toContainEqual({ code: "PENDING_PLEDGES", count: 1 });
    expect(
      db.calls
        .filter((c) => c instanceof QueryCommand)
        .every(
          (c) =>
            !(c instanceof QueryCommand) || c.input.ConsistentRead === true,
        ),
    ).toBe(true);
  });
  it("bounds evaluated rows even when a page returns no items", async () => {
    let n = 0;
    send.mockImplementation(async (command: unknown) => {
      if (command instanceof QueryCommand) {
        n++;
        return {
          Items: [],
          ScannedCount: 50,
          LastEvaluatedKey: { PK: `CAMP#${campaignId}#DEL`, SK: `page-${n}` },
        };
      }
      return db.send(command as GetCommand);
    });
    await expect(lifecycleRows("DEL", Date.now() + 1000)).rejects.toMatchObject(
      { statusCode: 503 },
    );
    expect(n).toBe(40);
  });
  it("replays the original accepted response without duplicate provider mutations", async () => {
    seedUser();
    const key = randomUUID();
    const accepted = await beginLifecycle(
      admin,
      "DEACTIVATE_USER",
      "volunteer-a",
      request,
      key,
      "r",
    );
    const count = provider.mock.calls.length;
    expect(
      await beginLifecycle(
        admin,
        "DEACTIVATE_USER",
        "volunteer-a",
        request,
        key,
        "again",
      ),
    ).toEqual(accepted);
    expect(provider.mock.calls).toHaveLength(count);
    await expect(
      beginLifecycle(
        admin,
        "DEACTIVATE_USER",
        "volunteer-a",
        { ...request, reason: "Different reviewed reason" },
        key,
        "changed",
      ),
    ).rejects.toMatchObject({ statusCode: 409 });
  });
  it.each(["DONOR", "VOLUNTEER", "CENTRE_MANAGER", "SHELTER_MANAGER"] as const)(
    "rejects %s and cross-campaign calls",
    async (role) => {
      const actor = { ...admin, role } as Actor;
      await expect(
        beginLifecycle(
          actor,
          "DEACTIVATE_ORGANIZATION",
          "centre-a",
          request,
          randomUUID(),
          "r",
        ),
      ).rejects.toMatchObject({ statusCode: 403 });
      await expect(
        beginLifecycle(
          { ...admin, campaignId: "other" },
          "DEACTIVATE_ORGANIZATION",
          "centre-a",
          request,
          randomUUID(),
          "r",
        ),
      ).rejects.toMatchObject({ statusCode: 403 });
      expect(provider).not.toHaveBeenCalled();
    },
  );
  it("validates strict bodies, both confirmations and expected versions", async () => {
    await expect(
      action("DEACTIVATE_ORGANIZATION", "centre-a", {
        ...request,
        force: true,
      }),
    ).rejects.toMatchObject({ statusCode: 400 });
    await expect(
      action("DEACTIVATE_ORGANIZATION", "centre-a", {
        ...request,
        expectedVersion: 2,
      }),
    ).rejects.toMatchObject({ statusCode: 409 });
    await expect(
      action("DEACTIVATE_ORGANIZATION_AND_LAST_MANAGER", "centre-a", {
        expectedVersion: 1,
        managerId: "manager",
        expectedManagerVersion: 1,
        reason: request.reason,
        confirmOrganization: true,
      }),
    ).rejects.toMatchObject({ statusCode: 400 });
  });
  it("serves named routes and lifecycle status while refusing premature success claims", async () => {
    const response = await lambdaHandler(
      event("POST /organizations/{id}/deactivate", "centre-a"),
      {} as Context,
      () => {},
    );
    expect(response).toMatchObject({ statusCode: 202 });
    const operationId = JSON.parse((response as { body: string }).body).data
      .operationId;
    const status = await lambdaHandler(
      event("GET /management-operations/{id}", operationId),
      {} as Context,
      () => {},
    );
    expect(JSON.parse((status as { body: string }).body).data).toMatchObject({
      kind: "DEACTIVATE_ORGANIZATION",
      state: "SUCCEEDED",
    });
    expect((status as { body: string }).body).not.toMatch(
      /username|password|canonical/,
    );
  });
});

it("blocks transit, pending verification and shortages, then preserves settled history", async () => {
  const task = await allocation();
  const volunteer = seedUser();
  const shelterManager = seedUser("SHELTER_MANAGER", "shelter-manager");
  const centreManager = {
    ...admin,
    userId: "centre-manager",
    role: "CENTRE_MANAGER",
    organizationId: "centre-a",
  } as Actor;
  const centreBody = {
    expectedVersion: 1,
    managerId: "centre-manager",
    expectedManagerVersion: 1,
    reason: request.reason,
    confirmOrganization: true,
    confirmManager: true,
  };
  await transitionDelivery(
    volunteer,
    task.id,
    "claim",
    { expectedVersion: 1 },
    randomUUID(),
    "claim",
  );
  await transitionDelivery(
    centreManager,
    task.id,
    "pickup",
    { expectedVersion: 2, actualQuantity: 5 },
    randomUUID(),
    "pickup",
  );
  expect(
    (
      await action(
        "DEACTIVATE_ORGANIZATION_AND_LAST_MANAGER",
        "centre-a",
        centreBody,
      )
    ).blockers,
  ).toContainEqual({ code: "IN_TRANSIT_STOCK", count: 1 });
  await transitionDelivery(
    volunteer,
    task.id,
    "arrive",
    { expectedVersion: 3 },
    randomUUID(),
    "arrive",
  );
  expect(
    (
      await action(
        "DEACTIVATE_ORGANIZATION_AND_LAST_MANAGER",
        "centre-a",
        centreBody,
      )
    ).blockers,
  ).toContainEqual({ code: "NONTERMINAL_DELIVERIES", count: 1 });
  await transitionDelivery(
    shelterManager,
    task.id,
    "verify",
    {
      expectedVersion: 4,
      actualQuantity: 2,
      discrepancyReason: "Three items missing",
    },
    randomUUID(),
    "verify",
  );
  const pending = await action(
    "DEACTIVATE_ORGANIZATION_AND_LAST_MANAGER",
    "centre-a",
    centreBody,
  );
  expect(pending.blockers).toEqual(
    expect.arrayContaining([
      { code: "UNACCOUNTED_STOCK", count: 1 },
      { code: "PENDING_DISCREPANCIES", count: 1 },
    ]),
  );
  const shelterBody = { ...centreBody, managerId: "shelter-manager" };
  expect(
    (
      await action(
        "DEACTIVATE_ORGANIZATION_AND_LAST_MANAGER",
        "shelter-a",
        shelterBody,
      )
    ).blockers,
  ).toContainEqual({ code: "OPEN_REQUIREMENTS", count: 1 });
  await resolveDiscrepancy(
    admin,
    task.id,
    {
      expectedVersion: 5,
      confirmWriteOff: true,
      resolutionNotes: "Explicitly confirmed loss",
    },
    randomUUID(),
    "resolve",
  );
  expect(
    (
      await action(
        "DEACTIVATE_ORGANIZATION_AND_LAST_MANAGER",
        "centre-a",
        centreBody,
      )
    ).state,
  ).toBe("SUCCEEDED");
  await updateRequirement(
    shelterManager,
    "req-a",
    { expectedVersion: 3, requestedQty: 0 },
    randomUUID(),
    "explicit-withdrawal",
  );
  expect(
    (
      await action(
        "DEACTIVATE_ORGANIZATION_AND_LAST_MANAGER",
        "shelter-a",
        shelterBody,
      )
    ).state,
  ).toBe("SUCCEEDED");
  expect(db.read({ PK: `CAMP#${campaignId}#DEL`, SK: task.id })).toMatchObject({
    state: "VERIFIED",
    actualReceivedQty: 2,
    missingQty: 3,
    discrepancyStatus: "RESOLVED",
    volunteerId: volunteer.userId,
  });
  expect(
    db.read({ PK: `CAMP#${campaignId}#INV`, SK: "centre-a#BLANKET" }),
  ).toMatchObject({
    receivedTotal: 5,
    deliveredTotal: 2,
    writtenOffTotal: 3,
    available: 0,
    unaccountedQty: 0,
  });
});
it("does not treat a withdrawn requirement with outstanding commitments as settled", async () => {
  await allocation();
  const manager = seedUser("SHELTER_MANAGER", "shelter-manager");
  await updateRequirement(
    manager,
    "req-a",
    { expectedVersion: 2, requestedQty: 0 },
    randomUUID(),
    "withdraw",
  );
  expect(
    (
      await action("DEACTIVATE_ORGANIZATION_AND_LAST_MANAGER", "shelter-a", {
        expectedVersion: 1,
        managerId: manager.userId,
        expectedManagerVersion: 1,
        reason: request.reason,
        confirmOrganization: true,
        confirmManager: true,
      })
    ).blockers,
  ).toContainEqual({ code: "OPEN_REQUIREMENTS", count: 1 });
});
it("checks the final category rather than only blanket stock", async () => {
  const manager = seedUser("CENTRE_MANAGER", "centre-manager");
  await recordWalkIn(
    manager,
    { category: "SOCKS", condition: "NEW", quantity: 2 },
    randomUUID(),
    "receipt",
  );
  expect(
    (
      await action("DEACTIVATE_ORGANIZATION_AND_LAST_MANAGER", "centre-a", {
        expectedVersion: 1,
        managerId: manager.userId,
        expectedManagerVersion: 1,
        reason: request.reason,
        confirmOrganization: true,
        confirmManager: true,
      })
    ).blockers,
  ).toContainEqual({ code: "AVAILABLE_STOCK", count: 1 });
});
it("retains local denial after enable succeeds but the application transaction fails, then resumes without enabling twice", async () => {
  seedUser("VOLUNTEER", "target", false);
  db.beforeCommit = async (command) => {
    if (
      command.input.TransactItems!.some(
        (item) => item.Put?.Item?.stage === "LOCAL_ACTIVATED",
      )
    ) {
      db.beforeCommit = undefined;
      throw Object.assign(Error("transaction response unavailable"), {
        name: "TimeoutError",
      });
    }
  };
  let op = await action("ACTIVATE_USER", "target");
  expect(op).toMatchObject({ stage: "ENABLE_CONFIRMED", state: "RETRYABLE" });
  expect(currentProfile("target").active).toBe(false);
  expect(identities.get("canonical-target")!.enabled).toBe(true);
  await retryLifecycle(
    admin,
    op.SK,
    { expectedVersion: op.version },
    randomUUID(),
    "retry",
  );
  op = await getLifecycleOperation(admin, op.SK);
  expect(op.state).toBe("SUCCEEDED");
  expect(currentProfile("target").active).toBe(true);
  expect(
    provider.mock.calls.filter(([c]) => c instanceof AdminEnableUserCommand),
  ).toHaveLength(1);
});
it("recovers a committed local activation with a lost acknowledgement without duplicate provider work", async () => {
  seedUser("VOLUNTEER", "target", false);
  db.afterCommit = () => {
    if ([...db.records.values()].some((r) => r.stage === "LOCAL_ACTIVATED")) {
      db.afterCommit = undefined;
      throw Object.assign(Error("lost acknowledgement"), {
        name: "TimeoutError",
      });
    }
  };
  expect((await action("ACTIVATE_USER", "target")).state).toBe("SUCCEEDED");
  expect(currentProfile("target")).toMatchObject({
    active: true,
    version: 2,
    authorizationEpoch: 1,
  });
  expect(
    provider.mock.calls.filter(([c]) => c instanceof AdminEnableUserCommand),
  ).toHaveLength(1);
});
it("refuses inconsistent directory profiles and stock counters without silently repairing them", async () => {
  seedUser("CENTRE_MANAGER", "manager");
  db.save({ ...currentProfile("manager"), version: 2 });
  expect(
    (await action("DEACTIVATE_ORGANIZATION", "centre-a")).blockers,
  ).toContainEqual({ code: "DATA_REVIEW_REQUIRED", count: 1 });
  expect(currentOrg().active).toBe(true);
  expect(currentProfile("manager").version).toBe(2);
});
it("requires both current administrator authorization and the claimed operation version on retry", async () => {
  seedUser();
  const op = await action(
    "DEACTIVATE_USER",
    "volunteer-a",
    request,
    Date.now() - 1,
  );
  await expect(
    retryLifecycle(
      admin,
      op.SK,
      { expectedVersion: op.version + 1 },
      randomUUID(),
      "retry",
    ),
  ).rejects.toMatchObject({ statusCode: 409 });
  db.save({ ...currentProfile(admin.userId), active: false });
  await expect(
    retryLifecycle(
      admin,
      op.SK,
      { expectedVersion: op.version },
      randomUUID(),
      "retry",
    ),
  ).rejects.toMatchObject({ statusCode: 403 });
});

it.each(["ENABLE", "DISABLE"] as const)(
  "waits for a confirming %s read without repeating an acknowledged provider command",
  async (mode) => {
    seedUser("VOLUNTEER", "target", mode === "DISABLE");
    const original = provider.getMockImplementation()!;
    let dispatched = false,
      lag = true;
    provider.mockImplementation(async (command: unknown) => {
      const result = await original(command);
      if (
        (mode === "ENABLE" && command instanceof AdminEnableUserCommand) ||
        (mode === "DISABLE" && command instanceof AdminDisableUserCommand)
      )
        dispatched = true;
      if (command instanceof AdminGetUserCommand && dispatched && lag)
        return { ...result, Enabled: mode !== "ENABLE" };
      return result;
    });
    let op = await action(
      mode === "ENABLE" ? "ACTIVATE_USER" : "DEACTIVATE_USER",
      "target",
    );
    expect(op).toMatchObject({
      state: "RETRYABLE",
      stage: mode === "ENABLE" ? "ENABLE_CONFIRMED" : "DISABLE_CONFIRMED",
    });
    expect(currentProfile("target").active).toBe(false);
    lag = false;
    await retryLifecycle(
      admin,
      op.SK,
      { expectedVersion: op.version },
      randomUUID(),
      "confirm-retry",
    );
    op = await getLifecycleOperation(admin, op.SK);
    expect(op.state).toBe("SUCCEEDED");
    expect(
      provider.mock.calls.filter(([c]) =>
        mode === "ENABLE"
          ? c instanceof AdminEnableUserCommand
          : c instanceof AdminDisableUserCommand,
      ),
    ).toHaveLength(1);
  },
);
