import { createRoot } from "react-dom/client";
import { Provider } from "react-redux";
import { MemoryRouter } from "react-router-dom";
import { store } from "../../src/app/store";
import { sessionActions } from "../../src/features/auth/sessionSlice";
import { AppRoutes } from "../../src/app/router";
import {
  adminRequirements,
  adminShelter,
} from "../fixtures/admin-requirements";
import "../../src/index.css";
const scene = new URLSearchParams(location.search).get("scene") ?? "populated";
const profile = {
  userId: "map-test-user",
  role: "ADMIN" as const,
  campaignId: "winter-demo-2026",
  displayName: "Local administrator",
  active: true,
};
const requests: string[] = [];
Object.assign(window, { __requirementRequests: requests });
window.fetch = async (input) => {
  const request = input instanceof Request ? input : new Request(input);
  const url = new URL(request.url);
  if (url.hostname !== "warmbridge.test" || request.method !== "GET")
    throw Error("Only local synthetic reads are allowed");
  requests.push(url.pathname + url.search);
  const ok = (data: unknown, list = false, cursor: string | null = null) =>
    new Response(
      JSON.stringify({
        success: true,
        data,
        requestId: "local-only",
        ...(list ? { meta: { nextCursor: cursor } } : {}),
      }),
      { headers: { "content-type": "application/json" } },
    );
  if (url.pathname === "/me") return ok(profile);
  if (url.pathname === "/organizations/shelter-a")
    return scene === "missing"
      ? new Response("{}", { status: 404 })
      : ok({
          ...adminShelter,
          name:
            scene === "long"
              ? "Community shelter " + "X".repeat(180)
              : adminShelter.name,
        });
  if (url.pathname === "/requirements") {
    if (scene === "loading") return new Promise<Response>(() => {});
    if (scene === "error") return new Response("{}", { status: 503 });
    if (scene === "empty" || url.searchParams.has("cursor"))
      return ok([], true);
    return ok(
      adminRequirements.filter(
        (row) =>
          (!url.searchParams.get("category") ||
            row.category === url.searchParams.get("category")) &&
          (!url.searchParams.get("status") ||
            row.status === url.searchParams.get("status")),
      ),
      true,
      "requirements-next",
    );
  }
  if (url.pathname.startsWith("/requirements/"))
    return ok(
      adminRequirements.find(
        (row) => row.id === decodeURIComponent(url.pathname.split("/").at(-1)!),
      ),
    );
  throw Error(`Unexpected synthetic path ${url.pathname}`);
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
    <MemoryRouter initialEntries={["/admin/requirements"]}>
      <AppRoutes />
    </MemoryRouter>
  </Provider>,
);
