import { z } from "zod";
import { api } from "../../services/api";
import { locationSchema } from "./location";
export const organizationDtoSchema = locationSchema.safeExtend({
  type: z.enum(["CENTRE", "SHELTER"]),
  active: z.boolean(),
  version: z.number().int().positive().max(Number.MAX_SAFE_INTEGER),
  updatedAt: z.iso.datetime(),
});
export type OrganizationDto = z.infer<typeof organizationDtoSchema>;
const response = z.strictObject({
  success: z.literal(true),
  data: z.array(organizationDtoSchema),
  requestId: z.string().min(1),
  meta: z.strictObject({ nextCursor: z.string().nullable() }),
});
export const organizationsApi = api.injectEndpoints({
  endpoints: (builder) => ({
    getOrganizations: builder.query<
      z.infer<typeof response>,
      { limit?: number; cursor?: string }
    >({
      query: (params) => ({ url: "/organizations", params }),
      transformResponse: (raw: unknown) => response.parse(raw),
      providesTags: ["Organizations"],
      keepUnusedDataFor: 0,
    }),
  }),
});
export const { useGetOrganizationsQuery } = organizationsApi;
