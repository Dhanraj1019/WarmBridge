import { describe, expect, it } from "vitest";
import {
  planAllocations,
  PlannerLimitError,
} from "../../src/algorithms/allocation.js";
import { haversineKm } from "../../src/algorithms/distance.js";
import {
  campaignId,
  org,
  requirement,
  stock,
} from "../helpers/allocation-fixtures.js";
import type { PlannerInput } from "../../src/algorithms/allocation.js";
const input = (): PlannerInput => ({
  campaignId,
  inventory: [stock()],
  requirements: [requirement()],
  organizations: [org(), org("shelter-a", "SHELTER")],
});
describe("deterministic allocation planner", () => {
  it("uses urgency before age, age before requirement ID", () => {
    const value = input();
    value.inventory = [
      stock("centre-a", { available: 100, receivedTotal: 100 }),
    ];
    value.requirements = [
      requirement("normal", {
        urgency: "NORMAL",
        createdAt: "2026-01-01T00:00:00.000Z",
        requestedQty: 10,
      }),
      requirement("high-z", { requestedQty: 10 }),
      requirement("high-a", { requestedQty: 10 }),
      requirement("critical", { urgency: "CRITICAL", requestedQty: 10 }),
      requirement("high-old", {
        createdAt: "2026-02-01T00:00:00.000Z",
        requestedQty: 10,
      }),
    ];
    expect(
      planAllocations(value).proposals.map((p) => p.requirementId),
    ).toEqual(["critical", "high-old", "high-a", "high-z", "normal"]);
  });
  it("uses known ascending distances, stable IDs for equal and unknown distances", () => {
    const value = input();
    value.requirements = [requirement("req-a", { requestedQty: 100 })];
    value.inventory = [
      "z-unknown",
      "b-equal",
      "a-equal",
      "near",
      "a-unknown",
    ].map((id) => stock(id, { available: 10, receivedTotal: 10 }));
    value.organizations = [
      org("shelter-a", "SHELTER", { latitude: 0, longitude: 0 }),
      org("near", "CENTRE", { latitude: 0, longitude: 1 }),
      org("a-equal", "CENTRE", { latitude: 0, longitude: 2 }),
      org("b-equal", "CENTRE", { latitude: 0, longitude: 2 }),
      org("a-unknown"),
      org("z-unknown"),
    ];
    const plan = planAllocations(value);
    expect(plan.proposals.map((p) => p.centreId)).toEqual([
      "near",
      "a-equal",
      "b-equal",
      "a-unknown",
      "z-unknown",
    ]);
    expect(plan.proposals.at(-1)?.distanceKm).toBeNull();
    expect(plan.proposals[0]?.distanceKm).toBeCloseTo(111.195, 2);
    expect(plan.remainingUnallocated[0]?.quantity).toBe(50);
  });
  it("splits across centres, partially fulfills and never double counts scratch stock or need", () => {
    const value = input();
    value.inventory = [
      stock("centre-a", { available: 30, receivedTotal: 30 }),
      stock("centre-b", { available: 30, receivedTotal: 30 }),
    ];
    value.organizations = [...value.organizations, org("centre-b")];
    value.requirements = [
      requirement("req-a", { requestedQty: 50 }),
      requirement("req-b", { requestedQty: 50 }),
    ];
    const result = planAllocations(value);
    expect(result.proposals.map((p) => p.quantity)).toEqual([30, 20, 10]);
    expect(result.remainingUnallocated.map((r) => r.quantity)).toEqual([40]);
    expect(
      result.proposals.every(
        (p) =>
          p.expectedInventoryVersion === 1 &&
          p.expectedRequirementVersion === 1,
      ),
    ).toBe(true);
  });
  it("is immutable and identical across shuffled inputs", () => {
    const value = input();
    value.inventory = [stock(), stock("centre-b")];
    value.organizations = [...value.organizations, org("centre-b")];
    value.requirements = [requirement(), requirement("req-b")];
    const before = structuredClone(value);
    Object.freeze(value.inventory);
    Object.freeze(value.requirements);
    value.inventory.forEach(Object.freeze);
    value.requirements.forEach(Object.freeze);
    const first = planAllocations(value);
    expect(value).toEqual(before);
    expect(
      planAllocations({
        ...value,
        inventory: [...value.inventory].reverse(),
        requirements: [...value.requirements].reverse(),
        organizations: [...value.organizations].reverse(),
      }),
    ).toEqual(first);
  });
  it.each([
    "inactive-centre",
    "inactive-shelter",
    "cancelled",
    "fully-allocated",
    "delivered",
    "overcommitted",
    "empty-stock",
    "wrong-category",
    "wrong-campaign",
  ])("excludes %s", (kind) => {
    const value = input();
    if (kind === "inactive-centre")
      value.organizations = [
        org("centre-a", "CENTRE", { active: false }),
        org("shelter-a", "SHELTER"),
      ];
    if (kind === "inactive-shelter")
      value.organizations = [
        org(),
        org("shelter-a", "SHELTER", { active: false }),
      ];
    if (kind === "cancelled")
      value.requirements = [requirement("req-a", { requestedQty: 0 })];
    if (kind === "fully-allocated")
      value.requirements = [requirement("req-a", { activeAllocatedQty: 80 })];
    if (kind === "delivered")
      value.requirements = [requirement("req-a", { deliveredQty: 80 })];
    if (kind === "overcommitted")
      value.requirements = [requirement("req-a", { activeAllocatedQty: 100 })];
    if (kind === "empty-stock")
      value.inventory = [stock("centre-a", { available: 0, receivedTotal: 0 })];
    if (kind === "wrong-category") value.category = "JACKET";
    if (kind === "wrong-campaign") value.campaignId = "other";
    expect(planAllocations(value).proposals).toEqual([]);
  });
  it("does not match stock of a different category or campaign", () => {
    const value = input();
    value.inventory = [
      stock("centre-a", { SK: "centre-a#JACKET", category: "JACKET" }),
    ];
    expect(planAllocations(value).proposals).toEqual([]);
    value.inventory = [
      stock("centre-a", { PK: "CAMP#other#INV", campaignId: "other" }),
    ];
    expect(planAllocations(value).proposals).toEqual([]);
  });
  it("supports empty input and exact 2000-record boundaries", () => {
    expect(
      planAllocations({
        ...input(),
        inventory: [],
        requirements: [],
        organizations: [],
      }),
    ).toEqual({ proposals: [], remainingUnallocated: [] });
    const organizations = Array.from({ length: 2000 }, (_, i) =>
      org(`centre-${i}`),
    );
    expect(() => planAllocations({ ...input(), organizations })).not.toThrow();
    expect(() =>
      planAllocations({
        ...input(),
        organizations: [...organizations, org("overflow")],
      }),
    ).toThrow(PlannerLimitError);
  });
});
describe("straight-line distance", () => {
  it("accepts real zero coordinates and identical positions", () =>
    expect(
      haversineKm({ latitude: 0, longitude: 0 }, { latitude: 0, longitude: 0 }),
    ).toBe(0));
  it.each([
    {},
    { latitude: 0 },
    { latitude: 91, longitude: 0 },
    { latitude: 0, longitude: 181 },
    { latitude: NaN, longitude: 0 },
    { latitude: 0, longitude: Infinity },
  ])("leaves unavailable or invalid coordinates unknown %j", (point) =>
    expect(haversineKm(point, { latitude: 0, longitude: 0 })).toBeNull(),
  );
});
