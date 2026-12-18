import { api } from "../../services/api";
import type {
  ReceivePledgeRequest,
  CancelPledgeRequest,
  WalkInRequest,
} from "../../../../Backend/src/types/donations";
import {
  centresResponseSchema,
  donationResponseSchema,
  donationsResponseSchema,
  type ApiResponse,
  type DonationDto,
  type ListResponse,
  type PledgeRequest,
  type PublicCentre,
  type Category,
} from "./contracts";
export interface DonationListParams {
  limit?: number;
  cursor?: string;
  category?: Category;
  status?: DonationDto["status"];
}
export const donationsApi = api.injectEndpoints({
  endpoints: (builder) => ({
    getCollectionCentres: builder.query<
      ListResponse<PublicCentre>,
      { limit?: number; cursor?: string }
    >({
      query: (params) => ({ url: "/collection-centres", params }),
      extraOptions: { public: true },
      transformResponse: (raw: unknown) => centresResponseSchema.parse(raw),
    }),
    getDonations: builder.query<ListResponse<DonationDto>, DonationListParams>({
      query: (params) => ({ url: "/donations", params }),
      transformResponse: (raw: unknown) => donationsResponseSchema.parse(raw),
      providesTags: ["Donations"],
      keepUnusedDataFor: 0,
    }),
    getDonation: builder.query<ApiResponse<DonationDto>, string>({
      query: (id) => `/donations/${encodeURIComponent(id)}`,
      transformResponse: (raw: unknown) => donationResponseSchema.parse(raw),
      providesTags: ["Donations"],
      keepUnusedDataFor: 0,
    }),
    createDonation: builder.mutation<
      ApiResponse<DonationDto>,
      { body: PledgeRequest; key: string }
    >({
      query: ({ body, key }) => ({
        url: "/donations",
        method: "POST",
        body,
        headers: { "Idempotency-Key": key },
      }),
      transformResponse: (raw: unknown) => donationResponseSchema.parse(raw),
      invalidatesTags: (result) => (result ? ["Donations"] : []),
    }),
    receiveDonation: builder.mutation<
      ApiResponse<DonationDto>,
      { id: string; body: ReceivePledgeRequest; key: string }
    >({
      query: ({ id, body, key }) => ({
        url: `/donations/${encodeURIComponent(id)}/receive`,
        method: "POST",
        body,
        headers: { "Idempotency-Key": key },
      }),
      transformResponse: (raw: unknown) => donationResponseSchema.parse(raw),
      invalidatesTags: (result) => (result ? ["Donations", "Inventory"] : []),
    }),
    recordWalkIn: builder.mutation<
      ApiResponse<DonationDto>,
      { body: WalkInRequest; key: string }
    >({
      query: ({ body, key }) => ({
        url: "/donations/walk-in",
        method: "POST",
        body,
        headers: { "Idempotency-Key": key },
      }),
      transformResponse: (raw: unknown) => donationResponseSchema.parse(raw),
      invalidatesTags: (result) => (result ? ["Donations", "Inventory"] : []),
    }),
    cancelDonation: builder.mutation<
      ApiResponse<DonationDto>,
      { id: string; body: CancelPledgeRequest; key: string }
    >({
      query: ({ id, body, key }) => ({
        url: `/donations/${encodeURIComponent(id)}/cancel`,
        method: "POST",
        body,
        headers: { "Idempotency-Key": key },
      }),
      transformResponse: (raw: unknown) => donationResponseSchema.parse(raw),
      invalidatesTags: (result) => (result ? ["Donations"] : []),
    }),
  }),
});
export const {
  useGetCollectionCentresQuery,
  useGetDonationsQuery,
  useGetDonationQuery,
  useCreateDonationMutation,
  useReceiveDonationMutation,
  useRecordWalkInMutation,
  useCancelDonationMutation,
} = donationsApi;
