import { z } from "zod";
import { api } from "../../services/api";

export const ownOrganizationSchema = z.strictObject({
  id: z.string().min(1),
  type: z.enum(["CENTRE", "SHELTER"]),
  name: z.string().min(1),
  active: z.boolean(),
});
const response = z.strictObject({
  success: z.literal(true),
  data: ownOrganizationSchema,
  requestId: z.string().min(1),
});
export const ownOrganizationApi = api.injectEndpoints({
  endpoints: (builder) => ({
    getOwnOrganization: builder.query<z.infer<typeof response>, void>({
      query: () => "/me/organization",
      transformResponse: (raw: unknown) => response.parse(raw),
      providesTags: ["Organizations"],
      keepUnusedDataFor: 0,
    }),
  }),
});
export const { useGetOwnOrganizationQuery } = ownOrganizationApi;
