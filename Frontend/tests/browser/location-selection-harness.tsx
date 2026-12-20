import { createRoot } from "react-dom/client";
import { Provider } from "react-redux";
import { MemoryRouter } from "react-router-dom";
import { AppRoutes } from "../../src/app/router";
import { store } from "../../src/app/store";
import { sessionActions } from "../../src/features/auth/sessionSlice";
import "../../src/index.css";
const params = new URLSearchParams(location.search);
const path = params.get("path") ?? "/admin/collection-centres/new";
const scene = params.get("scene") ?? "normal";
const profile = {
  userId: "map-test-user",
  role: "ADMIN" as const,
  campaignId: "winter-demo-2026",
  displayName: "Synthetic administrator",
  active: true,
};
const requests: { method: string; path: string; body?: unknown }[] = [];
Object.assign(window, { __locationRequests: requests });
window.fetch = async (input, init) => {
  const r = input instanceof Request ? input : new Request(input, init),
    url = new URL(r.url);
  if (url.hostname !== "warmbridge.test")
    throw Error("Only synthetic application requests allowed");
  const body = r.method !== "GET" ? await r.clone().json() : undefined;
  requests.push({ method: r.method, path: url.pathname, body });
  const ok = (data: unknown) =>
    new Response(
      JSON.stringify({ success: true, requestId: "synthetic", data }),
      { headers: { "content-type": "application/json" } },
    );
  if (url.pathname === "/me") return ok(profile);
  if (url.pathname === "/locations/config")
    return ok({ enabled: scene !== "disabled" });
  if (
    url.pathname === "/locations/suggestions" ||
    url.pathname === "/locations/preview-reverse"
  ) {
    if (scene === "error") return new Response("{}", { status: 429 });
    if (scene === "empty") return ok([]);
    return ok(
      Array.from({ length: body.point ? 1 : 10 }, (_, i) => ({
        address:
          scene === "long"
            ? `Synthetic public address ${i} ` + "X".repeat(210)
            : `Synthetic public street ${i}, Jaipur, India`,
        latitude: body.point?.latitude ?? 26.9,
        longitude: body.point?.longitude ?? 75.8,
        featureId: `synthetic-${i}`,
        method: body.point ? "MAP_MARKER" : "SEARCH",
        ticket: `synthetic-ticket-${i}`,
      })),
    );
  }
  throw Error("Unexpected synthetic path " + url.pathname);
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
    <MemoryRouter initialEntries={[path]}>
      <AppRoutes />
    </MemoryRouter>
  </Provider>,
);
