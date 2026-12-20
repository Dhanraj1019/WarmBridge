import { beforeEach, describe, expect, it, vi } from "vitest";
import { QueryCommand } from "@aws-sdk/lib-dynamodb";
import type {
  APIGatewayProxyEventV2WithJWTAuthorizer,
  APIGatewayProxyStructuredResultV2,
  Context,
} from "aws-lambda";
import {
  analyticsFixtures,
  analyticsClock,
} from "../helpers/analytics-fixtures.js";
import {
  admin,
  campaignId,
  profile,
  requirement,
} from "../helpers/allocation-fixtures.js";
import {
  calculateAnalytics,
  analyticsOverview,
} from "../../src/services/analytics.service.js";
import { loadAnalyticsSources } from "../../src/repositories/analytics.repository.js";
import { lambdaHandler } from "../../src/handlers/operations.js";
import {
  memoryDatabase,
  type MemoryDatabase,
} from "../helpers/memory-dynamodb.js";
const { send } = vi.hoisted(() => ({ send: vi.fn() }));
vi.mock("../../src/config/dynamodb.js", () => ({ documentClient: { send } }));
let db: MemoryDatabase;
beforeEach(() => {
  process.env.TABLE_NAME = "synthetic-table";
  process.env.CAMPAIGN_ID = campaignId;
  db = memoryDatabase();
  db.save(profile());
  send.mockImplementation(db.send);
});
const calculate = () =>
  calculateAnalytics(
    analyticsFixtures(),
    campaignId,
    "campaign",
    analyticsClock,
  );
describe("authoritative analytics arithmetic", () => {
  it("separates receipts, cancelled and pending pledges, and walk-ins without duplication", () => {
    const r = calculate();
    expect(r.donations).toEqual({
      records: 4,
      receivedRecords: 2,
      pendingRecords: 1,
      cancelledRecords: 1,
      walkInRecords: 1,
      pledged: 29,
      pendingPledged: 5,
      received: 20,
    });
    expect(
      r.donationCategories.find((x) => x.category === "BLANKET")?.received,
    ).toBe(20);
  });
  it("conserves inventory and provides exact categories and centre contributions", () => {
    const r = calculate();
    expect(r.inventory).toEqual({
      received: 20,
      available: 10,
      reserved: 1,
      inTransit: 2,
      delivered: 5,
      unaccounted: 1,
      writtenOff: 1,
    });
    expect(r.inventory.received).toBe(
      Object.entries(r.inventory)
        .filter(([key]) => key !== "received")
        .reduce((sum, [, n]) => sum + n, 0),
    );
    expect(r.centres[0]?.donationReceived).toBe(20);
    expect(
      r.inventoryCategories.find((x) => x.category === "SOCKS")?.received,
    ).toBe(0);
  });
  it("reports inconsistent counters without changing them", () => {
    const s = analyticsFixtures();
    s.inventory[0]!.available = 9;
    const r = calculateAnalytics(s, campaignId);
    expect(r.quality.inventoryImbalances).toBe(1);
    expect(r.inventory.available).toBe(9);
    expect(s.inventory[0]!.available).toBe(9);
  });
  it("weights fulfillment by quantities instead of averaging percentages", () => {
    const s = analyticsFixtures();
    s.requirements.push(requirement("req-b", { requestedQty: 90 }));
    const r = calculateAnalytics(s, campaignId);
    expect(r.requirements.fulfillmentPercent).toBe(5);
    expect(r.requirements.outstanding).toBe(95);
    expect(r.shelters[0]?.fulfillmentPercent).toBe(5);
  });
  it("retains withdrawn history and outstanding commitments with zero requested", () => {
    const s = analyticsFixtures();
    s.requirements = [
      requirement("withdrawn", {
        requestedQty: 0,
        deliveredQty: 2,
        activeAllocatedQty: 3,
      }),
    ];
    const r = calculateAnalytics(s, campaignId);
    expect(r.requirements).toMatchObject({
      requested: 0,
      fulfilled: 2,
      creditedFulfilled: 0,
      fulfillmentPercent: null,
      committed: 3,
      open: 1,
      withdrawn: 1,
      overcommitted: 5,
    });
  });
  it("handles partial, zero and historical exact verified receipts", () => {
    const r = calculate();
    expect(r.deliveries).toMatchObject({
      verified: 3,
      verifiedReceived: 5,
      missing: 2,
      unresolved: 1,
      resolved: 1,
      unresolvedMissing: 1,
      writtenOff: 1,
      allocated: 12,
      dispatched: 10,
      cancelled: 1,
      ongoing: 4,
    });
    expect(r.deliveries.completionPercent).toBeCloseTo((3 / 7) * 100);
  });
  it("attributes inactive and legacy volunteer contributions using final authoritative assignment", () => {
    const r = calculate();
    expect(r.volunteers).toMatchObject({
      total: 1,
      active: 0,
      inactive: 1,
      withCompletions: 1,
      withAssignments: 1,
    });
    expect(r.volunteerContributions[0]).toMatchObject({
      active: false,
      completed: 3,
      verifiedItems: 5,
      assigned: 1,
    });
  });
  it("preserves campaign totals for unresolved historical volunteer identities", () => {
    const s = analyticsFixtures();
    s.members = [];
    const r = calculateAnalytics(s, campaignId);
    expect(r.deliveries.verifiedReceived).toBe(5);
    expect(r.volunteers.unattributedDeliveries).toBe(3);
    expect(r.volunteerContributions[0]?.active).toBeNull();
  });
  it("uses receipt dates, never pledge creation dates, and keeps snapshot metrics unfiltered", () => {
    const s = analyticsFixtures();
    const r = calculateAnalytics(s, campaignId, "7d", analyticsClock);
    expect(r.activity.received).toBe(20);
    expect(r.trends.days.find((d) => d.date === "2026-11-01")).toBeUndefined();
    expect(r.inventory.received).toBe(20);
    expect(r.period.from).toBe("2026-12-14T00:00:00.000Z");
    expect(
      calculateAnalytics(s, campaignId, "30d", analyticsClock).period.from,
    ).toBe("2026-11-21T00:00:00.000Z");
  });
  it("marks dated delivery quantities unavailable for missing verification dates", () => {
    const s = analyticsFixtures();
    delete s.deliveries[0]!.verifiedAt;
    const r = calculateAnalytics(s, campaignId, "7d", analyticsClock);
    expect(r.activity.verifiedDelivered).toBeNull();
    expect(r.trends.available).toBe(false);
    expect(r.deliveries.verifiedReceived).toBe(5);
    expect(r.deliveries.duration.unavailable).toBe(1);
  });
  it("uses null duration and percentages for an empty campaign", () => {
    const r = calculateAnalytics(
      {
        organizations: [],
        inventory: [],
        requirements: [],
        donations: [],
        deliveries: [],
        members: [],
      },
      campaignId,
    );
    expect(r.deliveries.duration.minutes).toBeNull();
    expect(r.requirements.fulfillmentPercent).toBeNull();
    expect(r.donations.received).toBe(0);
    expect(r.trends.days).toEqual([]);
  });
  it("never exposes private shelter locations or canonical Cognito metadata", () => {
    const s = analyticsFixtures();
    const r = JSON.stringify(calculateAnalytics(s, campaignId));
    for (const key of [
      "publicAddress",
      "latitude",
      "longitude",
      "userPoolId",
      "username",
      "password",
      "tokensValidAfter",
    ])
      expect(r).not.toContain(key);
  });
});
describe("bounded read-only source retrieval and authorization", () => {
  function seed() {
    const s = analyticsFixtures();
    Object.values(s)
      .flat()
      .forEach((row) => db.save(row));
  }
  const event = (changes = {}) =>
    ({
      version: "2.0",
      rawPath: "/analytics/overview",
      headers: {},
      isBase64Encoded: false,
      routeKey: "GET /analytics/overview",
      rawQueryString: "",
      requestContext: {
        requestId: "analytics-test",
        authorizer: {
          jwt: {
            claims: { sub: admin.userId, token_use: "access" },
            scopes: [],
          },
        },
      },
      ...changes,
    }) as unknown as APIGatewayProxyEventV2WithJWTAuthorizer;
  const handler = async (changes = {}) =>
    (await lambdaHandler(
      event(changes),
      {} as Context,
      () => {},
    )) as APIGatewayProxyStructuredResultV2;
  it("returns a validated ADMIN response using queries and gets only", async () => {
    seed();
    const r = await handler();
    expect(r?.statusCode).toBe(200);
    expect(JSON.parse(r!.body!).data.donations.received).toBe(20);
    expect(
      db.calls.every((c) =>
        ["GetCommand", "QueryCommand"].includes(c.constructor.name),
      ),
    ).toBe(true);
  });
  it.each(["DONOR", "VOLUNTEER", "CENTRE_MANAGER", "SHELTER_MANAGER"])(
    "rejects role %s",
    async (role) => {
      db.save(
        profile({
          role,
          ...(role.includes("MANAGER") ? { organizationId: "centre-a" } : {}),
        }),
      );
      expect((await handler())?.statusCode).toBe(403);
      expect(db.calls.some((c) => c instanceof QueryCommand)).toBe(false);
    },
  );
  it("rejects inactive actors", async () => {
    db.save(profile({ active: false }));
    expect((await handler())?.statusCode).toBe(403);
  });
  it("rejects cross-campaign actors before partition reads", async () => {
    await expect(
      analyticsOverview({ ...admin, campaignId: "other" }, "campaign"),
    ).rejects.toMatchObject({ statusCode: 403 });
    expect(db.calls).toHaveLength(0);
  });
  it("rejects missing authentication", async () => {
    expect(
      (
        await handler({
          requestContext: { requestId: "missing", authorizer: {} },
        })
      )?.statusCode,
    ).toBe(401);
  });
  it.each(["period=year", "period=7d&period=30d", "campaignId=other"])(
    "rejects unsupported or duplicate query %s",
    async (rawQueryString) => {
      expect((await handler({ rawQueryString }))?.statusCode).toBe(400);
    },
  );
  it("retrieves all pages", async () => {
    for (let n = 0; n < 51; n++)
      db.save({
        ...analyticsFixtures().donations[0],
        id: `d-${n}`,
        SK: `d-${n}`,
      });
    const r = await loadAnalyticsSources();
    expect(r.donations).toHaveLength(51);
    expect(
      db.calls.filter(
        (c) =>
          c instanceof QueryCommand &&
          c.input.ExpressionAttributeValues?.[":pk"] ===
            `CAMP#${campaignId}#DONATION`,
      ),
    ).toHaveLength(2);
  });
  it("rejects a repeated pagination cursor rather than returning partial totals", async () => {
    db.queryResult = {
      Items: [],
      LastEvaluatedKey: { PK: `CAMP#${campaignId}#ORG`, SK: "repeat" },
    };
    await expect(loadAnalyticsSources()).rejects.toMatchObject({
      code: "ANALYTICS_INCOMPLETE",
    });
  });
  it("rejects malformed and foreign-campaign records", async () => {
    db.save({ ...analyticsFixtures().donations[0], campaignId: "other" });
    await expect(loadAnalyticsSources()).rejects.toMatchObject({
      code: "ANALYTICS_INCOMPLETE",
    });
  });
  it("rejects source overflow with no partial report", async () => {
    const base = analyticsFixtures().donations[0]!;
    for (let n = 0; n < 2001; n++)
      db.save({ ...base, id: `d-${n}`, SK: `d-${n}` });
    await expect(loadAnalyticsSources()).rejects.toMatchObject({
      code: "ANALYTICS_INCOMPLETE",
    });
  });
  it("returns no report when source queries fail or the execution budget is exhausted", async () => {
    send.mockRejectedValueOnce(
      Object.assign(new Error("private details"), {
        name: "ProvisionedThroughputExceededException",
      }),
    );
    await expect(loadAnalyticsSources()).rejects.toThrow();
    await expect(loadAnalyticsSources(Date.now() - 1)).rejects.toMatchObject({
      code: "ANALYTICS_INCOMPLETE",
    });
  });
});
