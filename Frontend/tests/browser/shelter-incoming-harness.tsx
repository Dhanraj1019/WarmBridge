import { createRoot } from "react-dom/client";
import { Provider } from "react-redux";
import { MemoryRouter } from "react-router-dom";
import { store } from "../../src/app/store";
import { AppRoutes } from "../../src/app/router";
import { sessionActions } from "../../src/features/auth/sessionSlice";
import { incomingRows, incomingTime } from "../fixtures/shelter-incoming";
import { requirementQuantities } from "../../src/features/requirements/contracts";
import "../../src/index.css";
const scene = new URLSearchParams(location.search).get("scene") ?? "populated";
const profile = {
  userId: "map-test-user",
  role: "SHELTER_MANAGER" as const,
  organizationId: "shelter-a",
  campaignId: "winter-demo-2026",
  displayName: "Local shelter manager",
  active: true,
};
const requests: string[] = [];
Object.assign(window, { __incomingRequests: requests });
const rows = incomingRows.map((row, index) =>
  scene === "priority"
    ? { ...row, requirementId: `priority-${row.category}-${index % 3}` }
    : scene === "long"
      ? {
          ...row,
          volunteerId: "v".repeat(150),
          centre: row.centre
            ? { ...row.centre, name: "Collection centre " + "X".repeat(180) }
            : undefined,
        }
      : scene === "missing"
        ? {
            ...row,
            centre: undefined,
            shelter: undefined,
            volunteerId: undefined,
          }
        : row,
);
window.fetch = async (input) => {
  const request = input instanceof Request ? input : new Request(input);
  const url = new URL(request.url);
  if (url.hostname !== "warmbridge.test" || request.method !== "GET")
    throw Error("Local browser only permits synthetic reads");
  requests.push(url.pathname + url.search);
  const ok = (data: unknown, list = false, cursor: string | null = null) =>
    new Response(
      JSON.stringify({
        success: true,
        data,
        requestId: "synthetic-only",
        ...(list ? { meta: { nextCursor: cursor } } : {}),
      }),
      { headers: { "content-type": "application/json" } },
    );
  if (url.pathname === "/me") return ok(profile);
  if (url.pathname === "/deliveries") {
    if (scene === "loading") return new Promise<Response>(() => {});
    if (scene === "error") return new Response("{}", { status: 503 });
    if (scene === "empty" || url.searchParams.has("cursor"))
      return ok([], true);
    return ok(
      rows.filter(
        (row) =>
          (!url.searchParams.get("category") ||
            row.category === url.searchParams.get("category")) &&
          (!url.searchParams.get("state") ||
            row.state === url.searchParams.get("state")),
      ),
      true,
      "incoming-next",
    );
  }
  if (url.pathname.startsWith("/deliveries/"))
    return ok(
      rows.find(
        (row) => row.id === decodeURIComponent(url.pathname.split("/").at(-1)!),
      ),
    );
  if (url.pathname.startsWith("/requirements/")) {
    if (scene === "priority-unavailable")
      return new Response("{}", { status: 404 });
    const id = decodeURIComponent(url.pathname.split("/").at(-1)!);
    const linked = rows.find((row) => row.requirementId === id)!;
    const r = {
      id,
      shelterId: "shelter-a",
      category: linked.category,
      unit: linked.unit,
      requestedQty: 100,
      activeAllocatedQty: 50,
      deliveredQty: 0,
      urgency:
        scene === "priority"
          ? ["CRITICAL", "HIGH", "NORMAL"][Number(id.at(-1))]
          : "HIGH",
      version: 1,
      updatedAt: incomingTime,
    };
    return ok({ ...r, ...requirementQuantities(r) });
  }
  throw Error(`Unexpected synthetic request ${url.pathname}`);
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
    <MemoryRouter initialEntries={["/shelter/deliveries"]}>
      <AppRoutes />
    </MemoryRouter>
  </Provider>,
);
