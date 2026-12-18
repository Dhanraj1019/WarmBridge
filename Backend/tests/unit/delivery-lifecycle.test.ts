import { planAllocations } from "../../src/algorithms/allocation.js";
import { prepareStockIncrease } from "../../src/repositories/inventory.repository.js";
import { prepareReservation } from "../../src/repositories/allocation-write.repository.js";
import { resolveDiscrepancy } from "../../src/services/discrepancy.service.js";
import { toDeliveryDto } from "../../src/schemas/delivery.js";
import { requirementQuantities } from "../../src/lib/requirement-quantities.js";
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
  key,
  key2,
  now,
  org,
  profile,
  requirement,
  stock,
} from "../helpers/allocation-fixtures.js";
import { transitionDelivery } from "../../src/services/delivery.service.js";
import { cancelDelivery } from "../../src/services/allocation.service.js";
import {
  deliveryDetail,
  listDeliveries,
} from "../../src/repositories/delivery-read.repository.js";
import { lambdaHandler } from "../../src/handlers/deliveries.js";
import { deliverySchema } from "../../src/schemas/delivery.js";
import { inventorySchema } from "../../src/schemas/inventory.js";
import { requirementSchema } from "../../src/schemas/requirement.js";
import type { Actor } from "../../src/types/profile.js";
import type {
  DeliveryAction,
  DeliveryDto,
} from "../../src/types/allocations.js";
const { send } = vi.hoisted(() => ({ send: vi.fn() }));
vi.mock("../../src/config/dynamodb.js", () => ({ documentClient: { send } }));
const volunteer = {
  ...admin,
  role: "VOLUNTEER",
  userId: "volunteer-a",
} satisfies Actor;
const otherVolunteer = { ...volunteer, userId: "volunteer-b" } satisfies Actor;
const centre = {
  ...admin,
  role: "CENTRE_MANAGER",
  userId: "centre-manager",
  organizationId: "centre-a",
} satisfies Actor;
const shelter = {
  ...admin,
  role: "SHELTER_MANAGER",
  userId: "shelter-manager",
  organizationId: "shelter-a",
} satisfies Actor;
const actorFor = {
  claim: volunteer,
  release: volunteer,
  pickup: centre,
  arrive: volunteer,
  verify: shelter,
};
const fromState = {
  claim: "AVAILABLE",
  release: "ASSIGNED",
  pickup: "ASSIGNED",
  arrive: "IN_TRANSIT",
  verify: "AWAITING_VERIFICATION",
} as const;
const allStates = [
  "AVAILABLE",
  "ASSIGNED",
  "IN_TRANSIT",
  "AWAITING_VERIFICATION",
  "VERIFIED",
  "CANCELLED",
] as const;
let db: MemoryDatabase;
const all = (type: string) =>
  [...db.records.values()].filter((row) => row.entityType === type);
function seed(state: DeliveryDto["state"] = "AVAILABLE", changes = {}) {
  const assigned = !["AVAILABLE", "CANCELLED"].includes(state);
  const row = deliverySchema.parse({
    PK: `CAMP#${campaignId}#DEL`,
    SK: "delivery-a",
    id: "delivery-a",
    entityType: "DELIVERY",
    campaignId,
    centreId: "centre-a",
    shelterId: "shelter-a",
    requirementId: "req-a",
    category: "BLANKET",
    quantity: 40,
    state,
    version: 1,
    createdAt: now,
    updatedAt: now,
    ...(assigned ? { volunteerId: volunteer.userId } : {}),
    ...changes,
  });
  db.save(row);
  const transit = ["IN_TRANSIT", "AWAITING_VERIFICATION"].includes(state),
    verified = state === "VERIFIED",
    cancelled = state === "CANCELLED";
  db.save(
    stock("centre-a", {
      available: cancelled ? 60 : 20,
      reserved: transit || verified || cancelled ? 0 : 40,
      inTransit: transit ? 40 : 0,
      deliveredTotal: verified ? 40 : 0,
    }),
  );
  db.save(
    requirement("req-a", {
      activeAllocatedQty: verified || cancelled ? 0 : 40,
      deliveredQty: verified ? 40 : 0,
    }),
  );
  return row;
}
const bodyFor = (action: DeliveryAction, version = 1) => ({
  expectedVersion: version,
  ...(action === "pickup" || action === "verify" ? { actualQuantity: 40 } : {}),
});
const act = (
  action: DeliveryAction,
  raw: unknown = bodyFor(action),
  actionKey: string | undefined = key,
  actor: Actor = actorFor[action],
) =>
  transitionDelivery(
    actor,
    "delivery-a",
    action,
    raw,
    actionKey,
    "test-request",
  );
beforeEach(() => {
  vi.stubEnv("TABLE_NAME", "mock-table");
  vi.stubEnv("CAMPAIGN_ID", campaignId);
  db = memoryDatabase();
  [admin, volunteer, otherVolunteer, centre, shelter].forEach((actor) =>
    db.save(profile({ ...actor, PK: `USER#${actor.userId}` })),
  );
  [org(), org("shelter-a", "SHELTER")].forEach(db.save);
  seed();
  send.mockReset().mockImplementation(db.send);
  vi.spyOn(console, "error").mockImplementation(() => {});
  vi.spyOn(console, "info").mockImplementation(() => {});
});
function invariants() {
  all("INVENTORY").forEach((row) =>
    expect(inventorySchema.safeParse(row).success).toBe(true),
  );
  all("REQUIREMENT").forEach((row) =>
    expect(requirementSchema.safeParse(row).success).toBe(true),
  );
}
describe("approved transitions and exact stock movement", () => {
  it("runs an existing M11 AVAILABLE record through claim, centre pickup, arrival and exact shelter verification", async () => {
    expect((await act("claim")).data).toMatchObject({
      state: "ASSIGNED",
      volunteerId: volunteer.userId,
      version: 2,
      assignedAt: expect.any(String),
    });
    expect(all("INVENTORY")[0]).toMatchObject({
      available: 20,
      reserved: 40,
      inTransit: 0,
      deliveredTotal: 0,
      version: 1,
    });
    await act("pickup", bodyFor("pickup", 2));
    expect(all("INVENTORY")[0]).toMatchObject({
      reserved: 0,
      inTransit: 40,
      deliveredTotal: 0,
      version: 2,
    });
    expect(all("REQUIREMENT")[0]).toMatchObject({
      activeAllocatedQty: 40,
      deliveredQty: 0,
      version: 1,
    });
    invariants();
    const arrived = await act("arrive", bodyFor("arrive", 3));
    expect(arrived.data).toMatchObject({
      state: "AWAITING_VERIFICATION",
      arrivedAt: expect.any(String),
      pickedUpAt: expect.any(String),
    });
    expect(all("INVENTORY")[0]?.inTransit).toBe(40);
    expect(all("REQUIREMENT")[0]?.deliveredQty).toBe(0);
    const verified = await act("verify", bodyFor("verify", 4));
    expect(verified.data).toMatchObject({
      state: "VERIFIED",
      version: 5,
      verifiedAt: expect.any(String),
      volunteerId: volunteer.userId,
    });
    expect(all("INVENTORY")[0]).toMatchObject({
      available: 20,
      reserved: 0,
      inTransit: 0,
      deliveredTotal: 40,
      receivedTotal: 60,
      version: 3,
    });
    expect(all("REQUIREMENT")[0]).toMatchObject({
      requestedQty: 80,
      activeAllocatedQty: 0,
      deliveredQty: 40,
      status: "PARTIALLY_FULFILLED",
      version: 2,
    });
    expect(all("DELIVERY")).toHaveLength(1);
    expect(all("AUDIT").map((row) => row.action)).toEqual([
      "DELIVERY_CLAIMED",
      "DELIVERY_PICKED_UP",
      "DELIVERY_ARRIVED",
      "DELIVERY_VERIFIED",
    ]);
    expect(all("AUDIT").at(-1)?.actorId).toBe(shelter.userId);
    invariants();
    expect(
      db.calls
        .filter((c) => c instanceof GetCommand)
        .every((c) => c.input.ConsistentRead),
    ).toBe(true);
    expect(
      db.calls
        .filter((c) => c instanceof TransactWriteCommand)
        .map((c) => c.input.TransactItems?.length),
    ).toEqual([6, 7, 6, 8]);
    expect(JSON.stringify(verified.data)).not.toMatch(
      /"PK"|"SK"|campaignId|entityType/,
    );
  });
  it("release removes assignment, preserves reservation, allows reclaim and replays the original release", async () => {
    await act("claim");
    const original = await act("release", bodyFor("release", 2));
    expect(original.data).not.toHaveProperty("volunteerId");
    expect(original.data.state).toBe("AVAILABLE");
    expect(all("INVENTORY")[0]?.reserved).toBe(40);
    await act("claim", bodyFor("claim", 3), key2, otherVolunteer);
    expect(await act("release", bodyFor("release", 2))).toEqual(original);
    await expect(deliveryDetail(volunteer, "delivery-a")).rejects.toMatchObject(
      { statusCode: 404 },
    );
    expect(all("AUDIT")).toHaveLength(3);
  });
  it.each(["claim", "release", "pickup", "arrive", "verify"] as const)(
    "rejects all unapproved source states for %s",
    async (action) => {
      for (const state of allStates.filter(
        (state) => state !== fromState[action],
      )) {
        seed(state, {
          ...(action === "claim" ? {} : { volunteerId: volunteer.userId }),
        });
        await expect(act(action)).rejects.toMatchObject({ statusCode: 409 });
      }
      expect(all("AUDIT")).toHaveLength(0);
    },
  );
  it.each(["pickup", "verify"] as const)(
    "rejects unsupported physical counts without mutation for %s",
    async (action) => {
      seed(fromState[action]);
      const before = structuredClone([...db.records.values()]);
      await expect(
        act(action, { expectedVersion: 1, actualQuantity: 39 }),
      ).rejects.toMatchObject({
        code: action === "pickup" ? "QUANTITY_MISMATCH" : "VALIDATION_ERROR",
      });
      expect([...db.records.values()]).toEqual(before);
      if (action === "pickup")
        expect(console.info).toHaveBeenCalledWith(
          expect.not.stringMatching(/actualQuantity|volunteer-a|category/),
        );
      for (const actualQuantity of [0, 1001, 1.5, "40"]) {
        await expect(
          act(action, { expectedVersion: 1, actualQuantity }),
        ).rejects.toMatchObject({ statusCode: 400 });
      }
    },
  );
  it.each([0, 20, 40, 100] as const)(
    "verifies committed stock after the requirement target changes to %s",
    async (target) => {
      seed("AWAITING_VERIFICATION");
      db.save(
        requirement("req-a", {
          requestedQty: target,
          activeAllocatedQty: 40,
          deliveredQty: 0,
        }),
      );
      await act("verify");
      expect(all("REQUIREMENT")[0]).toMatchObject({
        requestedQty: target,
        activeAllocatedQty: 0,
        deliveredQty: 40,
        status:
          target === 0
            ? "CANCELLED"
            : target <= 40
              ? "FULFILLED"
              : "PARTIALLY_FULFILLED",
      });
      invariants();
    },
  );
  it.each(["pickup", "verify"] as const)(
    "rejects insufficient stock for %s without partial writes",
    async (action) => {
      seed(fromState[action]);
      db.save(
        stock("centre-a", {
          available: 30,
          reserved: action === "pickup" ? 30 : 0,
          inTransit: action === "verify" ? 30 : 0,
        }),
      );
      await expect(act(action)).rejects.toMatchObject({
        code: "QUANTITY_MISMATCH",
      });
      expect(all("AUDIT")).toHaveLength(0);
      invariants();
    },
  );
  it("rejects verification with insufficient commitment or unsafe arithmetic", async () => {
    seed("AWAITING_VERIFICATION");
    db.save(requirement("req-a", { activeAllocatedQty: 39 }));
    await expect(act("verify")).rejects.toMatchObject({
      code: "QUANTITY_MISMATCH",
    });
    db.save(
      requirement("req-a", {
        requestedQty: 1000,
        activeAllocatedQty: 40,
        deliveredQty: Number.MAX_SAFE_INTEGER - 1,
      }),
    );
    await expect(act("verify")).rejects.toMatchObject({
      code: "QUANTITY_MISMATCH",
    });
    expect(all("AUDIT")).toHaveLength(0);
  });
});
describe("authorization, concurrency, persistent idempotency and rollback", () => {
  it.each(["claim", "release", "pickup", "arrive", "verify"] as const)(
    "enforces role, active actor, campaign, strict body and key for %s",
    async (action) => {
      seed(fromState[action]);
      await expect(
        act(action, bodyFor(action), key, admin),
      ).rejects.toMatchObject({ statusCode: 403 });
      await expect(
        act(action, { ...bodyFor(action), volunteerId: "other" }),
      ).rejects.toMatchObject({ statusCode: 400 });
      await expect(
        transitionDelivery(
          actorFor[action],
          "delivery-a",
          action,
          bodyFor(action),
          undefined,
          "r",
        ),
      ).rejects.toMatchObject({ statusCode: 400 });
      await expect(
        act(action, bodyFor(action), key, {
          ...actorFor[action],
          active: false,
        }),
      ).rejects.toMatchObject({ statusCode: 403 });
      await expect(
        act(action, bodyFor(action), key, {
          ...actorFor[action],
          campaignId: "other",
        }),
      ).rejects.toMatchObject({ statusCode: 403 });
      await expect(act(action, bodyFor(action, 2))).rejects.toMatchObject({
        code: "STALE_VERSION",
      });
    },
  );
  it("rejects another volunteer, centre or shelter and keeps details private", async () => {
    seed("ASSIGNED");
    await expect(
      act("release", bodyFor("release"), key, otherVolunteer),
    ).rejects.toMatchObject({ statusCode: 404 });
    await expect(
      deliveryDetail(otherVolunteer, "delivery-a"),
    ).rejects.toMatchObject({ statusCode: 404 });
    const foreignCentre = { ...centre, organizationId: "centre-b" };
    db.save(profile({ ...foreignCentre, PK: `USER#${centre.userId}` }));
    await expect(
      act("pickup", bodyFor("pickup"), key, foreignCentre),
    ).rejects.toMatchObject({ statusCode: 404 });
    seed("AWAITING_VERIFICATION");
    const foreignShelter = { ...shelter, organizationId: "shelter-b" };
    db.save(profile({ ...foreignShelter, PK: `USER#${shelter.userId}` }));
    await expect(
      act("verify", bodyFor("verify"), key, foreignShelter),
    ).rejects.toMatchObject({ statusCode: 404 });
  });
  it("permits one winner when two volunteers claim concurrently", async () => {
    const results = await Promise.allSettled([
      act("claim"),
      act("claim", bodyFor("claim"), key2, otherVolunteer),
    ]);
    expect(results.filter((r) => r.status === "fulfilled")).toHaveLength(1);
    expect(all("AUDIT")).toHaveLength(1);
    expect(all("INVENTORY")[0]?.reserved).toBe(40);
    const loser = results.find((r) => r.status === "rejected");
    expect(loser?.status === "rejected" && loser.reason.code).toBe(
      "DELIVERY_ALREADY_CLAIMED",
    );
  });
  it("claim racing administrative cancellation has one winner and conserved counters", async () => {
    const results = await Promise.allSettled([
      act("claim"),
      cancelDelivery(admin, "delivery-a", { expectedVersion: 1 }, key2, "r"),
    ]);
    expect(results.filter((r) => r.status === "fulfilled")).toHaveLength(1);
    expect(all("AUDIT")).toHaveLength(1);
    const claimed = all("DELIVERY")[0]?.state === "ASSIGNED";
    expect(all("INVENTORY")[0]).toMatchObject({
      available: claimed ? 20 : 60,
      reserved: claimed ? 40 : 0,
    });
    expect(all("REQUIREMENT")[0]?.activeAllocatedQty).toBe(claimed ? 40 : 0);
    invariants();
  });
  it.each(["claim", "release", "pickup", "arrive", "verify"] as const)(
    "replays identical concurrent %s and rejects changed-payload key reuse",
    async (action) => {
      seed(fromState[action]);
      const [a, b] = await Promise.all([act(action), act(action)]);
      expect(a).toEqual(b);
      expect(await act(action)).toEqual(a);
      expect(all("AUDIT")).toHaveLength(1);
      await expect(act(action, bodyFor(action, 2))).rejects.toMatchObject({
        code: "IDEMPOTENCY_KEY_REUSED",
      });
      invariants();
    },
  );
  it("different keys cannot verify twice", async () => {
    seed("AWAITING_VERIFICATION");
    const results = await Promise.allSettled([
      act("verify"),
      act("verify", bodyFor("verify"), key2),
    ]);
    expect(results.filter((r) => r.status === "fulfilled")).toHaveLength(1);
    expect(all("INVENTORY")[0]?.deliveredTotal).toBe(40);
    expect(all("REQUIREMENT")[0]?.deliveredQty).toBe(40);
    expect(all("AUDIT")).toHaveLength(1);
  });
  it.each([
    "actor",
    "centre",
    "shelter",
    "delivery",
    "inventory",
    "requirement",
  ])(
    "fences %s changing immediately before verification commit",
    async (kind) => {
      seed("AWAITING_VERIFICATION");
      db.beforeCommit = () => {
        db.beforeCommit = undefined;
        if (kind === "actor")
          db.save(
            profile({
              ...shelter,
              PK: `USER#${shelter.userId}`,
              active: false,
              version: 2,
            }),
          );
        if (kind === "centre")
          db.save(org("centre-a", "CENTRE", { active: false, version: 2 }));
        if (kind === "shelter")
          db.save(org("shelter-a", "SHELTER", { active: false, version: 2 }));
        if (kind === "delivery")
          db.save({ ...all("DELIVERY")[0]!, version: 2 });
        if (kind === "inventory")
          db.save({ ...all("INVENTORY")[0]!, version: 2 });
        if (kind === "requirement")
          db.save(
            requirement("req-a", {
              requestedQty: 5,
              activeAllocatedQty: 40,
              version: 2,
            }),
          );
      };
      await expect(act("verify")).rejects.toMatchObject({
        statusCode: ["actor", "centre", "shelter"].includes(kind) ? 403 : 409,
      });
      expect(all("AUDIT")).toHaveLength(0);
      expect(all("IDEMPOTENCY")).toHaveLength(0);
      expect(all("INVENTORY")[0]?.deliveredTotal).toBe(0);
      expect(all("REQUIREMENT")[0]?.deliveredQty).toBe(0);
    },
  );
  it.each(["claim", "pickup", "arrive"] as const)(
    "fences authorization revoked at commit for %s",
    async (action) => {
      seed(fromState[action]);
      db.beforeCommit = () => {
        const actor = actorFor[action];
        db.save(
          profile({
            ...actor,
            PK: `USER#${actor.userId}`,
            active: false,
            version: 2,
          }),
        );
      };
      await expect(act(action)).rejects.toMatchObject({ statusCode: 403 });
      expect(all("AUDIT")).toHaveLength(0);
      expect(all("DELIVERY")[0]?.state).toBe(fromState[action]);
      invariants();
    },
  );
  it("release permits inactive registered organizations, while claim does not", async () => {
    seed("ASSIGNED");
    db.save(org("centre-a", "CENTRE", { active: false, version: 2 }));
    await act("release");
    await expect(
      act("claim", { expectedVersion: 2 }, key2),
    ).rejects.toMatchObject({ statusCode: 403 });
    expect(all("INVENTORY")[0]?.reserved).toBe(40);
  });
  it("rolls back a failed transaction and bounds transient retries with fresh reads", async () => {
    seed("AWAITING_VERIFICATION");
    const before = structuredClone([...db.records.values()]);
    db.failure = Object.assign(Error("private credentials"), {
      name: "AccessDeniedException",
    });
    await expect(act("verify")).rejects.toThrow("Database operation failed.");
    expect([...db.records.values()]).toEqual(before);
    let attempts = 0;
    db.beforeCommit = () => {
      db.failure =
        ++attempts === 1
          ? Object.assign(Error("private"), {
              name: "TransactionConflictException",
            })
          : undefined;
    };
    await act("verify");
    expect(attempts).toBe(2);
    invariants();
  });
  it("recovers a committed verification whose response is lost, then rejects an inactive replay", async () => {
    seed("AWAITING_VERIFICATION");
    db.afterCommit = () => {
      db.afterCommit = undefined;
      throw Object.assign(Error("lost"), { name: "TimeoutError" });
    };
    await act("verify");
    expect(all("AUDIT")).toHaveLength(1);
    expect(all("REQUIREMENT")[0]?.deliveredQty).toBe(40);
    db.save(
      profile({
        ...shelter,
        PK: `USER#${shelter.userId}`,
        active: false,
        version: 2,
      }),
    );
    await expect(act("verify")).rejects.toMatchObject({ statusCode: 403 });
  });
});
describe("scoped minimized delivery reads and routes", () => {
  const invoke = async (
    routeKey: string,
    actor: Actor = volunteer,
    extra = {},
  ) =>
    lambdaHandler(
      {
        routeKey,
        headers: {
          "content-type": "application/json",
          "idempotency-key": key,
        },
        rawQueryString: "",
        pathParameters: { id: "delivery-a" },
        body: JSON.stringify(bodyFor("claim")),
        requestContext: {
          requestId: "r",
          authorizer: {
            jwt: { claims: { sub: actor.userId, token_use: "access" } },
          },
        },
        ...extra,
      } as unknown as APIGatewayProxyEventV2WithJWTAuthorizer,
      {} as Context,
      () => {},
    ) as Promise<APIGatewayProxyStructuredResultV2>;
  it("retrieves the claimed delivery through GET /deliveries?limit=25 without exposing another volunteer's tasks", async () => {
    expect((await invoke("POST /deliveries/{id}/claim")).statusCode).toBe(200);
    const response = await invoke("GET /deliveries", volunteer, {
      rawQueryString: "limit=25",
      body: undefined,
    });
    expect(response.statusCode).toBe(200);
    expect(JSON.parse(response.body!)).toMatchObject({
      success: true,
      data: [
        { id: "delivery-a", state: "ASSIGNED", volunteerId: volunteer.userId },
      ],
      meta: { nextCursor: null },
    });
    const other = await invoke("GET /deliveries", otherVolunteer, {
      rawQueryString: "limit=25",
      body: undefined,
    });
    expect(other.statusCode).toBe(200);
    expect(JSON.parse(other.body!).data).toEqual([]);
    const query = db.calls.find((command) => command instanceof QueryCommand)!;
    expect(query.input).toMatchObject({
      KeyConditionExpression: "PK = :pk",
      FilterExpression: "entityType = :entity AND #volunteerId = :volunteerId",
      ExpressionAttributeNames: { "#volunteerId": "volunteerId" },
      ExpressionAttributeValues: {
        ":pk": `CAMP#${campaignId}#DEL`,
        ":entity": "DELIVERY",
        ":volunteerId": volunteer.userId,
      },
      ConsistentRead: true,
      Limit: 25,
    });
  });
  it.each([
    ["AccessDeniedException", 500, "INTERNAL_ERROR"],
    ["ValidationException", 500, "INTERNAL_ERROR"],
    ["ThrottlingException", 503, "SERVICE_UNAVAILABLE"],
  ])(
    "returns a valid sanitized proxy response for a Query %s",
    async (name, status, code) => {
      send.mockImplementation(async (command) => {
        if (command instanceof QueryCommand)
          throw Object.assign(Error("sensitive dependency details"), { name });
        return db.send(command);
      });
      const response = await invoke("GET /deliveries", volunteer, {
        rawQueryString: "limit=25",
        body: undefined,
      });
      expect(response.statusCode).toBe(status);
      expect(response.headers).toMatchObject({
        "Content-Type": "application/json",
      });
      expect(typeof response.body).toBe("string");
      expect(JSON.parse(response.body!)).toMatchObject({
        success: false,
        error: { code },
        requestId: "r",
      });
      expect(response.body).not.toContain("sensitive dependency details");
      expect(JSON.stringify(vi.mocked(console.error).mock.calls)).not.toContain(
        "sensitive dependency details",
      );
    },
  );
  it("returns minimized eligible available tasks and authorized full details after claim", async () => {
    const list = await listDeliveries(volunteer, { limit: 25 }, true);
    expect(list.data[0]).toEqual({
      id: "delivery-a",
      centreId: "centre-a",
      shelterId: "shelter-a",
      category: "BLANKET",
      unit: "blanket",
      quantity: 40,
      state: "AVAILABLE",
      urgency: "HIGH",
      version: 1,
    });
    expect(await deliveryDetail(volunteer, "delivery-a")).toEqual(list.data[0]);
    await act("claim");
    const detail = await deliveryDetail(volunteer, "delivery-a");
    expect(detail).toHaveProperty("requirementId", "req-a");
    expect(detail).toMatchObject({
      centre: {
        id: "centre-a",
        name: "Synthetic centre-a",
        publicAddress: "Synthetic address",
      },
      shelter: {
        id: "shelter-a",
        name: "Synthetic shelter-a",
        publicAddress: "Synthetic address",
      },
    });
    expect(JSON.stringify(detail)).not.toMatch(
      /"PK"|"SK"|entityType|email|displayName/,
    );
    expect((await listDeliveries(otherVolunteer, { limit: 25 })).data).toEqual(
      [],
    );
    expect((await listDeliveries(centre, { limit: 25 })).data).toHaveLength(1);
    expect((await listDeliveries(shelter, { limit: 25 })).data).toHaveLength(1);
  });
  it("keeps terminal tasks in assigned volunteer history; released tasks are no longer owned", async () => {
    seed("VERIFIED");
    expect(
      (await listDeliveries(volunteer, { limit: 25, state: "VERIFIED" })).data,
    ).toHaveLength(1);
    seed("AVAILABLE");
    expect((await listDeliveries(volunteer, { limit: 25 })).data).toEqual([]);
  });
  it("excludes inactive organizations from available tasks while allowing reduced requirements", async () => {
    db.save(requirement("req-a", { requestedQty: 0, activeAllocatedQty: 40 }));
    expect(
      (await listDeliveries(volunteer, { limit: 25 }, true)).data,
    ).toHaveLength(1);
    db.save(org("shelter-a", "SHELTER", { active: false }));
    expect((await listDeliveries(volunteer, { limit: 25 }, true)).data).toEqual(
      [],
    );
    await expect(deliveryDetail(volunteer, "delivery-a")).rejects.toMatchObject(
      { statusCode: 404 },
    );
  });
  it("preserves filtered-empty pagination and scopes cursors to identity, filters and route", async () => {
    db.save({ ...all("DELIVERY")[0]!, SK: "delivery-b", id: "delivery-b" });
    const first = await listDeliveries(volunteer, {
      limit: 1,
      state: "ASSIGNED",
    });
    expect(first.data).toEqual([]);
    expect(first.nextCursor).toBeTruthy();
    const next = await listDeliveries(volunteer, {
      limit: 1,
      state: "ASSIGNED",
      cursor: first.nextCursor!,
    });
    expect(next.nextCursor).toBeNull();
    await expect(
      listDeliveries(otherVolunteer, {
        limit: 25,
        state: "ASSIGNED",
        cursor: first.nextCursor!,
      }),
    ).rejects.toMatchObject({ statusCode: 400 });
    await expect(
      listDeliveries(volunteer, { limit: 25, cursor: first.nextCursor! }, true),
    ).rejects.toMatchObject({ statusCode: 400 });
    expect(
      db.calls
        .filter((c) => c instanceof QueryCommand)
        .every(
          (c) =>
            c.input.Limit! <= 50 &&
            c.input.ConsistentRead &&
            !c.input.IndexName,
        ),
    ).toBe(true);
  });
  it("rejects scope broadening, wrong roles and invalid available state filters", async () => {
    await expect(
      listDeliveries(volunteer, { limit: 25, centreId: "centre-a" }),
    ).rejects.toMatchObject({ statusCode: 400 });
    await expect(
      listDeliveries(volunteer, { limit: 25, state: "VERIFIED" }, true),
    ).rejects.toMatchObject({ statusCode: 400 });
    await expect(
      listDeliveries(admin, { limit: 25 }, true),
    ).rejects.toMatchObject({ statusCode: 403 });
    await expect(
      listDeliveries({ ...admin, role: "DONOR" }, { limit: 25 }),
    ).rejects.toMatchObject({ statusCode: 403 });
  });
  it("maps all new routes and denies anonymous requests, invalid list queries and unsupported actions", async () => {
    for (const route of [
      "GET /deliveries",
      "GET /deliveries/available",
      "GET /deliveries/{id}",
    ]) {
      expect((await invoke(route)).statusCode).toBe(200);
      expect(
        (await invoke(route, volunteer, { requestContext: { requestId: "r" } }))
          .statusCode,
      ).toBe(401);
    }
    for (const action of [
      "claim",
      "release",
      "pickup",
      "arrive",
      "verify",
    ] as const) {
      seed(fromState[action]);
      expect(
        (
          await invoke(`POST /deliveries/{id}/${action}`, actorFor[action], {
            body: JSON.stringify(bodyFor(action)),
          })
        ).statusCode,
      ).toBe(200);
    }
    expect(
      (
        await invoke("GET /deliveries", volunteer, {
          rawQueryString: "limit=51",
        })
      ).statusCode,
    ).toBe(400);
    expect((await invoke("POST /deliveries/{id}/complete")).statusCode).toBe(
      404,
    );
  });
});

describe("M12.1 actual receipt and discrepancy review", () => {
  function awaiting() {
    seed("AWAITING_VERIFICATION", {
      quantity: 50,
      dispatchedQty: 50,
      pickedUpAt: now,
      arrivedAt: now,
    });
    db.save(stock("centre-a", { available: 10, reserved: 0, inTransit: 50 }));
    db.save(requirement("req-a", { requestedQty: 60, activeAllocatedQty: 50 }));
  }
  const verify = (actualQuantity = 46, changes = {}, k = key) =>
    act(
      "verify",
      {
        expectedVersion: 1,
        actualQuantity,
        ...(actualQuantity < 50
          ? { discrepancyReason: "Four items absent from counted handover" }
          : {}),
        ...changes,
      },
      k,
    );
  const resolve = (changes = {}, k = key2, actor: Actor = admin) =>
    resolveDiscrepancy(
      actor,
      "delivery-a",
      {
        expectedVersion: 2,
        confirmWriteOff: true,
        resolutionNotes: "Confirmed unrecoverable after count review",
        ...changes,
      },
      k,
      "resolution-request",
    );
  beforeEach(awaiting);
  it.each([50, 46, 0])(
    "atomically records actual receipt %s from 50 with conserved stock",
    async (actual) => {
      const result = await verify(actual);
      expect(result.data).toMatchObject({
        state: "VERIFIED",
        quantity: 50,
        dispatchedQty: 50,
        actualReceivedQty: actual,
        missingQty: 50 - actual,
        discrepancyStatus: actual === 50 ? "NONE" : "PENDING_REVIEW",
        verifiedBy: shelter.userId,
      });
      expect(all("INVENTORY")[0]).toMatchObject({
        receivedTotal: 60,
        available: 10,
        reserved: 0,
        inTransit: 0,
        deliveredTotal: actual,
        unaccountedQty: 50 - actual,
        writtenOffTotal: 0,
      });
      const requirement = requirementSchema.parse(all("REQUIREMENT")[0]);
      expect(requirement).toMatchObject({
        requestedQty: 60,
        activeAllocatedQty: 0,
        deliveredQty: actual,
      });
      expect(requirementQuantities(requirement)).toMatchObject({
        remainingToDeliver: 60 - actual,
        unallocatedNeed: 60 - actual,
      });
      expect(all("AUDIT")[0]).toMatchObject({
        action: "DELIVERY_VERIFIED",
        metadata: expect.objectContaining({
          actualReceivedQty: actual,
          missingQty: 50 - actual,
        }),
      });
      expect(all("IDEMPOTENCY")).toHaveLength(1);
      if (actual === 46)
        expect(
          (100 * requirement.deliveredQty) / requirement.requestedQty,
        ).toBeCloseTo(76.67, 2);
      invariants();
    },
  );
  it.each([51, -1, 1.5, "46", null])(
    "rejects invalid receipt %s",
    async (actualQuantity) => {
      const before = structuredClone([...db.records.values()]);
      await expect(
        act("verify", {
          expectedVersion: 1,
          actualQuantity,
          discrepancyReason: "Count observation",
        }),
      ).rejects.toMatchObject({ statusCode: 400 });
      expect([...db.records.values()]).toEqual(before);
    },
  );
  it.each([undefined, "", "  ", "oops", "x".repeat(1001)])(
    "requires a bounded meaningful discrepancy observation %s",
    async (discrepancyReason) => {
      await expect(verify(46, { discrepancyReason })).rejects.toMatchObject({
        statusCode: 400,
      });
      expect(all("AUDIT")).toHaveLength(0);
    },
  );
  it("supports valid legacy inventory without the new counters during verification", async () => {
    const legacy = all("INVENTORY")[0]!;
    delete legacy.unaccountedQty;
    delete legacy.writtenOffTotal;
    db.save(legacy);
    await verify();
    invariants();
    expect(all("INVENTORY")[0]?.unaccountedQty).toBe(4);
  });
  it("derives receipt only for legacy VERIFIED records and preserves explicit zero", () => {
    const legacy = deliverySchema.parse({
      ...all("DELIVERY")[0],
      state: "VERIFIED",
    });
    expect(toDeliveryDto(legacy)).toMatchObject({
      actualReceivedQty: 50,
      missingQty: 0,
      discrepancyStatus: "NONE",
    });
    expect(
      toDeliveryDto(deliverySchema.parse(all("DELIVERY")[0])).actualReceivedQty,
    ).toBeUndefined();
  });
  it("lists pending and resolved discrepancies with role and cursor scope", async () => {
    await verify();
    const pending = await listDeliveries(admin, {
      limit: 1,
      discrepancyStatus: "PENDING_REVIEW",
    });
    expect(pending.data).toHaveLength(1);
    await expect(
      listDeliveries(shelter, {
        limit: 1,
        discrepancyStatus: "PENDING_REVIEW",
      }),
    ).rejects.toMatchObject({ statusCode: 403 });
    await resolve();
    expect(
      (
        await listDeliveries(admin, {
          limit: 25,
          discrepancyStatus: "PENDING_REVIEW",
        })
      ).data,
    ).toHaveLength(0);
    expect(
      (
        await listDeliveries(admin, {
          limit: 25,
          discrepancyStatus: "RESOLVED",
        })
      ).data,
    ).toHaveLength(1);
  });
  it("writes off once, preserves fulfillment/availability/history, audits and replays exact response", async () => {
    await verify();
    const requirementBefore = all("REQUIREMENT")[0];
    const result = await resolve();
    expect(await resolve()).toEqual(result);
    expect(result.data).toMatchObject({
      discrepancyStatus: "RESOLVED",
      missingQty: 4,
      actualReceivedQty: 46,
      resolvedBy: admin.userId,
      resolutionNotes: "Confirmed unrecoverable after count review",
    });
    expect(all("INVENTORY")[0]).toMatchObject({
      unaccountedQty: 0,
      writtenOffTotal: 4,
      available: 10,
      deliveredTotal: 46,
      receivedTotal: 60,
    });
    expect(all("REQUIREMENT")[0]).toEqual(requirementBefore);
    expect(all("AUDIT").map((a) => a.action)).toEqual([
      "DELIVERY_VERIFIED",
      "DISCREPANCY_WRITTEN_OFF",
    ]);
    await expect(resolve({}, key)).rejects.toMatchObject({ statusCode: 409 });
    await expect(
      resolve({ resolutionNotes: "Changed factual notes" }),
    ).rejects.toMatchObject({ code: "IDEMPOTENCY_KEY_REUSED" });
    invariants();
  });
  it("omits administrator notes and identity from shelter, centre and volunteer reads", async () => {
    await verify();
    await resolve();
    for (const actor of [shelter, centre, volunteer]) {
      const detail = await deliveryDetail(actor, "delivery-a");
      expect(detail).not.toHaveProperty("resolutionNotes");
      expect(detail).not.toHaveProperty("resolvedBy");
      for (const row of (await listDeliveries(actor, { limit: 25 })).data)
        expect(row).not.toHaveProperty("resolutionNotes");
    }
    expect(await deliveryDetail(admin, "delivery-a")).toHaveProperty(
      "resolutionNotes",
    );
  });
  it.each([false, undefined])(
    "requires explicit write-off confirmation %s",
    async (confirmWriteOff) => {
      await verify();
      await expect(resolve({ confirmWriteOff })).rejects.toMatchObject({
        statusCode: 400,
      });
    },
  );
  it.each([undefined, "", "  ", "oops", "x".repeat(2001)])(
    "requires meaningful resolution notes %s",
    async (resolutionNotes) => {
      await verify();
      await expect(resolve({ resolutionNotes })).rejects.toMatchObject({
        statusCode: 400,
      });
      expect(all("INVENTORY")[0]?.unaccountedQty).toBe(4);
    },
  );
  it.each(["VOLUNTEER", "CENTRE_MANAGER", "SHELTER_MANAGER", "DONOR"] as const)(
    "rejects resolution by %s",
    async (role) => {
      await verify();
      await expect(
        resolve(
          {},
          key2,
          role === "CENTRE_MANAGER"
            ? centre
            : role === "SHELTER_MANAGER"
              ? shelter
              : role === "VOLUNTEER"
                ? volunteer
                : { ...admin, role: "DONOR" },
        ),
      ).rejects.toMatchObject({ statusCode: 403 });
    },
  );
  it("rejects inactive and cross-campaign admins", async () => {
    await verify();
    for (const actor of [
      { ...admin, active: false },
      { ...admin, campaignId: "other" },
    ])
      await expect(resolve({}, key2, actor)).rejects.toMatchObject({
        statusCode: 403,
      });
  });
  it("rejects stale resolution and exact receipt cases", async () => {
    await verify(50);
    await expect(resolve()).rejects.toMatchObject({ statusCode: 409 });
    awaiting();
    await verify(46, {}, key2);
    await expect(resolve({ expectedVersion: 1 })).rejects.toMatchObject({
      statusCode: 409,
    });
  });
  it.each(["verify", "resolve"] as const)(
    "allows only one concurrent %s and matching-key replay",
    async (action) => {
      if (action === "resolve") await verify();
      const results = await Promise.allSettled(
        action === "verify"
          ? [verify(), verify(46, {}, key2)]
          : [resolve(), resolve({}, key)],
      );
      expect(results.filter((r) => r.status === "fulfilled")).toHaveLength(1);
      expect(all("AUDIT")).toHaveLength(action === "verify" ? 1 : 2);
      invariants();
    },
  );
  it("replays partial verification and rejects changed count or reason under its key", async () => {
    const result = await verify();
    expect(await verify()).toEqual(result);
    await expect(verify(45)).rejects.toMatchObject({
      code: "IDEMPOTENCY_KEY_REUSED",
    });
    await expect(
      verify(46, { discrepancyReason: "Changed observation" }),
    ).rejects.toMatchObject({ code: "IDEMPOTENCY_KEY_REUSED" });
  });
  it.each(["actor", "inventory", "requirement", "organization"] as const)(
    "rolls back partial verification after commit-time %s revision",
    async (target) => {
      const beforeStock = structuredClone(all("INVENTORY")[0]);
      db.beforeCommit = () => {
        db.beforeCommit = undefined;
        const row =
          target === "actor"
            ? db.read({ PK: `USER#${shelter.userId}`, SK: "PROFILE" })!
            : target === "inventory"
              ? all("INVENTORY")[0]!
              : target === "requirement"
                ? all("REQUIREMENT")[0]!
                : db.read({ PK: `CAMP#${campaignId}#ORG`, SK: "shelter-a" })!;
        db.save({
          ...row,
          version: Number(row.version) + 1,
          ...(target === "actor" ? { active: false } : {}),
        });
      };
      await expect(verify()).rejects.toMatchObject({
        statusCode: expect.any(Number),
      });
      expect(all("DELIVERY")[0]?.state).toBe("AWAITING_VERIFICATION");
      expect(all("AUDIT")).toHaveLength(0);
      expect(all("IDEMPOTENCY")).toHaveLength(0);
      expect(all("INVENTORY")[0]?.deliveredTotal).toBe(
        beforeStock?.deliveredTotal,
      );
      invariants();
    },
  );
  it.each(["actor", "inventory", "delivery", "failure"] as const)(
    "rolls back write-off after %s change/failure",
    async (target) => {
      await verify();
      db.beforeCommit = () => {
        db.beforeCommit = undefined;
        if (target === "failure") {
          db.failure = Object.assign(new Error("private error"), {
            name: "ValidationException",
          });
          return;
        }
        const row =
          target === "actor"
            ? db.read({ PK: `USER#${admin.userId}`, SK: "PROFILE" })!
            : all(target === "inventory" ? "INVENTORY" : "DELIVERY")[0]!;
        db.save({
          ...row,
          version: Number(row.version) + 1,
          ...(target === "actor" ? { active: false } : {}),
        });
      };
      await expect(resolve()).rejects.toBeDefined();
      expect(all("INVENTORY")[0]).toMatchObject({
        unaccountedQty: 4,
        writtenOffTotal: 0,
      });
      expect(all("DELIVERY")[0]?.discrepancyStatus).toBe("PENDING_REVIEW");
      expect(all("AUDIT")).toHaveLength(1);
      expect(all("IDEMPOTENCY")).toHaveLength(1);
      invariants();
    },
  );
  it("rejects forged missing quantity and never accepts partial pickup", async () => {
    await expect(verify(46, { missingQty: 0 })).rejects.toMatchObject({
      statusCode: 400,
    });
    seed("ASSIGNED");
    await expect(
      act("pickup", { expectedVersion: 1, actualQuantity: 39 }),
    ).rejects.toMatchObject({ code: "QUANTITY_MISMATCH" });
  });
});

describe("M12.1 route and historical response regressions", () => {
  function pending() {
    seed("AWAITING_VERIFICATION");
    return act("verify", {
      expectedVersion: 1,
      actualQuantity: 36,
      discrepancyReason: "Four blankets missing at handover",
    });
  }
  const writeOff = () =>
    resolveDiscrepancy(
      admin,
      "delivery-a",
      {
        expectedVersion: 2,
        confirmWriteOff: true,
        resolutionNotes: "Confirmed unrecoverable after review",
      },
      key2,
      "r",
    );
  it("routes an authenticated administrator write-off with the existing proxy envelope", async () => {
    await pending();
    const response = (await lambdaHandler(
      {
        routeKey: "POST /deliveries/{id}/resolve-discrepancy",
        headers: {
          "content-type": "application/json",
          "idempotency-key": key2,
        },
        pathParameters: { id: "delivery-a" },
        body: JSON.stringify({
          expectedVersion: 2,
          confirmWriteOff: true,
          resolutionNotes: "Confirmed unrecoverable after review",
        }),
        requestContext: {
          requestId: "r",
          authorizer: {
            jwt: { claims: { sub: admin.userId, token_use: "access" } },
          },
        },
      } as unknown as APIGatewayProxyEventV2WithJWTAuthorizer,
      {} as Context,
      () => {},
    )) as APIGatewayProxyStructuredResultV2;
    expect(response.statusCode).toBe(200);
    expect(JSON.parse(response.body!)).toMatchObject({
      success: true,
      requestId: "r",
      data: {
        discrepancyStatus: "RESOLVED",
        missingQty: 4,
        actualReceivedQty: 36,
      },
    });
  });
  it("replays saved legacy verification responses without new fields or duplicate stock", async () => {
    seed("AWAITING_VERIFICATION");
    await act("verify");
    const record = all("IDEMPOTENCY")[0]!;
    const summary = { ...(record.responseSummary as Record<string, unknown>) };
    for (const field of [
      "dispatchedQty",
      "actualReceivedQty",
      "missingQty",
      "discrepancyReason",
      "discrepancyStatus",
      "verifiedBy",
    ])
      delete summary[field];
    db.save({ ...record, responseSummary: summary });
    expect((await act("verify")).data).toEqual(summary);
    expect(all("INVENTORY")[0]?.deliveredTotal).toBe(40);
    expect(all("AUDIT")).toHaveLength(1);
  });
  it("replays matching concurrent write-offs with a single audit and quantity movement", async () => {
    await pending();
    const [a, b] = await Promise.all([writeOff(), writeOff()]);
    expect(a).toEqual(b);
    expect(all("AUDIT")).toHaveLength(2);
    expect(all("INVENTORY")[0]?.writtenOffTotal).toBe(4);
    invariants();
  });
  it("protects both new inventory counters even if a conflicting writer fails to increment version", async () => {
    await pending();
    db.beforeCommit = () => {
      db.beforeCommit = undefined;
      const row = all("INVENTORY")[0]!;
      db.save({ ...row, unaccountedQty: 3, writtenOffTotal: 1 });
    };
    await expect(writeOff()).rejects.toMatchObject({ statusCode: 409 });
    expect(all("DELIVERY")[0]?.discrepancyStatus).toBe("PENDING_REVIEW");
    expect(all("AUDIT")).toHaveLength(1);
    invariants();
  });
  it("retains filter-bound cursors for pending cases including sparse pages", async () => {
    await pending();
    db.save({ ...all("DELIVERY")[0]!, id: "delivery-b", SK: "delivery-b" });
    const page = await listDeliveries(admin, {
      limit: 1,
      discrepancyStatus: "PENDING_REVIEW",
    });
    expect(page.nextCursor).toBeTruthy();
    await expect(
      listDeliveries(admin, {
        limit: 1,
        discrepancyStatus: "RESOLVED",
        cursor: page.nextCursor!,
      }),
    ).rejects.toMatchObject({ statusCode: 400 });
    expect(
      (
        await listDeliveries(admin, {
          limit: 1,
          discrepancyStatus: "PENDING_REVIEW",
          cursor: page.nextCursor!,
        })
      ).data,
    ).toHaveLength(1);
  });
  it("reconciles a lost write-off response through its persistent committed result", async () => {
    await pending();
    db.afterCommit = () => {
      db.afterCommit = undefined;
      throw Object.assign(new Error("lost response"), { name: "TimeoutError" });
    };
    expect((await writeOff()).data.discrepancyStatus).toBe("RESOLVED");
    expect(all("AUDIT")).toHaveLength(2);
    invariants();
  });
});

describe("M12.1 compatibility with pooled stock and deterministic allocation", () => {
  it.each(["receipt", "reserve", "cancel"] as const)(
    "preserves both discrepancy buckets during %s",
    async (action) => {
      const current = stock("centre-a", {
        available: 40,
        reserved: 10,
        unaccountedQty: 6,
        writtenOffTotal: 4,
      });
      db.save(current);
      const item =
        action === "receipt"
          ? prepareStockIncrease(current, "centre-a", "BLANKET", 5, now)
          : prepareReservation(current, action === "reserve" ? 5 : -5, now);
      await db.send(new TransactWriteCommand({ TransactItems: [item] }));
      expect(all("INVENTORY")[0]).toMatchObject({
        unaccountedQty: 6,
        writtenOffTotal: 4,
        receivedTotal: action === "receipt" ? 65 : 60,
      });
      invariants();
    },
  );
  it.each(["receipt", "reserve", "cancel"] as const)(
    "accepts missing legacy buckets for %s transaction conditions",
    async (action) => {
      const current = stock("centre-a", { available: 50, reserved: 10 });
      const legacy: Record<string, unknown> = { ...current };
      delete legacy.unaccountedQty;
      delete legacy.writtenOffTotal;
      db.save(legacy);
      await db.send(
        new TransactWriteCommand({
          TransactItems: [
            action === "receipt"
              ? prepareStockIncrease(current, "centre-a", "BLANKET", 5, now)
              : prepareReservation(current, action === "reserve" ? 5 : -5, now),
          ],
        }),
      );
      invariants();
    },
  );
  it("allocates available stock only and restored partial demand can receive another allocation", async () => {
    const inventory = stock("centre-a", {
      available: 10,
      deliveredTotal: 46,
      unaccountedQty: 3,
      writtenOffTotal: 1,
    });
    const req = requirement("req-a", { requestedQty: 60, deliveredQty: 46 });
    const plan = planAllocations({
      campaignId,
      inventory: [inventory],
      requirements: [req],
      organizations: [org(), org("shelter-a", "SHELTER")],
    });
    expect(plan.proposals).toHaveLength(1);
    expect(plan.proposals[0]?.quantity).toBe(10);
    expect(plan.remainingUnallocated[0]?.quantity).toBe(4);
    expect(
      planAllocations({
        campaignId,
        inventory: [{ ...inventory, available: 0 }],
        requirements: [req],
        organizations: [org(), org("shelter-a", "SHELTER")],
      }).proposals,
    ).toHaveLength(0);
  });
});
