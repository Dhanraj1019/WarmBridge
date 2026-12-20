import { api } from "../../services/api";
import { envelope } from "../management/contracts";
import {
  analyticsSchema,
  type Analytics,
  type ReportingPeriod,
} from "../../../../Backend/src/schemas/analytics";
export { analyticsSchema };
export type { Analytics, ReportingPeriod };
const response = envelope(analyticsSchema);
export const analyticsApi = api.injectEndpoints({
  endpoints: (builder) => ({
    analyticsOverview: builder.query<{ data: Analytics }, ReportingPeriod>({
      query: (period) => ({ url: "/analytics/overview", params: { period } }),
      transformResponse: (raw: unknown) => response.parse(raw),
      keepUnusedDataFor: 0,
    }),
  }),
});
export const { useAnalyticsOverviewQuery } = analyticsApi;
