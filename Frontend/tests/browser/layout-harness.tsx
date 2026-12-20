/** Shared production shell with synthetic local content; no provider or API calls. */
import { createRoot } from "react-dom/client";
import { Provider } from "react-redux";
import { MemoryRouter, Route, Routes } from "react-router-dom";
import { store } from "../../src/app/store";
import DashboardLayout from "../../src/layouts/DashboardLayout";
import DashboardPage from "../../src/pages/DashboardPage";
import {
  roleDetails,
  type Role,
  type Profile,
} from "../../src/features/auth/profile";
import { sessionActions } from "../../src/features/auth/sessionSlice";
import { AuthenticationGuard } from "../../src/features/auth/guards";
import "../../src/index.css";
const role = (new URLSearchParams(location.search).get("role") ??
  "ADMIN") as Role;
const details = roleDetails[role];
if (new URLSearchParams(location.search).has("long-title")) {
  details.title += " Community coordination workspace".repeat(12);
}
const base = {
  userId: "synthetic-layout-user",
  displayName: "Alexandria Community Coordinator " + "LongName".repeat(12),
  campaignId: "winter-demo-2026",
  active: true,
};
const profile: Profile =
  role === "CENTRE_MANAGER" || role === "SHELTER_MANAGER"
    ? { ...base, role, organizationId: "synthetic-organization" }
    : { ...base, role };
store.dispatch(
  sessionActions.complete({
    epoch: store.getState().session.epoch,
    status: "authenticated",
    profile,
  }),
);
window.fetch = async () => {
  throw Error("Unexpected API request from layout fixture");
};
createRoot(document.getElementById("root")!).render(
  <Provider store={store}>
    <MemoryRouter initialEntries={[details.path]}>
      <Routes>
        <Route element={<AuthenticationGuard />}>
          <Route element={<DashboardLayout />}>
            <Route
              path={details.path}
              element={
                <article>
                  <h1 className="text-2xl font-semibold">
                    Shared layout fixture
                  </h1>
                  <p className="mt-3">
                    Synthetic content for {details.label}. This page exercises
                    independent content scrolling.
                  </p>
                  {Array.from({ length: 35 }, (_, i) => (
                    <p
                      key={i}
                      className="my-6 rounded border border-border p-4"
                    >
                      Operational content row {i + 1}. All business pages and
                      existing routes remain unchanged.
                    </p>
                  ))}
                </article>
              }
            />
            <Route
              path={`${details.path}/profile`}
              element={<DashboardPage showProfile />}
            />
          </Route>
        </Route>
        <Route path="/login" element={<h1>Signed out fixture</h1>} />
      </Routes>
    </MemoryRouter>
  </Provider>,
);
