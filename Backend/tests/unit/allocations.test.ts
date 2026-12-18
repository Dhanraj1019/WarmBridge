import {
  GetCommand,
  QueryCommand,
  TransactWriteCommand,
} from "@aws-sdk/lib-dynamodb";
import type {
  APIGatewayProxyEventV2WithJWTAuthorizer,
  APIGatewayProxyStructuredResultV2,
  Context,
} from "aws-lambda";
import { beforeEach, describe, expect, it, vi } from "vitest";
import {
  memoryDatabase,
  type MemoryDatabase,
} from "../helpers/memory-dynamodb.js";
import {
  admin,
  campaignId,
  confirmation,
  key,
  key2,
  org,
  profile,
  requirement,
  stock,
} from "../helpers/allocation-fixtures.js";
import {
  cancelDelivery,
  confirmAllocation,
  generateAllocations,
} from "../../src/services/allocation.service.js";
import { listAllocations } from "../../src/repositories/delivery.repository.js";
import { confirmAllocationSchema } from "../../src/schemas/delivery.js";
import { lambdaHandler as operations } from "../../src/handlers/operations.js";
import { lambdaHandler as deliveries } from "../../src/handlers/deliveries.js";
import type { Actor } from "../../src/types/profile.js";
const { send } = vi.hoisted(() => ({ send: vi.fn() }));
vi.mock("../../src/config/dynamodb.js", () => ({ documentClient: { send } }));
let db: MemoryDatabase;
const all = (type: string) =>
  [...db.records.values()].filter((row) => row.entityType === type);
const confirm = (
  raw: unknown = confirmation,
  actionKey: string | undefined = key,
  actor: Actor = admin,
) => confirmAllocation(actor, raw, actionKey, "test-request");
const cancel = (
  id: string,
  raw: unknown = { expectedVersion: 1 },
  actionKey: string | undefined = key2,
) => cancelDelivery(admin, id, raw, actionKey, "test-request");
const saveChange = (type: string, changes: Record<string, unknown>) =>
  db.save({ ...all(type)[0]!, ...changes });
beforeEach(() => {
  vi.stubEnv("TABLE_NAME", "mock-table");
  vi.stubEnv("CAMPAIGN_ID", campaignId);
  db = memoryDatabase();
  [
    profile(),
    org(),
    org("shelter-a", "SHELTER"),
    stock(),
    requirement(),
  ].forEach(db.save);
  send.mockReset().mockImplementation(db.send);
  vi.spyOn(console, "error").mockImplementation(() => {});
});
describe("read-only complete bounded previews", () => {
  it("keeps proposals confirmable when aggregate stock and unallocated demand exceed 1000, using one combined delivery through cancellation", async () => {
    db.save(stock("centre-a", { available: 2400, receivedTotal: 2400 }));
    db.save(stock("centre-b", { available: 1200, receivedTotal: 1200 }));
    db.save(org("centre-b"));
    db.save(requirement("req-a", { requestedQty: 1000 }));
    db.save(requirement("req-b", { requestedQty: 1000 }));
    db.save(requirement("req-c", { requestedQty: 400 }));
    const before = structuredClone([...db.records.values()]);

    const plan = await generateAllocations(admin, {});
    expect(plan.proposals.map((proposal) => proposal.quantity)).toEqual([
      1000, 1000, 400,
    ]);
    expect(plan.remainingUnallocated).toEqual([]);
    const bodies = plan.proposals.map((proposal) =>
      confirmAllocationSchema.parse({
        centreId: proposal.centreId,
        requirementId: proposal.requirementId,
        quantity: proposal.quantity,
        expectedInventoryVersion: proposal.expectedInventoryVersion,
        expectedRequirementVersion: proposal.expectedRequirementVersion,
      }),
    );
    expect([...db.records.values()]).toEqual(before);

    const result = await confirm(bodies[0]);
    expect(result.data).toMatchObject({ quantity: 1000, state: "AVAILABLE" });
    expect(all("DELIVERY")).toHaveLength(1);
    expect(all("DELIVERY")[0]).toMatchObject({
      PK: `CAMP#${campaignId}#DEL`,
      SK: result.data.id,
    });
    // Sharing an old inventory version cannot bypass a new confirmation's checks.
    await expect(confirm(bodies[1], key2)).rejects.toMatchObject({
      code: "STALE_VERSION",
    });
    await cancel(result.data.id);
    expect(all("DELIVERY")).toHaveLength(1);
    expect(all("DELIVERY")[0]).toMatchObject({
      SK: result.data.id,
      state: "CANCELLED",
      quantity: 1000,
    });
    expect(
      all("INVENTORY").map(({ available, reserved }) => ({
        available,
        reserved,
      })),
    ).toEqual([
      { available: 2400, reserved: 0 },
      { available: 1200, reserved: 0 },
    ]);
    expect(
      all("REQUIREMENT").every((row) => row.activeAllocatedQty === 0),
    ).toBe(true);
    expect(all("AUDIT")).toHaveLength(2);
  });
  it("rejects an oversized individual stored requirement before preview or confirmation can write", async () => {
    db.save(stock("centre-a", { available: 2400, receivedTotal: 2400 }));
    // Bypass only the test fixture's parser to represent a corrupt stored item.
    db.save({ ...requirement(), requestedQty: 1001 });
    const before = structuredClone([...db.records.values()]);
    await expect(generateAllocations(admin, {})).rejects.toThrow(
      "Database operation failed.",
    );
    await expect(confirm({ ...confirmation, quantity: 1000 })).rejects.toThrow(
      "Database operation failed.",
    );
    expect(db.calls.some((call) => call instanceof TransactWriteCommand)).toBe(
      false,
    );
    expect([...db.records.values()]).toEqual(before);
  });
  it("returns approved proposals and unmet demand without writes, scans or N+1 reads", async () => {
    const before = structuredClone([...db.records.values()]);
    const plan = await generateAllocations(admin, {});
    expect(plan.proposals[0]).toMatchObject({
      ...confirmation,
      quantity: 60,
      shelterId: "shelter-a",
      distanceKm: null,
      unit: "blanket",
    });
    expect(plan.remainingUnallocated[0]?.quantity).toBe(20);
    expect([...db.records.values()]).toEqual(before);
    expect(db.calls.filter((c) => c instanceof QueryCommand)).toHaveLength(3);
    expect(db.calls.filter((c) => c instanceof GetCommand)).toHaveLength(1);
    expect(
      db.calls.every(
        (c) => c instanceof GetCommand || c instanceof QueryCommand,
      ),
    ).toBe(true);
  });
  it("reads every page and accepts exactly 2000 records", async () => {
    for (let i = 0; i < 1998; i++) db.save(org(`other-${i}`));
    const result = await generateAllocations(admin, {});
    expect(result.proposals).toHaveLength(1);
    expect(
      db.calls.filter(
        (c) =>
          c instanceof QueryCommand &&
          c.input.ExpressionAttributeValues?.[":pk"] ===
            `CAMP#${campaignId}#ORG`,
      ),
    ).toHaveLength(40);
    expect(
      db.calls
        .filter((c) => c instanceof QueryCommand)
        .every(
          (c) =>
            c.input.Limit! <= 50 &&
            c.input.ConsistentRead &&
            !c.input.FilterExpression,
        ),
    ).toBe(true);
  });
  it("rejects overflow without a silently truncated plan", async () => {
    for (let i = 0; i < 1999; i++) db.save(org(`other-${i}`));
    await expect(
      generateAllocations(admin, { category: "BLANKET" }),
    ).rejects.toMatchObject({
      statusCode: 413,
      code: "PROCESSING_LIMIT_EXCEEDED",
    });
    expect(all("DELIVERY")).toHaveLength(0);
  });
  it.each([
    { category: "FOOD" },
    { category: "BLANKET", quantity: 1 },
    { campaignId: "other" },
  ])("rejects preview payload %j", async (raw) =>
    expect(generateAllocations(admin, raw)).rejects.toMatchObject({
      statusCode: 400,
    }),
  );
  it("rejects corrupt stored inputs and repeated cursors", async () => {
    db.queryResult = { Items: [{ ...stock(), available: -1 }] };
    await expect(generateAllocations(admin, {})).rejects.toThrow(
      "Database operation failed.",
    );
    db.queryResult = {
      Items: [],
      LastEvaluatedKey: {
        PK: `CAMP#${campaignId}#INV`,
        SK: "centre-a#BLANKET",
      },
    };
    await expect(generateAllocations(admin, {})).rejects.toThrow(
      "Database operation failed.",
    );
  });
});
describe("atomic confirmation", () => {
  it("creates exactly one combined AVAILABLE task and conserves stock in an eight-item transaction", async () => {
    const result = await confirm();
    expect(result).toMatchObject({
      statusCode: 201,
      data: {
        ...{
          centreId: "centre-a",
          shelterId: "shelter-a",
          requirementId: "req-a",
          category: "BLANKET",
          unit: "blanket",
          quantity: 40,
          state: "AVAILABLE",
          version: 1,
        },
      },
    });
    expect(result.data).not.toHaveProperty("volunteerId");
    expect(JSON.stringify(result.data)).not.toMatch(
      /"PK"|"SK"|campaignId|entityType/,
    );
    expect(all("INVENTORY")[0]).toMatchObject({
      available: 20,
      reserved: 40,
      receivedTotal: 60,
      inTransit: 0,
      deliveredTotal: 0,
      version: 2,
    });
    expect(all("REQUIREMENT")[0]).toMatchObject({
      requestedQty: 80,
      activeAllocatedQty: 40,
      deliveredQty: 0,
      status: "OPEN",
      version: 2,
    });
    expect(all("DELIVERY")[0]).toMatchObject({
      PK: `CAMP#${campaignId}#DEL`,
      SK: result.data.id,
    });
    expect(all("AUDIT")[0]).toMatchObject({
      action: "ALLOCATION_CONFIRMED",
      entityId: result.data.id,
    });
    expect(all("IDEMPOTENCY")).toHaveLength(1);
    expect(
      (
        db.calls.find(
          (c) => c instanceof TransactWriteCommand,
        ) as TransactWriteCommand
      ).input.TransactItems,
    ).toHaveLength(8);
    expect(
      db.calls
        .filter((c) => c instanceof GetCommand)
        .every((c) => c.input.ConsistentRead),
    ).toBe(true);
  });
  it.each([0, -1, 1.5, 1001, "40", null])(
    "rejects invalid quantity %j",
    async (quantity) =>
      expect(confirm({ ...confirmation, quantity })).rejects.toMatchObject({
        statusCode: 400,
      }),
  );
  it.each([1, 1000])(
    "accepts inclusive quantity boundary %s",
    async (quantity) => {
      db.save(stock("centre-a", { available: 1000, receivedTotal: 1000 }));
      db.save(requirement("req-a", { requestedQty: 1000 }));
      expect((await confirm({ ...confirmation, quantity })).data.quantity).toBe(
        quantity,
      );
    },
  );
  it.each([
    { category: "BLANKET" },
    { campaignId },
    { shelterId: "shelter-a" },
    { expectedInventoryVersion: 0 },
    { expectedRequirementVersion: 1.1 },
    { centreId: "invalid#id" },
  ])("enforces strict contract %j", async (changes) =>
    expect(confirm({ ...confirmation, ...changes })).rejects.toMatchObject({
      statusCode: 400,
    }),
  );
  it("requires persistent idempotency header", async () =>
    expect(
      confirmAllocation(admin, confirmation, undefined, "r"),
    ).rejects.toMatchObject({ statusCode: 400 }));
  it.each([
    "stock-version",
    "need-version",
    "stock",
    "need",
    "withdrawn",
    "inactive-centre",
    "inactive-shelter",
    "wrong-org-type",
    "cross-campaign-profile",
  ])("rejects authoritative %s", async (kind) => {
    if (kind === "stock-version") saveChange("INVENTORY", { version: 2 });
    if (kind === "need-version") saveChange("REQUIREMENT", { version: 2 });
    if (kind === "stock")
      db.save(stock("centre-a", { available: 20, receivedTotal: 20 }));
    if (kind === "need") db.save(requirement("req-a", { requestedQty: 20 }));
    if (kind === "withdrawn")
      db.save(requirement("req-a", { requestedQty: 0 }));
    if (kind === "inactive-centre")
      db.save(org("centre-a", "CENTRE", { active: false }));
    if (kind === "inactive-shelter")
      db.save(org("shelter-a", "SHELTER", { active: false }));
    if (kind === "wrong-org-type") db.save(org("centre-a", "SHELTER"));
    if (kind === "cross-campaign-profile")
      db.save(profile({ campaignId: "other" }));
    if (kind === "cross-campaign-profile")
      await expect(confirm()).rejects.toThrow(
        "Stored profile is not authorized.",
      );
    else
      await expect(confirm()).rejects.toMatchObject({
        statusCode:
          kind.includes("inactive") || kind.includes("org-type") ? 403 : 409,
      });
    expect(all("AUDIT")).toHaveLength(0);
    expect(all("DELIVERY")).toHaveLength(0);
  });
  it("replays original result before stale versions and rejects changed-payload reuse", async () => {
    const first = await confirm();
    expect(await confirm()).toEqual(first);
    await expect(
      confirm({ ...confirmation, quantity: 39 }),
    ).rejects.toMatchObject({ code: "IDEMPOTENCY_KEY_REUSED" });
    expect(all("DELIVERY")).toHaveLength(1);
    expect(all("INVENTORY")[0]?.reserved).toBe(40);
    db.save(profile({ active: false }));
    await expect(confirm()).rejects.toMatchObject({ statusCode: 403 });
  });
  it("same-key concurrent confirmations reserve once and both replay the same task", async () => {
    const [a, b] = await Promise.all([confirm(), confirm()]);
    expect(a).toEqual(b);
    expect(all("DELIVERY")).toHaveLength(1);
    expect(all("INVENTORY")[0]?.reserved).toBe(40);
  });
  it("different keys competing for stock and need commit once", async () => {
    const results = await Promise.allSettled([
      confirm(),
      confirm(confirmation, key2),
    ]);
    expect(results.filter((r) => r.status === "fulfilled")).toHaveLength(1);
    expect(all("DELIVERY")).toHaveLength(1);
    expect(all("AUDIT")).toHaveLength(1);
  });
  it.each([
    "stock",
    "need",
    "requirement-revision",
    "actor",
    "centre",
    "shelter",
  ])(
    "fences %s changed immediately before commit with no partial mutation",
    async (kind) => {
      db.beforeCommit = () => {
        db.beforeCommit = undefined;
        if (kind === "stock")
          db.save(
            stock("centre-a", { available: 10, reserved: 50, version: 2 }),
          );
        if (kind === "need")
          db.save(requirement("req-a", { activeAllocatedQty: 70, version: 2 }));
        if (kind === "requirement-revision")
          db.save(requirement("req-a", { requestedQty: 10, version: 2 }));
        if (kind === "actor") db.save(profile({ active: false, version: 2 }));
        if (kind === "centre")
          db.save(org("centre-a", "CENTRE", { active: false, version: 2 }));
        if (kind === "shelter")
          db.save(org("shelter-a", "SHELTER", { active: false, version: 2 }));
      };
      await expect(confirm()).rejects.toMatchObject({
        statusCode: ["actor", "centre", "shelter"].includes(kind) ? 403 : 409,
      });
      expect(all("DELIVERY")).toHaveLength(0);
      expect(all("AUDIT")).toHaveLength(0);
      expect(all("IDEMPOTENCY")).toHaveLength(0);
      if (kind !== "stock")
        expect(all("INVENTORY")[0]).toMatchObject({
          available: 60,
          reserved: 0,
          version: 1,
        });
    },
  );
  it("bounded retry rereads state after transient conflict", async () => {
    let attempts = 0;
    db.beforeCommit = () => {
      attempts++;
      db.failure =
        attempts === 1
          ? Object.assign(Error("private"), {
              name: "TransactionConflictException",
            })
          : undefined;
    };
    expect((await confirm()).statusCode).toBe(201);
    expect(attempts).toBe(2);
  });
  it("does not expose SDK details or leave writes on failure", async () => {
    db.failure = Object.assign(Error("private account details"), {
      name: "AccessDeniedException",
    });
    await expect(confirm()).rejects.toThrow("Database operation failed.");
    expect(all("DELIVERY")).toHaveLength(0);
    expect(all("AUDIT")).toHaveLength(0);
  });
  it("recovers a committed result after the transaction response is lost", async () => {
    db.afterCommit = () => {
      db.afterCommit = undefined;
      throw Object.assign(Error("connection lost"), { name: "TimeoutError" });
    };
    const result = await confirm();
    expect(result.data.state).toBe("AVAILABLE");
    expect(all("DELIVERY")).toHaveLength(1);
    expect(all("AUDIT")).toHaveLength(1);
    expect(all("INVENTORY")[0]?.reserved).toBe(40);
  });
  it("bounds transient retries and leaves no audit or partial reservation on exhaustion", async () => {
    db.failure = Object.assign(Error("private throttling details"), {
      name: "ThrottlingException",
    });
    await expect(confirm()).rejects.toMatchObject({ statusCode: 503 });
    expect(
      db.calls.filter((call) => call instanceof TransactWriteCommand),
    ).toHaveLength(2);
    expect(all("DELIVERY")).toHaveLength(0);
    expect(all("AUDIT")).toHaveLength(0);
    expect(all("INVENTORY")[0]?.reserved).toBe(0);
  });
});
describe("administrative stock release", () => {
  it("atomically restores stock, commitments and task state, with replay once", async () => {
    const allocated = await confirm();
    const result = await cancel(allocated.data.id);
    expect(result.data).toMatchObject({
      state: "CANCELLED",
      version: 2,
      quantity: 40,
    });
    expect(all("INVENTORY")[0]).toMatchObject({
      available: 60,
      reserved: 0,
      receivedTotal: 60,
      version: 3,
    });
    expect(all("REQUIREMENT")[0]).toMatchObject({
      requestedQty: 80,
      activeAllocatedQty: 0,
      deliveredQty: 0,
      version: 3,
    });
    expect(await cancel(allocated.data.id)).toEqual(result);
    await expect(
      cancel(
        allocated.data.id,
        { expectedVersion: 2 },
        "00000000-0000-4000-8000-000000000003",
      ),
    ).rejects.toMatchObject({ code: "INVALID_TRANSITION" });
    expect(all("AUDIT")).toHaveLength(2);
    expect(all("AUDIT")[1]?.action).toBe("DELIVERY_CANCELLED");
  });
  it("same-key concurrent cancellation releases once", async () => {
    const { data } = await confirm();
    const [a, b] = await Promise.all([cancel(data.id), cancel(data.id)]);
    expect(a).toEqual(b);
    expect(all("INVENTORY")[0]?.available).toBe(60);
    expect(all("AUDIT")).toHaveLength(2);
  });
  it("different keys concurrently cancelling cannot release twice", async () => {
    const { data } = await confirm();
    const results = await Promise.allSettled([
      cancel(data.id),
      cancel(
        data.id,
        { expectedVersion: 1 },
        "00000000-0000-4000-8000-000000000003",
      ),
    ]);
    expect(
      results.filter((result) => result.status === "fulfilled"),
    ).toHaveLength(1);
    expect(all("INVENTORY")[0]).toMatchObject({ available: 60, reserved: 0 });
    expect(all("AUDIT")).toHaveLength(2);
  });
  it("rolls back cancellation when the dependency rejects the transaction", async () => {
    const { data } = await confirm();
    db.failure = Object.assign(Error("private"), {
      name: "AccessDeniedException",
    });
    await expect(cancel(data.id)).rejects.toThrow("Database operation failed.");
    expect(all("DELIVERY")[0]?.state).toBe("AVAILABLE");
    expect(all("INVENTORY")[0]).toMatchObject({ available: 20, reserved: 40 });
    expect(all("REQUIREMENT")[0]?.activeAllocatedQty).toBe(40);
    expect(all("AUDIT")).toHaveLength(1);
    expect(all("IDEMPOTENCY")).toHaveLength(1);
  });
  it("releases for inactive organizations and preserves withdrawn target and delivered counters", async () => {
    const { data } = await confirm();
    db.save(org("centre-a", "CENTRE", { active: false, version: 2 }));
    db.save(org("shelter-a", "SHELTER", { active: false, version: 2 }));
    db.save(
      requirement("req-a", {
        requestedQty: 0,
        activeAllocatedQty: 40,
        deliveredQty: 10,
        version: 3,
      }),
    );
    await cancel(data.id);
    expect(all("REQUIREMENT")[0]).toMatchObject({
      requestedQty: 0,
      activeAllocatedQty: 0,
      deliveredQty: 10,
      status: "CANCELLED",
      version: 4,
    });
  });
  it.each([
    "ASSIGNED",
    "IN_TRANSIT",
    "AWAITING_VERIFICATION",
    "VERIFIED",
    "CANCELLED",
    "claimed",
  ])("rejects %s", async (state) => {
    const { data } = await confirm();
    saveChange(
      "DELIVERY",
      state === "claimed" ? { volunteerId: "opaque-volunteer" } : { state },
    );
    await expect(cancel(data.id)).rejects.toMatchObject({
      code: "INVALID_TRANSITION",
    });
    expect(all("INVENTORY")[0]?.reserved).toBe(40);
    expect(all("AUDIT")).toHaveLength(1);
  });
  it.each([
    "state",
    "claimed",
    "requirement-revision",
    "stock",
    "actor",
    "centre",
    "shelter",
  ])("fences %s cancellation race and rolls back release", async (kind) => {
    const { data } = await confirm();
    db.beforeCommit = () => {
      db.beforeCommit = undefined;
      if (kind === "state")
        saveChange("DELIVERY", { state: "ASSIGNED", version: 2 });
      if (kind === "claimed")
        saveChange("DELIVERY", { volunteerId: "opaque-volunteer" });
      if (kind === "requirement-revision")
        db.save(
          requirement("req-a", {
            requestedQty: 5,
            activeAllocatedQty: 40,
            version: 3,
          }),
        );
      if (kind === "stock")
        db.save(stock("centre-a", { available: 30, reserved: 30, version: 3 }));
      if (kind === "actor") db.save(profile({ active: false, version: 2 }));
      if (kind === "centre")
        db.save(org("centre-a", "CENTRE", { active: false, version: 2 }));
      if (kind === "shelter")
        db.save(org("shelter-a", "SHELTER", { active: false, version: 2 }));
    };
    await expect(cancel(data.id)).rejects.toMatchObject({
      statusCode: kind === "actor" ? 403 : 409,
    });
    expect(all("AUDIT")).toHaveLength(1);
    expect(all("IDEMPOTENCY")).toHaveLength(1);
    if (kind !== "stock")
      expect(all("INVENTORY")[0]).toMatchObject({
        available: 20,
        reserved: 40,
      });
  });
  it.each(["reserved", "allocated"])(
    "rejects insufficient %s without negative counters",
    async (kind) => {
      const { data } = await confirm();
      if (kind === "reserved")
        db.save(stock("centre-a", { available: 30, reserved: 30, version: 3 }));
      else
        db.save(requirement("req-a", { activeAllocatedQty: 30, version: 3 }));
      await expect(cancel(data.id)).rejects.toMatchObject({
        code: "QUANTITY_MISMATCH",
      });
      expect(all("DELIVERY")[0]?.state).toBe("AVAILABLE");
    },
  );
  it("strict cancellation body, stale version and changed key payload are rejected", async () => {
    const { data } = await confirm();
    await expect(
      cancel(data.id, { expectedVersion: 1, quantity: 1 }),
    ).rejects.toMatchObject({ statusCode: 400 });
    await expect(cancel(data.id, { expectedVersion: 2 })).rejects.toMatchObject(
      { code: "STALE_VERSION" },
    );
    await cancel(data.id);
    await expect(cancel(data.id, { expectedVersion: 2 })).rejects.toMatchObject(
      { code: "IDEMPOTENCY_KEY_REUSED" },
    );
  });
});
describe("protected routes and allocation history", () => {
  async function invoke(routeKey: string, extra = {}) {
    const handler = routeKey.includes("deliveries") ? deliveries : operations;
    return handler(
      {
        routeKey,
        headers: { "content-type": "application/json", "idempotency-key": key },
        rawQueryString: "",
        body: JSON.stringify(confirmation),
        requestContext: {
          requestId: "test",
          authorizer: {
            jwt: { claims: { sub: admin.userId, token_use: "access" } },
          },
        },
        ...extra,
      } as unknown as APIGatewayProxyEventV2WithJWTAuthorizer,
      {} as Context,
      () => {},
    ) as Promise<APIGatewayProxyStructuredResultV2>;
  }
  it("lists safe combined records with all filters, scoped cursors and bounded evaluated pages", async () => {
    await confirm();
    await confirm(
      {
        ...confirmation,
        quantity: 1,
        expectedInventoryVersion: 2,
        expectedRequirementVersion: 2,
      },
      key2,
    );
    const page = await listAllocations(admin, {
      limit: 1,
      state: "AVAILABLE",
      centreId: "centre-a",
      shelterId: "shelter-a",
      category: "BLANKET",
    });
    expect(page.data).toHaveLength(1);
    expect(page.nextCursor).toBeTruthy();
    const next = await listAllocations(admin, {
      limit: 1,
      state: "AVAILABLE",
      centreId: "centre-a",
      shelterId: "shelter-a",
      category: "BLANKET",
      cursor: page.nextCursor!,
    });
    expect(next.data[0]?.id).not.toBe(page.data[0]?.id);
    expect(next.nextCursor).toBeNull();
    await expect(
      listAllocations(admin, { limit: 25, cursor: page.nextCursor! }),
    ).rejects.toMatchObject({ statusCode: 400 });
    const queries = db.calls.filter((c) => c instanceof QueryCommand);
    expect(
      queries.every(
        (c) =>
          c.input.ExpressionAttributeValues?.[":pk"] ===
            `CAMP#${campaignId}#DEL` &&
          c.input.ConsistentRead &&
          c.input.Limit! <= 50 &&
          c.input.ScanIndexForward !== false,
      ),
    ).toBe(true);
  });
  it("preserves continuation for empty filtered history pages", async () => {
    await confirm();
    await confirm(
      {
        ...confirmation,
        quantity: 1,
        expectedInventoryVersion: 2,
        expectedRequirementVersion: 2,
      },
      key2,
    );
    const page = await listAllocations(admin, { limit: 1, state: "VERIFIED" });
    expect(page.data).toEqual([]);
    expect(page.nextCursor).toBeTruthy();
  });
  it("routes preview, confirmation, listing and cancellation", async () => {
    expect(
      (await invoke("POST /allocations/generate", { body: "{}" })).statusCode,
    ).toBe(200);
    const created = await invoke("POST /allocations/confirm");
    expect(created.statusCode).toBe(201);
    expect((await invoke("GET /allocations")).statusCode).toBe(200);
    expect(
      (
        await invoke("POST /deliveries/{id}/cancel", {
          pathParameters: { id: JSON.parse(created.body!).data.id },
          body: JSON.stringify({ expectedVersion: 1 }),
        })
      ).statusCode,
    ).toBe(200);
    expect((await invoke("GET /inventory")).statusCode).toBe(200);
  });
  it.each([
    "POST /allocations/generate",
    "POST /allocations/confirm",
    "GET /allocations",
    "POST /deliveries/{id}/cancel",
  ])("rejects missing access token and non-admin %s", async (route) => {
    expect(
      (await invoke(route, { requestContext: { requestId: "test" } }))
        .statusCode,
    ).toBe(401);
    db.save(profile({ role: "DONOR" }));
    expect((await invoke(route)).statusCode).toBe(403);
  });
  it.each([
    "limit=51",
    "state=INVALID",
    "category=FOOD",
    "centreId=bad%23id",
    "category=BLANKET&category=SOCKS",
    "status=AVAILABLE",
  ])("rejects invalid query %s", async (rawQueryString) =>
    expect(
      (await invoke("GET /allocations", { rawQueryString })).statusCode,
    ).toBe(400),
  );
  it("rejects inactive and cross-campaign actors at the service boundary", async () => {
    await expect(
      confirm(confirmation, key, { ...admin, active: false }),
    ).rejects.toMatchObject({ statusCode: 403 });
    await expect(
      confirm(confirmation, key, { ...admin, campaignId: "other" }),
    ).rejects.toMatchObject({ statusCode: 403 });
    await expect(
      listAllocations({ ...admin, role: "DONOR" }, { limit: 25 }),
    ).rejects.toMatchObject({ statusCode: 403 });
  });
});
