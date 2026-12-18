import type {
  APIGatewayProxyEventV2WithJWTAuthorizer,
  APIGatewayProxyStructuredResultV2,
  Context,
} from "aws-lambda";
import {
  GetCommand,
  QueryCommand,
  TransactWriteCommand,
} from "@aws-sdk/lib-dynamodb";
import { beforeEach, describe, expect, it, vi } from "vitest";
import {
  memoryDatabase,
  type MemoryDatabase,
} from "../helpers/memory-dynamodb.js";
import {
  receivePledge,
  recordWalkIn,
  cancelPledge,
} from "../../src/services/receipt.service.js";
import {
  getInventory,
  listInventory,
  prepareStockIncrease,
} from "../../src/repositories/inventory.repository.js";
import { inventorySchema } from "../../src/schemas/inventory.js";
import { lambdaHandler as operationsHandler } from "../../src/handlers/operations.js";
import { lambdaHandler as donationsHandler } from "../../src/handlers/donations.js";
import type { Actor } from "../../src/types/profile.js";
const { send } = vi.hoisted(() => ({ send: vi.fn() }));
vi.mock("../../src/config/dynamodb.js", () => ({
  documentClient: { send },
  createDocumentClient: () => ({ send }),
}));
const campaignId = "winter-demo-2026";
const now = "2026-12-18T00:00:00.000Z";
const key = "00000000-0000-4000-8000-000000000001";
const key2 = "00000000-0000-4000-8000-000000000002";
const manager: Actor = {
  userId: "manager-sub",
  displayName: "Demo manager",
  role: "CENTRE_MANAGER",
  organizationId: "centre-a",
  campaignId,
  active: true,
};
const donor: Actor = {
  userId: "donor-sub",
  displayName: "Demo donor",
  role: "DONOR",
  campaignId,
  active: true,
};
const admin: Actor = {
  userId: "admin-sub",
  displayName: "Demo admin",
  role: "ADMIN",
  campaignId,
  active: true,
};
const profile = (actor: Actor, overrides = {}) => ({
  PK: `USER#${actor.userId}`,
  SK: "PROFILE",
  entityType: "PROFILE",
  ...actor,
  version: 1,
  createdAt: now,
  updatedAt: now,
  ...overrides,
});
const org = (id = "centre-a", overrides = {}) => ({
  PK: `CAMP#${campaignId}#ORG`,
  SK: id,
  entityType: "ORGANIZATION",
  id,
  campaignId,
  type: "CENTRE",
  name: "Synthetic centre",
  publicAddress: "Synthetic address",
  active: true,
  version: 1,
  createdAt: now,
  updatedAt: now,
  ...overrides,
});
const pledge = (id = "donation-a", overrides = {}) => ({
  PK: `CAMP#${campaignId}#DONATION`,
  SK: id,
  entityType: "DONATION",
  id,
  campaignId,
  donorId: donor.userId,
  centreId: "centre-a",
  origin: "PLEDGE",
  category: "BLANKET",
  condition: "GOOD",
  pledgedQty: 10,
  receivedQty: 0,
  status: "PLEDGED",
  version: 1,
  createdAt: now,
  updatedAt: now,
  ...overrides,
});
const inventory = (overrides = {}) => ({
  PK: `CAMP#${campaignId}#INV`,
  SK: "centre-a#BLANKET",
  entityType: "INVENTORY",
  campaignId,
  centreId: "centre-a",
  category: "BLANKET",
  receivedTotal: 20,
  available: 10,
  reserved: 3,
  inTransit: 4,
  deliveredTotal: 3,
  version: 4,
  createdAt: now,
  updatedAt: now,
  ...overrides,
});
let db: MemoryDatabase;
const all = (type: string) =>
  [...db.records.values()].filter((record) => record.entityType === type);
const receive = (
  id = "donation-a",
  actualQuantity = 8,
  actionKey = key,
  expectedVersion = 1,
) =>
  receivePledge(
    manager,
    id,
    { actualQuantity, expectedVersion },
    actionKey,
    "request-r",
  );
const cancel = (actionKey = key) =>
  cancelPledge(
    donor,
    "donation-a",
    { expectedVersion: 1 },
    actionKey,
    "request-c",
  );
const walk = (quantity = 5, actionKey = key) =>
  recordWalkIn(
    manager,
    { category: "BLANKET", quantity, condition: "NEW" },
    actionKey,
    "request-w",
  );
const invokeEvent = (routeKey: string, actor = manager, extra = {}) =>
  ({
    routeKey,
    version: "2.0",
    rawQueryString: "",
    headers: { "content-type": "application/json", "idempotency-key": key },
    pathParameters: { id: "donation-a" },
    body: JSON.stringify({ actualQuantity: 8, expectedVersion: 1 }),
    requestContext: {
      requestId: "unit-request",
      authorizer: {
        jwt: { claims: { sub: actor.userId, token_use: "access" } },
      },
    },
    ...extra,
  }) as unknown as APIGatewayProxyEventV2WithJWTAuthorizer;
beforeEach(() => {
  vi.stubEnv("TABLE_NAME", "unit-table");
  vi.stubEnv("CAMPAIGN_ID", campaignId);
  db = memoryDatabase();
  [profile(manager), profile(donor), profile(admin), org(), pledge()].forEach(
    db.save,
  );
  send.mockReset().mockImplementation(db.send);
  vi.spyOn(console, "error").mockImplementation(() => {});
});
describe("physical donation receipt and immutable transitions", () => {
  it.each([8, 10])(
    "receives %i actual units and lazily creates a complete conserved stock row",
    async (quantity) => {
      const result = await receive("donation-a", quantity);
      expect(result).toMatchObject({
        statusCode: 200,
        data: {
          status: "RECEIVED",
          pledgedQty: 10,
          receivedQty: quantity,
          version: 2,
          receivedAt: expect.any(String),
        },
      });
      expect(result.data).not.toHaveProperty("cancelledAt");
      expect(all("INVENTORY")[0]).toMatchObject({
        receivedTotal: quantity,
        available: quantity,
        reserved: 0,
        inTransit: 0,
        deliveredTotal: 0,
        version: 1,
      });
      expect(inventorySchema.safeParse(all("INVENTORY")[0]).success).toBe(true);
      expect(all("AUDIT")).toHaveLength(1);
      expect(all("IDEMPOTENCY")).toHaveLength(1);
      const items = db.calls.find(
        (command) => command instanceof TransactWriteCommand,
      )!.input as { TransactItems: object[] };
      expect(items.TransactItems).toHaveLength(6);
      expect(
        db.calls
          .filter((command) => command instanceof GetCommand)
          .every((command) => (command as GetCommand).input.ConsistentRead),
      ).toBe(true);
    },
  );
  it("increments only received and available, preserving all other counters and original creation time", async () => {
    db.save(inventory());
    await receive();
    expect(all("INVENTORY")[0]).toMatchObject({
      receivedTotal: 28,
      available: 18,
      reserved: 3,
      inTransit: 4,
      deliveredTotal: 3,
      version: 5,
      createdAt: now,
    });
    expect(inventorySchema.safeParse(all("INVENTORY")[0]).success).toBe(true);
  });
  it.each([0, -1, 1.5, 1001, "8"])(
    "rejects invalid received quantity %j without writes",
    async (actualQuantity) => {
      await expect(
        receivePledge(
          manager,
          "donation-a",
          { expectedVersion: 1, actualQuantity },
          key,
          "r",
        ),
      ).rejects.toMatchObject({ statusCode: 400 });
      expect(all("INVENTORY")).toHaveLength(0);
      expect(all("AUDIT")).toHaveLength(0);
    },
  );
  it("rejects over-pledge receipt with walk-in guidance", async () => {
    await expect(receive("donation-a", 11)).rejects.toMatchObject({
      code: "QUANTITY_MISMATCH",
      statusCode: 409,
      message: expect.stringContaining("walk-in"),
    });
    expect(all("IDEMPOTENCY")).toHaveLength(0);
  });
  it.each([
    donor,
    admin,
    { ...manager, active: false },
    { ...manager, campaignId: "other" },
  ])("rejects an unauthorized receipt actor", async (actor) => {
    await expect(
      receivePledge(
        actor,
        "donation-a",
        { expectedVersion: 1, actualQuantity: 8 },
        key,
        "r",
      ),
    ).rejects.toMatchObject({ statusCode: 403 });
    expect(all("INVENTORY")).toHaveLength(0);
  });
  it.each([
    "inactive-profile",
    "inactive-centre",
    "wrong-type",
    "wrong-donation-centre",
    "wrong-donor",
    "wrong-campaign",
    "changed-assignment",
  ])("fails closed for %s", async (kind) => {
    if (kind === "inactive-profile")
      db.save(profile(manager, { active: false }));
    if (kind === "inactive-centre") db.save(org("centre-a", { active: false }));
    if (kind === "wrong-type") db.save(org("centre-a", { type: "SHELTER" }));
    if (kind === "wrong-donation-centre")
      db.save(pledge("donation-a", { centreId: "centre-b" }));
    if (kind === "wrong-campaign")
      db.save(pledge("donation-a", { campaignId: "other" }));
    if (kind === "changed-assignment")
      db.save(profile(manager, { organizationId: "centre-b" }));
    const action =
      kind === "wrong-donor"
        ? cancelPledge(
            { ...donor, userId: manager.userId },
            "donation-a",
            { expectedVersion: 1 },
            key,
            "r",
          )
        : receive();
    await expect(action).rejects.toThrow();
    expect(all("INVENTORY")).toHaveLength(0);
    expect(all("AUDIT")).toHaveLength(0);
  });
  it("returns the original committed receipt for matching retries, even after TTL time", async () => {
    const first = await receive();
    for (const item of db.records.values())
      if (item.entityType === "IDEMPOTENCY") item.expiresAt = 1;
    expect(await receive()).toEqual(first);
    expect(all("INVENTORY")[0]?.receivedTotal).toBe(8);
    expect(all("AUDIT")).toHaveLength(1);
  });
  it("rejects changed payloads with the same key and repeated receipt with a fresh or deleted-TTL key", async () => {
    await receive();
    await expect(receive("donation-a", 9)).rejects.toMatchObject({
      code: "IDEMPOTENCY_KEY_REUSED",
    });
    await expect(receive("donation-a", 8, key2)).rejects.toMatchObject({
      code: "INVALID_TRANSITION",
    });
    for (const [physicalKey, item] of db.records)
      if (item.entityType === "IDEMPOTENCY") db.records.delete(physicalKey);
    await expect(receive()).rejects.toMatchObject({
      code: "INVALID_TRANSITION",
    });
    expect(all("INVENTORY")[0]?.available).toBe(8);
  });
  it("uses the documented stale-version conflict", async () => {
    await expect(receive("donation-a", 8, key, 2)).rejects.toMatchObject({
      code: "STALE_VERSION",
    });
    expect(all("AUDIT")).toHaveLength(0);
  });
  it("deduplicates concurrent identical receipts and permits only one fresh-key transition", async () => {
    const results = await Promise.all([receive(), receive()]);
    expect(results[0]).toEqual(results[1]);
    expect(all("AUDIT")).toHaveLength(1);
    await expect(receive("donation-a", 8, key2)).rejects.toMatchObject({
      statusCode: 409,
    });
  });
  it.each([false, true])(
    "handles competing receipts of separate pledges with existing stock=%s",
    async (existing) => {
      db.save(pledge("donation-b"));
      if (existing) db.save(inventory());
      await Promise.all([receive(), receive("donation-b", 6, key2)]);
      const stock = all("INVENTORY")[0]!;
      expect(stock).toMatchObject({
        receivedTotal: (existing ? 20 : 0) + 14,
        available: (existing ? 10 : 0) + 14,
        version: existing ? 6 : 2,
      });
      expect(inventorySchema.safeParse(stock).success).toBe(true);
      expect(all("AUDIT")).toHaveLength(2);
      expect(all("IDEMPOTENCY")).toHaveLength(2);
    },
  );
  it.each(["AccessDeniedException", "ThrottlingException"])(
    "leaves every record unchanged after persistent %s",
    async (name) => {
      db.save(inventory());
      const before = structuredClone([...db.records]);
      db.failure = Object.assign(new Error("private SDK values"), { name });
      await expect(receive()).rejects.toThrow();
      expect([...db.records]).toEqual(before);
      expect(
        db.calls.filter((command) => command instanceof TransactWriteCommand),
      ).toHaveLength(name === "ThrottlingException" ? 2 : 1);
    },
  );
  it.each(["actor", "organization"])(
    "rechecks %s authorization at commit time",
    async (target) => {
      db.beforeCommit = () => {
        if (target === "actor") db.save(profile(manager, { active: false }));
        else {
          const org = [...db.records.values()].find(
            (record) =>
              record.entityType === "ORGANIZATION" && record.id === "centre-a",
          )!;
          db.save({ ...org, active: false, version: Number(org.version) + 1 });
        }
      };
      await expect(receive()).rejects.toMatchObject({ statusCode: 403 });
      expect(all("AUDIT")).toHaveLength(0);
      expect(all("INVENTORY")).toHaveLength(0);
      expect(all("IDEMPOTENCY")).toHaveLength(0);
    },
  );
});
describe("walk-in receipt and donor cancellation", () => {
  it("creates a received walk-in with no donor or pledge and adds actual stock atomically", async () => {
    const result = await walk();
    expect(result).toMatchObject({
      statusCode: 201,
      data: {
        centreId: "centre-a",
        origin: "WALK_IN",
        status: "RECEIVED",
        pledgedQty: 0,
        receivedQty: 5,
        version: 1,
        receivedAt: expect.any(String),
      },
    });
    const saved = all("DONATION").find((item) => item.id === result.data.id)!;
    expect(saved).not.toHaveProperty("donorId");
    expect(all("INVENTORY")[0]?.available).toBe(5);
    expect(await walk()).toEqual(result);
    expect(all("AUDIT")).toHaveLength(1);
  });
  it.each([
    { category: "FOOD", quantity: 5, condition: "NEW" },
    { category: "BLANKET", quantity: 5, condition: "POOR" },
    {
      category: "BLANKET",
      quantity: 5,
      condition: "NEW",
      centreId: "centre-b",
    },
    { category: "BLANKET", quantity: 5, condition: "NEW", donorId: "caller" },
  ])("rejects invalid or assigned walk-in fields", async (body) => {
    await expect(recordWalkIn(manager, body, key, "r")).rejects.toMatchObject({
      statusCode: 400,
    });
    expect(all("AUDIT")).toHaveLength(0);
  });
  it("cancels only the owning donor's unreceived pledge with no stock operation", async () => {
    db.save(inventory());
    const before = structuredClone(all("INVENTORY"));
    const result = await cancel();
    expect(result).toMatchObject({
      statusCode: 200,
      data: {
        status: "CANCELLED",
        cancelledAt: expect.any(String),
        version: 2,
        receivedQty: 0,
      },
    });
    expect(all("INVENTORY")).toEqual(before);
    expect(await cancel()).toEqual(result);
    const items = (
      db.calls.find(
        (command) => command instanceof TransactWriteCommand,
      ) as TransactWriteCommand
    ).input.TransactItems!;
    expect(items).toHaveLength(4);
    expect(JSON.stringify(items)).not.toContain("#INV");
    expect(
      db.calls
        .filter((command) => command instanceof GetCommand)
        .some((command) =>
          String((command as GetCommand).input.Key?.PK).endsWith("#INV"),
        ),
    ).toBe(false);
  });
  it.each([manager, admin, { ...donor, userId: "other-donor" }])(
    "rejects non-owner cancellation",
    async (actor) => {
      if (actor.userId === "other-donor") db.save(profile(actor));
      await expect(
        cancelPledge(actor, "donation-a", { expectedVersion: 1 }, key, "r"),
      ).rejects.toThrow();
      expect(all("AUDIT")).toHaveLength(0);
    },
  );
  it("rejects cancellation after receipt and preserves historical quantities", async () => {
    await receive();
    await expect(cancel()).rejects.toMatchObject({
      code: "INVALID_TRANSITION",
    });
    expect(all("INVENTORY")[0]?.available).toBe(8);
    expect(all("DONATION")[0]).toMatchObject({
      receivedQty: 8,
      status: "RECEIVED",
      pledgedQty: 10,
    });
  });
  it.each(["RECEIVED", "CANCELLED"])(
    "permits exactly one transition when %s wins a receipt/cancel race",
    async (winner) => {
      let release!: () => void;
      const wait = new Promise<void>((resolve) => {
        release = resolve;
      });
      db.beforeCommit = async (command) => {
        const update = command.input.TransactItems!.find(
          (item) => item.Update?.Key?.PK === `CAMP#${campaignId}#DONATION`,
        )!.Update!;
        if (update.ExpressionAttributeValues![":nextStatus"] !== winner)
          await wait;
      };
      db.afterCommit = () => release();
      const results = await Promise.allSettled([receive(), cancel()]);
      expect(
        results.filter((result) => result.status === "fulfilled"),
      ).toHaveLength(1);
      expect(all("DONATION")[0]?.status).toBe(winner);
      expect(all("AUDIT")).toHaveLength(1);
      expect(all("IDEMPOTENCY")).toHaveLength(1);
      expect(all("INVENTORY")).toHaveLength(winner === "RECEIVED" ? 1 : 0);
    },
  );
  it("scopes idempotency by action, user and donation target", async () => {
    await receive();
    db.save(pledge("donation-b"));
    await receive("donation-b");
    await walk();
    expect(all("IDEMPOTENCY")).toHaveLength(3);
    expect(all("INVENTORY")[0]?.available).toBe(21);
  });
});
describe("conserved inventory, scoped query and HTTP boundaries", () => {
  it.each(["missing-centre", "shelter-a"])(
    "returns a resource error for admin filter %s without treating it as account revocation",
    async (centreId) => {
      if (centreId === "shelter-a") db.save(org(centreId, { type: "SHELTER" }));
      await expect(
        listInventory(admin, { limit: 25, centreId }),
      ).rejects.toMatchObject({ statusCode: 404, code: "NOT_FOUND" });
      expect(db.calls.some((command) => command instanceof QueryCommand)).toBe(
        false,
      );
    },
  );
  it.each([
    { available: -1 },
    { receivedTotal: 19 },
    { receivedTotal: 20.5 },
    { available: Number.MAX_SAFE_INTEGER + 1 },
    { SK: "centre-b#BLANKET" },
  ])("rejects an invalid stock row %j", async (changes) => {
    expect(inventorySchema.safeParse(inventory(changes)).success).toBe(false);
  });
  it("rejects unsafe arithmetic instead of corrupting counters", () => {
    const stock = inventorySchema.parse(
      inventory({
        receivedTotal: Number.MAX_SAFE_INTEGER,
        available: Number.MAX_SAFE_INTEGER,
        reserved: 0,
        inTransit: 0,
        deliveredTotal: 0,
      }),
    );
    expect(() =>
      prepareStockIncrease(stock, "centre-a", "BLANKET", 1, now),
    ).toThrow(expect.objectContaining({ code: "QUANTITY_MISMATCH" }));
  });
  it("looks up stock consistently and validates stored records", async () => {
    db.save(inventory());
    expect((await getInventory("centre-a", "BLANKET"))?.version).toBe(4);
    expect((db.calls[0] as GetCommand).input.ConsistentRead).toBe(true);
    db.save(inventory({ available: -1 }));
    await expect(getInventory("centre-a", "BLANKET")).rejects.toThrow();
  });
  it("queries a manager's assigned prefix and admin's campaign, with only public stock fields", async () => {
    db.save(inventory());
    db.save(org("centre-b"));
    db.save(
      inventory({
        SK: "centre-b#SOCKS",
        centreId: "centre-b",
        category: "SOCKS",
      }),
    );
    const own = await listInventory(manager, { limit: 25 });
    expect(own.data).toHaveLength(1);
    expect(
      (
        db.calls.find(
          (command) => command instanceof QueryCommand,
        ) as QueryCommand
      ).input,
    ).toMatchObject({
      KeyConditionExpression: "PK = :pk AND begins_with(SK, :prefix)",
      ExpressionAttributeValues: { ":prefix": "centre-a#" },
      Limit: 25,
    });
    expect((await listInventory(admin, { limit: 25 })).data).toHaveLength(2);
    expect(
      (
        await listInventory(admin, {
          limit: 25,
          centreId: "centre-b",
          category: "SOCKS",
        })
      ).data[0],
    ).toMatchObject({ centreId: "centre-b", unit: "pair" });
    expect(JSON.stringify(own)).not.toMatch(/"PK"|"SK"|entityType|campaignId/);
  });
  it.each([
    donor,
    { ...manager, active: false },
    { ...admin, campaignId: "other" },
  ])("rejects unauthorized inventory readers", async (actor) => {
    await expect(listInventory(actor, { limit: 25 })).rejects.toMatchObject({
      statusCode: 403,
    });
  });
  it("rejects centre scope broadening and malformed/cross-subject cursors", async () => {
    await expect(
      listInventory(manager, { limit: 25, centreId: "centre-b" }),
    ).rejects.toMatchObject({ statusCode: 403 });
    db.queryResult = {
      Items: [],
      LastEvaluatedKey: {
        PK: `CAMP#${campaignId}#INV`,
        SK: "centre-a#BLANKET",
      },
    };
    const first = await listInventory(manager, { limit: 1 });
    expect(first.data).toEqual([]);
    expect(first.nextCursor).toBeTruthy();
    db.queryResult = { Items: [] };
    expect(
      (await listInventory(manager, { limit: 1, cursor: first.nextCursor! }))
        .nextCursor,
    ).toBeNull();
    await expect(
      listInventory(admin, { limit: 1, cursor: first.nextCursor! }),
    ).rejects.toMatchObject({ statusCode: 400 });
    await expect(
      listInventory(manager, { limit: 25, cursor: "bad-json" }),
    ).rejects.toMatchObject({ statusCode: 400 });
  });
  it("protects HTTP mutations and returns approved response status/envelopes", async () => {
    const receiveResult = (await donationsHandler(
      invokeEvent("POST /donations/{id}/receive"),
      {} as Context,
      () => {},
    )) as APIGatewayProxyStructuredResultV2;
    expect(receiveResult.statusCode).toBe(200);
    expect(JSON.parse(receiveResult.body!).data.receivedQty).toBe(8);
    const inventoryResult = (await operationsHandler(
      invokeEvent("GET /inventory"),
      {} as Context,
      () => {},
    )) as APIGatewayProxyStructuredResultV2;
    expect(inventoryResult.statusCode).toBe(200);
    expect(JSON.parse(inventoryResult.body!).meta).toEqual({
      nextCursor: null,
    });
    const rejected = (await operationsHandler(
      invokeEvent("PATCH /inventory"),
      {} as Context,
      () => {},
    )) as APIGatewayProxyStructuredResultV2;
    expect(rejected.statusCode).toBe(404);
  });
});
