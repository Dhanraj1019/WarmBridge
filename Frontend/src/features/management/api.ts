import { z } from "zod";
import { api } from "../../services/api";
import {
  managedOrganizationSchema,
  managedUserSchema,
  operationSchema,
  managementOperationSchema,
  type LifecycleAction,
  mutationSchema,
  acceptedSchema,
  envelope,
  listEnvelope,
} from "./contracts";

const opList = listEnvelope(operationSchema);
const orgList = listEnvelope(managedOrganizationSchema),
  userList = listEnvelope(managedUserSchema);
const org = envelope(managedOrganizationSchema),
  user = envelope(managedUserSchema),
  op = envelope(managementOperationSchema),
  mutation = envelope(mutationSchema),
  accepted = envelope(acceptedSchema);
type Write = { id?: string; body: unknown; key: string };
const write = (url: string, method: string, input: Write) => ({
  url,
  method,
  body: input.body,
  headers: { "Idempotency-Key": input.key },
});
export const managementApi = api.injectEndpoints({
  endpoints: (builder) => ({
    invitationStatus: builder.query<
      { data: { eligible: boolean; reason: string; operationId?: string } },
      string
    >({
      query: (id) => `/users/${encodeURIComponent(id)}/invitation`,
      transformResponse: (raw: unknown) =>
        envelope(
          z.strictObject({
            eligible: z.boolean(),
            reason: z.string(),
            operationId: z.uuid().optional(),
          }),
        ).parse(raw),
      providesTags: ["Management"],
      keepUnusedDataFor: 0,
    }),
    resendInvitation: builder.mutation<
      z.infer<typeof accepted>,
      Write & { id: string }
    >({
      query: (input) =>
        write(
          `/users/${encodeURIComponent(input.id)}/invitation`,
          "POST",
          input,
        ),
      transformResponse: (raw: unknown) => accepted.parse(raw),
      invalidatesTags: (result) => (result ? ["Management"] : []),
    }),
    managementOrganizations: builder.query<
      z.infer<typeof orgList>,
      { type: "CENTRE" | "SHELTER"; cursor?: string }
    >({
      query: (params) => ({ url: "/management/organizations", params }),
      transformResponse: (raw: unknown) => orgList.parse(raw),
      providesTags: ["Management"],
      keepUnusedDataFor: 0,
    }),
    managementOrganization: builder.query<z.infer<typeof org>, string>({
      query: (id) => `/organizations/${encodeURIComponent(id)}`,
      transformResponse: (raw: unknown) => org.parse(raw),
      providesTags: ["Management"],
      keepUnusedDataFor: 0,
    }),
    saveManagementOrganization: builder.mutation<
      z.infer<typeof mutation>,
      Write
    >({
      query: (input) =>
        write(
          input.id
            ? `/organizations/${encodeURIComponent(input.id)}`
            : "/organizations",
          input.id ? "PATCH" : "POST",
          input,
        ),
      transformResponse: (raw: unknown) => mutation.parse(raw),
      invalidatesTags: (result) =>
        result ? ["Management", "Organizations"] : [],
    }),
    managementUsers: builder.query<
      z.infer<typeof userList>,
      { role?: string; organizationId?: string; cursor?: string }
    >({
      query: (params) => ({ url: "/users", params }),
      transformResponse: (raw: unknown) => userList.parse(raw),
      providesTags: ["Management"],
      keepUnusedDataFor: 0,
    }),
    managementUser: builder.query<z.infer<typeof user>, string>({
      query: (id) => `/users/${encodeURIComponent(id)}`,
      transformResponse: (raw: unknown) => user.parse(raw),
      providesTags: ["Management"],
      keepUnusedDataFor: 0,
    }),
    provisionManagementUser: builder.mutation<z.infer<typeof accepted>, Write>({
      query: (input) => write("/users", "POST", input),
      transformResponse: (raw: unknown) => accepted.parse(raw),
      invalidatesTags: (result) => (result ? ["Management"] : []),
    }),
    editManagementUser: builder.mutation<
      z.infer<typeof mutation>,
      Write & { id: string }
    >({
      query: (input) =>
        write(`/users/${encodeURIComponent(input.id)}`, "PATCH", input),
      transformResponse: (raw: unknown) => mutation.parse(raw),
      invalidatesTags: (result) => (result ? ["Management"] : []),
    }),
    managementOperations: builder.query<
      z.infer<typeof opList>,
      { cursor?: string }
    >({
      query: (params) => ({ url: "/management-operations", params }),
      transformResponse: (raw: unknown) => opList.parse(raw),
      providesTags: ["Management"],
      keepUnusedDataFor: 0,
    }),
    managementOperation: builder.query<z.infer<typeof op>, string>({
      query: (id) => `/management-operations/${encodeURIComponent(id)}`,
      transformResponse: (raw: unknown) => op.parse(raw),
      // A delayed read must not replace a newer durable operation version.
      merge: (current, incoming) => {
        if (incoming.data.version >= current.data.version) return incoming;
      },
      providesTags: ["Management"],
      keepUnusedDataFor: 0,
    }),
    retryManagementOperation: builder.mutation<
      z.infer<typeof accepted>,
      Write & { id: string }
    >({
      query: (input) =>
        write(
          `/management-operations/${encodeURIComponent(input.id)}/retry`,
          "POST",
          input,
        ),
      transformResponse: (raw: unknown) => accepted.parse(raw),
      invalidatesTags: (result) => (result ? ["Management"] : []),
    }),
    lifecycleAction: builder.mutation<
      z.infer<typeof accepted>,
      Write & {
        id: string;
        resource: "organizations" | "users";
        action: LifecycleAction;
      }
    >({
      query: (input) =>
        write(
          `/${input.resource}/${encodeURIComponent(input.id)}/${input.action}`,
          "POST",
          input,
        ),
      transformResponse: (raw: unknown) => accepted.parse(raw),
      // Acceptance is not a confirmed status change. Refresh targets on SUCCEEDED.
    }),
  }),
});
export const {
  useInvitationStatusQuery,
  useResendInvitationMutation,
  useManagementOrganizationsQuery,
  useManagementOrganizationQuery,
  useSaveManagementOrganizationMutation,
  useManagementUsersQuery,
  useManagementUserQuery,
  useProvisionManagementUserMutation,
  useEditManagementUserMutation,
  useManagementOperationQuery,
  useManagementOperationsQuery,
  useRetryManagementOperationMutation,
  useLifecycleActionMutation,
} = managementApi;
