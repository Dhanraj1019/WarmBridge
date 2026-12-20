import { generateAllocations } from "../../src/services/allocation.service.js";
import { stock } from "../helpers/allocation-fixtures.js";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { BatchGetCommand, QueryCommand } from "@aws-sdk/lib-dynamodb";
import {
  memoryDatabase,
  type MemoryDatabase,
} from "../helpers/memory-dynamodb.js";
import {
  org,
  admin,
  campaignId,
  profile,
  requirement,
  now,
} from "../helpers/allocation-fixtures.js";
import { organizationSchema } from "../../src/schemas/organization.js";
import { listPublicCentres } from "../../src/repositories/organization.repository.js";
import {
  listOrganizations,
  addDeliveryLocations,
  deliveryLocationDto,
} from "../../src/repositories/organization-map.repository.js";
import {
  listDeliveries,
  deliveryDetail,
} from "../../src/repositories/delivery-read.repository.js";
import { transitionDelivery } from "../../src/services/delivery.service.js";
import { lambdaHandler } from "../../src/handlers/operations.js";
import type { DeliveryDto } from "../../src/types/allocations.js";
import type {
  APIGatewayProxyEventV2WithJWTAuthorizer,
  Context,
  APIGatewayProxyStructuredResultV2,
} from "aws-lambda";
const { send } = vi.hoisted(() => ({ send: vi.fn() }));
vi.mock("../../src/config/dynamodb.js", () => ({ documentClient: { send } }));
let db: MemoryDatabase;
const row: DeliveryDto = {
  id: "delivery-a",
  centreId: "centre-a",
  shelterId: "shelter-a",
  requirementId: "req-a",
  category: "BLANKET",
  unit: "blanket",
  quantity: 50,
  state: "ASSIGNED",
  volunteerId: "volunteer-a",
  version: 1,
  createdAt: now,
  updatedAt: now,
};
const volunteer = {
  ...admin,
  userId: "volunteer-a",
  role: "VOLUNTEER" as const,
};
const reviewed = {
  locationPrivacy: "PUBLIC",
  locationSource: "MANUAL",
  locationReviewedBy: "admin-sub",
  locationReviewedAt: now,
} as const;
beforeEach(() => {
  vi.stubEnv("TABLE_NAME", "mock-table");
  vi.stubEnv("CAMPAIGN_ID", campaignId);
  db = memoryDatabase();
  db.save(requirement("req-a", { activeAllocatedQty: 50 }));
  send.mockReset().mockImplementation(db.send);
  db.save(org("centre-a", "CENTRE", { latitude: 0, longitude: 0 }));
  db.save(org("shelter-a", "SHELTER", { latitude: 28, longitude: 77 }));
  db.save(profile());
  db.save(profile({ ...volunteer, PK: "USER#volunteer-a" }));
  db.save({
    ...row,
    PK: `CAMP#${campaignId}#DEL`,
    SK: row.id,
    entityType: "DELIVERY",
    campaignId,
    unit: undefined,
  });
  const stored = db.read({ PK: `CAMP#${campaignId}#DEL`, SK: row.id })!;
  delete stored.unit;
  db.save(stored);
});
describe("M13 coordinates and scoped directory", () => {
  it.each([
    [0, 0],
    [-90, -180],
    [90, 180],
    [28.61, 77.2],
  ])("accepts valid coordinate pair %s/%s", (latitude, longitude) =>
    expect(
      organizationSchema.safeParse({ ...org(), latitude, longitude }).success,
    ).toBe(true),
  );
  it.each([
    { latitude: 0 },
    { longitude: 0 },
    { latitude: NaN, longitude: 0 },
    { latitude: Infinity, longitude: 0 },
    { latitude: 91, longitude: 0 },
    { latitude: 0, longitude: -181 },
  ])("rejects incomplete or invalid coordinates %j", (change) =>
    expect(organizationSchema.safeParse({ ...org(), ...change }).success).toBe(
      false,
    ),
  );
  it("preserves legacy absence and exposes only active public centres", async () => {
    db.save(org("inactive", "CENTRE", { active: false }));
    const result = await listPublicCentres({ limit: 25 });
    expect(result.data).toEqual([
      {
        id: "centre-a",
        name: "Synthetic centre-a",
        publicAddress: "Synthetic address",
        latitude: 0,
        longitude: 0,
      },
    ]);
    expect(organizationSchema.parse(org())).not.toHaveProperty("latitude");
  });
  it("paginates ADMIN organizations without storage/profile disclosure", async () => {
    const first = await listOrganizations(admin, { limit: 1 });
    expect(first.data).toHaveLength(1);
    expect(first.nextCursor).toBeTruthy();
    const second = await listOrganizations(admin, {
      limit: 1,
      cursor: first.nextCursor!,
    });
    expect(second.data[0]?.type).toBe("SHELTER");
    expect(JSON.stringify(second)).not.toMatch(
      /PK|SK|entityType|volunteer|email/,
    );
  });
  it.each([
    { ...admin, active: false },
    { ...admin, campaignId: "other" },
    volunteer,
    { ...admin, role: "DONOR" as const },
  ])("rejects unauthorized directory readers %j", async (actor) => {
    await expect(listOrganizations(actor, { limit: 25 })).rejects.toMatchObject(
      { statusCode: 403 },
    );
    expect(db.calls).toHaveLength(0);
  });
  it("registers the existing documented ADMIN-only organization route", async () => {
    const result = (await lambdaHandler(
      {
        routeKey: "GET /organizations",
        headers: {},
        rawQueryString: "limit=25",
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
    expect(result.statusCode).toBe(200);
    expect(JSON.parse(result.body!).data).toHaveLength(2);
  });
});
describe("M13 bounded authorized delivery locations", () => {
  it.each(
    ["PUBLIC", "PROTECTED", "DEMONSTRATION", undefined].flatMap((source) =>
      ["PUBLIC", "PROTECTED", "DEMONSTRATION", undefined].map(
        (destination) => [source, destination] as const,
      ),
    ),
  )(
    "projects independent source/destination eligibility for %s/%s",
    async (source, destination) => {
      db.save(
        org("centre-a", "CENTRE", { ...reviewed, locationPrivacy: source }),
      );
      db.save(
        org("shelter-a", "SHELTER", {
          ...reviewed,
          locationPrivacy: destination,
        }),
      );
      const expected = {
        centre: { externalNavigationEligible: source === "PUBLIC" },
        shelter: { externalNavigationEligible: destination === "PUBLIC" },
      };
      expect(await deliveryDetail(volunteer, row.id)).toMatchObject(expected);
      expect(
        (await listDeliveries(volunteer, { limit: 25, includeLocations: true }))
          .data[0],
      ).toMatchObject(expected);
    },
  );
  it.each([
    "PUBLIC",
    "PROTECTED",
    "DEMONSTRATION",
    "UNREVIEWED",
    "LEGACY_UNKNOWN",
    undefined,
  ])(
    "derives external navigation from classification %s, never display names",
    (privacy) => {
      const organization = org("centre-a", "CENTRE", {
        ...reviewed,
        latitude: 0,
        longitude: 0,
      });
      // Explicit unknown labels are tested at the policy boundary; strict stored readers still reject them.
      const result = deliveryLocationDto({
        ...organization,
        locationPrivacy: privacy,
      } as typeof organization);
      expect(result.externalNavigationEligible).toBe(privacy === "PUBLIC");
    },
  );
  it.each([
    { locationReviewedBy: undefined },
    { locationReviewedAt: undefined },
    { locationSource: undefined },
    { locationReviewedAt: "invalid" },
    { latitude: 91, longitude: 0 },
    { latitude: 0, longitude: undefined },
    { publicAddress: "   " },
    { publicAddress: "Bad\naddress" },
  ])("fails closed for missing review or unusable location %j", (change) => {
    expect(
      deliveryLocationDto({ ...org(), ...reviewed, ...change })
        .externalNavigationEligible,
    ).toBe(false);
  });
  it("permits reviewed address fallback and rechecks changed stored classification", async () => {
    db.save(org("centre-a", "CENTRE", reviewed));
    db.save(org("shelter-a", "SHELTER", reviewed));
    expect(await deliveryDetail(volunteer, row.id)).toMatchObject({
      centre: { externalNavigationEligible: true },
      shelter: { externalNavigationEligible: true },
    });
    db.save(
      org("shelter-a", "SHELTER", {
        ...reviewed,
        locationPrivacy: "PROTECTED",
      }),
    );
    expect(await deliveryDetail(volunteer, row.id)).toMatchObject({
      centre: { externalNavigationEligible: true },
      shelter: { externalNavigationEligible: false },
    });
    await expect(
      deliveryDetail({ ...volunteer, userId: "other" }, row.id),
    ).rejects.toMatchObject({ statusCode: 404 });
  });
  it("exposes eligibility only after claim and removes locations after release", async () => {
    db.save(org("centre-a", "CENTRE", reviewed));
    db.save(org("shelter-a", "SHELTER", reviewed));
    await transitionDelivery(
      volunteer,
      row.id,
      "release",
      { expectedVersion: 1 },
      "10000000-0000-4000-8000-000000000001",
      "r",
    );
    expect(await deliveryDetail(volunteer, row.id)).not.toHaveProperty(
      "centre",
    );
    await transitionDelivery(
      volunteer,
      row.id,
      "claim",
      { expectedVersion: 2 },
      "10000000-0000-4000-8000-000000000002",
      "r",
    );
    expect(await deliveryDetail(volunteer, row.id)).toMatchObject({
      volunteerId: volunteer.userId,
      centre: { externalNavigationEligible: true },
      shelter: { externalNavigationEligible: true },
    });
    const listed = await listDeliveries(volunteer, {
      limit: 25,
      includeLocations: true,
    });
    expect(listed.data[0]).toMatchObject({
      shelter: { externalNavigationEligible: true },
    });
  });
  it("batches unique endpoints once for many delivery identities", async () => {
    const result = await addDeliveryLocations([
      row,
      {
        ...row,
        id: "delivery-b",
        volunteerId: "volunteer-b",
        state: "IN_TRANSIT",
      },
    ]);
    expect(result.map((r) => r.id)).toEqual(["delivery-a", "delivery-b"]);
    expect(result[0]?.centre).toMatchObject({ latitude: 0, longitude: 0 });
    expect(db.calls).toHaveLength(1);
    const command = db.calls[0] as BatchGetCommand;
    expect(command.input.RequestItems?.["mock-table"]).toMatchObject({
      ConsistentRead: true,
      Keys: [
        { PK: `CAMP#${campaignId}#ORG`, SK: "centre-a" },
        { PK: `CAMP#${campaignId}#ORG`, SK: "shelter-a" },
      ],
    });
  });
  it("retains coordinates only for assigned authorized volunteer scope and removes access after release", async () => {
    const before = await listDeliveries(volunteer, {
      limit: 25,
      includeLocations: true,
    });
    expect(before.data[0]).toHaveProperty("shelter.latitude", 28);
    await transitionDelivery(
      volunteer,
      row.id,
      "release",
      { expectedVersion: 1 },
      "00000000-0000-4000-8000-000000000001",
      "r",
    );
    expect(
      (await listDeliveries(volunteer, { limit: 25, includeLocations: true }))
        .data,
    ).toEqual([]);
    const after = await deliveryDetail(volunteer, row.id);
    expect(after).not.toHaveProperty("shelter");
  });
  it("does not read endpoints for another volunteer or expose locations on available tasks", async () => {
    expect(
      (
        await listDeliveries(
          { ...volunteer, userId: "other" },
          { limit: 25, includeLocations: true },
        )
      ).data,
    ).toEqual([]);
    expect(db.calls.some((c) => c instanceof BatchGetCommand)).toBe(false);
    await expect(
      listDeliveries(volunteer, { limit: 25, includeLocations: true }, true),
    ).rejects.toMatchObject({ statusCode: 400 });
  });
  it("supports legacy coordinate absence while rejecting an invalid authoritative organization", async () => {
    db.save(org("shelter-a", "SHELTER"));
    expect((await addDeliveryLocations([row]))[0]?.shelter).not.toHaveProperty(
      "latitude",
    );
    db.save({ ...org("shelter-a", "SHELTER"), latitude: 92, longitude: 10 });
    await expect(addDeliveryLocations([row])).rejects.toBeDefined();
  });
  it("fails safely for unprocessed batch keys, missing or foreign organizations", async () => {
    send.mockImplementation(async (command) =>
      command instanceof BatchGetCommand
        ? {
            UnprocessedKeys: { "mock-table": { Keys: [{ PK: "x", SK: "y" }] } },
          }
        : db.send(command),
    );
    await expect(addDeliveryLocations([row])).rejects.toMatchObject({
      statusCode: 503,
    });
    send.mockImplementation(async () => ({
      Responses: {
        "mock-table": [
          org("centre-a", "CENTRE", {
            campaignId: "other",
            PK: "CAMP#other#ORG",
          }),
        ],
      },
    }));
    await expect(addDeliveryLocations([row])).rejects.toBeDefined();
  });
  it("keeps bounded queries and location-mode cursor isolation", async () => {
    db.save({
      ...db.read({ PK: `CAMP#${campaignId}#DEL`, SK: row.id })!,
      id: "delivery-b",
      SK: "delivery-b",
    });
    const first = await listDeliveries(admin, {
      limit: 1,
      includeLocations: true,
    });
    await expect(
      listDeliveries(admin, { limit: 1, cursor: first.nextCursor! }),
    ).rejects.toMatchObject({ statusCode: 400 });
    expect(
      db.calls
        .filter((c) => c instanceof QueryCommand)
        .every((c) => c.input.Limit! <= 50),
    ).toBe(true);
  });
});

describe("M13 optional read-only proposal locations", () => {
  it("preserves the old preview shape by default and enriches only explicit map requests", async () => {
    db.save(stock());
    db.save(requirement());
    const legacy = await generateAllocations(admin, {}),
      mapped = await generateAllocations(admin, { includeLocations: true });
    expect(legacy.proposals[0]).not.toHaveProperty("centre");
    expect(mapped.proposals[0]).toMatchObject({
      ...legacy.proposals[0],
      centre: { id: "centre-a", latitude: 0, longitude: 0 },
      shelter: { id: "shelter-a", latitude: 28, longitude: 77 },
    });
    expect(mapped.proposals[0]?.quantity).toBe(legacy.proposals[0]?.quantity);
    expect(mapped.proposals[0]?.distanceKm).toBe(
      legacy.proposals[0]?.distanceKm,
    );
  });
});
