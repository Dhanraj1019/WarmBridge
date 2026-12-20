import {
  createApi,
  fetchBaseQuery,
  type BaseQueryFn,
  type FetchArgs,
  type FetchBaseQueryError,
} from "@reduxjs/toolkit/query/react";
import { fetchAuthSession } from "aws-amplify/auth";
import { getEnvironment } from "../lib/env";
import {
  profileResponseSchema,
  type ProfileResponse,
} from "../features/auth/profile";
import {
  isAuthenticationError,
  sessionActions,
  type SessionState,
} from "../features/auth/sessionSlice";

interface HealthResponse {
  success: boolean;
  data: {
    status: string;
  };
  requestId: string;
}

const transport = fetchBaseQuery({ baseUrl: "", timeout: 15_000 });
const baseQuery: BaseQueryFn<
  string | FetchArgs,
  unknown,
  FetchBaseQueryError,
  { public?: boolean }
> = async (args, context, options) => {
  const getSession = () =>
    (context.getState() as { session: SessionState }).session;
  const epoch = getSession().epoch;
  const stale = () => epoch !== getSession().epoch;
  const reject = (status: 401 | 403) => {
    if (!stale()) {
      context.dispatch(
        sessionActions.forget({
          epoch,
          status: status === 403 ? "forbidden" : "anonymous",
          message:
            status === 403
              ? "Your account does not have access. Contact your campaign coordinator."
              : "Your session has ended. Please sign in again.",
        }),
      );
      context.dispatch(api.util.resetApiState());
    }
    return { error: { status, data: { message: "Access is not available." } } };
  };
  const changed = (): { error: FetchBaseQueryError } => ({
    error: { status: "CUSTOM_ERROR", error: "SESSION_CHANGED" },
  });
  const request = typeof args === "string" ? { url: args } : args;
  let baseUrl: string;
  try {
    baseUrl = getEnvironment().VITE_API_BASE_URL.replace(/\/$/, "");
  } catch {
    return { error: { status: "CUSTOM_ERROR", error: "CONFIGURATION_ERROR" } };
  }

  if (options?.public) {
    const result = await transport(
      { ...request, url: `${baseUrl}${request.url}`, cache: "no-store" },
      context,
      {},
    );
    // Drop fetch metadata so bearer headers never appear in Redux actions/devtools.
    return result.error ? { error: result.error } : { data: result.data };
  }
  for (let attempt = 0; attempt < 2; attempt++) {
    let session;
    try {
      session = await fetchAuthSession(
        attempt === 1 ? { forceRefresh: true } : undefined,
      );
    } catch (error) {
      if (stale()) return changed();
      if (isAuthenticationError(error)) return reject(401);
      return {
        error: {
          status: "FETCH_ERROR",
          error: "Unable to check your session. Please try again.",
        },
      };
    }
    if (stale()) return changed();
    const accessToken = session.tokens?.accessToken;
    if (!accessToken || typeof accessToken.payload.sub !== "string")
      return reject(401);
    const headers = new Headers(request.headers as HeadersInit | undefined);
    headers.set("Authorization", `Bearer ${accessToken.toString()}`);
    const result = await transport(
      {
        ...request,
        url: `${baseUrl}${request.url}`,
        headers,
        cache: "no-store",
      },
      context,
      {},
    );
    if (stale()) return changed();
    if (result.error?.status === 401) {
      if (attempt === 0) continue;
      return reject(401);
    }
    if (result.error?.status === 403) {
      if (context.endpoint === "getMe") return reject(403);
      // A resource/role denial is not necessarily an invalid identity. Check the
      // authoritative profile once; never replay the forbidden business action.
      const check = await transport(
        { url: `${baseUrl}/me`, headers, cache: "no-store" },
        context,
        {},
      );
      if (stale()) return changed();
      if (check.error?.status === 401) return reject(401);
      const verified = profileResponseSchema.safeParse(check.data);
      const currentProfile = getSession().profile;
      if (
        !verified.success ||
        !verified.data.data.active ||
        verified.data.data.userId !== accessToken.payload.sub ||
        !currentProfile ||
        verified.data.data.userId !== currentProfile.userId ||
        verified.data.data.role !== currentProfile.role ||
        verified.data.data.campaignId !== currentProfile.campaignId ||
        verified.data.data.organizationId !== currentProfile.organizationId
      )
        return reject(403);
      return { error: result.error };
    }
    if (result.error) return { error: result.error };
    if (context.endpoint === "getMe") {
      const profile = profileResponseSchema.safeParse(result.data);
      if (
        !profile.success ||
        !profile.data.data.active ||
        profile.data.data.userId !== accessToken.payload.sub
      )
        return reject(403);
      return { data: profile.data };
    }
    return { data: result.data };
  }
  return reject(401);
};

export const api = createApi({
  reducerPath: "api",
  baseQuery,
  tagTypes: [
    "Donations",
    "Inventory",
    "Requirements",
    "Allocations",
    "Deliveries",
    "Organizations",
    "Management",
  ],

  endpoints: (builder) => ({
    getHealth: builder.query<HealthResponse, void>({
      query: () => "/health",
      extraOptions: { public: true },
    }),
    getMe: builder.query<ProfileResponse, void>({
      query: () => "/me",
      keepUnusedDataFor: 0,
    }),
  }),
});

export const { useGetHealthQuery, useGetMeQuery } = api;
