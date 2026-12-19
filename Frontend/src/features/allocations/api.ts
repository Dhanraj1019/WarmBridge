import { api } from "../../services/api";
import {
  allocationsResponseSchema,
  deliveryResponseSchema,
  previewResponseSchema,
  type AllocationPreview,
  type ConfirmAllocationRequest,
  type DeliveryDto,
} from "./contracts";
import type {
  ApiResponse,
  Category,
  ListResponse,
} from "../donations/contracts";
export interface AllocationsParams {
  category?: Category;
  state?: DeliveryDto["state"];
  includeLocations?: true;
  discrepancyStatus?: "PENDING_REVIEW" | "RESOLVED";
  centreId?: string;
  shelterId?: string;
  limit?: number;
  cursor?: string;
}
const tags = [
  "Inventory",
  "Requirements",
  "Allocations",
  "Deliveries",
] as const;
export const allocationsApi = api.injectEndpoints({
  endpoints: (builder) => ({
    generateAllocations: builder.mutation<
      ApiResponse<AllocationPreview>,
      { category?: Category; includeLocations?: true }
    >({
      query: (body) => ({ url: "/allocations/generate", method: "POST", body }),
      transformResponse: (raw: unknown) => previewResponseSchema.parse(raw),
    }),
    confirmAllocation: builder.mutation<
      ApiResponse<DeliveryDto>,
      { body: ConfirmAllocationRequest; key: string }
    >({
      query: ({ body, key }) => ({
        url: "/allocations/confirm",
        method: "POST",
        body,
        headers: { "Idempotency-Key": key },
      }),
      transformResponse: (raw: unknown) => deliveryResponseSchema.parse(raw),
      invalidatesTags: (result) => (result ? [...tags] : []),
    }),
    getAllocations: builder.query<ListResponse<DeliveryDto>, AllocationsParams>(
      {
        query: (params) => ({ url: "/allocations", params }),
        transformResponse: (raw: unknown) =>
          allocationsResponseSchema.parse(raw),
        providesTags: ["Allocations"],
        keepUnusedDataFor: 0,
      },
    ),
    cancelAllocation: builder.mutation<
      ApiResponse<DeliveryDto>,
      { id: string; body: { expectedVersion: number }; key: string }
    >({
      query: ({ id, body, key }) => ({
        url: `/deliveries/${encodeURIComponent(id)}/cancel`,
        method: "POST",
        body,
        headers: { "Idempotency-Key": key },
      }),
      transformResponse: (raw: unknown) => deliveryResponseSchema.parse(raw),
      invalidatesTags: (result) => (result ? [...tags] : []),
    }),
  }),
});
export const {
  useGenerateAllocationsMutation,
  useConfirmAllocationMutation,
  useGetAllocationsQuery,
  useCancelAllocationMutation,
} = allocationsApi;
