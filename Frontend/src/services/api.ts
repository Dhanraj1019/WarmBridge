import {
  createApi,
  fetchBaseQuery
} from "@reduxjs/toolkit/query/react";

interface HealthResponse {
  success: boolean;
  data: {
    status: string;
  };
  requestId: string;
}

export const api = createApi({
  reducerPath: "api",

  baseQuery: fetchBaseQuery({
    baseUrl: import.meta.env.VITE_API_BASE_URL
  }),

  endpoints: (builder) => ({
    getHealth: builder.query<HealthResponse, void>({
      query: () => "/health"
    })
  })
});

export const { useGetHealthQuery } = api;