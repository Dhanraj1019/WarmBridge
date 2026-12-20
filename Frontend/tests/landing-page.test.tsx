import { renderLoaded } from "./render-loaded";
import { Provider } from "react-redux";
import { MemoryRouter, useLocation } from "react-router-dom";
import {
  cleanup,
  screen,
  waitFor,
  within,
} from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { fetchAuthSession, signOut } from "aws-amplify/auth";
import { store } from "../src/app/store";
import { api } from "../src/services/api";
import { sessionActions } from "../src/features/auth/sessionSlice";
import { AppRoutes } from "../src/app/router";
import {
  roleDetails,
  type Profile,
  type Role,
} from "../src/features/auth/profile";
vi.mock("aws-amplify/auth", () => ({
  fetchAuthSession: vi.fn(),
  signIn: vi.fn(),
  signOut: vi.fn(),
  confirmSignIn: vi.fn(),
}));
vi.mock("aws-amplify/utils", () => ({
  Hub: { listen: vi.fn(() => () => {}) },
}));
function LocationProbe() {
  return <output aria-label="Current route">{useLocation().pathname}</output>;
}
function routes(path = "/") {
  return renderLoaded(
    <Provider store={store}>
      <MemoryRouter initialEntries={[path]}>
        <AppRoutes />
        <LocationProbe />
      </MemoryRouter>
    </Provider>,
  );
}
function authenticate(role: Role) {
  const profile = {
    userId: "landing-reviewer",
    displayName: "Reviewer",
    campaignId: "winter-demo-2026",
    active: true,
    role,
    ...(["CENTRE_MANAGER", "SHELTER_MANAGER"].includes(role)
      ? { organizationId: "org-a" }
      : {}),
  } as Profile;
  store.dispatch(
    sessionActions.complete({
      epoch: store.getState().session.epoch,
      status: "authenticated",
      profile,
    }),
  );
}
beforeEach(() => {
  store.dispatch(sessionActions.forget({}));
  store.dispatch(api.util.resetApiState());
  vi.mocked(signOut).mockReset().mockResolvedValue();
  vi.mocked(fetchAuthSession).mockResolvedValue({
    tokens: {
      accessToken: {
        payload: { sub: "landing-reviewer" },
        toString: () => "test-token",
      },
    },
  } as never);
  vi.stubGlobal(
    "fetch",
    vi.fn(
      async () =>
        new Response(
          JSON.stringify({
            success: true,
            requestId: "test",
            data: [],
            meta: { nextCursor: null },
          }),
          { headers: { "content-type": "application/json" } },
        ),
    ),
  );
});
afterEach(() => {
  cleanup();
  store.dispatch(api.util.resetApiState());
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
});
describe("public landing and existing authentication", () => {
  it("renders the public website without account or business requests", async () => {
    await routes();
    expect(screen.getByRole("heading", { level: 1 })).toHaveTextContent(
      /Generosity,connected.Warmth, delivered/,
    );
    expect(screen.getByRole("main")).toHaveAttribute("id", "main-content");
    expect(
      screen.getByRole("img", { name: /Illustration of essential supplies/ }),
    ).toBeVisible();
    expect(screen.getAllByRole("img", { name: "WarmBridge" })).toHaveLength(2);
    expect(screen.getAllByRole("article")).toHaveLength(12);
    expect(fetch).not.toHaveBeenCalled();
    expect(fetchAuthSession).not.toHaveBeenCalled();
  });
  it("links login actions to the existing sign-in form", async () => {
    await routes();
    await userEvent.click(
      within(screen.getByRole("banner")).getByRole("link", { name: "Login" }),
    );
    expect(
      await screen.findByRole("heading", { name: "Sign in to your account" }),
    ).toBeVisible();
    expect(screen.getByLabelText("Current route")).toHaveTextContent("/login");
  });
  it("uses real section and footer targets without placeholder links", async () => {
    await routes();
    for (const link of screen.getAllByRole("link")) {
      const href = link.getAttribute("href")!;
      expect(href).not.toBe("#");
      if (href.startsWith("#"))
        expect(document.getElementById(href.slice(1))).not.toBeNull();
    }
    expect(
      within(
        screen.getByRole("navigation", { name: "Footer navigation" }),
      ).getByRole("link", { name: "Login" }),
    ).toHaveAttribute("href", "/login");
  });
  it("opens, selects and dismisses the mobile menu with keyboard support", async () => {
    await routes();
    const user = userEvent.setup();
    await user.click(screen.getByRole("button", { name: "Open navigation" }));
    const menu = screen.getByRole("navigation", { name: "Mobile navigation" });
    expect(
      screen.getByRole("button", { name: "Close navigation" }),
    ).toHaveAttribute("aria-expanded", "true");
    await user.click(within(menu).getByRole("link", { name: "About" }));
    expect(
      screen.queryByRole("navigation", { name: "Mobile navigation" }),
    ).not.toBeInTheDocument();
    await user.click(screen.getByRole("button", { name: "Open navigation" }));
    within(screen.getByRole("navigation", { name: "Mobile navigation" }))
      .getByRole("link", { name: "Home" })
      .focus();
    await user.keyboard("{Escape}");
    expect(
      screen.getByRole("button", { name: "Open navigation" }),
    ).toHaveFocus();
    expect(
      screen.queryByRole("navigation", { name: "Mobile navigation" }),
    ).not.toBeInTheDocument();
  });
  it.each(Object.keys(roleDetails) as Role[])(
    "preserves the %s authenticated root redirect",
    async (role) => {
      authenticate(role);
      await routes();
      await waitFor(() =>
        expect(screen.getByLabelText("Current route")).toHaveTextContent(
          roleDetails[role].path,
        ),
      );
      expect(screen.queryByText("Generosity,")).not.toBeInTheDocument();
    },
  );
  it.each(Object.values(roleDetails).map((role) => role.path))(
    "keeps anonymous access to %s protected",
    async (path) => {
      await routes(path);
      expect(
        await screen.findByRole("heading", { name: "Sign in to your account" }),
      ).toBeVisible();
      expect(screen.getByLabelText("Current route")).toHaveTextContent(
        "/login",
      );
      expect(fetch).not.toHaveBeenCalled();
    },
  );
  it("returns successful Cognito sign-out to the public homepage and clears profile data", async () => {
    authenticate("DONOR");
    await routes("/donor/profile");
    await userEvent.click(screen.getByRole("button", { name: "Sign out" }));
    await screen.findByRole("heading", { level: 1, name: /Generosity/ });
    expect(signOut).toHaveBeenCalledTimes(1);
    expect(store.getState().session.profile).toBeNull();
    expect(screen.getByLabelText("Current route")).toHaveTextContent(/^\/$/);
  });
  it("retains failed sign-out protection instead of showing a public success state", async () => {
    vi.mocked(signOut).mockRejectedValueOnce(new Error("Offline"));
    authenticate("DONOR");
    await routes("/donor/profile");
    await userEvent.click(screen.getByRole("button", { name: "Sign out" }));
    await waitFor(() =>
      expect(screen.getByText("Please retry sign-out")).toBeVisible(),
    );
    expect(
      screen.queryByRole("heading", { name: /Generosity/ }),
    ).not.toBeInTheDocument();
  });
});
