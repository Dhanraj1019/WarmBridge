import {
  confirmSignIn,
  fetchAuthSession,
  signIn,
  signOut,
} from "aws-amplify/auth";
import { Hub } from "aws-amplify/utils";
import type { AppDispatch, AppThunk } from "../../app/store";
import { api } from "../../services/api";
import {
  isAuthenticationError,
  sessionActions,
  type SessionStatus,
} from "./sessionSlice";

const busy = (status: SessionStatus) =>
  ["checking", "signingIn", "signingOut"].includes(status);

const loadProfile =
  (epoch: number): AppThunk<Promise<void>> =>
  async (dispatch, getState) => {
    const request = dispatch(
      api.endpoints.getMe.initiate(undefined, {
        subscribe: false,
        forceRefetch: true,
      }),
    );
    try {
      const response = await request.unwrap();
      dispatch(
        sessionActions.complete({
          epoch,
          status: "authenticated",
          profile: response.data,
        }),
      );
    } catch {
      if (getState().session.epoch === epoch)
        dispatch(
          sessionActions.complete({
            epoch,
            status: "unavailable",
            message:
              "We couldn’t load your account. Check your connection and try again.",
          }),
        );
    } finally {
      request.unsubscribe();
    }
  };

export const restoreSession =
  (): AppThunk<Promise<void>> => async (dispatch, getState) => {
    if (
      busy(getState().session.status) ||
      getState().session.status === "signOutFailed"
    )
      return;
    dispatch(sessionActions.begin("checking"));
    const epoch = getState().session.epoch;
    dispatch(api.util.resetApiState());
    try {
      const session = await fetchAuthSession();
      if (getState().session.epoch !== epoch) return;
      if (!session.tokens?.accessToken) {
        dispatch(sessionActions.complete({ epoch, status: "anonymous" }));
        return;
      }
      await dispatch(loadProfile(epoch));
    } catch (error) {
      dispatch(
        sessionActions.complete({
          epoch,
          status: isAuthenticationError(error) ? "anonymous" : "unavailable",
          message: isAuthenticationError(error)
            ? "Your session has ended. Please sign in again."
            : "We couldn’t check your session. Check your connection and try again.",
        }),
      );
    }
  };

// Credentials stay in a transient thunk closure, never serialized into Redux actions.
export const logIn =
  (credentials: {
    email: string;
    password: string;
  }): AppThunk<Promise<"confirmSignUp" | undefined>> =>
  async (dispatch, getState) => {
    if (busy(getState().session.status)) return;
    dispatch(sessionActions.begin("signingIn"));
    const epoch = getState().session.epoch;
    dispatch(api.util.resetApiState());
    let clearingSession = true;
    try {
      await signOut();
      clearingSession = false;
      if (getState().session.epoch !== epoch) return;
      const result = await signIn({
        username: credentials.email,
        password: credentials.password,
        options: { authFlowType: "USER_SRP_AUTH" },
      });
      if (getState().session.epoch !== epoch) return;
      if (result.nextStep.signInStep === "CONFIRM_SIGN_IN_WITH_TOTP_CODE") {
        dispatch(sessionActions.complete({ epoch, status: "totpRequired" }));
        return;
      }
      if (
        result.nextStep.signInStep ===
        "CONFIRM_SIGN_IN_WITH_NEW_PASSWORD_REQUIRED"
      ) {
        dispatch(
          sessionActions.complete({ epoch, status: "newPasswordRequired" }),
        );
        return;
      }
      if (!result.isSignedIn || result.nextStep.signInStep !== "DONE") {
        const confirmationRequired =
          result.nextStep.signInStep === "CONFIRM_SIGN_UP";
        clearingSession = true;
        await signOut();
        dispatch(
          sessionActions.complete({
            epoch,
            status: "anonymous",
            message: confirmationRequired
              ? "Verify your email before signing in."
              : "Your account requires an additional sign-in step. Contact your campaign coordinator.",
          }),
        );
        return confirmationRequired ? "confirmSignUp" : undefined;
      }
      await dispatch(loadProfile(epoch));
    } catch (error) {
      if (clearingSession) {
        dispatch(
          sessionActions.complete({
            epoch,
            status: "signOutFailed",
            message:
              "We couldn’t clear the previous session. Please retry sign-out before switching accounts.",
          }),
        );
        return;
      }
      const name = error instanceof Error ? error.name : "";
      if (name === "UserNotConfirmedException") {
        dispatch(
          sessionActions.complete({
            epoch,
            status: "anonymous",
            message: "Verify your email before signing in.",
          }),
        );
        return "confirmSignUp";
      }
      const message = ["NetworkError", "TypeError", "TimeoutError"].includes(
        name,
      )
        ? "We couldn’t connect. Check your connection and try again."
        : name === "TooManyRequestsException" ||
            name === "LimitExceededException"
          ? "Too many sign-in attempts. Please wait a moment and try again."
          : "The email or password is incorrect. Please try again.";
      dispatch(
        sessionActions.complete({ epoch, status: "anonymous", message }),
      );
    }
  };

// Amplify retains the challenge in memory. Passwords never enter actions or state.
export const completeFirstLogin =
  (password: string): AppThunk<Promise<void>> =>
  async (dispatch, getState) => {
    if (getState().session.status !== "newPasswordRequired") return;
    dispatch(sessionActions.begin("signingIn"));
    const epoch = getState().session.epoch;
    try {
      const result = await confirmSignIn({ challengeResponse: password });
      if (getState().session.epoch !== epoch) return;
      if (result.isSignedIn && result.nextStep.signInStep === "DONE") {
        await dispatch(loadProfile(epoch));
      } else if (
        result.nextStep.signInStep === "CONFIRM_SIGN_IN_WITH_TOTP_CODE"
      ) {
        dispatch(sessionActions.complete({ epoch, status: "totpRequired" }));
      } else if (
        result.nextStep.signInStep ===
        "CONFIRM_SIGN_IN_WITH_NEW_PASSWORD_REQUIRED"
      ) {
        dispatch(
          sessionActions.complete({
            epoch,
            status: "newPasswordRequired",
            message: "Check your new password and try again.",
          }),
        );
      } else {
        await dispatch(logOut());
      }
    } catch (error) {
      if (getState().session.epoch !== epoch) return;
      const retryable =
        error instanceof Error &&
        [
          "InvalidPasswordException",
          "PasswordHistoryPolicyViolationException",
          "TooManyRequestsException",
        ].includes(error.name);
      if (!retryable) {
        await dispatch(logOut());
        return;
      }
      dispatch(
        sessionActions.complete({
          epoch,
          status: "newPasswordRequired",
          message:
            "The password could not be accepted. Check the requirements and try again.",
        }),
      );
    }
  };

// Amplify owns the transient challenge. Codes stay outside actions/state/logs.
export const completeTotp =
  (code: string): AppThunk<Promise<void>> =>
  async (dispatch, getState) => {
    if (getState().session.status !== "totpRequired" || !/^\d{6}$/.test(code))
      return;
    dispatch(sessionActions.begin("signingIn"));
    const epoch = getState().session.epoch;
    try {
      const result = await confirmSignIn({ challengeResponse: code });
      if (getState().session.epoch !== epoch) return;
      if (result.isSignedIn && result.nextStep.signInStep === "DONE")
        await dispatch(loadProfile(epoch));
      else if (result.nextStep.signInStep === "CONFIRM_SIGN_IN_WITH_TOTP_CODE")
        dispatch(sessionActions.complete({ epoch, status: "totpRequired" }));
      else await dispatch(logOut());
    } catch (error) {
      if (getState().session.epoch !== epoch) return;
      if (
        error instanceof Error &&
        [
          "CodeMismatchException",
          "ExpiredCodeException",
          "TooManyRequestsException",
        ].includes(error.name)
      )
        dispatch(
          sessionActions.complete({
            epoch,
            status: "totpRequired",
            message:
              "The code could not be accepted. Check your authenticator and try again.",
          }),
        );
      else await dispatch(logOut());
    }
  };

export const logOut =
  (): AppThunk<Promise<void>> => async (dispatch, getState) => {
    if (getState().session.status === "signingOut") return;
    dispatch(sessionActions.begin("signingOut"));
    const epoch = getState().session.epoch;
    dispatch(api.util.resetApiState());
    try {
      await signOut();
      dispatch(sessionActions.complete({ epoch, status: "anonymous" }));
    } catch {
      dispatch(
        sessionActions.complete({
          epoch,
          status: "signOutFailed",
          message:
            "Sign-out could not be completed. Please retry before leaving this device.",
        }),
      );
    }
  };

export const externalSessionChanged =
  (signedOut = false): AppThunk =>
  (dispatch, getState) => {
    if (
      [
        "signingIn",
        "newPasswordRequired",
        "totpRequired",
        "signingOut",
        "signOutFailed",
      ].includes(getState().session.status)
    )
      return;
    dispatch(sessionActions.forget({}));
    dispatch(api.util.resetApiState());
    if (!signedOut) void dispatch(restoreSession());
  };

export function watchAuthentication(dispatch: AppDispatch) {
  const unsubscribe = Hub.listen("auth", ({ payload }) => {
    if (payload.event === "signedOut") dispatch(externalSessionChanged(true));
    if (payload.event === "signedIn") dispatch(externalSessionChanged());
    if (payload.event === "tokenRefresh_failure")
      void dispatch(restoreSession());
  });
  const storage = (event: StorageEvent) => {
    // Observe only the key, never Amplify's persisted credentials.
    if (
      event.key === null ||
      event.key.startsWith("CognitoIdentityServiceProvider.")
    )
      dispatch(externalSessionChanged());
  };
  const focus = () => {
    dispatch((next, getState) => {
      if (getState().session.status === "authenticated")
        void next(restoreSession());
    });
  };
  window.addEventListener("storage", storage);
  window.addEventListener("focus", focus);
  return () => {
    unsubscribe();
    window.removeEventListener("storage", storage);
    window.removeEventListener("focus", focus);
  };
}
