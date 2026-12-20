/** Synthetic, local management fixtures. No AWS or map provider calls. */
import { createRoot } from "react-dom/client";
import { Provider } from "react-redux";
import { MemoryRouter } from "react-router-dom";
import { AppRoutes } from "../../src/app/router";
import { store } from "../../src/app/store";
import { sessionActions } from "../../src/features/auth/sessionSlice";
import "../../src/index.css";
const params = new URLSearchParams(location.search);
const path = params.get("path") ?? "/admin/shelters";
const scene = params.get("scene") ?? "populated";
const now = "2026-12-19T00:00:00.000Z",
  operationId = "71399192-0368-4075-af60-cb200911a10d";
const profile = {
  userId: "map-test-user",
  campaignId: "winter-demo-2026",
  role: "ADMIN" as const,
  displayName: "Local administrator",
  active: true,
};
const organization = (type: "CENTRE" | "SHELTER") => ({
  id: type === "CENTRE" ? "centre-a" : "shelter-a",
  type,
  name:
    (type === "CENTRE"
      ? "Community winter collection centre"
      : "Private winter shelter") +
    (scene === "long"
      ? " with a very long organization name and community coordination description"
      : ""),
  publicAddress:
    scene === "long"
      ? "Private-address-" + "x".repeat(300)
      : "Synthetic private address — local fixture only",
  active: scene === "active",
  version: 1,
  createdAt: now,
  updatedAt: now,
  locationPrivacy: scene === "active" ? "UNREVIEWED" : "PROTECTED",
  locationSource: scene === "active" ? "LEGACY_UNKNOWN" : "MANUAL",
  latitude: 0,
  longitude: 0,
});
const user = {
  userId: "volunteer-a",
  displayName: "Synthetic volunteer",
  role: "VOLUNTEER",
  active: true,
  version: 2,
  createdAt: now,
  updatedAt: now,
  operationId,
};
const operation = {
  operationId,
  displayName: "Synthetic volunteer",
  role: "VOLUNTEER",
  stage:
    scene === "ready"
      ? "READY"
      : scene === "resume"
        ? "IDENTITY_RECORDED"
        : "REQUIRES_REVIEW",
  version: 3,
  updatedAt: now,
  retryAllowed: scene === "resume",
  reviewRequired: !["ready", "resume"].includes(scene),
  userId: "volunteer-a",
};
const requests: {
  method: string;
  path: string;
  body?: unknown;
  key: string | null;
}[] = [];
Object.assign(window, { __managementRequests: requests });
const ok = (data: unknown, list = false, status = 200) =>
  new Response(
    JSON.stringify({
      success: true,
      data,
      requestId: "local-request",
      ...(list ? { meta: { nextCursor: null } } : {}),
    }),
    { status, headers: { "Content-Type": "application/json" } },
  );
window.fetch = async (input, init) => {
  const request = input instanceof Request ? input : new Request(input, init);
  const url = new URL(request.url);
  if (url.hostname !== "warmbridge.test")
    throw Error("Unexpected local fixture request");
  const record = {
    method: request.method,
    path: url.pathname,
    body:
      request.method === "GET"
        ? undefined
        : ((await request.clone().json()) as unknown),
    key: request.headers.get("Idempotency-Key"),
  };
  requests.push(record);
  if (scene === "loading") return new Promise<Response>(() => {});
  if (scene === "error") return new Response("{}", { status: 503 });
  if (request.method !== "GET")
    return url.pathname === "/users" || url.pathname.endsWith("/retry")
      ? ok({ operationId }, false, 202)
      : ok({ id: "shelter-a", version: 1, active: false });
  if (url.pathname === "/management/organizations")
    return ok(
      scene === "empty"
        ? []
        : [
            organization(
              url.searchParams.get("type") === "CENTRE" ? "CENTRE" : "SHELTER",
            ),
          ],
      true,
    );
  if (url.pathname.startsWith("/organizations/"))
    return ok(
      organization(url.pathname.includes("centre-a") ? "CENTRE" : "SHELTER"),
    );
  if (url.pathname === "/users")
    return ok(
      scene === "empty" || url.searchParams.has("organizationId") ? [] : [user],
      true,
    );
  if (url.pathname.startsWith("/users/")) return ok(user);
  if (url.pathname === "/management-operations")
    return ok(scene === "empty" ? [] : [operation], true);
  if (url.pathname.startsWith("/management-operations/")) return ok(operation);
  return new Response("{}", { status: 404 });
};
if (scene === "first-login")
  store.dispatch(
    sessionActions.complete({
      epoch: store.getState().session.epoch,
      status: "newPasswordRequired",
    }),
  );
else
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
