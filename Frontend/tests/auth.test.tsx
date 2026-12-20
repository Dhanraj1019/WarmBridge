import { Provider } from "react-redux";
import { MemoryRouter, useLocation, useNavigate } from "react-router-dom";
import { cleanup, render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import {
  confirmSignIn,
  fetchAuthSession,
  signIn,
  signOut,
} from "aws-amplify/auth";
import { store } from "../src/app/store";
import { AppRoutes } from "../src/app/router";
import { api } from "../src/services/api";
import {
  externalSessionChanged,
  completeFirstLogin,
  completeTotp,
  logIn,
  logOut,
  restoreSession,
  watchAuthentication,
} from "../src/features/auth/session";
import { sessionActions } from "../src/features/auth/sessionSlice";
import {
  roleDetails,
  type Profile,
  type Role,
} from "../src/features/auth/profile";
import { environmentSchema } from "../src/lib/env";
import { demoAccounts } from "../src/features/auth/demoAccounts";

vi.mock("aws-amplify/auth", () => ({
  fetchAuthSession: vi.fn(),
  signIn: vi.fn(),
  confirmSignIn: vi.fn(),
  signOut: vi.fn(),
}));
vi.mock("aws-amplify/utils", () => ({
  Hub: { listen: vi.fn(() => () => {}) },
}));

const credentials = {
  email: "donor@warmbridge.example.com",
  password: "test-only-input",
};

describe("registered authenticator challenge", () => {
  const challenge = () => ({
    isSignedIn: false,
    nextStep: { signInStep: "CONFIRM_SIGN_IN_WITH_TOTP_CODE" as const },
  });
  it("keeps the profile unavailable until a valid TOTP challenge completes", async () => {
    vi.mocked(signIn).mockResolvedValueOnce(challenge());
    await store.dispatch(logIn(credentials));
    expect(store.getState().session.status).toBe("totpRequired");
    expect(store.getState().session.profile).toBeNull();
    expect(mockFetch).not.toHaveBeenCalled();
    vi.mocked(confirmSignIn).mockResolvedValueOnce({
      isSignedIn: true,
      nextStep: { signInStep: "DONE" },
    });
    await store.dispatch(completeTotp("123456"));
    expect(confirmSignIn).toHaveBeenCalledWith({ challengeResponse: "123456" });
    expect(store.getState().session.status).toBe("authenticated");
    expect(JSON.stringify(store.getState())).not.toContain("123456");
  });
  it.each([
    "CodeMismatchException",
    "ExpiredCodeException",
    "TooManyRequestsException",
  ])("offers safe retry for %s", async (name) => {
    vi.mocked(signIn).mockResolvedValueOnce(challenge());
    await store.dispatch(logIn(credentials));
    vi.mocked(confirmSignIn).mockRejectedValueOnce(
      Object.assign(new Error("private provider response"), { name }),
    );
    await store.dispatch(completeTotp("123456"));
    expect(store.getState().session.status).toBe("totpRequired");
    expect(store.getState().session.message).not.toContain(
      "private provider response",
    );
    expect(mockFetch).not.toHaveBeenCalled();
  });
  it("ignores malformed codes and clears expired challenges", async () => {
    vi.mocked(signIn).mockResolvedValueOnce(challenge());
    await store.dispatch(logIn(credentials));
    await store.dispatch(completeTotp("wrong"));
    expect(confirmSignIn).not.toHaveBeenCalled();
    vi.mocked(confirmSignIn).mockRejectedValueOnce(
      new Error("Challenge expired"),
    );
    await store.dispatch(completeTotp("123456"));
    expect(store.getState().session.status).toBe("anonymous");
  });
  it("preserves the authenticator challenge across SDK sign-in notifications", async () => {
    vi.mocked(signIn).mockResolvedValueOnce(challenge());
    await store.dispatch(logIn(credentials));
    const epoch = store.getState().session.epoch;
    store.dispatch(externalSessionChanged());
    expect(store.getState().session).toMatchObject({
      epoch,
      status: "totpRequired",
      profile: null,
    });
  });
  it("handles an authenticator challenge following the temporary-password step", async () => {
    store.dispatch(
      sessionActions.complete({
        epoch: store.getState().session.epoch,
        status: "newPasswordRequired",
      }),
    );
    vi.mocked(confirmSignIn).mockResolvedValueOnce(challenge());
    await store.dispatch(completeFirstLogin("Synthetic-only-Password1!"));
    expect(store.getState().session.status).toBe("totpRequired");
    expect(mockFetch).not.toHaveBeenCalled();
  });
  it("ignores a late authenticator response after sign-out", async () => {
    vi.mocked(signIn).mockResolvedValueOnce(challenge());
    await store.dispatch(logIn(credentials));
    let finish!: (value: Awaited<ReturnType<typeof confirmSignIn>>) => void;
    vi.mocked(confirmSignIn).mockImplementationOnce(
      () =>
        new Promise((resolve) => {
          finish = resolve;
        }),
    );
    const pending = store.dispatch(completeTotp("123456"));
    await store.dispatch(logOut());
    finish({ isSignedIn: true, nextStep: { signInStep: "DONE" } });
    await pending;
    expect(store.getState().session.status).toBe("anonymous");
    expect(mockFetch).not.toHaveBeenCalled();
  });
  it("renders the authenticator form and cancels through existing sign-out", async () => {
    vi.mocked(signIn).mockResolvedValueOnce(challenge());
    await store.dispatch(logIn(credentials));
    renderRoutes();
    expect(screen.getByLabelText("Authenticator code")).toHaveAttribute(
      "autocomplete",
      "one-time-code",
    );
    expect(screen.getByRole("button", { name: "Verify code" })).toBeDisabled();
    await userEvent.click(
      screen.getByRole("button", { name: "Cancel sign-in" }),
    );
    expect(await screen.findByLabelText("Email address")).toBeVisible();
  });
});
function profile(role: Role = "DONOR"): Profile {
  const fields = {
    userId: "sub-donor",
    displayName: "Demo account",
    campaignId: "winter-demo-2026",
    active: true,
  };
  if (role === "CENTRE_MANAGER" || role === "SHELTER_MANAGER")
    return {
      ...fields,
      role,
      organizationId: role === "CENTRE_MANAGER" ? "centre-a" : "shelter-a",
    };
  return { ...fields, role };
}
function sdkSession(sub = "sub-donor") {
  return {
    tokens: {
      accessToken: { payload: { sub }, toString: () => "test-access-token" },
      idToken: { payload: { sub }, toString: () => "test-id-token" },
    },
  } as Awaited<ReturnType<typeof fetchAuthSession>>;
}
const response = (value: unknown = profile(), status = 200) =>
  new Response(
    JSON.stringify(
      status === 200
        ? { success: true, data: value, requestId: "request-test" }
        : { message: "API failure" },
    ),
    { status, headers: { "Content-Type": "application/json" } },
  );
const mockFetch = vi.fn<typeof fetch>();

function LocationProbe() {
  const location = useLocation();
  const navigate = useNavigate();
  return (
    <>
      <span data-testid="location">{location.pathname}</span>
      <button onClick={() => navigate(-1)}>Browser back</button>
    </>
  );
}
function renderRoutes(path = "/login") {
  return render(
    <Provider store={store}>
      <MemoryRouter initialEntries={["/login", path]}>
        <AppRoutes />
        <LocationProbe />
      </MemoryRouter>
    </Provider>,
  );
}

beforeEach(() => {
  store.dispatch(sessionActions.forget({}));
  store.dispatch(api.util.resetApiState());
  vi.mocked(fetchAuthSession).mockResolvedValue(sdkSession());
  vi.mocked(signIn).mockResolvedValue({
    isSignedIn: true,
    nextStep: { signInStep: "DONE" },
  });
  vi.mocked(signOut).mockResolvedValue(undefined);
  mockFetch.mockReset().mockImplementation(async () => response());
  vi.stubGlobal("fetch", mockFetch);
});
afterEach(async () => {
  cleanup();
  await store.dispatch(logOut());
  vi.unstubAllGlobals();
});

describe("session lifecycle and API authorization", () => {
  it("uses SRP, then waits for /me and sends only the access token", async () => {
    await store.dispatch(logIn(credentials));
    expect(signIn).toHaveBeenCalledWith({
      username: credentials.email,
      password: credentials.password,
      options: { authFlowType: "USER_SRP_AUTH" },
    });
    const request = mockFetch.mock.calls[0]?.[0] as Request;
    expect(request.url).toBe("https://warmbridge.test/me");
    expect(request.headers.get("Authorization")).toBe(
      "Bearer test-access-token",
    );
    expect(request.cache).toBe("no-store");
    expect(store.getState().session.status).toBe("authenticated");
    expect(store.getState().session.profile).toEqual(profile());
    const state = JSON.stringify(store.getState());
    expect(state).not.toContain(credentials.password);
    expect(state).not.toContain("test-access-token");
    expect(state).not.toContain("test-id-token");
  });

  it("keeps health public without checking Cognito", async () => {
    const result = store.dispatch(api.endpoints.getHealth.initiate());
    await result.unwrap();
    result.unsubscribe();
    expect(fetchAuthSession).not.toHaveBeenCalled();
    expect(
      (mockFetch.mock.calls[0]?.[0] as Request).headers.has("Authorization"),
    ).toBe(false);
  });

  it("restores an existing session through /me", async () => {
    await store.dispatch(restoreSession());
    expect(store.getState().session.status).toBe("authenticated");
    expect(mockFetch).toHaveBeenCalledTimes(1);
  });

  it("does not fetch a profile without an existing session", async () => {
    vi.mocked(fetchAuthSession).mockResolvedValue({});
    await store.dispatch(restoreSession());
    expect(store.getState().session.status).toBe("anonymous");
    expect(mockFetch).not.toHaveBeenCalled();
  });

  it("handles an incorrect password without exposing service error details", async () => {
    vi.mocked(signIn).mockRejectedValue(
      Object.assign(new Error("private service detail"), {
        name: "NotAuthorizedException",
      }),
    );
    await store.dispatch(logIn(credentials));
    expect(store.getState().session.status).toBe("anonymous");
    expect(store.getState().session.message).toContain(
      "email or password is incorrect",
    );
    expect(JSON.stringify(store.getState())).not.toContain(
      "private service detail",
    );
    expect(mockFetch).not.toHaveBeenCalled();
  });

  it("retains the first-login challenge without authenticating or fetching a profile", async () => {
    vi.mocked(signIn).mockResolvedValue({
      isSignedIn: false,
      nextStep: {
        signInStep: "CONFIRM_SIGN_IN_WITH_NEW_PASSWORD_REQUIRED",
        missingAttributes: [],
      },
    });
    await store.dispatch(logIn(credentials));
    expect(store.getState().session.status).toBe("newPasswordRequired");
    expect(store.getState().session.profile).toBeNull();
    expect(signOut).toHaveBeenCalledTimes(1);
    expect(mockFetch).not.toHaveBeenCalled();
    expect(JSON.stringify(store.getState())).not.toContain(
      credentials.password,
    );
    vi.mocked(confirmSignIn).mockResolvedValue({
      isSignedIn: true,
      nextStep: { signInStep: "DONE" },
    });
    await store.dispatch(completeFirstLogin("NewPassword123!"));
    expect(confirmSignIn).toHaveBeenCalledWith({
      challengeResponse: "NewPassword123!",
    });
    expect(store.getState().session.status).toBe("authenticated");
    expect(JSON.stringify(store.getState())).not.toContain("NewPassword123!");
  });

  it("cancels a pending first-login challenge and never confirms it later", async () => {
    store.dispatch(
      sessionActions.complete({
        epoch: store.getState().session.epoch,
        status: "newPasswordRequired",
      }),
    );
    await store.dispatch(logOut());
    vi.mocked(confirmSignIn).mockClear();
    await store.dispatch(completeFirstLogin("NewPassword123!"));
    expect(confirmSignIn).not.toHaveBeenCalled();
    expect(store.getState().session.status).toBe("anonymous");
  });

  it("ignores a stale first-login failure after the session has changed", async () => {
    let rejectChallenge!: (error: Error) => void;
    vi.mocked(confirmSignIn).mockReturnValueOnce(
      new Promise((_resolve, reject) => {
        rejectChallenge = reject;
      }),
    );
    store.dispatch(
      sessionActions.complete({
        epoch: store.getState().session.epoch,
        status: "newPasswordRequired",
      }),
    );
    const pending = store.dispatch(completeFirstLogin("NewPassword123!"));
    store.dispatch(sessionActions.forget({}));
    store.dispatch(
      sessionActions.complete({
        epoch: store.getState().session.epoch,
        status: "authenticated",
        profile: profile(),
      }),
    );
    vi.mocked(signOut).mockClear();
    rejectChallenge(
      Object.assign(new Error("private expired challenge"), {
        name: "NotAuthorizedException",
      }),
    );
    await pending;
    expect(signOut).not.toHaveBeenCalled();
    expect(store.getState().session.status).toBe("authenticated");
    expect(store.getState().session.profile).toEqual(profile());
  });

  it("retains a rejected password challenge without exposing the provider message", async () => {
    store.dispatch(
      sessionActions.complete({
        epoch: store.getState().session.epoch,
        status: "newPasswordRequired",
      }),
    );
    vi.mocked(confirmSignIn).mockRejectedValueOnce(
      Object.assign(new Error("private password policy details"), {
        name: "InvalidPasswordException",
      }),
    );
    await store.dispatch(completeFirstLogin("NewPassword123!"));
    expect(store.getState().session.status).toBe("newPasswordRequired");
    expect(store.getState().session.profile).toBeNull();
    expect(JSON.stringify(store.getState())).not.toContain("private password");
    expect(JSON.stringify(store.getState())).not.toContain("NewPassword123!");
    expect(mockFetch).not.toHaveBeenCalled();
  });

  it("allows only one forced refresh after a gateway 401", async () => {
    mockFetch
      .mockResolvedValueOnce(response(null, 401))
      .mockResolvedValueOnce(response());
    await store.dispatch(logIn(credentials));
    expect(mockFetch).toHaveBeenCalledTimes(2);
    expect(fetchAuthSession).toHaveBeenCalledWith({ forceRefresh: true });
    expect(store.getState().session.status).toBe("authenticated");
  });

  it("expires the session after a repeated 401 without looping", async () => {
    mockFetch.mockImplementation(async () => response(null, 401));
    await store.dispatch(logIn(credentials));
    expect(mockFetch).toHaveBeenCalledTimes(2);
    expect(store.getState().session.status).toBe("anonymous");
    expect(store.getState().session.profile).toBeNull();
  });

  it("does not refresh or retry a forbidden profile", async () => {
    mockFetch.mockImplementation(async () => response(null, 403));
    await store.dispatch(logIn(credentials));
    expect(mockFetch).toHaveBeenCalledTimes(1);
    expect(fetchAuthSession).toHaveBeenCalledTimes(1);
    expect(store.getState().session.status).toBe("forbidden");
    expect(store.getState().session.profile).toBeNull();
  });

  it.each([
    { ...profile(), active: false },
    { ...profile(), role: "SUPER_ADMIN" },
    { ...profile(), role: "CENTRE_MANAGER" },
    { ...profile(), organizationId: "unexpected" },
    { ...profile(), userId: "other-account" },
  ])(
    "rejects inactive, malformed, or mismatched backend profiles",
    async (value) => {
      mockFetch.mockImplementation(async () => response(value));
      await store.dispatch(logIn(credentials));
      expect(store.getState().session.status).toBe("forbidden");
      expect(store.getState().session.profile).toBeNull();
    },
  );

  it.each([500, 503])(
    "keeps a %s dependency failure distinct from sign-in failure",
    async (status) => {
      mockFetch.mockImplementation(async () => response(null, status));
      await store.dispatch(logIn(credentials));
      expect(store.getState().session.status).toBe("unavailable");
      mockFetch.mockImplementation(async () => response());
      await store.dispatch(restoreSession());
      expect(store.getState().session.status).toBe("authenticated");
    },
  );

  it("handles network interruption and expired SDK sessions separately", async () => {
    vi.mocked(fetchAuthSession).mockRejectedValueOnce(
      Object.assign(new Error("offline"), { name: "NetworkError" }),
    );
    await store.dispatch(restoreSession());
    expect(store.getState().session.status).toBe("unavailable");
    vi.mocked(fetchAuthSession).mockRejectedValueOnce(
      Object.assign(new Error("expired"), { name: "NotAuthorizedException" }),
    );
    await store.dispatch(restoreSession());
    expect(store.getState().session.status).toBe("anonymous");
  });

  it("clears metadata and the API cache on logout", async () => {
    await store.dispatch(logIn(credentials));
    await store.dispatch(logOut());
    expect(store.getState().session.status).toBe("anonymous");
    expect(store.getState().session.profile).toBeNull();
    expect(store.getState().api.queries).toEqual({});
  });

  it("blocks access when SDK sign-out fails", async () => {
    await store.dispatch(logIn(credentials));
    vi.mocked(signOut).mockRejectedValueOnce(new Error("offline"));
    await store.dispatch(logOut());
    expect(store.getState().session.status).toBe("signOutFailed");
    expect(store.getState().session.profile).toBeNull();
    await store.dispatch(restoreSession());
    expect(store.getState().session.status).toBe("signOutFailed");
  });

  it("never restores an old account from a response arriving after logout", async () => {
    let complete!: (value: Response) => void;
    mockFetch.mockImplementation(
      () =>
        new Promise((resolve) => {
          complete = resolve;
        }),
    );
    const pending = store.dispatch(logIn(credentials));
    await waitFor(() => expect(mockFetch).toHaveBeenCalledTimes(1));
    await store.dispatch(logOut());
    complete(response());
    await pending;
    expect(store.getState().session.profile).toBeNull();
    expect(store.getState().session.status).toBe("anonymous");
  });

  it("clears the previous account before loading another account", async () => {
    await store.dispatch(logIn(credentials));
    await store.dispatch(logOut());
    const admin = {
      ...profile("ADMIN"),
      userId: "sub-admin",
      displayName: "Demo administrator",
    };
    vi.mocked(fetchAuthSession).mockResolvedValue(sdkSession("sub-admin"));
    mockFetch.mockImplementation(async () => response(admin));
    await store.dispatch(
      logIn({
        email: "admin@warmbridge.example.com",
        password: "second-test-only-input",
      }),
    );
    expect(store.getState().session.profile).toEqual(admin);
    expect(JSON.stringify(store.getState())).not.toContain("sub-donor");
  });

  it("reacts to an external sign-out by removing protected metadata", async () => {
    await store.dispatch(logIn(credentials));
    store.dispatch(externalSessionChanged(true));
    expect(store.getState().session.status).toBe("anonymous");
    expect(store.getState().session.profile).toBeNull();
    expect(store.getState().api.queries).toEqual({});
  });

  it("preserves the login form on window focus and rechecks authenticated sessions", async () => {
    const stopWatching = watchAuthentication(store.dispatch);
    try {
      window.dispatchEvent(new Event("focus"));
      expect(fetchAuthSession).not.toHaveBeenCalled();
      await store.dispatch(logIn(credentials));
      const previousEpoch = store.getState().session.epoch;
      window.dispatchEvent(new Event("focus"));
      await waitFor(() => {
        expect(store.getState().session.status).toBe("authenticated");
        expect(store.getState().session.epoch).toBeGreaterThan(previousEpoch);
      });
    } finally {
      stopWatching();
    }
  });
});

describe("forms, routing and navigation", () => {
  it.each([
    ["Donor", "donor@warmbridge.example.com"],
    ["Collection centre", "centre@wrambridge.example.com"],
    ["Shelter", "shelter@warmbridge.example.com"],
    ["Volunteer", "volunteer@warmbridge.example.com"],
    ["Administrator", "admin@warmbridge.example.com"],
  ])("fills the %s demo account without signing in", async (label, email) => {
    const user = userEvent.setup();
    renderRoutes();
    await user.type(
      screen.getByLabelText("Password", { exact: true }),
      "previous-account-password",
    );
    await user.click(screen.getByRole("button", { name: "Show password" }));
    const accountButton = screen.getByRole("button", {
      name: `Use ${label} demo account`,
    });
    await user.click(accountButton);
    expect(screen.getByLabelText("Email address")).toHaveValue(email);
    expect(screen.getByLabelText("Password", { exact: true })).toHaveValue(
      demoAccounts.find((account) => account.email === email)?.password,
    );
    expect(screen.getByLabelText("Password", { exact: true })).toHaveAttribute(
      "type",
      "password",
    );
    expect(accountButton).toHaveAttribute("aria-pressed", "true");
    expect(signIn).not.toHaveBeenCalled();
    expect(store.getState().session.status).toBe("anonymous");
  });

  it("replaces the selected demo account and clears stale validation errors", async () => {
    const user = userEvent.setup();
    renderRoutes();
    await user.click(screen.getByRole("button", { name: "Sign in" }));
    expect(
      await screen.findByText("Enter a valid email address."),
    ).toBeVisible();
    const donor = screen.getByRole("button", {
      name: "Use Donor demo account",
    });
    await user.click(donor);
    const volunteer = screen.getByRole("button", {
      name: "Use Volunteer demo account",
    });
    await user.click(volunteer);
    expect(screen.getByLabelText("Email address")).toHaveValue(
      "volunteer@warmbridge.example.com",
    );
    expect(
      screen.queryByText("Enter a valid email address."),
    ).not.toBeInTheDocument();
    expect(donor).toHaveAttribute("aria-pressed", "false");
    expect(volunteer).toHaveAttribute("aria-pressed", "true");
    expect(signIn).not.toHaveBeenCalled();
  });

  it("submits the selected demo credentials through the existing sign-in flow", async () => {
    const user = userEvent.setup();
    renderRoutes();
    await user.click(
      screen.getByRole("button", { name: "Use Donor demo account" }),
    );
    expect(signIn).not.toHaveBeenCalled();
    await user.click(screen.getByRole("button", { name: "Sign in" }));
    expect(
      await screen.findByRole("heading", { name: "Welcome, Demo account." }),
    ).toBeInTheDocument();
    expect(signIn).toHaveBeenCalledWith(
      expect.objectContaining({
        username: demoAccounts[0].email,
        password: demoAccounts[0].password,
      }),
    );
  });

  it("clears an autofilled password after a rejected sign-in", async () => {
    vi.mocked(signIn).mockRejectedValueOnce(
      Object.assign(new Error("provider rejection"), {
        name: "NotAuthorizedException",
      }),
    );
    const user = userEvent.setup();
    renderRoutes();
    await user.click(
      screen.getByRole("button", { name: "Use Donor demo account" }),
    );
    await user.click(screen.getByRole("button", { name: "Sign in" }));
    expect(
      await screen.findByText(/email or password is incorrect/i),
    ).toBeVisible();
    await waitFor(() =>
      expect(screen.getByLabelText("Password", { exact: true })).toHaveValue(
        "",
      ),
    );
    expect(
      screen.getByRole("button", { name: "Use Donor demo account" }),
    ).toBeEnabled();
  });

  it("provides labels, validation, keyboard navigation and a password toggle", async () => {
    const user = userEvent.setup();
    renderRoutes();
    const email = screen.getByLabelText("Email address");
    const password = screen.getByLabelText("Password", { exact: true });
    await user.tab();
    expect(email).toHaveFocus();
    await user.tab();
    expect(password).toHaveFocus();
    expect(password).toHaveAttribute("type", "password");
    await user.click(screen.getByRole("button", { name: "Show password" }));
    expect(password).toHaveAttribute("type", "text");
    await user.click(screen.getByRole("button", { name: "Sign in" }));
    expect(
      await screen.findByText("Enter a valid email address."),
    ).toBeInTheDocument();
    expect(screen.getByText("Enter your password.")).toBeInTheDocument();
    expect(email).toHaveAttribute("aria-invalid", "true");
    expect(signIn).not.toHaveBeenCalled();
    expect(screen.queryByText(/forgot password/i)).not.toBeInTheDocument();
  });

  it("submits an existing password without imposing creation complexity rules", async () => {
    const user = userEvent.setup();
    renderRoutes();
    await user.type(screen.getByLabelText("Email address"), credentials.email);
    await user.type(
      screen.getByLabelText("Password", { exact: true }),
      "short",
    );
    await user.click(screen.getByRole("button", { name: "Sign in" }));
    expect(
      await screen.findByRole("heading", { name: "Welcome, Demo account." }),
    ).toBeInTheDocument();
    expect(signIn).toHaveBeenCalledWith(
      expect.objectContaining({ password: "short" }),
    );
  });

  it.each(Object.keys(roleDetails) as Role[])(
    "redirects %s to its own workspace",
    async (role) => {
      const value = profile(role);
      store.dispatch(
        sessionActions.complete({
          epoch: store.getState().session.epoch,
          status: "authenticated",
          profile: value,
        }),
      );
      renderRoutes();
      expect(
        await screen.findByLabelText(`${roleDetails[role].label} navigation`),
      ).toBeInTheDocument();
      expect(screen.getByTestId("location")).toHaveTextContent(
        roleDetails[role].path,
      );
    },
  );

  it("denies cross-role navigation", async () => {
    store.dispatch(
      sessionActions.complete({
        epoch: store.getState().session.epoch,
        status: "authenticated",
        profile: profile(),
      }),
    );
    renderRoutes("/admin");
    expect(
      screen.getByRole("heading", { name: "Access denied" }),
    ).toBeInTheDocument();
    expect(
      screen.queryByRole("heading", { name: "Welcome, Demo account." }),
    ).not.toBeInTheDocument();
  });

  it("does not flash protected content during restoration", () => {
    store.dispatch(sessionActions.begin("checking"));
    renderRoutes("/donor");
    expect(
      screen.getByRole("heading", { name: "Checking your session" }),
    ).toBeInTheDocument();
    expect(screen.queryByText("Demo account")).not.toBeInTheDocument();
  });

  it("returns logout to the homepage and keeps browser-back dashboard navigation protected", async () => {
    const user = userEvent.setup();
    store.dispatch(
      sessionActions.complete({
        epoch: store.getState().session.epoch,
        status: "authenticated",
        profile: profile(),
      }),
    );
    renderRoutes("/donor");
    await user.click(screen.getByRole("button", { name: "Sign out" }));
    expect(
      await screen.findByRole("heading", { level: 1, name: /Generosity/ }),
    ).toBeInTheDocument();
    await user.click(screen.getByRole("button", { name: "Browser back" }));
    expect(
      screen.queryByRole("heading", { name: "Welcome, Demo account." }),
    ).not.toBeInTheDocument();
    expect(store.getState().session.profile).toBeNull();
  });
});

describe("public environment configuration", () => {
  it("rejects missing config, insecure remote URLs and embedded credentials", () => {
    expect(environmentSchema.safeParse({}).success).toBe(false);
    const config = {
      VITE_API_BASE_URL: "https://api.example.test",
      VITE_COGNITO_USER_POOL_ID: "ap-south-1_TestPool",
      VITE_COGNITO_USER_POOL_CLIENT_ID: "testclient123",
    };
    expect(environmentSchema.safeParse(config).success).toBe(true);
    expect(
      environmentSchema.safeParse({
        ...config,
        VITE_API_BASE_URL: "http://remote.example.test",
      }).success,
    ).toBe(false);
    expect(
      environmentSchema.safeParse({
        ...config,
        VITE_API_BASE_URL: "https://user:password@api.example.test",
      }).success,
    ).toBe(false);
  });
});
