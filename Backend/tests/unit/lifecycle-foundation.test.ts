import { randomUUID } from "node:crypto";
import { TransactWriteCommand } from "@aws-sdk/lib-dynamodb";
import type { APIGatewayProxyEventV2WithJWTAuthorizer } from "aws-lambda";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import {
  memoryDatabase,
  type MemoryDatabase,
} from "../helpers/memory-dynamodb.js";
import {
  admin,
  campaignId,
  confirmation,
  now,
  org,
  profile,
  requirement,
  stock,
} from "../helpers/allocation-fixtures.js";
import {
  lifecycleCoverageSchema,
  lifecycleGuardSchema,
  lifecycleOperationSchema,
  managedMemberSchema,
} from "../../src/schemas/lifecycle.js";
import { managementOperationRecordSchema } from "../../src/schemas/management.js";
import { userProfileSchema } from "../../src/schemas/profile.js";
import {
  guardKey,
  guardRevisionUpdate,
  newGuard,
  organizationScope,
  userScope,
  readGuard,
  readLifecycleCoverage,
} from "../../src/repositories/lifecycle.repository.js";
import {
  commitTransaction,
  conditionalPut,
} from "../../src/repositories/transaction.js";
import {
  getActorProfile,
  prepareActorCheck,
} from "../../src/repositories/profile.repository.js";
import { authenticate } from "../../src/middleware/auth.js";
import { bindAuthorizationEpoch } from "../../src/utils/authorization-context.js";
import {
  confirmAllocation,
  cancelDelivery,
} from "../../src/services/allocation.service.js";
import { transitionDelivery } from "../../src/services/delivery.service.js";
import { resolveDiscrepancy } from "../../src/services/discrepancy.service.js";
import { createPledge } from "../../src/services/donation.service.js";
import {
  cancelPledge,
  receivePledge,
  recordWalkIn,
} from "../../src/services/receipt.service.js";
import {
  createRequirement,
  updateRequirement,
} from "../../src/services/requirement.service.js";
import { saveOrganization } from "../../src/services/organization-management.service.js";
import type { Actor } from "../../src/types/profile.js";

const { send } = vi.hoisted(() => ({ send: vi.fn() }));
vi.mock("../../src/config/dynamodb.js", () => ({ documentClient: { send } }));
let db: MemoryDatabase;
const centre = organizationScope("centre-a"),
  shelter = organizationScope("shelter-a");
const volunteer: Actor = {
  ...admin,
  role: "VOLUNTEER",
  userId: "volunteer-sub",
};
const donor: Actor = { ...admin, role: "DONOR", userId: "donor-sub" };
const centreManager: Actor = {
  ...admin,
  role: "CENTRE_MANAGER",
  userId: "centre-manager",
  organizationId: "centre-a",
};
const shelterManager: Actor = {
  ...admin,
  role: "SHELTER_MANAGER",
  userId: "shelter-manager",
  organizationId: "shelter-a",
};
function seedActor(actor: Actor) {
  db.save(profile({ ...actor, PK: `USER#${actor.userId}` }));
}
function revision(scope = centre) {
  return db.read(guardKey(scope))?.revision;
}
function snapshot() {
  return JSON.stringify([...db.records]);
}
function gateway(claims: Record<string, unknown> = {}) {
  return {
    requestContext: {
      authorizer: {
        jwt: { claims: { token_use: "access", sub: admin.userId, ...claims } },
      },
    },
  } as unknown as APIGatewayProxyEventV2WithJWTAuthorizer;
}
beforeEach(() => {
  vi.stubEnv("TABLE_NAME", "mock-table");
  vi.stubEnv("CAMPAIGN_ID", campaignId);
  vi.stubEnv("LIFECYCLE_REVISION_MODE", "ENFORCED");
  db = memoryDatabase();
  send.mockReset().mockImplementation(db.send);
  db.save(org());
  db.save(org("shelter-a", "SHELTER"));
  db.save(stock());
  db.save(requirement());
  for (const actor of [admin, volunteer, donor, centreManager, shelterManager])
    seedActor(actor);
  for (const scope of [centre, shelter, userScope(volunteer.userId)])
    db.save(newGuard(scope));
});
afterEach(() => vi.unstubAllEnvs());

describe("scoped transactional revisions", () => {
  it("advances distinct endpoint/assignment guards atomically and deduplicates scope entries", async () => {
    await commitTransaction([conditionalPut({ PK: "domain", SK: "new" })], {
      scopes: [centre, shelter, centre, userScope(volunteer.userId)],
    });
    expect([
      revision(centre),
      revision(shelter),
      revision(userScope(volunteer.userId)),
    ]).toEqual([2, 2, 2]);
    const write = db.calls.find(
      (call) => call instanceof TransactWriteCommand,
    ) as TransactWriteCommand;
    expect(write.input.TransactItems).toHaveLength(4);
    expect(db.read({ PK: "domain", SK: "new" })).toBeDefined();
  });
  it("rolls back every guard when the business condition fails", async () => {
    const initial = snapshot();
    await expect(
      commitTransaction([conditionalPut(org())], { scopes: [centre, shelter] }),
    ).rejects.toMatchObject({ name: "TransactionCanceledException" });
    expect(snapshot()).toBe(initial);
  });
  it("rolls back business work when a concurrent guard mutation wins", async () => {
    db.beforeCommit = async () => {
      db.beforeCommit = undefined;
      db.save({ ...newGuard(centre), revision: 2 });
    };
    await expect(
      commitTransaction([conditionalPut({ PK: "domain", SK: "new" })], {
        scopes: [centre, shelter],
      }),
    ).rejects.toMatchObject({ name: "TransactionConflictException" });
    expect(db.read({ PK: "domain", SK: "new" })).toBeUndefined();
    expect(revision(shelter)).toBe(1);
    expect(revision(centre)).toBe(2);
  });
  it("detects a mutation after an inspection revision was captured", async () => {
    const observed = await readGuard(centre);
    await commitTransaction([conditionalPut({ PK: "domain", SK: "new" })], {
      scopes: [centre],
    });
    await expect(
      commitTransaction([guardRevisionUpdate(observed)], { scopes: [] }),
    ).rejects.toMatchObject({ name: "TransactionCanceledException" });
    expect(revision()).toBe(2);
  });
  it("does not reset revisions after an intervening change and reversal", async () => {
    const observed = await readGuard(centre);
    for (const id of ["forward", "reverse"])
      await commitTransaction([conditionalPut({ PK: "domain", SK: id })], {
        scopes: [centre],
      });
    await expect(
      commitTransaction([guardRevisionUpdate(observed)], { scopes: [] }),
    ).rejects.toThrow();
    expect(revision()).toBe(3);
  });
  it.each([
    undefined,
    { protocol: 2 },
    { revision: -1 },
    { revision: 1.5 },
    { revision: Number.MAX_SAFE_INTEGER },
    { campaignId: "other" },
    { targetId: "wrong" },
    { extra: true },
  ])("fails closed on missing/malformed guards: %j", async (overrides) => {
    db.records.delete(JSON.stringify(Object.values(guardKey(centre))));
    if (overrides) db.save({ ...newGuard(centre), ...overrides });
    await expect(
      commitTransaction([conditionalPut({ PK: "domain", SK: "new" })], {
        scopes: [centre],
      }),
    ).rejects.toMatchObject({ name: "DatabaseUnavailableError" });
    expect(
      db.calls.filter((call) => call instanceof TransactWriteCommand),
    ).toHaveLength(0);
    expect(db.read({ PK: "domain", SK: "new" })).toBeUndefined();
  });
  it("rejects duplicate physical business targets before dispatch", async () => {
    await expect(
      commitTransaction([conditionalPut(org()), conditionalPut(org())], {
        scopes: [],
      }),
    ).rejects.toThrow("duplicate");
    expect(db.calls).toHaveLength(0);
  });
  it("rejects business/guard key collisions and create/advance ambiguity", async () => {
    await expect(
      commitTransaction([conditionalPut(newGuard(centre))], {
        scopes: [centre],
      }),
    ).rejects.toThrow("duplicate");
    await expect(
      commitTransaction([], { scopes: [centre], createScopes: [centre] }),
    ).rejects.toThrow("create and advance");
    expect(
      db.calls.filter((call) => call instanceof TransactWriteCommand),
    ).toHaveLength(0);
  });
  it("creates a new guard atomically, never overwrites an existing one", async () => {
    const fresh = organizationScope("centre-new");
    await commitTransaction([conditionalPut({ PK: "domain", SK: "new" })], {
      scopes: [],
      createScopes: [fresh, fresh],
    });
    expect(revision(fresh)).toBe(1);
    await expect(
      commitTransaction([conditionalPut({ PK: "domain", SK: "second" })], {
        scopes: [],
        createScopes: [fresh],
      }),
    ).rejects.toThrow();
    expect(db.read({ PK: "domain", SK: "second" })).toBeUndefined();
  });
  it("does no guard reads or writes while rollout is disabled", async () => {
    vi.stubEnv("LIFECYCLE_REVISION_MODE", "DISABLED");
    await commitTransaction([conditionalPut({ PK: "domain", SK: "new" })], {
      scopes: [organizationScope("missing")],
      createScopes: [organizationScope("not-created")],
    });
    expect(db.calls).toHaveLength(1);
    expect(revision()).toBe(1);
    expect(db.read(guardKey(organizationScope("not-created")))).toBeUndefined();
  });
  it("rejects invalid mode and a conflicting management operation binding", async () => {
    vi.stubEnv("LIFECYCLE_REVISION_MODE", "TYPO");
    await expect(commitTransaction([], { scopes: [] })).rejects.toThrow("mode");
    vi.stubEnv("LIFECYCLE_REVISION_MODE", "ENFORCED");
    db.save({ ...newGuard(centre), pendingOperationId: randomUUID() });
    await expect(
      commitTransaction([conditionalPut({ PK: "domain", SK: "new" })], {
        scopes: [centre],
        management: true,
      }),
    ).rejects.toThrow();
    expect(db.read({ PK: "domain", SK: "new" })).toBeUndefined();
  });
  it("validates complete current-campaign coverage and rejects unknown/inactive coverage", async () => {
    await expect(readLifecycleCoverage()).rejects.toThrow();
    const record = {
      PK: guardKey(centre).PK,
      SK: "COVERAGE",
      entityType: "LIFECYCLE_COVERAGE",
      campaignId,
      protocol: 1,
      version: 1,
      state: "VERIFIED",
      reviewedAt: now,
      reconciliationReference: "review-1",
    };
    db.save(record);
    expect((await readLifecycleCoverage()).state).toBe("VERIFIED");
    db.save({ ...record, state: "REQUIRES_REVIEW" });
    await expect(readLifecycleCoverage()).rejects.toThrow();
    expect(
      lifecycleCoverageSchema.safeParse({ ...record, extra: true }).success,
    ).toBe(false);
  });
});

describe("real service participation with enforcement enabled", () => {
  async function allocation() {
    return (
      await confirmAllocation(admin, confirmation, randomUUID(), "request")
    ).data;
  }
  it("preserves reservation calculations, both scopes and committed replay without another increment", async () => {
    const key = randomUUID();
    const first = await confirmAllocation(admin, confirmation, key, "request");
    expect(revision()).toBe(2);
    expect(revision(shelter)).toBe(2);
    expect(
      db.read({ PK: `CAMP#${campaignId}#INV`, SK: "centre-a#BLANKET" }),
    ).toMatchObject({ available: 20, reserved: 40 });
    expect(await confirmAllocation(admin, confirmation, key, "repeat")).toEqual(
      first,
    );
    expect(revision()).toBe(2);
  });
  it("advances assignee scope on claim, centre pickup, arrival, zero verification and discrepancy resolution", async () => {
    const task = await allocation();
    let result = await transitionDelivery(
      volunteer,
      task.id,
      "claim",
      { expectedVersion: 1 },
      randomUUID(),
      "r",
    );
    expect(revision(userScope(volunteer.userId))).toBe(2);
    result = await transitionDelivery(
      centreManager,
      task.id,
      "pickup",
      { expectedVersion: result.data.version, actualQuantity: 40 },
      randomUUID(),
      "r",
    );
    expect(revision(userScope(volunteer.userId))).toBe(3);
    result = await transitionDelivery(
      volunteer,
      task.id,
      "arrive",
      { expectedVersion: result.data.version },
      randomUUID(),
      "r",
    );
    result = await transitionDelivery(
      shelterManager,
      task.id,
      "verify",
      {
        expectedVersion: result.data.version,
        actualQuantity: 0,
        discrepancyReason: "Zero items received",
      },
      randomUUID(),
      "r",
    );
    expect(result.data).toMatchObject({
      state: "VERIFIED",
      actualReceivedQty: 0,
      missingQty: 40,
    });
    expect(revision(userScope(volunteer.userId))).toBe(5);
    await resolveDiscrepancy(
      admin,
      task.id,
      {
        expectedVersion: result.data.version,
        confirmWriteOff: true,
        resolutionNotes: "Explicit confirmed loss",
      },
      randomUUID(),
      "r",
    );
    expect(revision(userScope(volunteer.userId))).toBe(6);
    expect([revision(), revision(shelter)]).toEqual([7, 7]);
    expect(
      db.read({ PK: `CAMP#${campaignId}#INV`, SK: "centre-a#BLANKET" }),
    ).toMatchObject({
      available: 20,
      reserved: 0,
      inTransit: 0,
      deliveredTotal: 0,
      unaccountedQty: 0,
      writtenOffTotal: 40,
      receivedTotal: 60,
    });
  });
  it("retains previous assignee scope on release and both endpoint scopes on cancellation", async () => {
    const task = await allocation();
    await transitionDelivery(
      volunteer,
      task.id,
      "claim",
      { expectedVersion: 1 },
      randomUUID(),
      "r",
    );
    await transitionDelivery(
      volunteer,
      task.id,
      "release",
      { expectedVersion: 2 },
      randomUUID(),
      "r",
    );
    expect(revision(userScope(volunteer.userId))).toBe(3);
    await cancelDelivery(
      admin,
      task.id,
      { expectedVersion: 3 },
      randomUUID(),
      "r",
    );
    expect([revision(), revision(shelter)]).toEqual([5, 5]);
    expect(
      db.read({ PK: `CAMP#${campaignId}#INV`, SK: "centre-a#BLANKET" }),
    ).toMatchObject({ available: 60, reserved: 0 });
  });
  it("covers donor pledge/cancel, receipt and walk-in without changing quantities", async () => {
    const input = {
      centreId: "centre-a",
      category: "BLANKET",
      condition: "NEW",
      quantity: 5,
    };
    const one = await createPledge(donor, input, randomUUID(), "r");
    await cancelPledge(
      donor,
      one.data.id,
      { expectedVersion: 1 },
      randomUUID(),
      "r",
    );
    const two = await createPledge(donor, input, randomUUID(), "r");
    await receivePledge(
      centreManager,
      two.data.id,
      { expectedVersion: 1, actualQuantity: 4 },
      randomUUID(),
      "r",
    );
    await recordWalkIn(
      centreManager,
      { category: "BLANKET", condition: "GOOD", quantity: 3 },
      randomUUID(),
      "r",
    );
    expect(revision()).toBe(6);
    expect(revision(shelter)).toBe(1);
    expect(
      db.read({ PK: `CAMP#${campaignId}#INV`, SK: "centre-a#BLANKET" }),
    ).toMatchObject({ available: 67, receivedTotal: 67 });
  });
  it("covers requirement creation/withdrawal and organization edits/creation", async () => {
    const created = await createRequirement(
      shelterManager,
      { category: "BLANKET", requestedQty: 10, urgency: "HIGH" },
      randomUUID(),
      "r",
    );
    await updateRequirement(
      shelterManager,
      created.data.id,
      { expectedVersion: 1, requestedQty: 0 },
      randomUUID(),
      "r",
    );
    await saveOrganization(
      admin,
      "shelter-a",
      { expectedVersion: 1, name: "Reviewed shelter" },
      randomUUID(),
      "r",
    );
    expect(revision(shelter)).toBe(4);
    const newOrg = await saveOrganization(
      admin,
      undefined,
      {
        type: "CENTRE",
        name: "New centre",
        location: {
          mode: "MANUAL",
          publicAddress: "Manual address",
          coordinates: { latitude: 0, longitude: 0 },
        },
        locationPrivacy: "PROTECTED",
        reviewReason: "Reviewed manual location",
      },
      randomUUID(),
      "r",
    );
    expect(revision(organizationScope(newOrg.data.id))).toBe(1);
  });
});

describe("backward-compatible token and epoch enforcement", () => {
  it("accepts legacy profiles/tokens and never leaks internal fields to /me JSON", async () => {
    expect(
      userProfileSchema.parse(profile()).authorizationEpoch,
    ).toBeUndefined();
    const actor = await authenticate(gateway());
    expect(JSON.parse(JSON.stringify(actor))).toEqual(admin);
  });
  it.each([
    { iat: 100, auth_time: 99 },
    { iat: 99, auth_time: 99 },
    { iat: 100 },
    { auth_time: 100 },
    { iat: "1e2", auth_time: 100 },
    { iat: "100.0", auth_time: 100 },
    { iat: true, auth_time: 100 },
    { iat: 100.5, auth_time: 100 },
    { iat: 100, auth_time: 101 },
    { iat: Number.MAX_SAFE_INTEGER, auth_time: 100 },
  ])("rejects stale/refreshed/malformed verified claims %j", async (claims) => {
    db.save(profile({ tokensValidAfter: 100, authorizationEpoch: 2 }));
    await expect(authenticate(gateway(claims))).rejects.toMatchObject({
      statusCode: 403,
    });
  });
  it("accepts fresh numeric/string claims at the exact cutoff and hides cutoff/epoch", async () => {
    db.save(profile({ tokensValidAfter: 100, authorizationEpoch: 2 }));
    const actor = await authenticate(gateway({ iat: "101", auth_time: "100" }));
    expect(JSON.parse(JSON.stringify(actor))).toEqual(admin);
    expect(await getActorProfile(actor)).toMatchObject({
      authorizationEpoch: 2,
    });
  });
  it("denies inactive profile even with otherwise acceptable unexpired claims", async () => {
    db.save(
      profile({ active: false, tokensValidAfter: 100, authorizationEpoch: 2 }),
    );
    await expect(
      authenticate(gateway({ iat: 101, auth_time: 100 })),
    ).rejects.toMatchObject({ statusCode: 403 });
  });
  it("does not upgrade an in-flight request after disable/reactivation changes epoch", async () => {
    const actor = await authenticate(gateway());
    db.save(
      profile({ authorizationEpoch: 2, tokensValidAfter: 100, version: 3 }),
    );
    await expect(getActorProfile(actor)).rejects.toMatchObject({
      statusCode: 403,
    });
    await expect(
      confirmAllocation(actor, confirmation, randomUUID(), "r"),
    ).rejects.toMatchObject({ statusCode: 403 });
    expect(revision()).toBe(1);
  });
  it("conditions actor epoch at commit, including explicit legacy attribute absence", async () => {
    const expected = userProfileSchema.parse(
      profile({ authorizationEpoch: 2 }),
    );
    db.save(expected);
    const actor = bindAuthorizationEpoch({ ...admin }, 2);
    const condition = prepareActorCheck(expected, actor);
    db.save({ ...expected, authorizationEpoch: 3 }); // even if another writer incorrectly failed to increment profile version
    await expect(
      commitTransaction([condition], { scopes: [centre] }),
    ).rejects.toThrow();
    expect(revision()).toBe(1);
    expect(
      prepareActorCheck(userProfileSchema.parse(profile()), admin)
        .ConditionCheck?.ConditionExpression,
    ).toContain("attribute_not_exists(authorizationEpoch)");
  });
  it.each([
    { tokensValidAfter: -1 },
    { authorizationEpoch: 1.2 },
    { authorizationEpoch: "2" },
    { tokensValidAfter: null },
    { extra: true },
  ])("retains strict profile validation %j", (overrides) => {
    expect(userProfileSchema.safeParse(profile(overrides)).success).toBe(false);
  });
});

describe("directory provenance and operation readers", () => {
  const operationId = "00000000-0000-4000-8000-000000000001";
  const member = () => ({
    PK: `CAMP#${campaignId}#MEMBER`,
    SK: volunteer.userId,
    entityType: "MEMBER",
    campaignId,
    profile: profile({ ...volunteer, PK: `USER#${volunteer.userId}` }),
  });
  it("accepts original provisioned rows and explicit reviewed legacy provenance without inventing an operation", () => {
    expect(
      managedMemberSchema.parse({ ...member(), operationId }),
    ).toMatchObject({ operationId });
    const legacy = managedMemberSchema.parse({
      ...member(),
      provenance: {
        kind: "REVIEWED_LEGACY",
        reconciliationReference: operationId,
        reviewedAt: now,
      },
    });
    expect("operationId" in legacy).toBe(false);
    expect(managedMemberSchema.safeParse(member()).success).toBe(false);
    expect(
      managedMemberSchema.safeParse({
        ...member(),
        operationId,
        provenance: { kind: "PROVISIONED", operationId: randomUUID() },
      }).success,
    ).toBe(false);
  });
  it("reads old provisioning and new lifecycle operation types without weakening strict objects", () => {
    const base = {
      PK: `CAMP#${campaignId}#MGMT`,
      SK: operationId,
      entityType: "MANAGEMENT_OPERATION",
      campaignId,
      actorId: admin.userId,
      version: 1,
      createdAt: now,
      updatedAt: now,
      stage: "RESERVED",
    };
    expect(
      managementOperationRecordSchema.safeParse({
        ...base,
        intent: {
          role: "VOLUNTEER",
          email: "test@example.com",
          displayName: "Test account",
        },
      }).success,
    ).toBe(true);
    const lifecycle = {
      ...base,
      kind: "DEACTIVATE_USER",
      state: "PENDING",
      targetId: volunteer.userId,
      expectedVersion: 1,
      reason: "Reviewed idle account",
    };
    expect(managementOperationRecordSchema.safeParse(lifecycle).success).toBe(
      true,
    );
    expect(
      lifecycleOperationSchema.safeParse({
        ...lifecycle,
        password: "forbidden",
      }).success,
    ).toBe(false);
    expect(
      lifecycleOperationSchema.safeParse({
        ...lifecycle,
        kind: "DEACTIVATE_ORGANIZATION_AND_LAST_MANAGER",
      }).success,
    ).toBe(false);
    expect(
      lifecycleGuardSchema.safeParse({ ...newGuard(centre), protocol: 0 })
        .success,
    ).toBe(false);
  });
});
