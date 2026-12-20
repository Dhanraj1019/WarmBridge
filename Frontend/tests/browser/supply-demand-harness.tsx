import { createRoot } from "react-dom/client";
import { Provider } from "react-redux";
import { MemoryRouter } from "react-router-dom";
import { store } from "../../src/app/store";
import { sessionActions } from "../../src/features/auth/sessionSlice";
import { AppRoutes } from "../../src/app/router";
import {
  inventory,
  requirements,
  organizations,
} from "../fixtures/supply-demand";
import type { Profile } from "../../src/features/auth/profile";
import "../../src/index.css";

const scene = new URLSearchParams(location.search).get("scene") ?? "populated";
const profile: Profile = {
  userId: "map-test-user",
  displayName: "Local administrator",
  campaignId: "winter-demo-2026",
  active: true,
  role: "ADMIN",
};
const originalFetch = window.fetch.bind(window);
const requests: string[] = [];
Object.assign(window, { __supplyRequests: requests });
window.fetch = async (input, init) => {
  const request =
    input instanceof Request
      ? input
      : new Request(new URL(String(input), location.href), init);
  const url = new URL(request.url);
  if (url.hostname !== "warmbridge.test") return originalFetch(input, init);
  requests.push(url.pathname + url.search);
  if (request.method !== "GET") throw Error("Read-only local harness");
  const response = (
    data: unknown,
    list = false,
    nextCursor: string | null = null,
  ) =>
    new Response(
      JSON.stringify({
        success: true,
        data,
        requestId: "local-only",
        ...(list ? { meta: { nextCursor } } : {}),
      }),
      { headers: { "content-type": "application/json" } },
    );
  if (url.pathname === "/me") return response(profile);
  if (url.pathname === "/allocations") return response([], true);
  if (
    ["/inventory", "/requirements", "/organizations"].includes(url.pathname)
  ) {
    if (scene === "loading") return new Promise<Response>(() => {});
    if (scene === "error") return new Response("{}", { status: 503 });
    if (scene === "empty" || url.searchParams.has("cursor"))
      return response([], true);
    if (url.pathname === "/inventory")
      return response(
        inventory.filter(
          (row) =>
            !url.searchParams.get("category") ||
            row.category === url.searchParams.get("category"),
        ),
        true,
        "inventory-next",
      );
    if (url.pathname === "/requirements")
      return response(
        scene === "missing"
          ? [{ ...requirements[0], unallocatedNeed: undefined }]
          : requirements.filter(
              (row) =>
                !url.searchParams.get("category") ||
                row.category === url.searchParams.get("category"),
            ),
        true,
        "demand-next",
      );
    return response(
      organizations.map((row) =>
        scene === "long"
          ? {
              ...row,
              name: row.name + "X".repeat(170),
              publicAddress: row.publicAddress + "Y".repeat(170),
            }
          : row,
      ),
      true,
      "organizations-next",
    );
  }
  throw Error(`Unexpected local request ${url.pathname}`);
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
    <MemoryRouter initialEntries={["/admin/allocations"]}>
      <AppRoutes />
    </MemoryRouter>
  </Provider>,
);
