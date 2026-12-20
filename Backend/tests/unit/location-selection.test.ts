import { randomUUID } from "node:crypto";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import {
  memoryDatabase,
  type MemoryDatabase,
} from "../helpers/memory-dynamodb.js";
import { admin, profile, org } from "../helpers/allocation-fixtures.js";
import {
  locationPreview,
  locationProviderEnabled,
} from "../../src/services/location.service.js";
import {
  saveOrganization,
  organizationDetails,
} from "../../src/services/organization-management.service.js";
import { organizationSchema } from "../../src/schemas/organization.js";
import { auditSchema } from "../../src/repositories/audit.repository.js";
const { send } = vi.hoisted(() => ({ send: vi.fn() }));
vi.mock("../../src/config/dynamodb.js", () => ({ documentClient: { send } }));
let db: MemoryDatabase;
const context = {
  type: "CENTRE",
  locationPrivacy: "PUBLIC",
  confirmPublicDisclosure: true,
};
const feature = (id = "mapbox.place", longitude = 75.8, latitude = 26.9) => ({
  type: "Feature",
  geometry: { type: "Point", coordinates: [longitude, latitude] },
  properties: {
    mapbox_id: id,
    full_address: "Reviewed public street, Jaipur, India",
    feature_type: "address",
    context: { country: { country_code: "IN" } },
  },
});
const response = (features: unknown[] = [feature()]) =>
  new Response(JSON.stringify({ type: "FeatureCollection", features }), {
    headers: { "content-type": "application/json" },
  });
let calls: URL[];
beforeEach(() => {
  vi.stubEnv("TABLE_NAME", "mock-table");
  vi.stubEnv("CAMPAIGN_ID", admin.campaignId);
  vi.stubEnv("LIFECYCLE_REVISION_MODE", "DISABLED");
  vi.stubEnv("LOCATION_PROVIDER_ENABLED", "true");
  vi.stubEnv("MAPBOX_BILLING_APPROVED", "true");
  vi.stubEnv("MAPBOX_SERVER_TOKEN", "synthetic-server-token");
  vi.stubEnv(
    "LOCATION_SELECTION_SIGNING_KEY",
    "synthetic-signing-key-at-least-32-characters",
  );
  db = memoryDatabase();
  db.save(profile());
  send.mockReset().mockImplementation(db.send);
  calls = [];
  vi.stubGlobal(
    "fetch",
    vi.fn(async (input: URL | RequestInfo) => {
      calls.push(new URL(String(input)));
      return response();
    }),
  );
});
afterEach(() => {
  vi.unstubAllEnvs();
  vi.unstubAllGlobals();
});
const preview = () =>
  locationPreview(admin, { context, query: "Jaipur public street" }, false);
async function body(marker = false) {
  const rows = await locationPreview(
    admin,
    {
      context,
      ...(marker
        ? { point: { latitude: 0, longitude: 0 } }
        : { query: "Public street" }),
    },
    marker,
  );
  return {
    type: "CENTRE",
    name: "Reviewed centre",
    location: { mode: "MAPBOX", confirmed: true, ticket: rows[0]!.ticket },
    locationPrivacy: "PUBLIC",
    confirmPublicDisclosure: true,
    reviewReason: "Reviewed public disclosure",
  };
}
const save = (input: unknown, key = randomUUID(), id?: string) =>
  saveOrganization(admin, id, input, key, "test-request");
const records = (entityType: string) =>
  [...db.records.values()].filter((r) => r.entityType === entityType);
it("is disabled without separate billing approval and credentials, with no provider traffic", async () => {
  vi.stubEnv("MAPBOX_BILLING_APPROVED", "false");
  expect(locationProviderEnabled()).toBe(false);
  await expect(preview()).rejects.toMatchObject({ statusCode: 503 });
  expect(calls).toHaveLength(0);
  expect(records("GEOCODING_QUOTA")).toHaveLength(0);
});
it("uses v6 temporary autocomplete, India and ten suggestions without persisting provider results", async () => {
  vi.mocked(fetch).mockImplementation(async (input) => {
    calls.push(new URL(String(input)));
    return response(Array.from({ length: 10 }, (_, i) => feature(`id-${i}`)));
  });
  expect(await preview()).toHaveLength(10);
  expect(calls[0]!.pathname).toBe("/search/geocode/v6/forward");
  for (const [k, v] of Object.entries({
    permanent: "false",
    autocomplete: "true",
    country: "in",
    limit: "10",
  }))
    expect(calls[0]!.searchParams.get(k)).toBe(v);
  expect(JSON.stringify([...db.records.values()])).not.toContain(
    "Reviewed public street",
  );
  expect(records("GEOCODING_OPERATION")).toHaveLength(0);
});
it.each(["", "ab", "x".repeat(257), "secret;address", "private\naddress"])(
  "rejects invalid query %j before dispatch",
  async (query) => {
    await expect(
      locationPreview(admin, { context, query }, false),
    ).rejects.toMatchObject({ statusCode: 400 });
    expect(calls).toHaveLength(0);
  },
);
it.each(["PROTECTED", "DEMONSTRATION", "UNREVIEWED"])(
  "rejects %s without outbound requests",
  async (locationPrivacy) => {
    await expect(
      locationPreview(
        admin,
        { context: { ...context, locationPrivacy }, query: "Public street" },
        false,
      ),
    ).rejects.toMatchObject({ statusCode: 400 });
    expect(calls).toHaveLength(0);
  },
);
it.each(["PROTECTED", undefined, "DEMONSTRATION"])(
  "cannot override stored %s classification with client consent",
  async (locationPrivacy) => {
    db.save(org("centre-a", "CENTRE", { active: false, locationPrivacy }));
    await expect(
      locationPreview(
        admin,
        {
          context: {
            ...context,
            organizationId: "centre-a",
            expectedVersion: 1,
          },
          query: "Public street",
        },
        false,
      ),
    ).rejects.toMatchObject({ statusCode: 409 });
    expect(calls).toHaveLength(0);
  },
);
it.each(["DONOR", "VOLUNTEER", "CENTRE_MANAGER", "SHELTER_MANAGER"])(
  "denies %s provider access",
  async (role) => {
    await expect(
      locationPreview(
        { ...admin, role } as typeof admin,
        { context, query: "Public street" },
        false,
      ),
    ).rejects.toMatchObject({ statusCode: 403 });
    expect(calls).toHaveLength(0);
  },
);
it("rejects cross-campaign authorization", async () => {
  await expect(
    locationPreview(
      { ...admin, campaignId: "other-campaign" },
      { context, query: "Public street" },
      false,
    ),
  ).rejects.toMatchObject({ statusCode: 403 });
  expect(calls).toHaveLength(0);
});
it("permanently resolves only on final submit and atomically consumes the result with organization/audit/idempotency", async () => {
  const input = await body();
  expect(calls).toHaveLength(1);
  const key = randomUUID();
  const result = await save(input, key);
  expect(calls).toHaveLength(2);
  expect(calls[1]!.searchParams.get("permanent")).toBe("true");
  expect(calls[1]!.searchParams.get("q")).toBe("mapbox.place");
  expect(await organizationDetails(admin, result.data.id)).toMatchObject({
    active: false,
    latitude: 26.9,
    longitude: 75.8,
    locationSource: "MAPBOX",
  });
  const stored = records("ORGANIZATION")[0]!;
  organizationSchema.parse(stored);
  expect(stored.geocodingProvenance).toMatchObject({
    permanent: true,
    method: "SEARCH",
  });
  expect(records("GEOCODING_OPERATION")[0]!.stage).toBe("COMMITTED");
  records("AUDIT").forEach((row) => auditSchema.parse(row));
  expect(await save(input, key)).toEqual(result);
  expect(await save(input)).toEqual(result);
  expect(calls).toHaveLength(2);
  expect(records("ORGANIZATION")).toHaveLength(1);
});
it("permanent reverse geocoding preserves confirmed zero marker coordinates in latitude/longitude fields", async () => {
  const result = await save(await body(true));
  expect(calls[0]!.pathname).toContain("reverse");
  expect(calls[1]!.searchParams.get("latitude")).toBe("0");
  expect(calls[1]!.searchParams.get("longitude")).toBe("0");
  expect(calls[1]!.searchParams.get("permanent")).toBe("true");
  expect(await organizationDetails(admin, result.data.id)).toMatchObject({
    latitude: 0,
    longitude: 0,
  });
});
it.each([
  { latitude: 91, longitude: 0 },
  { latitude: 0, longitude: 181 },
  { latitude: 0 },
  { latitude: NaN, longitude: 0 },
])("rejects invalid marker coordinates %j", async (point) => {
  await expect(
    locationPreview(admin, { context, point }, true),
  ).rejects.toMatchObject({ statusCode: 400 });
  expect(calls).toHaveLength(0);
});
it("does not trust forged tickets or client permanent assertions", async () => {
  const input = await body();
  const previous = calls.length;
  input.location.ticket += "forged";
  await expect(save(input)).rejects.toMatchObject({ statusCode: 400 });
  expect(calls).toHaveLength(previous);
  await expect(
    save({
      ...input,
      location: {
        ...input.location,
        permanent: true,
        latitude: 0,
        longitude: 0,
      },
    }),
  ).rejects.toMatchObject({ statusCode: 400 });
});
it("rejects stale and wrong-target selections before a permanent request", async () => {
  const input = await body();
  db.save(
    org("centre-a", "CENTRE", { active: false, locationPrivacy: "PUBLIC" }),
  );
  await expect(
    save({ ...input, expectedVersion: 1 }, randomUUID(), "centre-a"),
  ).rejects.toMatchObject({ statusCode: 400 });
  expect(calls).toHaveLength(1);
});
it("leaves ambiguous paid timeouts quarantined across retries, even with a new key", async () => {
  const input = await body();
  vi.mocked(fetch).mockRejectedValue(
    new Error("Token-bearing raw exception must not escape"),
  );
  await expect(save(input)).rejects.toMatchObject({ statusCode: 503 });
  const count = vi.mocked(fetch).mock.calls.length;
  await expect(save(input)).rejects.toMatchObject({ statusCode: 409 });
  expect(vi.mocked(fetch)).toHaveBeenCalledTimes(count);
  expect(records("ORGANIZATION")).toHaveLength(0);
  expect(records("GEOCODING_OPERATION")[0]!.stage).toBe("DISPATCHING");
});
it("reuses a durable permanent result after local transaction failure without another provider call", async () => {
  const input = await body();
  db.beforeCommit = (command) => {
    if (
      command.input.TransactItems!.some(
        (i) => i.Put?.Item?.entityType === "ORGANIZATION",
      )
    )
      throw Error("local failure");
  };
  await expect(save(input)).rejects.toThrow();
  expect(records("ORGANIZATION")).toHaveLength(0);
  expect(records("GEOCODING_OPERATION")[0]!.stage).toBe("RESOLVED");
  db.beforeCommit = undefined;
  await save(input);
  expect(calls).toHaveLength(2);
  expect(records("ORGANIZATION")).toHaveLength(1);
});
it("rejects ambiguous permanent identity rather than storing temporary data", async () => {
  const input = await body();
  vi.mocked(fetch).mockResolvedValue(response([feature("different")]));
  await expect(save(input)).rejects.toMatchObject({ statusCode: 409 });
  expect(records("ORGANIZATION")).toHaveLength(0);
  expect(JSON.stringify(records("GEOCODING_OPERATION"))).not.toContain(
    "Reviewed public street",
  );
});
it("reserves cross-invocation quotas conditionally", async () => {
  for (let i = 0; i < 30; i++) await preview();
  await expect(preview()).rejects.toMatchObject({ statusCode: 429 });
  expect(calls).toHaveLength(30);
});
it.each([401, 403, 429, 500])("sanitizes provider HTTP %s", async (status) => {
  vi.mocked(fetch).mockResolvedValue(
    new Response("secret-provider-response", { status }),
  );
  await expect(preview()).rejects.toMatchObject({
    code: "LOCATION_PROVIDER_UNAVAILABLE",
  });
  expect(records("ORGANIZATION")).toHaveLength(0);
});
it("rejects oversized and malformed provider responses", async () => {
  vi.mocked(fetch).mockResolvedValue(response([feature("bad", 181, 0)]));
  await expect(preview()).rejects.toMatchObject({ statusCode: 503 });
});
it("preserves Mapbox coordinates and provenance during name-only edits", async () => {
  const created = await save(await body());
  const before = records("ORGANIZATION")[0]!;
  await save(
    { name: "Renamed centre", expectedVersion: 1 },
    randomUUID(),
    created.data.id,
  );
  const after = records("ORGANIZATION")[0]!;
  expect(after.latitude).toBe(before.latitude);
  expect(after.longitude).toBe(before.longitude);
  expect(after.geocodingProvenance).toEqual(before.geocodingProvenance);
  expect(calls).toHaveLength(2);
});
it("prevents concurrent duplicate paid dispatch even with different submission keys", async () => {
  const input = await body();
  const results = await Promise.allSettled([save(input), save(input)]);
  expect(results.filter((r) => r.status === "fulfilled")).toHaveLength(1);
  expect(
    calls.filter((url) => url.searchParams.get("permanent") === "true"),
  ).toHaveLength(1);
  expect(records("ORGANIZATION")).toHaveLength(1);
});
it("rejects expired previews without paid dispatch", async () => {
  const input = await body();
  vi.useFakeTimers({ toFake: ["Date"] });
  vi.setSystemTime(Date.now() + 31 * 60_000);
  try {
    await expect(save(input)).rejects.toMatchObject({ statusCode: 400 });
    expect(calls).toHaveLength(1);
  } finally {
    vi.useRealTimers();
  }
});
it("does not silently save changed permanent addresses or coordinates under the same provider ID",async()=>{
  const input=await body();const changed=feature();changed.properties.full_address="Different public street";vi.mocked(fetch).mockResolvedValue(response([changed]));await expect(save(input)).rejects.toMatchObject({statusCode:409});expect(records("ORGANIZATION")).toHaveLength(0);expect(records("GEOCODING_OPERATION")[0]!.stage).toBe("DISPATCHING");
});
