import { describe, expect, it } from "vitest";
import { approvesDemoBasemap } from "../src/features/maps/basemap-policy";
import type { MapLocation } from "../src/features/maps/location";

const campaign = "winter-demo-2026";
const centre: MapLocation = {
  id: "centre-a",
  type: "CENTRE",
  name: "An unrelated name",
  publicAddress: "Name and address do not grant approval",
  latitude: 26.9124,
  longitude: 75.7873,
};
const shelter: MapLocation = {
  ...centre,
  id: "shelter-a",
  type: "SHELTER",
  latitude: 26.9304,
  longitude: 75.8073,
};
const line = { sourceId: centre.id, destinationId: shelter.id };
describe("explicit Jaipur demonstration basemap approval", () => {
  it("approves only the exact campaign/location tuples without inspecting labels", () => {
    expect(approvesDemoBasemap(campaign, [centre, shelter], [line])).toBe(true);
    expect(approvesDemoBasemap(campaign, [centre])).toBe(true);
    expect(approvesDemoBasemap(campaign, [shelter])).toBe(true);
    expect(
      approvesDemoBasemap(campaign, [centre, shelter, centre], [line, line]),
    ).toBe(true);
  });
  it.each([undefined, "", "winter-demo-2027", "another-campaign"])(
    "rejects campaign %s",
    (id) => {
      expect(approvesDemoBasemap(id, [centre, shelter], [line])).toBe(false);
    },
  );
  it.each([
    { id: "real-shelter" },
    { type: "CENTRE" as const },
    { latitude: 26.930400001 },
    { longitude: 75.807300001 },
    { latitude: undefined },
    { longitude: undefined },
    { latitude: NaN },
    { longitude: Infinity },
  ])("rejects unapproved or incomplete coordinates/identity %j", (changes) => {
    expect(
      approvesDemoBasemap(
        campaign,
        [centre, { ...shelter, ...changes }],
        [line],
      ),
    ).toBe(false);
  });
  it("rejects empty scopes and missing, unknown or reversed connection endpoints", () => {
    expect(approvesDemoBasemap(campaign, [])).toBe(false);
    expect(approvesDemoBasemap(campaign, [centre], [line])).toBe(false);
    expect(
      approvesDemoBasemap(
        campaign,
        [centre, shelter],
        [{ ...line, destinationId: "unknown" }],
      ),
    ).toBe(false);
    expect(
      approvesDemoBasemap(
        campaign,
        [centre, shelter],
        [{ sourceId: shelter.id, destinationId: centre.id }],
      ),
    ).toBe(false);
  });
  it("rejects mixed scopes and conflicting repeated snapshots even when the final snapshot is approved", () => {
    expect(
      approvesDemoBasemap(
        campaign,
        [centre, shelter, { ...shelter, id: "shelter-b" }],
        [line],
      ),
    ).toBe(false);
    expect(
      approvesDemoBasemap(
        campaign,
        [centre, { ...shelter, latitude: 27 }, shelter],
        [line],
      ),
    ).toBe(false);
  });
});
