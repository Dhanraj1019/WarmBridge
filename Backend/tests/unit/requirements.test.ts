import {
  GetCommand,
  QueryCommand,
  TransactWriteCommand,
} from "@aws-sdk/lib-dynamodb";
import type {
  APIGatewayProxyEventV2WithJWTAuthorizer,
  Context,
  APIGatewayProxyStructuredResultV2,
} from "aws-lambda";
import { beforeEach, describe, expect, it, vi } from "vitest";
import {
  memoryDatabase,
  type MemoryDatabase,
} from "../helpers/memory-dynamodb.js";
import {
  createRequirement,
  updateRequirement,
} from "../../src/services/requirement.service.js";
import {
  getRequirement,
  listRequirements,
} from "../../src/repositories/requirement.repository.js";
import { requirementQuantities } from "../../src/lib/requirement-quantities.js";
import { requirementSchema } from "../../src/schemas/requirement.js";
import { lambdaHandler } from "../../src/handlers/requirements.js";
import type { Actor } from "../../src/types/profile.js";
const { send } = vi.hoisted(() => ({ send: vi.fn() }));
vi.mock("../../src/config/dynamodb.js", () => ({ documentClient: { send } }));
const campaignId = "winter-demo-2026",
  now = "2026-12-18T00:00:00.000Z";
const key = "00000000-0000-4000-8000-000000000001",
  key2 = "00000000-0000-4000-8000-000000000002";
const manager: Actor = {
  userId: "opaque-sub",
  role: "SHELTER_MANAGER",
  organizationId: "shelter-a",
  campaignId,
  active: true,
  displayName: "Synthetic manager",
};
const admin: Actor = {
  userId: "admin-sub",
  role: "ADMIN",
  campaignId,
  active: true,
  displayName: "Synthetic admin",
};
const profile = (actor: Actor, changes = {}) => ({
  PK: `USER#${actor.userId}`,
  SK: "PROFILE",
  entityType: "PROFILE",
  ...actor,
  version: 1,
  createdAt: now,
  updatedAt: now,
  ...changes,
});
const org = (changes = {}) => ({
  PK: `CAMP#${campaignId}#ORG`,
  SK: "shelter-a",
  entityType: "ORGANIZATION",
  id: "shelter-a",
  campaignId,
  type: "SHELTER",
  name: "Synthetic shelter",
  publicAddress: "Synthetic address",
  active: true,
  version: 1,
  createdAt: now,
  updatedAt: now,
  ...changes,
});
const body = {
  category: "BLANKET",
  requestedQty: 60,
  urgency: "CRITICAL",
  reason: "Synthetic need",
};
const record = (changes = {}) => ({
  PK: `CAMP#${campaignId}#REQ`,
  SK: "req-a",
  entityType: "REQUIREMENT",
  id: "req-a",
  campaignId,
  shelterId: "shelter-a",
  ...body,
  activeAllocatedQty: 20,
  deliveredQty: 10,
  status: "PARTIALLY_FULFILLED",
  version: 1,
  createdAt: now,
  updatedAt: now,
  ...changes,
});
let db: MemoryDatabase;
const all = (entityType: string) =>
  [...db.records.values()].filter((row) => row.entityType === entityType);
const create = (
  payload: unknown = body,
  actionKey: string | undefined = key,
  actor: Actor = manager,
) => createRequirement(actor, payload, actionKey, "test-request");
const update = (payload: unknown, actionKey = key, actor: Actor = manager) =>
  updateRequirement(actor, "req-a", payload, actionKey, "test-request");
beforeEach(() => {
  vi.stubEnv("TABLE_NAME", "mock-table");
  vi.stubEnv("CAMPAIGN_ID", campaignId);
  db = memoryDatabase();
  [profile(manager), profile(admin), org(), record()].forEach(db.save);
  send.mockReset().mockImplementation(db.send);
  vi.spyOn(console, "error").mockImplementation(() => {});
});
describe("pure demand and stored requirement invariants", () => {
  it.each([
    [60, 20, 10, 50, 30, 0, "PARTIALLY_FULFILLED"],
    [60, 60, 0, 60, 0, 0, "OPEN"],
    [5, 20, 10, 0, 0, 25, "FULFILLED"],
    [0, 20, 10, 0, 0, 30, "CANCELLED"],
    [10, 0, 10, 0, 0, 0, "FULFILLED"],
    [11, 0, 10, 1, 1, 0, "PARTIALLY_FULFILLED"],
  ] as const)(
    "calculates target %s, allocated %s, delivered %s",
    (
      requestedQty,
      activeAllocatedQty,
      deliveredQty,
      remainingToDeliver,
      unallocatedNeed,
      overcommittedQty,
      status,
    ) => {
      expect(
        requirementQuantities({
          requestedQty,
          activeAllocatedQty,
          deliveredQty,
        }),
      ).toEqual({
        remainingToDeliver,
        unallocatedNeed,
        overcommittedQty,
        status,
      });
    },
  );
  it.each([
    { activeAllocatedQty: -1 },
    { deliveredQty: 1.5 },
    { deliveredQty: Number.MAX_SAFE_INTEGER + 1 },
    { status: "OPEN" },
    { SK: "wrong-id" },
    { remainingToDeliver: 50 },
  ])("rejects stored corruption %j", (changes) =>
    expect(requirementSchema.safeParse(record(changes)).success).toBe(false),
  );
  it("rejects derived overflow and keeps input immutable", () => {
    const values = Object.freeze({
      requestedQty: 0,
      activeAllocatedQty: Number.MAX_SAFE_INTEGER,
      deliveredQty: 1,
    });
    expect(() => requirementQuantities(values)).toThrow(RangeError);
    expect(values.activeAllocatedQty).toBe(Number.MAX_SAFE_INTEGER);
  });
});
describe("authorized atomic creation and idempotency", () => {
  it("creates an OPEN requirement with server identity and one five-item transaction", async () => {
    const result = await create();
    expect(result).toMatchObject({
      statusCode: 201,
      data: {
        shelterId: "shelter-a",
        requestedQty: 60,
        activeAllocatedQty: 0,
        deliveredQty: 0,
        remainingToDeliver: 60,
        unallocatedNeed: 60,
        overcommittedQty: 0,
        status: "OPEN",
        version: 1,
        unit: "blanket",
      },
    });
    expect(result.data.id).toMatch(/^[a-f0-9-]{36}$/);
    expect(all("AUDIT")).toHaveLength(1);
    expect(all("IDEMPOTENCY")).toHaveLength(1);
    expect(JSON.stringify(all("AUDIT"))).not.toContain(body.reason);
    const transaction = db.calls.find(
      (call) => call instanceof TransactWriteCommand,
    ) as TransactWriteCommand;
    expect(transaction.input.TransactItems).toHaveLength(5);
    expect(JSON.stringify(transaction.input)).not.toMatch(
      /#INV|#DEL|#DONATION/,
    );
    expect(JSON.stringify(result.data)).not.toMatch(
      /"PK"|"SK"|entityType|campaignId|createdAt/,
    );
    expect(
      db.calls
        .filter((call) => call instanceof GetCommand)
        .every((call) => (call as GetCommand).input.ConsistentRead),
    ).toBe(true);
  });
  it.each([
    { category: "FOOD" },
    { requestedQty: 0 },
    { requestedQty: -1 },
    { requestedQty: 1.5 },
    { requestedQty: 1001 },
    { requestedQty: "60" },
    { urgency: "URGENT" },
    { reason: "x".repeat(501) },
    { reason: null },
    { shelterId: "shelter-b" },
    { campaignId: "other" },
    { role: "ADMIN" },
    { status: "FULFILLED" },
    { activeAllocatedQty: 1 },
    { deliveredQty: 1 },
    { unallocatedNeed: 1 },
    { id: "caller-id" },
  ])("rejects invalid/protected create fields %j", async (changes) => {
    await expect(create({ ...body, ...changes })).rejects.toMatchObject({
      statusCode: 400,
    });
    expect(all("AUDIT")).toHaveLength(0);
  });
  it("requires a valid idempotency key", async () => {
    await expect(
      createRequirement(manager, body, undefined, "test"),
    ).rejects.toMatchObject({ statusCode: 400 });
    await expect(create(body, "not-a-key")).rejects.toMatchObject({
      statusCode: 400,
    });
  });
  it("replays matching creates and rejects changed payload without additional writes", async () => {
    const first = await create();
    expect(await create()).toEqual(first);
    await expect(create({ ...body, requestedQty: 61 })).rejects.toMatchObject({
      code: "IDEMPOTENCY_KEY_REUSED",
    });
    expect(all("AUDIT")).toHaveLength(1);
  });
  it("deduplicates simultaneous matching creates", async () => {
    const results = await Promise.all([create(), create()]);
    expect(results[0]).toEqual(results[1]);
    expect(all("AUDIT")).toHaveLength(1);
  });
  it.each(["DONOR", "CENTRE_MANAGER", "VOLUNTEER", "ADMIN"] as const)(
    "denies %s mutations",
    async (role) => {
      await expect(
        create(body, key, { ...manager, role } as Actor),
      ).rejects.toMatchObject({ statusCode: 403 });
    },
  );
  it.each(["actor", "organization", "wrong-type", "campaign"])(
    "rejects inactive or incompatible %s",
    async (target) => {
      if (target === "actor") db.save(profile(manager, { active: false }));
      else
        db.save(
          org(
            target === "organization"
              ? { active: false }
              : target === "wrong-type"
                ? { type: "CENTRE" }
                : { campaignId: "other" },
          ),
        );
      await expect(create()).rejects.toThrow();
      expect(all("AUDIT")).toHaveLength(0);
    },
  );
  it.each(["actor", "organization"])(
    "rejects %s deactivation during commit and rolls back",
    async (target) => {
      db.beforeCommit = () => {
        db.save(
          target === "actor"
            ? profile(manager, { active: false })
            : org({ active: false, version: 2 }),
        );
      };
      await expect(create()).rejects.toMatchObject({ statusCode: 403 });
      expect(all("AUDIT")).toHaveLength(0);
      expect(all("IDEMPOTENCY")).toHaveLength(0);
      expect(all("REQUIREMENT")).toHaveLength(1);
    },
  );
  it.each(["AccessDeniedException", "ThrottlingException"])(
    "rolls back after persistent %s with bounded retry",
    async (name) => {
      const before = structuredClone([...db.records]);
      db.failure = Object.assign(new Error("private"), { name });
      await expect(create()).rejects.toThrow();
      expect([...db.records]).toEqual(before);
      expect(
        db.calls.filter((call) => call instanceof TransactWriteCommand),
      ).toHaveLength(name === "ThrottlingException" ? 2 : 1);
    },
  );
});
describe("dynamic targets and immutable commitment counters", () => {
  it("rejects a target change whose derived overcommitment would exceed safe integers", async () => {
    db.save(
      record({
        requestedQty: 1000,
        activeAllocatedQty: Number.MAX_SAFE_INTEGER,
        deliveredQty: 1000,
        status: "FULFILLED",
      }),
    );
    await expect(
      update({ expectedVersion: 1, requestedQty: 0 }),
    ).rejects.toMatchObject({ statusCode: 409, code: "QUANTITY_MISMATCH" });
    expect(all("AUDIT")).toHaveLength(0);
  });
  it.each([
    [80, 70, 50, 0],
    [40, 30, 10, 0],
    [5, 0, 0, 25],
    [0, 0, 0, 30],
  ])(
    "updates target to %s without changing allocated/delivered or inventory",
    async (
      requestedQty,
      remainingToDeliver,
      unallocatedNeed,
      overcommittedQty,
    ) => {
      const result = await update({ expectedVersion: 1, requestedQty });
      expect(result.data).toMatchObject({
        requestedQty,
        activeAllocatedQty: 20,
        deliveredQty: 10,
        remainingToDeliver,
        unallocatedNeed,
        overcommittedQty,
        version: 2,
      });
      const transaction = db.calls.find(
        (call) => call instanceof TransactWriteCommand,
      ) as TransactWriteCommand;
      expect(transaction.input.TransactItems).toHaveLength(5);
      expect(JSON.stringify(db.calls)).not.toMatch(/#INV|#DEL/);
      expect(all("REQUIREMENT")[0]).not.toHaveProperty("expectedVersion");
    },
  );
  it.each([{ urgency: "HIGH" }, { reason: "Reassessed" }, { reason: "" }])(
    "preserves omitted values for %j",
    async (changes) => {
      const result = await update({ expectedVersion: 1, ...changes });
      expect(result.data.requestedQty).toBe(60);
      expect(result.data.urgency).toBe(
        "urgency" in changes ? "HIGH" : "CRITICAL",
      );
      expect(result.data.reason).toBe(
        "reason" in changes ? changes.reason || undefined : body.reason,
      );
      if ("reason" in changes && changes.reason === "")
        expect(all("REQUIREMENT")[0]).not.toHaveProperty("reason");
    },
  );
  it.each([
    {},
    { expectedVersion: 1 },
    { expectedVersion: 0, requestedQty: 1 },
    { expectedVersion: 1, requestedQty: -1 },
    { expectedVersion: 1, requestedQty: 1001 },
    { expectedVersion: 1, requestedQty: 0.5 },
    { expectedVersion: 1, category: "JACKET" },
    { expectedVersion: 1, shelterId: "other" },
    { expectedVersion: 1, campaignId: "other" },
    { expectedVersion: 1, activeAllocatedQty: 0 },
    { expectedVersion: 1, deliveredQty: 0 },
    { expectedVersion: 1, status: "CANCELLED" },
    { expectedVersion: 1, reason: "x".repeat(501) },
  ])("rejects invalid or immutable updates %j", async (payload) => {
    await expect(update(payload)).rejects.toMatchObject({ statusCode: 400 });
    expect(all("AUDIT")).toHaveLength(0);
  });
  it("reopens withdrawn and fulfilled requirements using preserved counters", async () => {
    await update({ expectedVersion: 1, requestedQty: 0 });
    const reopened = await update(
      { expectedVersion: 2, requestedQty: 80 },
      key2,
    );
    expect(reopened.data).toMatchObject({
      status: "PARTIALLY_FULFILLED",
      unallocatedNeed: 50,
      deliveredQty: 10,
      activeAllocatedQty: 20,
    });
    db.save(record({ requestedQty: 10, status: "FULFILLED" }));
    expect(
      (
        await update(
          { expectedVersion: 1, requestedQty: 20 },
          crypto.randomUUID(),
        )
      ).data.status,
    ).toBe("PARTIALLY_FULFILLED");
  });
  it("replays an update before rejecting its old expected version and rechecks current authorization", async () => {
    const payload = { expectedVersion: 1, requestedQty: 0 };
    const first = await update(payload);
    expect(await update(payload)).toEqual(first);
    await expect(update({ ...payload, requestedQty: 1 })).rejects.toMatchObject(
      { code: "IDEMPOTENCY_KEY_REUSED" },
    );
    db.save(profile(manager, { active: false }));
    await expect(update(payload)).rejects.toMatchObject({ statusCode: 403 });
  });
  it("allows exactly one of two different concurrent updates", async () => {
    const results = await Promise.allSettled([
      update({ expectedVersion: 1, requestedQty: 40 }),
      update({ expectedVersion: 1, requestedQty: 80 }, key2),
    ]);
    expect(
      results.filter((result) => result.status === "fulfilled"),
    ).toHaveLength(1);
    expect(all("AUDIT")).toHaveLength(1);
    expect(all("IDEMPOTENCY")).toHaveLength(1);
    await expect(
      update({ expectedVersion: 1, urgency: "HIGH" }, crypto.randomUUID()),
    ).rejects.toMatchObject({ code: "STALE_VERSION" });
  });
  it("cannot overwrite a concurrent delivery counter/version change", async () => {
    db.beforeCommit = () => {
      db.save(record({ activeAllocatedQty: 10, deliveredQty: 20, version: 2 }));
    };
    await expect(
      update({ expectedVersion: 1, requestedQty: 40 }),
    ).rejects.toMatchObject({ code: "STALE_VERSION" });
    expect(all("REQUIREMENT")[0]).toMatchObject({
      requestedQty: 60,
      activeAllocatedQty: 10,
      deliveredQty: 20,
      version: 2,
    });
    expect(all("AUDIT")).toHaveLength(0);
  });
  it("guards observed counters even if a future writer forgets to increment version", async () => {
    db.beforeCommit = () => {
      db.save(record({ activeAllocatedQty: 21 }));
    };
    await expect(
      update({ expectedVersion: 1, requestedQty: 40 }),
    ).rejects.toMatchObject({ code: "STALE_VERSION" });
    expect(all("AUDIT")).toHaveLength(0);
  });
});
describe("scoped reads, filters, pagination and protected HTTP routes", () => {
  it("returns projected own records and admin campaign records with category/status filtering", async () => {
    db.save(record({ SK: "req-b", id: "req-b", shelterId: "shelter-b" }));
    expect((await listRequirements(manager, { limit: 25 })).data).toHaveLength(
      1,
    );
    expect(
      (
        await listRequirements(admin, {
          limit: 25,
          category: "BLANKET",
          status: "PARTIALLY_FULFILLED",
        })
      ).data,
    ).toHaveLength(2);
    expect((await getRequirement(admin, "req-b")).shelterId).toBe("shelter-b");
    await expect(getRequirement(manager, "req-b")).rejects.toMatchObject({
      statusCode: 404,
    });
    await expect(getRequirement(manager, "absent")).rejects.toMatchObject({
      statusCode: 404,
    });
    await expect(
      getRequirement({ ...admin, campaignId: "other" }, "req-a"),
    ).rejects.toMatchObject({ statusCode: 403 });
    await expect(
      updateRequirement(
        manager,
        "req-b",
        { expectedVersion: 1, requestedQty: 1 },
        key,
        "r",
      ),
    ).rejects.toMatchObject({ statusCode: 404 });
  });
  it("continues filtered-empty pages and rejects cross-user/role/filter/malformed cursors", async () => {
    db.queryResult = {
      Items: [],
      LastEvaluatedKey: { PK: `CAMP#${campaignId}#REQ`, SK: "req-a" },
    };
    const page = await listRequirements(manager, { limit: 1 });
    expect(page.data).toEqual([]);
    expect(page.nextCursor).toBeTruthy();
    db.queryResult = { Items: [] };
    expect(
      (await listRequirements(manager, { limit: 1, cursor: page.nextCursor! }))
        .nextCursor,
    ).toBeNull();
    for (const [actor, filters] of [
      [admin, {}],
      [manager, { category: "SOCKS" }],
      [{ ...manager, userId: "other-sub" }, {}],
    ] as const)
      await expect(
        listRequirements(actor, {
          limit: 25,
          cursor: page.nextCursor!,
          ...filters,
        }),
      ).rejects.toMatchObject({ statusCode: 400 });
    await expect(
      listRequirements(manager, { limit: 25, cursor: "invalid" }),
    ).rejects.toMatchObject({ statusCode: 400 });
    expect(
      db.calls
        .filter((call) => call instanceof QueryCommand)
        .every((call) => (call as QueryCommand).input.ConsistentRead),
    ).toBe(true);
  });
  it("maps all four routes and rejects invalid list parameters, wrong roles and unsupported methods", async () => {
    const invoke = async (
      routeKey: string,
      actor: Actor = manager,
      extra = {},
    ) =>
      lambdaHandler(
        {
          routeKey,
          rawQueryString: "",
          headers: {
            "content-type": "application/json",
            "idempotency-key": key,
          },
          pathParameters: { id: "req-a" },
          body: JSON.stringify(body),
          requestContext: {
            requestId: "unit-request",
            authorizer: {
              jwt: { claims: { sub: actor.userId, token_use: "access" } },
            },
          },
          ...extra,
        } as unknown as APIGatewayProxyEventV2WithJWTAuthorizer,
        {} as Context,
        () => {},
      ) as Promise<APIGatewayProxyStructuredResultV2>;
    expect((await invoke("POST /requirements")).statusCode).toBe(201);
    expect((await invoke("GET /requirements")).statusCode).toBe(200);
    expect((await invoke("GET /requirements/{id}", admin)).statusCode).toBe(
      200,
    );
    expect(
      (
        await invoke("PATCH /requirements/{id}", manager, {
          body: JSON.stringify({ expectedVersion: 1, requestedQty: 0 }),
        })
      ).statusCode,
    ).toBe(200);
    expect((await invoke("PATCH /requirements/{id}", admin)).statusCode).toBe(
      403,
    );
    for (const rawQueryString of [
      "limit=51",
      "shelterId=other",
      "category=BLANKET&category=SOCKS",
      "status=INVALID",
    ])
      expect(
        (await invoke("GET /requirements", manager, { rawQueryString }))
          .statusCode,
      ).toBe(400);
    expect((await invoke("DELETE /requirements/{id}")).statusCode).toBe(404);
    expect(console.error).not.toHaveBeenCalled();
  });
});
