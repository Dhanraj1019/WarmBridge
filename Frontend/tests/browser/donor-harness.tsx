/** Real map renderer and application pages; all business responses below are synthetic, local and read-only. */
import { createRoot } from "react-dom/client";
import { Provider } from "react-redux";
import { MemoryRouter } from "react-router-dom";
import { store } from "../../src/app/store";
import { sessionActions } from "../../src/features/auth/sessionSlice";
import { AppRoutes } from "../../src/app/router";
import "../../src/index.css";
const params = new URLSearchParams(location.search);
const scene = params.get("scene") ?? "populated";
const now = "2026-12-18T00:00:00.000Z";
const centre = {
  id: "centre-a",
  name: "Jaipur demonstration collection centre",
  publicAddress: "DEMO ONLY: synthetic collection location",
  ...(scene === "missing" ? {} : { latitude: 26.9124, longitude: 75.7873 }),
};
const centres = [
  centre,
  ...[2, 3, 4, 5, 6].map((n) => ({
    ...centre,
    id: `centre-${n}`,
    name:
      n === 2
        ? "Northern community winter relief collection centre with a long organization name"
        : "Demonstration collection centre " + n,
  })),
];
const profile = {
  userId: "map-test-user",
  displayName: "Demo donor",
  campaignId: "winter-demo-2026",
  active: true,
  role: "DONOR" as const,
};
const base = {
  id: "00000000-0000-4000-8000-000000000001",
  centreId: centre.id,
  origin: "PLEDGE",
  category: "JACKET",
  unit: "jacket",
  pledgedQty: 61,
  receivedQty: 60,
  condition: "GOOD",
  status: "RECEIVED",
  version: 1,
  createdAt: now,
  updatedAt: now,
  receivedAt: now,
};
const rows = [
  base,
  {
    ...base,
    id: "pending",
    status: "PLEDGED",
    receivedQty: 0,
    receivedAt: undefined,
  },
  {
    ...base,
    id: "cancelled",
    status: "CANCELLED",
    receivedQty: 0,
    receivedAt: undefined,
    cancelledAt: now,
  },
];
const originalFetch = window.fetch.bind(window);
window.fetch = async (input, init) => {
  const request =
    input instanceof Request
      ? input
      : new Request(new URL(String(input), location.href), init);
  const url = new URL(request.url);
  if (url.hostname !== "warmbridge.test") return originalFetch(input, init);
  if (request.method !== "GET")
    throw Error("Local donor harness blocks mutations");
  const list = url.pathname !== "/me";
  if (list && scene === "loading") return new Promise<Response>(() => {});
  if (list && scene === "error") return new Response("{}", { status: 503 });
  const data =
    url.pathname === "/me"
      ? profile
      : scene === "empty"
        ? []
        : url.pathname === "/collection-centres"
          ? centres
          : rows.filter(
              (r) =>
                (!url.searchParams.has("status") ||
                  r.status === url.searchParams.get("status")) &&
                (!url.searchParams.has("category") ||
                  r.category === url.searchParams.get("category")),
            );
  return new Response(
    JSON.stringify({
      success: true,
      data,
      requestId: "local-fixture",
      ...(list ? { meta: { nextCursor: null } } : {}),
    }),
    { headers: { "content-type": "application/json" } },
  );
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
        params.get("page") === "form-baseline"
          ? { pathname: "/donor/donate", state: { centre } }
          : params.get("page") === "centres"
            ? "/donor/collection-centres"
            : "/donor/donations",
      ]}
    >
      <AppRoutes />
    </MemoryRouter>
  </Provider>,
);
