/** Local synthetic analytics only. Never imported by the production application. */
import { createRoot } from "react-dom/client";
import { Provider } from "react-redux";
import { MemoryRouter } from "react-router-dom";
import { AppRoutes } from "../../src/app/router";
import { store } from "../../src/app/store";
import { sessionActions } from "../../src/features/auth/sessionSlice";
import fixture from "../fixtures/analytics.json";
import emptyFixture from "../fixtures/analytics-empty.json";
import "../../src/index.css";
const scene = new URLSearchParams(location.search).get("scene") ?? "populated";
const requests: { method: string; path: string; period: string | null }[] = [];
Object.assign(window, { __analyticsRequests: requests });
window.fetch = async (input) => {
  const request = input instanceof Request ? input : new Request(input);
  const url = new URL(request.url);
  if (
    url.origin !== "https://warmbridge.test" ||
    url.pathname !== "/analytics/overview" ||
    request.method !== "GET"
  )
    throw Error("Unexpected analytics fixture request");
  requests.push({
    method: request.method,
    path: url.pathname,
    period: url.searchParams.get("period"),
  });
  if (scene === "loading") return new Promise<Response>(() => {});
  if (scene === "error")
    return new Response("{}", {
      status: 503,
      headers: { "Content-Type": "application/json" },
    });
  const report = structuredClone(scene === "empty" ? emptyFixture : fixture);
  report.period.key = url.searchParams.get("period") ?? "campaign";
  if (scene === "long") {
    report.centres.forEach(
      (r) =>
        (r.name =
          "Community winter collection centre " +
          "with extensive neighborhood coordination ".repeat(8)),
    );
    report.shelters.forEach(
      (r) =>
        (r.name =
          "Protected community shelter " +
          "with extended support needs ".repeat(8)),
    );
  }
  if (scene === "unavailable") {
    report.trends.available = false;
    report.trends.missingVerificationTimestamps = 1;
    report.trends.days.forEach(
      (d) => (d.delivered = null as unknown as number),
    );
    report.activity.verifiedDelivered = null as unknown as number;
  }
  if (scene === "layout-missing-samples") {
    report.deliveries.duration = {
      minutes: null as unknown as number,
      samples: 0,
      unavailable: 7,
    };
    report.deliveries.pickupToArrival = {
      minutes: 0,
      samples: 2,
      unavailable: 1,
    };
  }
  if (scene === "layout-large") {
    report.inventory.available = 9000000000000;
    report.inventory.received = 9000000000010;
  }
  return new Response(
    JSON.stringify({
      success: true,
      data: report,
      requestId: "synthetic-local-analytics",
    }),
    { headers: { "Content-Type": "application/json" } },
  );
};
store.dispatch(
  sessionActions.complete({
    epoch: store.getState().session.epoch,
    status: "authenticated",
    profile: {
      userId: "map-test-user",
      campaignId: "winter-demo-2026",
      role: "ADMIN",
      displayName: "Synthetic administrator",
      active: true,
    },
  }),
);
createRoot(document.getElementById("root")!).render(
  <Provider store={store}>
    <MemoryRouter initialEntries={["/admin/analytics"]}>
      <AppRoutes />
    </MemoryRouter>
  </Provider>,
);
