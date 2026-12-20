import { renderLoaded } from "./render-loaded";
import { Provider } from "react-redux";
import { MemoryRouter, useLocation } from "react-router-dom";
import {
  act,
  cleanup,
  fireEvent,
  screen,
} from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import {
  signUp,
  confirmSignUp,
  resendSignUpCode,
  signIn,
  signOut,
  fetchAuthSession,
} from "aws-amplify/auth";
import { store } from "../src/app/store";
import { AppRoutes } from "../src/app/router";
import { api } from "../src/services/api";
import { sessionActions } from "../src/features/auth/sessionSlice";
import {
  registrationPasswordSchema,
  signupSchema,
} from "../src/features/auth/registration";

vi.mock("aws-amplify/auth", () => ({
  signUp: vi.fn(),
  confirmSignUp: vi.fn(),
  resendSignUpCode: vi.fn(),
  signIn: vi.fn(),
  signOut: vi.fn(),
  fetchAuthSession: vi.fn(),
}));
vi.mock("aws-amplify/utils", () => ({
  Hub: { listen: vi.fn(() => () => {}) },
}));
const email = "owner@example.test";
const password = "TestOnly_Donor93!";
const code = "483921";
const confirmationRequired = {
  isSignUpComplete: false,
  nextStep: {
    signUpStep: "CONFIRM_SIGN_UP",
    codeDeliveryDetails: {
      destination: "o***@e***",
      deliveryMedium: "EMAIL",
      attributeName: "email",
    },
  },
} as Awaited<ReturnType<typeof signUp>>;
function LocationProbe() {
  return <span data-testid="location">{useLocation().pathname}</span>;
}
function renderRoutes(path = "/signup", state?: unknown) {
  return renderLoaded(
    <Provider store={store}>
      <MemoryRouter initialEntries={[{ pathname: path, state }]}>
        <AppRoutes />
        <LocationProbe />
      </MemoryRouter>
    </Provider>,
  );
}
async function fillSignup(confirmation = password) {
  const user = userEvent.setup();
  await user.type(screen.getByLabelText("Full name"), "Winter donor");
  await user.type(screen.getByLabelText("Email address"), email);
  await user.type(screen.getByLabelText("Password", { exact: true }), password);
  await user.type(
    screen.getByLabelText("Confirm password", { exact: true }),
    confirmation,
  );
  return user;
}
async function fillVerification() {
  const user = userEvent.setup();
  if (!(screen.getByLabelText("Email address") as HTMLInputElement).value)
    await user.type(screen.getByLabelText("Email address"), email);
  await user.type(screen.getByLabelText("Verification code"), code);
  return user;
}
const failure = (name: string) =>
  Object.assign(new Error("private AWS details"), { name });
beforeEach(() => {
  store.dispatch(sessionActions.forget({}));
  store.dispatch(api.util.resetApiState());
  vi.mocked(signUp).mockResolvedValue(confirmationRequired);
  vi.mocked(confirmSignUp).mockResolvedValue({
    isSignUpComplete: true,
    nextStep: { signUpStep: "DONE" },
  });
  vi.mocked(resendSignUpCode).mockResolvedValue({
    destination: "o***@e***",
    deliveryMedium: "EMAIL",
    attributeName: "email",
  });
  vi.mocked(signOut).mockResolvedValue(undefined);
  vi.mocked(fetchAuthSession).mockResolvedValue({});
  vi.mocked(signIn).mockResolvedValue({
    isSignedIn: false,
    nextStep: { signInStep: "CONFIRM_SIGN_UP" },
  });
});
afterEach(() => {
  cleanup();
  vi.useRealTimers();
  vi.unstubAllGlobals();
  store.dispatch(sessionActions.forget({}));
  store.dispatch(api.util.resetApiState());
});

describe("donor signup", () => {
  it("validates required fields and password confirmation accessibly", async () => {
    const user = userEvent.setup();
    await renderRoutes();
    await user.click(
      screen.getByRole("button", { name: "Create donor account" }),
    );
    expect(
      await screen.findByText("Enter at least 2 characters."),
    ).toBeInTheDocument();
    expect(screen.getByLabelText("Full name")).toHaveFocus();
    expect(signUp).not.toHaveBeenCalled();
    await fillSignup("DifferentPassword94!");
    await user.click(
      screen.getByRole("button", { name: "Create donor account" }),
    );
    expect(
      await screen.findByText("Passwords do not match."),
    ).toBeInTheDocument();
    expect(signUp).not.toHaveBeenCalled();
    expect(screen.queryByRole("combobox")).not.toBeInTheDocument();
  });
  it("matches the pool password policy without a short password cap", () => {
    expect(
      registrationPasswordSchema.safeParse("Aa1!" + "x".repeat(252)).success,
    ).toBe(true);
    expect(
      registrationPasswordSchema.safeParse("Aa1!" + "x".repeat(253)).success,
    ).toBe(false);
    expect(
      registrationPasswordSchema.safeParse("Aa1!hello world").success,
    ).toBe(true);
    for (const value of [
      "short!Aa1",
      "nouppercase!123",
      "NOLOWERCASE!123",
      "NoDigitsHere!",
      "NoSymbolsHere123",
    ])
      expect(registrationPasswordSchema.safeParse(value).success).toBe(false);
    expect(
      signupSchema.safeParse({
        fullName: "x",
        email,
        password,
        confirmPassword: password,
      }).success,
    ).toBe(false);
  });
  it("submits only standard attributes and waits for email verification without authenticating", async () => {
    const storage = vi.spyOn(Storage.prototype, "setItem");
    await renderRoutes();
    const user = await fillSignup();
    await user.click(
      screen.getByRole("button", { name: "Create donor account" }),
    );
    expect(
      await screen.findByRole("heading", { name: "Verify your email" }),
    ).toBeInTheDocument();
    expect(signUp).toHaveBeenCalledWith({
      username: email,
      password,
      options: {
        userAttributes: { email, name: "Winter donor" },
        autoSignIn: false,
      },
    });
    expect(screen.getByText(/o\*\*\*@e\*\*\*/)).toBeInTheDocument();
    expect(store.getState().session.status).toBe("anonymous");
    expect(store.getState().session.profile).toBeNull();
    expect(signIn).not.toHaveBeenCalled();
    expect(fetchAuthSession).not.toHaveBeenCalled();
    expect(storage).not.toHaveBeenCalled();
    expect(JSON.stringify(store.getState())).not.toContain(password);
  });
  it("prevents repeat SDK submissions while signup is pending", async () => {
    let complete!: (result: Awaited<ReturnType<typeof signUp>>) => void;
    vi.mocked(signUp).mockImplementation(
      () =>
        new Promise((resolve) => {
          complete = resolve;
        }),
    );
    await renderRoutes();
    const user = await fillSignup();
    await user.dblClick(
      screen.getByRole("button", { name: "Create donor account" }),
    );
    expect(signUp).toHaveBeenCalledTimes(1);
    expect(
      screen.getByRole("button", { name: "Creating account…" }),
    ).toBeDisabled();
    await act(async () => {
      complete(confirmationRequired);
    });
    expect(
      await screen.findByRole("heading", { name: "Verify your email" }),
    ).toBeInTheDocument();
  });
  it.each([
    "NetworkError",
    "UsernameExistsException",
    "CodeDeliveryFailureException",
    "LimitExceededException",
  ])("sanitizes signup failure %s", async (name) => {
    vi.mocked(signUp).mockRejectedValue(failure(name));
    await renderRoutes();
    const user = await fillSignup();
    await user.click(
      screen.getByRole("button", { name: "Create donor account" }),
    );
    expect(await screen.findByRole("alert")).not.toHaveTextContent(
      "private AWS",
    );
    expect(screen.getByLabelText("Password", { exact: true })).toHaveValue("");
    expect(store.getState().session.profile).toBeNull();
    expect(screen.getByRole("link", { name: "Verify email" })).toHaveAttribute(
      "href",
      "/verify-email",
    );
  });
  it("uses functional signup navigation from the existing login", async () => {
    await renderRoutes("/login");
    const user = userEvent.setup();
    await user.click(
      screen.getByRole("link", { name: "Create a donor account" }),
    );
    expect(
      await screen.findByRole("heading", { name: "Create your donor account" }),
    ).toBeInTheDocument();
    expect(screen.queryByText(/forgot password/i)).not.toBeInTheDocument();
  });
});

describe("email confirmation and resend", () => {
  it("completes signup, confirmation and existing access-token login before the donor redirect", async () => {
    vi.mocked(signIn).mockResolvedValue({
      isSignedIn: true,
      nextStep: { signInStep: "DONE" },
    });
    vi.mocked(fetchAuthSession).mockResolvedValue({
      tokens: {
        accessToken: {
          payload: { sub: "test-sub" },
          toString: () => "test-access-token",
        },
      },
    } as Awaited<ReturnType<typeof fetchAuthSession>>);
    const fetchProfile = vi.fn<typeof fetch>(
      async () =>
        new Response(
          JSON.stringify({
            success: true,
            data: {
              userId: "test-sub",
              displayName: "Winter donor",
              role: "DONOR",
              campaignId: "winter-demo-2026",
              active: true,
            },
            requestId: "test-request",
          }),
          { status: 200, headers: { "Content-Type": "application/json" } },
        ),
    );
    vi.stubGlobal("fetch", fetchProfile);
    await renderRoutes();
    const user = await fillSignup();
    await user.click(
      screen.getByRole("button", { name: "Create donor account" }),
    );
    await screen.findByRole("heading", { name: "Verify your email" });
    await user.type(screen.getByLabelText("Verification code"), code);
    await user.click(screen.getByRole("button", { name: "Verify email" }));
    await screen.findByRole("heading", { name: "Sign in to your account" });
    await user.type(screen.getByLabelText("Email address"), email);
    await user.type(
      screen.getByLabelText("Password", { exact: true }),
      password,
    );
    await user.click(screen.getByRole("button", { name: "Sign in" }));
    expect(
      await screen.findByRole("heading", { name: "Welcome, Winter donor." }),
    ).toBeInTheDocument();
    expect(screen.getByTestId("location")).toHaveTextContent("/donor");
    expect(
      (fetchProfile.mock.calls[0]?.[0] as Request).headers.get("Authorization"),
    ).toBe("Bearer test-access-token");
  });
  it("confirms the code and returns to the existing login without persisting it", async () => {
    const storage = vi.spyOn(Storage.prototype, "setItem");
    await renderRoutes("/verify-email", { email });
    const user = await fillVerification();
    await user.click(screen.getByRole("button", { name: "Verify email" }));
    expect(
      await screen.findByRole("heading", { name: "Sign in to your account" }),
    ).toBeInTheDocument();
    expect(confirmSignUp).toHaveBeenCalledWith({
      username: email,
      confirmationCode: code,
    });
    expect(screen.getByRole("status")).toHaveTextContent("Email verified");
    expect(signIn).not.toHaveBeenCalled();
    expect(storage).not.toHaveBeenCalled();
    expect(JSON.stringify(store.getState())).not.toContain(code);
  });
  it("supports direct or refreshed verification navigation by accepting the email again", async () => {
    const first = await renderRoutes("/verify-email", { email });
    expect(screen.getByLabelText("Email address")).toHaveValue(email);
    first.unmount();
    await renderRoutes("/verify-email");
    expect(screen.getByLabelText("Email address")).toHaveValue("");
    const user = await fillVerification();
    await user.click(screen.getByRole("button", { name: "Verify email" }));
    expect(
      await screen.findByRole("heading", { name: "Sign in to your account" }),
    ).toBeInTheDocument();
  });
  it.each([
    ["CodeMismatchException", "That code is not valid"],
    ["ExpiredCodeException", "That code has expired"],
    ["NotAuthorizedException", "already verified your email"],
    ["NetworkError", "Check your connection"],
    ["UnexpectedLambdaException", "account setup could not be finished"],
  ])("handles %s without claiming account access", async (name, message) => {
    vi.mocked(confirmSignUp).mockRejectedValue(failure(name));
    await renderRoutes("/verify-email", { email });
    const user = await fillVerification();
    await user.click(screen.getByRole("button", { name: "Verify email" }));
    expect(await screen.findByRole("alert")).toHaveTextContent(message);
    expect(screen.queryByText("private AWS details")).not.toBeInTheDocument();
    expect(screen.getByTestId("location")).toHaveTextContent("/verify-email");
    expect(store.getState().session.profile).toBeNull();
    expect(screen.getByLabelText("Verification code")).toHaveValue("");
  });
  it("does not redirect an incomplete confirmation to success", async () => {
    vi.mocked(confirmSignUp).mockResolvedValue(confirmationRequired);
    await renderRoutes("/verify-email", { email });
    const user = await fillVerification();
    await user.click(screen.getByRole("button", { name: "Verify email" }));
    expect(await screen.findByRole("alert")).toHaveTextContent(
      "Confirmation has not completed",
    );
    expect(screen.getByTestId("location")).toHaveTextContent("/verify-email");
  });
  it("resends only on request and enforces the UX cooldown", async () => {
    vi.useFakeTimers();
    await renderRoutes("/verify-email", { email });
    fireEvent.click(screen.getByRole("button", { name: "Resend code" }));
    await act(async () => {
      await Promise.resolve();
      await Promise.resolve();
    });
    expect(resendSignUpCode).toHaveBeenCalledWith({ username: email });
    expect(
      screen.getByRole("button", { name: "Resend code in 60s" }),
    ).toBeDisabled();
    fireEvent.click(screen.getByRole("button", { name: "Resend code in 60s" }));
    expect(resendSignUpCode).toHaveBeenCalledTimes(1);
    await act(async () => {
      await vi.advanceTimersByTimeAsync(60000);
    });
    expect(screen.getByRole("button", { name: "Resend code" })).toBeEnabled();
  });
  it.each(["LimitExceededException", "NetworkError", "NotAuthorizedException"])(
    "handles resend %s safely",
    async (name) => {
      vi.mocked(resendSignUpCode).mockRejectedValue(failure(name));
      await renderRoutes("/verify-email", { email });
      const user = userEvent.setup();
      await user.click(screen.getByRole("button", { name: "Resend code" }));
      expect(await screen.findByRole("alert")).not.toHaveTextContent(
        "private AWS",
      );
      expect(screen.queryByRole("status")).not.toBeInTheDocument();
    },
  );
  it.each(["next-step", "exception"])(
    "routes an unconfirmed existing login to verification: %s",
    async (kind) => {
      if (kind === "exception")
        vi.mocked(signIn).mockRejectedValue(
          failure("UserNotConfirmedException"),
        );
      await renderRoutes("/login");
      const user = userEvent.setup();
      await user.type(screen.getByLabelText("Email address"), email);
      await user.type(
        screen.getByLabelText("Password", { exact: true }),
        "existing-password",
      );
      await user.click(screen.getByRole("button", { name: "Sign in" }));
      expect(
        await screen.findByRole("heading", { name: "Verify your email" }),
      ).toBeInTheDocument();
      expect(screen.getByLabelText("Email address")).toHaveValue(email);
      expect(fetchAuthSession).not.toHaveBeenCalled();
      expect(resendSignUpCode).not.toHaveBeenCalled();
      expect(store.getState().session.profile).toBeNull();
    },
  );
});
