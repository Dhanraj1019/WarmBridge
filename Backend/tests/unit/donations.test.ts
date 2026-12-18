import type {
  APIGatewayProxyEventV2,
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
import { lambdaHandler as donationsHandler } from "../../src/handlers/donations.js";
import { lambdaHandler as publicHandler } from "../../src/handlers/public.js";
import { createPledge } from "../../src/services/donation.service.js";
import {
  getDonationById,
  listDonations,
} from "../../src/repositories/donation.repository.js";
import { listPublicCentres } from "../../src/repositories/organization.repository.js";
import { requestHash, routeHash } from "../../src/utils/idempotency.js";
import type { Actor } from "../../src/types/profile.js";
const { send } = vi.hoisted(() => ({ send: vi.fn() }));
vi.mock("../../src/config/dynamodb.js", () => ({
  documentClient: { send },
  createDocumentClient: () => ({ send }),
}));
const campaignId = "winter-demo-2026";
const actor: Actor = {
  userId: "opaque-cognito-sub",
  displayName: "Test donor",
  campaignId,
  active: true,
  role: "DONOR",
};
const key = "00000000-0000-4000-8000-000000000001";
const body = {
  centreId: "centre-a",
  category: "BLANKET",
  quantity: 10,
  condition: "GOOD",
};
const now = "2026-12-18T00:00:00.000Z";
const org = (overrides = {}) => ({
  PK: `CAMP#${campaignId}#ORG`,
  SK: "centre-a",
  entityType: "ORGANIZATION",
  id: "centre-a",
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
const profile = (overrides = {}) => ({
  PK: `USER#${actor.userId}`,
  SK: "PROFILE",
  entityType: "PROFILE",
  ...actor,
  version: 1,
  createdAt: now,
  updatedAt: now,
  ...overrides,
});
const donation = (overrides = {}) => ({
  PK: `CAMP#${campaignId}#DONATION`,
  SK: "donation-a",
  entityType: "DONATION",
  id: "donation-a",
  campaignId,
  donorId: actor.userId,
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
let db: Map<string, Record<string, unknown>>;
const physical = (item: Record<string, unknown>) =>
  JSON.stringify([item.PK, item.SK]);
const save = (item: Record<string, unknown>) => db.set(physical(item), item);
let transactionFailure: unknown;
let beforeCommit: (() => void) | undefined;
let queryResult:
  | {
      Items?: Record<string, unknown>[];
      LastEvaluatedKey?: Record<string, string>;
    }
  | undefined;
const cancel = (index: number) =>
  Object.assign(new Error("private internal transaction information"), {
    name: "TransactionCanceledException",
    CancellationReasons: Array.from({ length: 5 }, (_, position) => ({
      Code: position === index ? "ConditionalCheckFailed" : "None",
    })),
  });
function event(routeKey: string, overrides = {}) {
  return {
    routeKey,
    version: "2.0",
    rawPath: routeKey.split(" ")[1],
    rawQueryString: "",
    headers: { "content-type": "application/json", "idempotency-key": key },
    requestContext: {
      requestId: "unit-request",
      authorizer: {
        jwt: { claims: { token_use: "access", sub: actor.userId } },
      },
      http: { method: routeKey.split(" ")[0] },
    },
    body: JSON.stringify(body),
    isBase64Encoded: false,
    ...overrides,
  } as unknown as APIGatewayProxyEventV2WithJWTAuthorizer;
}
async function invoke(input = event("POST /donations")) {
  return (await donationsHandler(
    input,
    {} as Context,
    () => {},
  )) as APIGatewayProxyStructuredResultV2;
}
const transactions = () =>
  send.mock.calls
    .map(([command]) => command)
    .filter(
      (command): command is TransactWriteCommand =>
        command instanceof TransactWriteCommand,
    );
beforeEach(() => {
  vi.stubEnv("TABLE_NAME", "unit-table");
  vi.stubEnv("CAMPAIGN_ID", campaignId);
  db = new Map();
  save(profile());
  save(org());
  transactionFailure = undefined;
  beforeCommit = undefined;
  queryResult = undefined;
  vi.spyOn(console, "error").mockImplementation(() => {});
  send
    .mockReset()
    .mockImplementation(
      async (command: GetCommand | QueryCommand | TransactWriteCommand) => {
        if (command instanceof GetCommand)
          return { Item: db.get(physical(command.input.Key!)), $metadata: {} };
        if (command instanceof QueryCommand)
          return (
            queryResult ?? {
              Items: [...db.values()].filter(
                (item) =>
                  item.PK === command.input.ExpressionAttributeValues?.[":pk"],
              ),
            }
          );
        if (!(command instanceof TransactWriteCommand))
          throw Error("unexpected command");
        beforeCommit?.();
        if (transactionFailure) throw transactionFailure;
        const items = command.input.TransactItems!;
        for (const [index, item] of items.entries()) {
          if (item.ConditionCheck) {
            const stored = db.get(physical(item.ConditionCheck.Key!));
            if (
              !stored?.active ||
              stored.version !==
                item.ConditionCheck.ExpressionAttributeValues?.[":version"] ||
              (index === 0 && stored.role !== "DONOR") ||
              (index === 1 && stored.type !== "CENTRE")
            )
              throw cancel(index);
          }
          if (item.Put && db.has(physical(item.Put.Item!))) throw cancel(index);
        }
        for (const item of items)
          if (item.Put) save(structuredClone(item.Put.Item!));
        return {};
      },
    );
});
describe("public collection-centre directory", () => {
  it("queries only the configured organization partition and returns only active public CENTRE fields", async () => {
    save(org({ id: "shelter-a", SK: "shelter-a", type: "SHELTER" }));
    save(org({ id: "closed", SK: "closed", active: false }));
    const result = await listPublicCentres({ limit: 25 });
    expect(result).toEqual({
      data: [
        {
          id: "centre-a",
          name: "Synthetic centre",
          publicAddress: "Synthetic address",
        },
      ],
      nextCursor: null,
    });
    const command = send.mock.calls[0]?.[0] as QueryCommand;
    expect(command).toBeInstanceOf(QueryCommand);
    expect(command.input).toMatchObject({
      Limit: 25,
      ConsistentRead: true,
      ExpressionAttributeValues: {
        ":pk": `CAMP#${campaignId}#ORG`,
        ":centre": "CENTRE",
        ":active": true,
      },
    });
    expect(JSON.stringify(result)).not.toMatch(
      /PK|SK|SHELTER|shelter-a|version|campaignId/,
    );
  });
  it("omits unavailable coordinates and preserves supplied coordinate pairs", async () => {
    save(org({ latitude: 0, longitude: 0 }));
    expect((await listPublicCentres({ limit: 25 })).data[0]).toMatchObject({
      latitude: 0,
      longitude: 0,
    });
  });
  it("fails safely for malformed records and never leaks private fields", async () => {
    save(org({ privateContact: "private contact" }));
    const result = (await publicHandler(
      event("GET /collection-centres") as APIGatewayProxyEventV2,
      {} as Context,
      () => {},
    )) as APIGatewayProxyStructuredResultV2;
    expect(result.statusCode).toBe(500);
    expect(result.body).not.toContain("private contact");
  });
  it("keeps health working without configuration or database access", async () => {
    vi.stubEnv("TABLE_NAME", "");
    vi.stubEnv("CAMPAIGN_ID", "");
    send.mockRejectedValue(new Error("unavailable"));
    const response = (await publicHandler(
      event("GET /health"),
      {} as Context,
      () => {},
    )) as APIGatewayProxyStructuredResultV2;
    expect(response.statusCode).toBe(200);
    expect(JSON.parse(response.body!).data).toEqual({ status: "ok" });
    expect(send).not.toHaveBeenCalled();
  });
  it("returns the public list envelope without an authorizer", async () => {
    const response = (await publicHandler(
      event("GET /collection-centres", {
        requestContext: { requestId: "public-request" },
      }),
      {} as Context,
      () => {},
    )) as APIGatewayProxyStructuredResultV2;
    expect(response.statusCode).toBe(200);
    expect(JSON.parse(response.body!)).toMatchObject({
      success: true,
      meta: { nextCursor: null },
      requestId: "public-request",
    });
  });
});
describe("pledge transaction and persistent idempotency", () => {
  it("enforces the donor role before parsing a mutation body", async () => {
    save(profile({ role: "ADMIN" }));
    expect(
      (await invoke(event("POST /donations", { body: "{" }))).statusCode,
    ).toBe(403);
    expect(transactions()).toHaveLength(0);
  });
  it("commits only a donation, audit and seven-day idempotency result, guarded by actor and centre", async () => {
    const result = await createPledge(actor, body, key, "request-a");
    expect(result.statusCode).toBe(201);
    expect(result.data).toMatchObject({
      centreId: "centre-a",
      origin: "PLEDGE",
      category: "BLANKET",
      unit: "blanket",
      pledgedQty: 10,
      receivedQty: 0,
      status: "PLEDGED",
      version: 1,
    });
    expect(result.data).not.toHaveProperty("PK");
    expect(result.data).not.toHaveProperty("donorId");
    expect(result.data).not.toHaveProperty("receivedAt");
    const items = transactions()[0]!.input.TransactItems!;
    expect(items).toHaveLength(5);
    expect(items[0]?.ConditionCheck).toMatchObject({
      Key: { PK: `USER#${actor.userId}`, SK: "PROFILE" },
      ExpressionAttributeValues: {
        ":version": 1,
        ":role": "DONOR",
        ":yes": true,
        ":campaign": campaignId,
      },
    });
    expect(items[1]?.ConditionCheck).toMatchObject({
      ExpressionAttributeValues: {
        ":version": 1,
        ":centre": "CENTRE",
        ":yes": true,
        ":campaign": campaignId,
      },
    });
    for (const item of items.slice(2))
      expect(item.Put?.ConditionExpression).toBe(
        "attribute_not_exists(PK) AND attribute_not_exists(SK)",
      );
    expect(items[2]?.Put?.Item).toMatchObject({
      donorId: actor.userId,
      PK: `CAMP#${campaignId}#DONATION`,
    });
    expect(items[3]?.Put?.Item).toMatchObject({
      entityType: "AUDIT",
      action: "DONATION_PLEDGED",
      actorId: actor.userId,
      requestId: "request-a",
      metadata: { quantity: 10, category: "BLANKET", centreId: "centre-a" },
    });
    const idempotency = items[4]?.Put?.Item;
    expect(idempotency).toMatchObject({
      PK: `IDEMP#${actor.userId}`,
      responseStatus: 201,
      responseSummary: result.data,
    });
    expect(idempotency!.expiresAt).toBe(
      Math.floor(Date.parse(idempotency!.createdAt) / 1000) + 604800,
    );
    expect(JSON.stringify(items)).not.toContain("#INV");
    expect(items.every((item) => !item.Update && !item.Delete)).toBe(true);
  });
  it.each([0, -1, 1.5, 1001, "10", null])(
    "rejects invalid quantity %j",
    async (quantity) => {
      await expect(
        createPledge(actor, { ...body, quantity }, key, "r"),
      ).rejects.toThrow();
      expect(transactions()).toHaveLength(0);
    },
  );
  it.each([
    { category: "FOOD" },
    { condition: "POOR" },
    { donorId: "other-user" },
    { status: "RECEIVED" },
    { campaignId: "other" },
    { active: true },
  ])("rejects invalid or caller-owned fields %j", async (overrides) => {
    await expect(
      createPledge(actor, { ...body, ...overrides }, key, "r"),
    ).rejects.toThrow();
    expect(transactions()).toHaveLength(0);
  });
  it.each([
    undefined,
    "",
    "not-a-uuid",
    "00000000-0000-7000-3000-000000000001",
  ])(
    "rejects invalid idempotency key %j while keeping Cognito sub opaque",
    async (invalid) => {
      await expect(
        createPledge(actor, body, invalid, "r"),
      ).rejects.toMatchObject({ statusCode: 400 });
      expect(transactions()).toHaveLength(0);
    },
  );
  it.each(["ADMIN", "CENTRE_MANAGER", "SHELTER_MANAGER", "VOLUNTEER"])(
    "denies creation for %s",
    async (role) => {
      await expect(
        createPledge({ ...actor, role } as Actor, body, key, "r"),
      ).rejects.toMatchObject({ statusCode: 403 });
      expect(transactions()).toHaveLength(0);
    },
  );
  it.each([
    "inactive-actor",
    "wrong-campaign",
    "missing-profile",
    "inactive-profile",
    "changed-role",
    "inactive-centre",
    "shelter",
    "missing-centre",
    "wrong-centre-campaign",
  ])("blocks %s without writes", async (kind) => {
    let current = actor;
    if (kind === "inactive-actor") current = { ...actor, active: false };
    if (kind === "wrong-campaign") current = { ...actor, campaignId: "other" };
    if (kind === "missing-profile") db.delete(physical(profile()));
    if (kind === "inactive-profile") save(profile({ active: false }));
    if (kind === "changed-role") save(profile({ role: "ADMIN" }));
    if (kind === "inactive-centre") save(org({ active: false }));
    if (kind === "shelter") save(org({ type: "SHELTER" }));
    if (kind === "missing-centre") db.delete(physical(org()));
    if (kind === "wrong-centre-campaign") save(org({ campaignId: "other" }));
    await expect(createPledge(current, body, key, "r")).rejects.toThrow();
    expect(transactions()).toHaveLength(0);
  });
  it("returns the original committed result for a matching replay even after TTL time or centre closure", async () => {
    const first = await createPledge(actor, body, key, "r1");
    for (const record of db.values())
      if (record.entityType === "IDEMPOTENCY") record.expiresAt = 1;
    save(org({ active: false }));
    expect(
      await createPledge(
        actor,
        {
          condition: "GOOD",
          quantity: 10,
          category: "BLANKET",
          centreId: "centre-a",
        },
        key,
        "r2",
      ),
    ).toEqual(first);
    expect(transactions()).toHaveLength(1);
  });
  it("returns IDEMPOTENCY_KEY_REUSED for a changed payload", async () => {
    await createPledge(actor, body, key, "r");
    await expect(
      createPledge(actor, { ...body, quantity: 11 }, key, "r"),
    ).rejects.toMatchObject({
      statusCode: 409,
      code: "IDEMPOTENCY_KEY_REUSED",
    });
    expect(transactions()).toHaveLength(1);
  });
  it("deduplicates concurrent submissions and recovers an unknown committed response", async () => {
    const results = await Promise.all([
      createPledge(actor, body, key, "r1"),
      createPledge(actor, body, key, "r2"),
    ]);
    expect(results[0]).toEqual(results[1]);
    expect(
      [...db.values()].filter((record) => record.entityType === "DONATION"),
    ).toHaveLength(1);
    expect(
      [...db.values()].filter((record) => record.entityType === "AUDIT"),
    ).toHaveLength(1);
  });
  it("rereads idempotency after a successful commit with a lost SDK response", async () => {
    const transport = send.getMockImplementation()!;
    send.mockImplementation(async (command) => {
      const result = await transport(command);
      if (command instanceof TransactWriteCommand)
        throw Object.assign(new Error("private response"), {
          name: "TimeoutError",
        });
      return result;
    });
    expect((await createPledge(actor, body, key, "r")).statusCode).toBe(201);
    expect(
      [...db.values()].filter((record) => record.entityType === "DONATION"),
    ).toHaveLength(1);
  });
  it.each([0, 1])(
    "aborts every write when guarded item %i is disabled concurrently",
    async (index) => {
      beforeCommit = () =>
        save(index === 0 ? profile({ active: false }) : org({ active: false }));
      await expect(createPledge(actor, body, key, "r")).rejects.toMatchObject({
        statusCode: index === 0 ? 403 : 409,
      });
      expect(
        [...db.values()].filter((record) =>
          ["DONATION", "AUDIT", "IDEMPOTENCY"].includes(
            String(record.entityType),
          ),
        ),
      ).toHaveLength(0);
    },
  );
  it.each([
    "AccessDeniedException",
    "ThrottlingException",
    "TransactionConflictException",
  ])("never reports success or partial writes after %s", async (name) => {
    transactionFailure = Object.assign(new Error("private AWS failure"), {
      name,
    });
    const response = await invoke();
    expect([500, 503]).toContain(response.statusCode);
    expect([...db.values()]).toHaveLength(2);
    expect(response.body).not.toContain("private AWS");
    expect(JSON.stringify(vi.mocked(console.error).mock.calls)).not.toMatch(
      /opaque-cognito-sub|private AWS|00000000/,
    );
  });
  it("scopes hashes to campaign, method, route and target and canonicalizes object fields", () => {
    expect(requestHash({ a: 1, b: 2 })).toBe(requestHash({ b: 2, a: 1 }));
    expect(
      new Set([
        routeHash(campaignId, "POST", "/donations"),
        routeHash("other", "POST", "/donations"),
        routeHash(campaignId, "PATCH", "/donations"),
        routeHash(campaignId, "POST", "/other"),
        routeHash(campaignId, "POST", "/donations", "target"),
      ]).size,
    ).toBe(5);
  });
});
describe("scoped listing, details and bounded pagination", () => {
  it.each(["DONOR", "CENTRE_MANAGER", "ADMIN"])(
    "reapplies %s scope after query and minimizes DTOs",
    async (role) => {
      save(donation());
      save(
        donation({
          id: "donation-b",
          SK: "donation-b",
          donorId: "other",
          centreId: "centre-b",
        }),
      );
      const reader = {
        ...actor,
        role,
        ...(role === "CENTRE_MANAGER" ? { organizationId: "centre-a" } : {}),
      } as Actor;
      const result = await listDonations(reader, { limit: 25 });
      expect(result.data).toHaveLength(role === "ADMIN" ? 2 : 1);
      expect(JSON.stringify(result)).not.toMatch(
        /donorId|entityType|"PK"|"SK"/,
      );
      const command = send.mock.calls[0]?.[0] as QueryCommand;
      expect(command.input.ConsistentRead).toBe(true);
      expect(command.input.Limit).toBe(25);
      if (role === "DONOR")
        expect(command.input.FilterExpression).toContain("donorId = :owner");
      if (role === "CENTRE_MANAGER")
        expect(command.input.ExpressionAttributeValues?.[":centre"]).toBe(
          "centre-a",
        );
    },
  );
  it.each(["VOLUNTEER", "SHELTER_MANAGER"])(
    "rejects reading for %s",
    async (role) => {
      await expect(
        listDonations({ ...actor, role } as Actor, { limit: 25 }),
      ).rejects.toMatchObject({ statusCode: 403 });
    },
  );
  it("returns the same 404 for absent and inaccessible details", async () => {
    save(donation({ donorId: "other" }));
    for (const id of ["donation-a", "absent", "USER#other"])
      await expect(getDonationById(actor, id)).rejects.toMatchObject({
        statusCode: 404,
        code: "NOT_FOUND",
      });
  });
  it("validates campaign and stored schemas before returning data", async () => {
    save(donation({ receivedQty: 10 }));
    await expect(getDonationById(actor, "donation-a")).rejects.toMatchObject({
      statusCode: 404,
    });
    await expect(
      listDonations({ ...actor, campaignId: "other" }, { limit: 25 }),
    ).rejects.toMatchObject({ statusCode: 403 });
  });
  it("handles filtered-empty pages with a continuation and bounds each call to one Query", async () => {
    queryResult = {
      Items: [],
      LastEvaluatedKey: { PK: `CAMP#${campaignId}#DONATION`, SK: "donation-a" },
    };
    const first = await listDonations(actor, {
      limit: 1,
      category: "BLANKET",
      status: "PLEDGED",
    });
    expect(first.data).toEqual([]);
    expect(first.nextCursor).toEqual(expect.any(String));
    queryResult = { Items: [donation()] };
    expect(
      (
        await listDonations(actor, {
          limit: 1,
          cursor: first.nextCursor!,
          category: "BLANKET",
          status: "PLEDGED",
        })
      ).data,
    ).toHaveLength(1);
    expect(send).toHaveBeenCalledTimes(2);
    expect(
      (send.mock.calls[1]?.[0] as QueryCommand).input.ExclusiveStartKey,
    ).toEqual({ PK: `CAMP#${campaignId}#DONATION`, SK: "donation-a" });
  });
  it.each([
    "subject",
    "role",
    "organization",
    "campaign",
    "filter",
    "malformed",
    "partition",
  ])("rejects a cross-scope or %s cursor", async (kind) => {
    queryResult = {
      Items: [],
      LastEvaluatedKey: { PK: `CAMP#${campaignId}#DONATION`, SK: "donation-a" },
    };
    const first = await listDonations(actor, { limit: 25 });
    let reader: Actor = actor;
    let cursor = first.nextCursor!;
    if (kind === "subject") reader = { ...actor, userId: "other" };
    if (kind === "role") reader = { ...actor, role: "ADMIN" };
    if (kind === "organization")
      reader = { ...actor, role: "CENTRE_MANAGER", organizationId: "centre-b" };
    if (kind === "campaign") reader = { ...actor, campaignId: "other" };
    if (kind === "malformed") cursor = "not-json";
    if (kind === "partition")
      cursor = Buffer.from(
        JSON.stringify({
          v: 1,
          scope: "a".repeat(64),
          after: "donation-a",
          PK: "USER#other",
        }),
      ).toString("base64url");
    await expect(
      listDonations(reader, {
        limit: 25,
        cursor,
        ...(kind === "filter" ? { category: "SOCKS" as const } : {}),
      }),
    ).rejects.toThrow();
    expect(send).toHaveBeenCalledTimes(1);
  });
  it.each([
    "limit=51",
    "limit=0",
    "limit=1.5",
    "limit=1&limit=2",
    "donorId=other",
    "PK=other",
    "status=AVAILABLE",
  ])("rejects unsupported list query %s", async (rawQueryString) => {
    expect(
      (await invoke(event("GET /donations", { rawQueryString }))).statusCode,
    ).toBe(400);
  });
  it.each([
    "PUT /donations/{id}",
    "DELETE /donations/{id}",
    "PATCH /inventory",
  ])("does not implement %s or perform writes", async (route) => {
    expect((await invoke(event(route))).statusCode).toBe(404);
    expect(send).not.toHaveBeenCalled();
  });
  it("returns 201 only after commit and validates JSON, content type, base64 and size", async () => {
    expect((await invoke()).statusCode).toBe(201);
    for (const overrides of [
      { body: "{" },
      { headers: { "content-type": "text/plain" } },
      { isBase64Encoded: true, body: "!invalid!" },
      { body: "x".repeat(32769) },
    ])
      expect([400, 413]).toContain(
        (await invoke(event("POST /donations", overrides))).statusCode,
      );
    const base64 = event("POST /donations", {
      body: Buffer.from(JSON.stringify(body)).toString("base64"),
      isBase64Encoded: true,
    });
    expect((await invoke(base64)).statusCode).toBe(201);
  });
});
