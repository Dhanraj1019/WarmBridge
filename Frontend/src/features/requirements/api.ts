import { api } from "../../services/api";
import {
  requirementResponseSchema,
  requirementsResponseSchema,
  type CreateRequirementRequest,
  type RequirementDto,
  type UpdateRequirementRequest,
} from "./contracts";
import type {
  ApiResponse,
  ListResponse,
  Category,
} from "../donations/contracts";
export interface RequirementsParams {
  category?: Category;
  status?: RequirementDto["status"];
  limit?: number;
  cursor?: string;
}
export const requirementsApi = api.injectEndpoints({
  endpoints: (builder) => ({
    getRequirements: builder.query<
      ListResponse<RequirementDto>,
      RequirementsParams
    >({
      query: (params) => ({ url: "/requirements", params }),
      transformResponse: (raw: unknown) =>
        requirementsResponseSchema.parse(raw),
      providesTags: ["Requirements"],
      keepUnusedDataFor: 0,
    }),
    getRequirement: builder.query<ApiResponse<RequirementDto>, string>({
      query: (id) => `/requirements/${encodeURIComponent(id)}`,
      transformResponse: (raw: unknown) => requirementResponseSchema.parse(raw),
      providesTags: ["Requirements"],
      keepUnusedDataFor: 0,
    }),
    createRequirement: builder.mutation<
      ApiResponse<RequirementDto>,
      { body: CreateRequirementRequest; key: string }
    >({
      query: ({ body, key }) => ({
        url: "/requirements",
        method: "POST",
        body,
        headers: { "Idempotency-Key": key },
      }),
      transformResponse: (raw: unknown) => requirementResponseSchema.parse(raw),
      invalidatesTags: (result) => (result ? ["Requirements"] : []),
    }),
    updateRequirement: builder.mutation<
      ApiResponse<RequirementDto>,
      { id: string; body: UpdateRequirementRequest; key: string }
    >({
      query: ({ id, body, key }) => ({
        url: `/requirements/${encodeURIComponent(id)}`,
        method: "PATCH",
        body,
        headers: { "Idempotency-Key": key },
      }),
      transformResponse: (raw: unknown) => requirementResponseSchema.parse(raw),
      invalidatesTags: (result) => (result ? ["Requirements"] : []),
    }),
  }),
});
export const {
  useGetRequirementsQuery,
  useGetRequirementQuery,
  useCreateRequirementMutation,
  useUpdateRequirementMutation,
} = requirementsApi;
