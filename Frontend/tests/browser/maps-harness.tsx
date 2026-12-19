/** Real map renderer and application pages; all business responses below are synthetic, local and read-only. */
import { createRoot } from "react-dom/client";
import { useState } from "react";
import { Provider } from "react-redux";
import { MemoryRouter } from "react-router-dom";
import { store } from "../../src/app/store";
import { sessionActions } from "../../src/features/auth/sessionSlice";
import { AppRoutes } from "../../src/app/router";
import { requirementQuantities } from "../../src/features/requirements/contracts";
import type { Profile } from "../../src/features/auth/profile";
import type { DeliveryDto } from "../../src/features/deliveries/contracts";
import { MapPanel } from "../../src/features/maps/MapPanel";
import "../../src/index.css";
const scene = new URLSearchParams(location.search).get("scene") ?? "donor";
const now = "2026-12-18T00:00:00.000Z";
const centre = {
  id: "centre-a",
  name: "Demo collection centre A",
  publicAddress: "DEMO ONLY: synthetic collection location",
  ...(scene === "missing" ? {} : { latitude: 26.9124, longitude: 75.7873 }),
};
const shelter = {
  id: "shelter-a",
  name: "Demo shelter A",
  publicAddress: "DEMO ONLY: synthetic shelter location",
  latitude: scene === "private" ? 27 : 26.9304,
  longitude: 75.8073,
};
const base = {
  userId: "map-test-user",
  displayName: "Demo map reviewer",
  campaignId:
    scene === "wrong-campaign" ? "another-campaign" : "winter-demo-2026",
  active: true,
};
const profile: Profile =
  scene === "donor" || scene === "tile-failure"
    ? { ...base, role: "DONOR" }
    : scene === "centre"
      ? { ...base, role: "CENTRE_MANAGER", organizationId: "centre-a" }
      : scene === "shelter" || scene === "verified"
        ? { ...base, role: "SHELTER_MANAGER", organizationId: "shelter-a" }
        : scene === "volunteer" ||
            scene === "private" ||
            scene === "available" ||
            scene === "dashboard"
          ? { ...base, role: "VOLUNTEER" }
          : { ...base, role: "ADMIN" };
const row: DeliveryDto = {
  id: "delivery-a",
  centreId: centre.id,
  shelterId: shelter.id,
  requirementId: "req-a",
  category: "JACKET",
  unit: "jacket",
  quantity: 50,
  state:
    scene === "available"
      ? "AVAILABLE"
      : scene === "centre"
        ? "ASSIGNED"
        : scene === "shelter"
          ? "AWAITING_VERIFICATION"
          : scene === "verified"
            ? "VERIFIED"
            : "IN_TRANSIT",
  version: 1,
  createdAt: now,
  updatedAt: now,
  ...(scene === "available" ? {} : { volunteerId: base.userId }),
  ...(scene === "centre" || scene === "available"
    ? {}
    : { dispatchedQty: 50, pickedUpAt: now }),
  ...(scene === "shelter" ? { arrivedAt: now } : {}),
  ...(scene === "verified"
    ? {
        actualReceivedQty: 46,
        missingQty: 4,
        discrepancyStatus: "PENDING_REVIEW",
        discrepancyReason: "Four jackets absent from the counted handover",
        verifiedAt: now,
      }
    : {}),
  centre,
  shelter,
};
const available = {
  id: row.id,
  centreId: row.centreId,
  shelterId: row.shelterId,
  category: row.category,
  unit: row.unit,
  quantity: row.quantity,
  state: "AVAILABLE",
  urgency: "HIGH",
  version: row.version,
};
const rows = [
  row,
  {
    ...row,
    id: "delivery-b",
    state: "ASSIGNED",
    volunteerId: "other-volunteer",
    dispatchedQty: undefined,
    pickedUpAt: undefined,
  },
];
const originalFetch = window.fetch.bind(window);
const ok = (data: unknown, list = false) =>
  new Response(
    JSON.stringify({
      success: true,
      data,
      requestId: "local-harness",
      ...(list ? { meta: { nextCursor: null } } : {}),
    }),
    { headers: { "content-type": "application/json" } },
  );
window.fetch = async (input, init) => {
  const request =
    input instanceof Request
      ? input
      : new Request(new URL(String(input), location.href), init);
  const url = new URL(request.url);
  if (url.hostname !== "warmbridge.test") return originalFetch(input, init);
  if (request.method !== "GET" && url.pathname !== "/allocations/generate")
    throw Error("Browser map harness blocks business mutations");
  if (url.pathname === "/me") return ok(profile);
  if (url.pathname === "/collection-centres") return ok([centre], true);
  if (url.pathname === "/organizations")
    return ok(
      [
        { ...centre, type: "CENTRE", active: true, version: 1, updatedAt: now },
        {
          ...shelter,
          type: "SHELTER",
          active: true,
          version: 1,
          updatedAt: now,
        },
        ...(scene === "mixed"
          ? [
              {
                ...shelter,
                id: "unapproved-shelter",
                latitude: 27,
                type: "SHELTER",
                active: true,
                version: 1,
                updatedAt: now,
              },
            ]
          : []),
      ],
      true,
    );
  if (url.pathname === "/allocations/generate")
    return ok({
      generatedAt: now,
      proposals: [
        {
          centreId: centre.id,
          shelterId: shelter.id,
          requirementId: "req-a",
          quantity: 50,
          expectedInventoryVersion: 1,
          expectedRequirementVersion: 1,
          category: "JACKET",
          unit: "jacket",
          urgency: "HIGH",
          distanceKm: 6.6,
          reason: "Urgency HIGH; nearest known available collection centre",
          centre,
          shelter,
        },
      ],
      remainingUnallocated: [],
    });
  if (url.pathname === "/allocations") return ok(rows, true);
  if (url.pathname === "/deliveries")
    return ok(profile.role === "ADMIN" ? rows : [row], true);
  if (url.pathname === "/deliveries/available") return ok([available], true);
  if (url.pathname === "/deliveries/delivery-a")
    return ok(scene === "available" ? available : row);
  if (url.pathname === "/inventory" || url.pathname === "/requirements")
    return ok([], true);
  if (url.pathname === "/requirements/req-a") {
    const r = {
      id: "req-a",
      shelterId: shelter.id,
      category: "JACKET",
      unit: "jacket",
      requestedQty: 60,
      deliveredQty: scene === "verified" ? 46 : 0,
      activeAllocatedQty: scene === "verified" ? 0 : 50,
      urgency: "HIGH",
      version: 1,
      updatedAt: now,
    };
    return ok({ ...r, ...requirementQuantities(r) });
  }
  return new Response("{}", { status: 404 });
};
if (scene !== "public")
  store.dispatch(
    sessionActions.complete({
      epoch: store.getState().session.epoch,
      status: "authenticated",
      profile,
    }),
  );
const path =
  scene === "public"
    ? "/collection-centres"
    : scene === "donor" || scene === "tile-failure"
      ? "/donor/collection-centres"
      : scene === "admin" ||
          scene === "proposal" ||
          scene === "multiple" ||
          scene === "mixed" ||
          scene === "wrong-campaign" ||
          scene === "missing"
        ? "/admin/allocations"
        : scene === "dashboard"
          ? "/volunteer"
          : `${profile.role === "CENTRE_MANAGER" ? "/centre" : profile.role === "SHELTER_MANAGER" ? "/shelter" : "/volunteer"}/deliveries/delivery-a`;
export function ScopeHarness() {
  const [privateScope, setPrivateScope] = useState(false);
  return (
    <main className="mx-auto max-w-6xl p-4">
      <h1>Basemap scope transition fixture</h1>
      <button onClick={() => setPrivateScope(!privateScope)}>
        {privateScope ? "Approved coordinates" : "Private coordinates"}
      </button>
      <MapPanel
        title="Scope map"
        campaignId="winter-demo-2026"
        locations={[
          { ...centre, type: "CENTRE" },
          {
            ...shelter,
            type: "SHELTER",
            latitude: privateScope ? 27 : 26.9304,
          },
        ]}
        connections={[
          {
            id: "scope",
            sourceId: centre.id,
            destinationId: shelter.id,
            state: "ASSIGNED",
          },
        ]}
      />
    </main>
  );
}
function GeometryHarness() {
  const points = [
    { ...centre, type: "CENTRE" as const, latitude: 0, longitude: 0 },
    ...(scene === "identical"
      ? [
          {
            ...centre,
            id: "centre-zero-two",
            name: "Second synthetic public centre",
            type: "CENTRE" as const,
            latitude: 0,
            longitude: 0,
          },
        ]
      : []),
  ];
  return (
    <main className="p-4">
      <h1>Coordinate fixture</h1>
      <MapPanel title="Geometry map" publicTiles locations={points} />
    </main>
  );
}
createRoot(document.getElementById("root")!).render(
  <Provider store={store}>
    <MemoryRouter initialEntries={[path]}>
      {scene === "scope-change" ? (
        <ScopeHarness />
      ) : scene === "zero-coordinate" || scene === "identical" ? (
        <GeometryHarness />
      ) : (
        <AppRoutes />
      )}
    </MemoryRouter>
  </Provider>,
);
