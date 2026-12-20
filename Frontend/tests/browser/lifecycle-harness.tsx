/** Isolated synthetic responses. No AWS or provider call can leave this harness. */
import { createRoot } from "react-dom/client";
import { Provider } from "react-redux";
import { MemoryRouter } from "react-router-dom";
import { AppRoutes } from "../../src/app/router";
import { store } from "../../src/app/store";
import { sessionActions } from "../../src/features/auth/sessionSlice";
import { lifecycleBlockerCode } from "../../src/features/management/contracts";
import "../../src/index.css";
const params = new URLSearchParams(location.search);
const scene = params.get("scene") ?? "active";
const now = "2026-12-20T00:00:00.000Z",
  operationId = "71399192-0368-4075-af60-cb200911a10d";
const long = scene.includes("long");
const org = (centre: boolean) => ({
  id: centre ? "centre-a" : "shelter-a",
  type: centre ? "CENTRE" : "SHELTER",
  name:
    (centre ? "Collection centre" : "Protected shelter") +
    (long ? "-" + "long".repeat(60) : ""),
  publicAddress: long
    ? "Private-" + "x".repeat(300)
    : "Synthetic private address",
  active: scene !== "inactive",
  version: 4,
  createdAt: now,
  updatedAt: now,
  locationPrivacy: "PROTECTED",
  locationSource: "MANUAL",
  latitude: 0,
  longitude: 0,
});
const account = (manager = false, centre = false) => ({
  userId: manager ? "manager-a" : "volunteer-a",
  displayName: manager
    ? "Manager Alpha" + (long ? "-" + "name".repeat(40) : "")
    : "Synthetic volunteer" + (long ? "-" + "name".repeat(40) : ""),
  role: manager ? (centre ? "CENTRE_MANAGER" : "SHELTER_MANAGER") : "VOLUNTEER",
  organizationId: manager ? (centre ? "centre-a" : "shelter-a") : undefined,
  active: scene !== "inactive",
  version: 7,
  createdAt: now,
  updatedAt: now,
  operationId,
});
const records: {
  method: string;
  path: string;
  body?: unknown;
  key: string | null;
}[] = [];
Object.assign(window, { __lifecycleRequests: records });
const ok = (data: unknown, list = false, status = 200) =>
  new Response(
    JSON.stringify({
      success: true,
      data,
      requestId: "fixture",
      ...(list ? { meta: { nextCursor: null } } : {}),
    }),
    { status, headers: { "Content-Type": "application/json" } },
  );
window.fetch = async (input, init) => {
  const request = input instanceof Request ? input : new Request(input, init);
  const url = new URL(request.url);
  if (url.hostname !== "warmbridge.test")
    throw Error("Unexpected fixture host");
  records.push({
    method: request.method,
    path: url.pathname,
    body: request.method === "GET" ? undefined : await request.clone().json(),
    key: request.headers.get("Idempotency-Key"),
  });
  if (scene === "loading") return new Promise<Response>(() => {});
  if (scene === "error") return new Response("{}", { status: 503 });
  if (url.pathname.endsWith("/invitation")) {
    if (
      (scene === "invitation-loading" && request.method === "GET") ||
      (scene === "invitation-submitting" && request.method === "POST")
    )
      return new Promise<Response>(() => {});
    if (request.method === "GET")
      return ok({
        eligible: scene !== "invitation-ineligible",
        reason:
          scene === "invitation-ineligible"
            ? "Confirmed or disabled accounts cannot receive an invitation."
            : "The linked account is awaiting its first password change.",
      });
    if (scene === "invitation-error-long")
      return new Response(
        JSON.stringify({
          success: false,
          error: {
            code: "MANAGEMENT_CONFLICT",
            message:
              "Invitation eligibility changed. " +
              "Review the linked account and operation before retrying. ".repeat(
                15,
              ),
          },
          requestId: "fixture",
        }),
        { status: 409, headers: { "Content-Type": "application/json" } },
      );
    return ok({ operationId }, false, 202);
  }
  if (request.method !== "GET") return ok({ operationId }, false, 202);
  if (url.pathname === "/management/organizations")
    return ok([org(url.searchParams.get("type") === "CENTRE")], true);
  if (url.pathname.startsWith("/organizations/"))
    return ok(org(url.pathname.includes("centre-a")));
  if (url.pathname === "/users")
    return ok(
      [
        account(
          url.searchParams.has("organizationId"),
          url.searchParams.get("organizationId") === "centre-a",
        ),
      ],
      true,
    );
  if (url.pathname.startsWith("/users/")) return ok(account());
  if (
    scene.startsWith("invitation") &&
    url.pathname.startsWith("/management-operations/")
  )
    return ok({
      operationId,
      kind: "RESEND_INVITATION",
      displayName: "Synthetic account",
      role: "VOLUNTEER",
      stage: scene === "invitation-pending" ? "INVITE_REQUESTED" : "READY",
      version: 3,
      updatedAt: now,
      retryAllowed: false,
      reviewRequired: scene === "invitation-pending",
    });
  const provision = {
    operationId,
    displayName: "Synthetic person",
    role: "VOLUNTEER",
    stage: "READY",
    version: 3,
    updatedAt: now,
    retryAllowed: false,
    reviewRequired: false,
  };
  if (url.pathname === "/management-operations") return ok([provision], true);
  if (url.pathname.startsWith("/management-operations/")) {
    if (scene === "provision") return ok(provision);
    const state =
      scene === "blocked"
        ? "BLOCKED"
        : scene === "success"
          ? "SUCCEEDED"
          : scene === "review"
            ? "REQUIRES_REVIEW"
            : scene === "retry"
              ? "RETRYABLE"
              : "RUNNING";
    return ok({
      operationId,
      kind: "DEACTIVATE_USER",
      targetId: "manager-a",
      state,
      stage:
        state === "BLOCKED"
          ? "BLOCKERS_FOUND"
          : state === "SUCCEEDED"
            ? "DISABLE_CONFIRMED"
            : state === "REQUIRES_REVIEW"
              ? "DISABLE_REQUESTED"
              : state === "RETRYABLE"
                ? "DISABLE_CONFIRMED"
                : "LOCAL_DISABLED",
      version: 5,
      updatedAt: now,
      retryAllowed: !["BLOCKED", "SUCCEEDED", "REQUIRES_REVIEW"].includes(
        state,
      ),
      reviewRequired: state === "REQUIRES_REVIEW",
      ...(state === "BLOCKED"
        ? {
            blockers: lifecycleBlockerCode.options.map((code) => ({
              code,
              count: 3,
            })),
          }
        : {}),
      ...(state === "RETRYABLE"
        ? { errorCode: "DEPENDENCY_UNAVAILABLE" }
        : state === "REQUIRES_REVIEW"
          ? { errorCode: "PROVIDER_OUTCOME_UNKNOWN" }
          : {}),
    });
  }
  return new Response("{}", { status: 404 });
};
store.dispatch(
  sessionActions.complete({
    epoch: store.getState().session.epoch,
    status: "authenticated",
    profile: {
      userId: "map-test-user",
      campaignId: "winter-demo-2026",
      role: "ADMIN",
      displayName: "Local administrator",
      active: true,
    },
  }),
);
createRoot(document.getElementById("root")!).render(
  <Provider store={store}>
    <MemoryRouter
      initialEntries={[params.get("path") ?? "/admin/shelters/shelter-a"]}
    >
      <AppRoutes />
    </MemoryRouter>
  </Provider>,
);
