/** Application pages without map rendering; all business responses below are synthetic, local and read-only. */
import { createRoot } from "react-dom/client";
import { Provider } from "react-redux";
import { MemoryRouter } from "react-router-dom";
import { store } from "../../src/app/store";
import { sessionActions } from "../../src/features/auth/sessionSlice";
import { AppRoutes } from "../../src/app/router";
import { requirementQuantities } from "../../src/features/requirements/contracts";
import type { Profile } from "../../src/features/auth/profile";
import type { DeliveryDto } from "../../src/features/deliveries/contracts";
import "../../src/index.css";
const scene = new URLSearchParams(location.search).get("scene") ?? "donor";
const now = "2026-12-18T00:00:00.000Z";
const centre = {
  id: "centre-a",
  name:
    scene === "long"
      ? "Northern community winter relief collection centre with a very long organization name"
      : "Jaipur collection centre",
  publicAddress: "DEMO ONLY: synthetic collection location",
  ...(scene === "missing"
    ? {}
    : { latitude: scene === "private" ? 27 : 26.9124, longitude: 75.7873 }),
};
const shelter = {
  id: "shelter-a",
  name:
    scene === "long" ? "Shelter-" + "x".repeat(160) : "Shastri Nagar shelter",
  publicAddress: "DEMO ONLY: synthetic shelter location",
  ...(scene === "missing" ? {} : { latitude: 26.9304, longitude: 75.8073 }),
};
const base = {
  userId: "map-test-user",
  displayName: "Demo map reviewer",
  campaignId:
    scene === "wrong-campaign" ? "another-campaign" : "winter-demo-2026",
  active: true,
};
const profile: Profile = {
  ...base,
  role: "SHELTER_MANAGER",
  organizationId: shelter.id,
};
const row: DeliveryDto = {
  id: scene === "long" ? "a".repeat(128) : "delivery-a",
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
const records: DeliveryDto[] = [
  {
    ...row,
    id: "verified-first",
    state: "VERIFIED",
    actualReceivedQty: 46,
    missingQty: 4,
    discrepancyStatus: "PENDING_REVIEW",
    discrepancyReason: "Four jackets missing from handover",
    verifiedAt: now,
  },
  {
    ...row,
    id: scene === "long" ? "a".repeat(128) : "assigned",
    state: "ASSIGNED",
    dispatchedQty: undefined,
    pickedUpAt: undefined,
  },
  { ...row, id: "transit", state: "IN_TRANSIT" },
  { ...row, id: "awaiting", state: "AWAITING_VERIFICATION", arrivedAt: now },
  {
    ...row,
    id: "zero-receipt",
    state: "VERIFIED",
    actualReceivedQty: 0,
    missingQty: 50,
    discrepancyStatus: "RESOLVED",
    discrepancyReason: "No items counted at handover",
    verifiedAt: now,
  },
  {
    ...row,
    id: "cancelled",
    state: "CANCELLED",
    dispatchedQty: undefined,
    pickedUpAt: undefined,
    cancelledAt: now,
  },
];
const rows =
  scene === "single"
    ? [records[1]]
    : scene === "empty"
      ? []
      : scene === "no-awaiting"
        ? records.filter((r) => ["VERIFIED", "CANCELLED"].includes(r.state))
        : [
            ...records,
            {
              ...records[1],
              id: "available-centre",
              state: "AVAILABLE",
              volunteerId: undefined,
            },
          ];
const originalFetch = window.fetch.bind(window);
const overviewRequests: string[] = [];
Object.assign(window, { __overviewRequests: overviewRequests });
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
  overviewRequests.push(url.pathname);
  if (request.method !== "GET")
    throw Error("Browser location harness blocks business mutations");
  if (url.pathname === "/me") return ok(profile);
  if (url.pathname === "/collection-centres") return ok([centre], true);
  if (url.pathname === "/donations") {
    if (scene === "loading") return new Promise<Response>(() => {});
    if (scene === "error") return new Response("{}", { status: 503 });
    return ok(
      scene === "empty"
        ? []
        : [
            {
              id: "pledge-a",
              centreId: centre.id,
              origin: "PLEDGE",
              category: "JACKET",
              unit: "jacket",
              pledgedQty: 61,
              receivedQty: 0,
              condition: "GOOD",
              status: "PLEDGED",
              version: 1,
              createdAt: now,
              updatedAt: now,
            },
          ],
      true,
    );
  }
  if (url.pathname === "/me/organization")
    return ok({ id: shelter.id, name: shelter.name, type: "SHELTER", active: true });
  if (url.pathname === "/organizations") throw Error("Manager directory access forbidden");
  if (url.pathname === "/allocations/generate") {
    if (scene === "loading") return new Promise<Response>(() => {});
    if (scene === "error")
      return new Response(
        JSON.stringify({
          success: false,
          error: { code: "SERVICE_UNAVAILABLE", message: "Synthetic failure" },
          requestId: "fixture",
        }),
        { status: 503, headers: { "content-type": "application/json" } },
      );
    return ok({
      generatedAt: now,
      proposals:
        scene === "empty"
          ? []
          : [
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
                reason:
                  "Urgency HIGH; nearest known available collection centre",
                centre,
                shelter,
              },
            ],
      remainingUnallocated: [
        {
          requirementId: "req-b",
          shelterId: shelter.id,
          category: "JACKET",
          unit: "jacket",
          quantity: 10,
        },
      ],
    });
  }
  if (url.pathname === "/allocations") {
    if (scene === "loading") return new Promise<Response>(() => {});
    if (scene === "error")
      return new Response(
        JSON.stringify({
          success: false,
          error: { code: "SERVICE_UNAVAILABLE", message: "Synthetic failure" },
          requestId: "fixture",
        }),
        { status: 503, headers: { "content-type": "application/json" } },
      );
    return ok(
      scene === "empty" || url.searchParams.has("cursor") ? [] : rows,
      true,
    );
  }
  if (url.pathname === "/deliveries") {
    if (scene === "loading") return new Promise<Response>(() => {});
    if (scene === "error")
      return new Response(
        JSON.stringify({
          success: false,
          error: { code: "SERVICE_UNAVAILABLE", message: "Synthetic error" },
          requestId: "fixture",
        }),
        { status: 503, headers: { "content-type": "application/json" } },
      );
    const filtered = rows.filter(
      (r) =>
        (!url.searchParams.has("state") ||
          r.state === url.searchParams.get("state")) &&
        (!url.searchParams.has("category") ||
          r.category === url.searchParams.get("category")),
    );
    return new Response(
      JSON.stringify({
        success: true,
        requestId: "local-fixture",
        data: url.searchParams.has("cursor") ? [] : filtered,
        meta: {
          nextCursor: url.searchParams.has("cursor") ? null : "next-page",
        },
      }),
      { headers: { "content-type": "application/json" } },
    );
  }
  if (url.pathname === "/deliveries/available") return ok([available], true);
  if (url.pathname === "/deliveries/delivery-a")
    return ok(scene === "available" ? available : row);
  if (url.pathname === "/inventory")
    return ok(
      [
        {
          centreId: centre.id,
          category: "JACKET",
          unit: "jacket",
          available: 80,
          reserved: 50,
          inTransit: 50,
          deliveredTotal: 46,
          receivedTotal: 226,
          version: 1,
          updatedAt: now,
        },
      ],
      true,
    );
  if (url.pathname === "/requirements") {
    if (scene === "loading") return new Promise<Response>(() => {});
    if (scene === "error") return new Response("{}", { status: 503 });
    const r = {
      shelterId: shelter.id,
      category: "JACKET",
      unit: "jacket",
      requestedQty: 60,
      activeAllocatedQty: 10,
      deliveredQty: 40,
      version: 1,
      updatedAt: now,
    };
    return ok(
      scene === "empty"
        ? []
        : [
            {
              ...r,
              id: "normal",
              category: "SWEATER",
              unit: "sweater",
              urgency: "NORMAL",
              ...requirementQuantities(r),
            },
            {
              ...r,
              id: "critical",
              urgency: "CRITICAL",
              ...requirementQuantities(r),
            },
            {
              ...r,
              id: "high",
              category: "BLANKET",
              unit: "blanket",
              urgency: "HIGH",
              ...requirementQuantities(r),
            },
            {
              ...r,
              id: "another-normal",
              urgency: "NORMAL",
              ...requirementQuantities(r),
            },
            {
              ...r,
              id: "fulfilled",
              urgency: "CRITICAL",
              requestedQty: 40,
              activeAllocatedQty: 0,
              ...requirementQuantities({
                ...r,
                requestedQty: 40,
                activeAllocatedQty: 0,
              }),
            },
          ],
      true,
    );
  }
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
store.dispatch(
  sessionActions.complete({
    epoch: store.getState().session.epoch,
    status: "authenticated",
    profile,
  }),
);
createRoot(document.getElementById("root")!).render(
  <Provider store={store}>
    <MemoryRouter
      initialEntries={[
        new URLSearchParams(location.search).get("page") === "detail"
          ? "/shelter/deliveries/delivery-a"
          : new URLSearchParams(location.search).get("page") === "deliveries"
          ? "/shelter/deliveries"
          : "/shelter",
      ]}
    >
      <AppRoutes />
    </MemoryRouter>
  </Provider>,
);
