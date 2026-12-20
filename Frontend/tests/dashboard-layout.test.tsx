import { Provider } from "react-redux";
import { MemoryRouter, Route, Routes } from "react-router-dom";
import {
  cleanup,
  fireEvent,
  render,
  screen,
  within,
} from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { signOut } from "aws-amplify/auth";
import { store } from "../src/app/store";
import { api } from "../src/services/api";
import { sessionActions } from "../src/features/auth/sessionSlice";
import { AuthenticationGuard } from "../src/features/auth/guards";
import {
  roleDetails,
  type Profile,
  type Role,
} from "../src/features/auth/profile";
import DashboardLayout from "../src/layouts/DashboardLayout";
import DashboardPage from "../src/pages/DashboardPage";
import LandingPage from "../src/pages/LandingPage";
vi.mock("aws-amplify/auth", () => ({
  signOut: vi.fn(async () => {}),
  fetchAuthSession: vi.fn(),
}));
vi.mock("aws-amplify/utils", () => ({
  Hub: { listen: vi.fn(() => () => {}) },
}));
const roles: Role[] = [
  "ADMIN",
  "DONOR",
  "CENTRE_MANAGER",
  "SHELTER_MANAGER",
  "VOLUNTEER",
];
const navigation: Record<Role, string[]> = {
  ADMIN: [
    "Overview",
    "Analytics and Reports",
    "Allocations",
    "Collection centres",
    "Shelters",
    "Volunteers",
    "Inventory",
    "Requirements",
  ],
  DONOR: ["Overview", "Donate", "My donations", "Collection centres"],
  CENTRE_MANAGER: [
    "Overview",
    "Receive donations",
    "Walk-in donation",
    "Inventory",
    "Outgoing deliveries",
  ],
  SHELTER_MANAGER: [
    "Overview",
    "Requirements",
    "New requirement",
    "Incoming deliveries",
  ],
  VOLUNTEER: ["Overview", "Available tasks", "My deliveries"],
};
function mount(role: Role = "ADMIN", displayName = "Synthetic coordinator") {
  const fields = {
    userId: "layout-sub",
    campaignId: "winter-demo-2026",
    active: true,
    displayName,
  };
  const profile: Profile =
    role === "CENTRE_MANAGER" || role === "SHELTER_MANAGER"
      ? { ...fields, role, organizationId: "synthetic-org" }
      : { ...fields, role };
  store.dispatch(
    sessionActions.complete({
      epoch: store.getState().session.epoch,
      status: "authenticated",
      profile,
    }),
  );
  return render(
    <Provider store={store}>
      <MemoryRouter initialEntries={[roleDetails[role].path]}>
        <Routes>
          <Route element={<AuthenticationGuard />}>
            <Route element={<DashboardLayout />}>
              <Route
                path={roleDetails[role].path}
                element={<h1>Workspace content</h1>}
              />
              <Route
                path={`${roleDetails[role].path}/profile`}
                element={<DashboardPage showProfile />}
              />
            </Route>
          </Route>
          <Route path="/login" element={<h1>Signed out</h1>} />
          <Route path="/" element={<LandingPage />} />
        </Routes>
      </MemoryRouter>
    </Provider>,
  );
}
beforeEach(() => {
  vi.clearAllMocks();
  store.dispatch(api.util.resetApiState());
  store.dispatch(sessionActions.forget({}));
});
afterEach(() => {
  cleanup();
  store.dispatch(api.util.resetApiState());
});
it.each(roles)(
  "preserves exact %s navigation and moves its only profile control into the header",
  (role) => {
    mount(role);
    const nav = screen.getByRole("navigation", {
      name: `${roleDetails[role].label} navigation`,
    });
    expect(
      within(nav)
        .getAllByRole("link")
        .map((a) => a.textContent?.trim()),
    ).toEqual(navigation[role]);
    expect(
      within(nav).queryByRole("link", { name: /profile/i }),
    ).not.toBeInTheDocument();
    const link = screen.getByRole("link", { name: "View my profile" });
    expect(link.closest("header")).not.toBeNull();
    expect(link).toHaveAttribute("href", `${roleDetails[role].path}/profile`);
    expect(within(link).getByText("S")).toBeInTheDocument();
    expect(screen.getByText("Synthetic coordinator")).toBeInTheDocument();
    expect(
      within(link.closest("header")!).getByText(roleDetails[role].label),
    ).toBeInTheDocument();
    expect(within(nav).getByRole("link", { name: "Overview" })).toHaveAttribute(
      "aria-current",
      "page",
    );
    const aside = nav.closest("aside")!;
    expect(
      within(aside).getByRole("img", { name: "WarmBridge" }),
    ).toBeInTheDocument();
    expect(aside.querySelector("nav button")).toBeNull();
    expect(
      within(aside).getByRole("button", { name: "Sign out" }).parentElement,
    ).not.toBe(nav);
  },
);
it.each(roles)(
  "opens the existing %s profile page through the avatar",
  async (role) => {
    mount(role);
    await userEvent.click(
      screen.getByRole("link", { name: "View my profile" }),
    );
    expect(
      await screen.findByRole("heading", { name: "My profile" }),
    ).toBeInTheDocument();
    expect(
      screen.getByRole("heading", { name: "Account details" }),
    ).toBeInTheDocument();
  },
);
it("retains mobile expansion and closes navigation after avatar activation", async () => {
  mount();
  const toggle = screen.getByRole("button", { name: "Open navigation" });
  expect(toggle).toHaveAttribute("aria-expanded", "false");
  fireEvent.click(toggle);
  expect(
    screen.getByRole("button", { name: "Close navigation" }),
  ).toHaveAttribute("aria-expanded", "true");
  await userEvent.click(screen.getByRole("link", { name: "View my profile" }));
  expect(
    screen.getByRole("button", { name: "Open navigation" }),
  ).toHaveAttribute("aria-expanded", "false");
});
it.each(roles)(
  "preserves %s Cognito sign-out and clears the existing session",
  async (role) => {
    mount(role);
    await userEvent.click(screen.getByRole("button", { name: "Sign out" }));
    expect(signOut).toHaveBeenCalledOnce();
    expect(
      await screen.findByRole("heading", { level: 1, name: /Generosity/ }),
    ).toBeInTheDocument();
    expect(store.getState().session.profile).toBeNull();
    expect(store.getState().api.queries).toEqual({});
  },
);
it("keeps long names available accessibly and the avatar keyboard-focusable", async () => {
  const name = "Community coordinator " + "LongName".repeat(40);
  mount("DONOR", name);
  expect(screen.getByTitle(name)).toHaveTextContent(name);
  const link = screen.getByRole("link", { name: "View my profile" });
  link.focus();
  expect(link).toHaveFocus();
  await userEvent.keyboard("{Enter}");
  expect(
    await screen.findByRole("heading", { name: "My profile" }),
  ).toBeInTheDocument();
});
