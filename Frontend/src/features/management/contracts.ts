import { z } from "zod";

const version = z.number().int().positive().max(Number.MAX_SAFE_INTEGER);
export const managedOrganizationSchema = z
  .strictObject({
    id: z.string(),
    type: z.enum(["CENTRE", "SHELTER"]),
    name: z.string(),
    publicAddress: z.string(),
    active: z.boolean(),
    version,
    createdAt: z.iso.datetime(),
    updatedAt: z.iso.datetime(),
    locationPrivacy: z.enum([
      "PUBLIC",
      "PROTECTED",
      "DEMONSTRATION",
      "UNREVIEWED",
    ]),
    locationSource: z.enum(["MANUAL", "MAPBOX", "LEGACY_UNKNOWN"]),
    latitude: z.number().finite().min(-90).max(90).optional(),
    longitude: z.number().finite().min(-180).max(180).optional(),
  })
  .refine(
    (value) =>
      (value.latitude === undefined) === (value.longitude === undefined),
  );
export type ManagedOrganization = z.infer<typeof managedOrganizationSchema>;
export const managedUserSchema = z
  .strictObject({
    userId: z.string(),
    displayName: z.string(),
    role: z.enum(["CENTRE_MANAGER", "SHELTER_MANAGER", "VOLUNTEER"]),
    active: z.boolean(),
    version,
    createdAt: z.iso.datetime(),
    updatedAt: z.iso.datetime(),
    operationId: z.uuid().optional(),
    provenance: z
      .strictObject({
        kind: z.literal("REVIEWED_LEGACY"),
        reconciliationReference: z.uuid(),
        reviewedAt: z.iso.datetime(),
      })
      .optional(),
    organizationId: z.string().optional(),
  })
  .refine(
    (row) => (row.operationId !== undefined) !== (row.provenance !== undefined),
    "Managed directory provenance is required.",
  );
export type ManagedUser = z.infer<typeof managedUserSchema>;
export const operationSchema = z.strictObject({
  kind: z.literal("RESEND_INVITATION").optional(),
  operationId: z.uuid(),
  displayName: z.string(),
  role: z.enum(["CENTRE_MANAGER", "SHELTER_MANAGER", "VOLUNTEER"]),
  stage: z.enum([
    "RESERVED",
    "CREATE_REQUESTED",
    "IDENTITY_RECORDED",
    "PROFILE_CREATED",
    "INVITE_REQUESTED",
    "INVITE_QUEUED",
    "READY",
    "REQUIRES_REVIEW",
  ]),
  version,
  userId: z.string().optional(),
  updatedAt: z.iso.datetime(),
  retryAllowed: z.boolean(),
  reviewRequired: z.boolean(),
});
export const mutationSchema = z.strictObject({
  id: z.string(),
  version,
  active: z.boolean(),
});
export const acceptedSchema = z.strictObject({ operationId: z.uuid() });
export const lifecycleBlockerCode = z.enum([
  "NONTERMINAL_DELIVERIES",
  "AVAILABLE_STOCK",
  "RESERVED_STOCK",
  "IN_TRANSIT_STOCK",
  "UNACCOUNTED_STOCK",
  "PENDING_PLEDGES",
  "OPEN_REQUIREMENTS",
  "PENDING_DISCREPANCIES",
  "ACTIVE_MANAGERS",
  "LAST_MANAGER_HANDOVER_REQUIRED",
  "PENDING_PROVISIONING",
  "DIRECTORY_UNVERIFIED",
  "DATA_REVIEW_REQUIRED",
  "ACCOUNT_NOT_READY",
  "IDENTITY_REVIEW_REQUIRED",
  "STALE_VERSION",
]);
export const lifecycleOperationSchema = z.strictObject({
  operationId: z.uuid(),
  kind: z.enum([
    "ACTIVATE_ORGANIZATION",
    "DEACTIVATE_ORGANIZATION",
    "ACTIVATE_USER",
    "DEACTIVATE_USER",
    "DEACTIVATE_ORGANIZATION_AND_LAST_MANAGER",
  ]),
  targetId: z.string(),
  managerId: z.string().optional(),
  state: z.enum([
    "PENDING",
    "RUNNING",
    "SUCCEEDED",
    "BLOCKED",
    "RETRYABLE",
    "REQUIRES_REVIEW",
  ]),
  stage: z.enum([
    "RESERVED",
    "SAFETY_CHECKING",
    "IDENTITY_VERIFIED",
    "LOCAL_DISABLED",
    "SIGNOUT_REQUESTED",
    "SIGNOUT_CONFIRMED",
    "DISABLE_REQUESTED",
    "DISABLE_CONFIRMED",
    "ENABLE_REQUESTED",
    "ENABLE_CONFIRMED",
    "LOCAL_ACTIVATED",
    "ORGANIZATION_ACTIVATED",
    "ORGANIZATION_DISABLED",
    "BLOCKERS_FOUND",
    "REQUIRES_REVIEW",
  ]),
  version,
  updatedAt: z.iso.datetime(),
  retryAllowed: z.boolean(),
  reviewRequired: z.boolean(),
  blockers: z
    .array(z.strictObject({ code: lifecycleBlockerCode, count: version }))
    .max(20)
    .optional(),
  errorCode: z
    .enum([
      "INSPECTION_INCOMPLETE",
      "CONCURRENT_CHANGE",
      "DEPENDENCY_UNAVAILABLE",
      "PROVIDER_OUTCOME_UNKNOWN",
      "IDENTITY_REVIEW_REQUIRED",
    ])
    .optional(),
});
export type LifecycleOperation = z.infer<typeof lifecycleOperationSchema>;
export type LifecycleAction =
  "activate" | "deactivate" | "deactivate-with-last-manager";
export const managementOperationSchema = z.union([
  operationSchema,
  lifecycleOperationSchema,
]);
export const envelope = <T extends z.ZodType>(schema: T) =>
  z.strictObject({
    success: z.literal(true),
    data: schema,
    requestId: z.string().min(1),
  });
export const listEnvelope = <T extends z.ZodType>(schema: T) =>
  envelope(z.array(schema)).extend({
    meta: z.strictObject({ nextCursor: z.string().nullable() }),
  });
