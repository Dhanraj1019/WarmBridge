import { api } from "../../services/api";
import {
  allocationsResponseSchema,
  deliveryResponseSchema,
} from "../allocations/contracts";
import {
  availableDeliveriesResponseSchema,
  deliveryDetailResponseSchema,
  type AvailableDeliveryDto,
  type DeliveryDto,
  type DeliveryDetailDto,
  type DeliveryAction,
  type DeliveryActionRequest,
} from "./contracts";
import type { AllocationsParams } from "../allocations/api";
import type { ApiResponse, ListResponse } from "../donations/contracts";
export const deliveriesApi = api.injectEndpoints({
  endpoints: (builder) => ({
    resolveDiscrepancy: builder.mutation<
      ApiResponse<DeliveryDto>,
      {
        id: string;
        body: import("./contracts").ResolveDiscrepancyRequest;
        key: string;
      }
    >({
      query: ({ id, body, key }) => ({
        url: `/deliveries/${encodeURIComponent(id)}/resolve-discrepancy`,
        method: "POST",
        body,
        headers: { "Idempotency-Key": key },
      }),
      transformResponse: (raw: unknown) => deliveryResponseSchema.parse(raw),
      invalidatesTags: (result) =>
        result ? ["Deliveries", "Allocations", "Inventory"] : [],
    }),
    getAvailableDeliveries: builder.query<
      ListResponse<AvailableDeliveryDto>,
      AllocationsParams
    >({
      query: (params) => ({ url: "/deliveries/available", params }),
      transformResponse: (raw: unknown) =>
        availableDeliveriesResponseSchema.parse(raw),
      providesTags: ["Deliveries"],
      keepUnusedDataFor: 0,
    }),
    getDeliveries: builder.query<ListResponse<DeliveryDto>, AllocationsParams>({
      query: (params) => ({ url: "/deliveries", params }),
      transformResponse: (raw: unknown) => allocationsResponseSchema.parse(raw),
      providesTags: ["Deliveries"],
      keepUnusedDataFor: 0,
    }),
    getDelivery: builder.query<
      ApiResponse<DeliveryDto | DeliveryDetailDto | AvailableDeliveryDto>,
      string
    >({
      query: (id) => `/deliveries/${encodeURIComponent(id)}`,
      transformResponse: (raw: unknown) =>
        deliveryDetailResponseSchema.parse(raw),
      providesTags: ["Deliveries"],
      keepUnusedDataFor: 0,
    }),
    transitionDelivery: builder.mutation<
      ApiResponse<DeliveryDto>,
      {
        id: string;
        action: DeliveryAction;
        body: DeliveryActionRequest;
        key: string;
      }
    >({
      query: ({ id, action, body, key }) => ({
        url: `/deliveries/${encodeURIComponent(id)}/${action}`,
        method: "POST",
        body,
        headers: { "Idempotency-Key": key },
      }),
      transformResponse: (raw: unknown) => deliveryResponseSchema.parse(raw),
      invalidatesTags: (result, _error, { action }) =>
        result
          ? [
              "Deliveries",
              "Allocations",
              ...(action === "pickup"
                ? ["Inventory" as const]
                : action === "verify"
                  ? ["Inventory" as const, "Requirements" as const]
                  : []),
            ]
          : [],
    }),
  }),
});
export const {
  useResolveDiscrepancyMutation,
  useGetAvailableDeliveriesQuery,
  useGetDeliveriesQuery,
  useGetDeliveryQuery,
  useTransitionDeliveryMutation,
} = deliveriesApi;
