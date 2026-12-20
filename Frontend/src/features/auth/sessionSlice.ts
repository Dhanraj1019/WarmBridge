import { createSlice, type PayloadAction } from "@reduxjs/toolkit";
import type { Profile } from "./profile";

export type SessionStatus =
  | "idle"
  | "checking"
  | "anonymous"
  | "signingIn"
  | "newPasswordRequired"
  | "totpRequired"
  | "authenticated"
  | "forbidden"
  | "unavailable"
  | "signingOut"
  | "signOutFailed";
export interface SessionState {
  status: SessionStatus;
  profile: Profile | null;
  message: string | null;
  epoch: number;
}
const initialState: SessionState = {
  status: "idle",
  profile: null,
  message: null,
  epoch: 0,
};

const slice = createSlice({
  name: "session",
  initialState,
  reducers: {
    begin(
      state,
      action: PayloadAction<"checking" | "signingIn" | "signingOut">,
    ) {
      state.epoch++;
      state.status = action.payload;
      state.profile = null;
      state.message = null;
    },
    complete(
      state,
      action: PayloadAction<{
        epoch: number;
        status: SessionStatus;
        profile?: Profile;
        message?: string;
      }>,
    ) {
      if (state.epoch !== action.payload.epoch) return;
      state.status = action.payload.status;
      state.profile =
        action.payload.status === "authenticated"
          ? (action.payload.profile ?? null)
          : null;
      state.message = action.payload.message ?? null;
    },
    forget(
      state,
      action: PayloadAction<{
        epoch?: number;
        status?: "anonymous" | "forbidden";
        message?: string;
      }>,
    ) {
      if (
        action.payload.epoch !== undefined &&
        state.epoch !== action.payload.epoch
      )
        return;
      state.epoch++;
      state.status = action.payload.status ?? "anonymous";
      state.profile = null;
      state.message = action.payload.message ?? null;
    },
  },
});
export const sessionActions = slice.actions;
export const sessionReducer = slice.reducer;

export function isAuthenticationError(error: unknown) {
  const name = error instanceof Error ? error.name : "";
  return [
    "UserUnAuthenticatedException",
    "NotAuthorizedException",
    "InvalidRefreshTokenException",
  ].includes(name);
}
