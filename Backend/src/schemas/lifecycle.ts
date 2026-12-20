import { z } from "zod";
import { userProfileSchema } from "./profile.js";

const text = z
  .string()
  .min(1)
  .refine((value) => value.trim() === value && !/\p{Cc}/u.test(value));
export const lifecycleVersion = z
  .number()
  .int()
  .positive()
  .max(Number.MAX_SAFE_INTEGER);
const time = z.iso.datetime();
const campaignKey = (campaign: string) => `CAMP#${campaign}#LIFECYCLE`;

export const lifecycleGuardSchema = z
  .strictObject({
    PK: text,
    SK: text,
    entityType: z.literal("LIFECYCLE_GUARD"),
    campaignId: text,
    targetType: z.enum(["ORGANIZATION", "USER"]),
    targetId: text,
    protocol: z.literal(1),
    revision: lifecycleVersion,
    updatedAt: time,
    pendingOperationId: z.uuid().optional(),
  })
  .superRefine((record, ctx) => {
    const prefix = record.targetType === "USER" ? "USER" : "ORG";
    if (
      record.PK !== campaignKey(record.campaignId) ||
      record.SK !== `${prefix}#${record.targetId}`
    )
      ctx.addIssue({ code: "custom", message: "Invalid lifecycle identity." });
  });
export const lifecycleCoverageSchema = z
  .strictObject({
    PK: text,
    SK: z.literal("COVERAGE"),
    entityType: z.literal("LIFECYCLE_COVERAGE"),
    campaignId: text,
    protocol: z.literal(1),
    version: lifecycleVersion,
    state: z.enum(["VERIFIED", "REQUIRES_REVIEW"]),
    reviewedAt: time,
    reconciliationReference: text,
  })
  .refine(
    (record) => record.PK === campaignKey(record.campaignId),
    "Invalid coverage identity.",
  );

const memberFields = {
  PK: text,
  SK: text,
  entityType: z.literal("MEMBER"),
  campaignId: text,
  profile: userProfileSchema,
  invitationOperationId: z.uuid().optional(),
};
export const managedMemberSchema = z
  .union([
    z
      .strictObject({
        ...memberFields,
        operationId: z.uuid(),
        provenance: z
          .strictObject({
            kind: z.literal("PROVISIONED"),
            operationId: z.uuid(),
          })
          .optional(),
      })
      .refine(
        (row) =>
          !row.provenance || row.operationId === row.provenance.operationId,
      ),
    z.strictObject({
      ...memberFields,
      provenance: z.strictObject({
        kind: z.literal("REVIEWED_LEGACY"),
        identity: z
          .strictObject({ username: text, sub: text, userPoolId: text })
          .optional(),
        reconciliationReference: z.uuid(),
        reviewedAt: time,
      }),
    }),
  ])
  .superRefine((row, ctx) => {
    if (
      row.PK !== `CAMP#${row.campaignId}#MEMBER` ||
      row.SK !== row.profile.userId ||
      row.campaignId !== row.profile.campaignId ||
      row.profile.PK !== `USER#${row.profile.userId}` ||
      !["CENTRE_MANAGER", "SHELTER_MANAGER", "VOLUNTEER"].includes(
        row.profile.role,
      )
    )
      ctx.addIssue({
        code: "custom",
        message: "Invalid managed member identity.",
      });
  });
export type ManagedMember = z.infer<typeof managedMemberSchema>;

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
export const lifecycleRequestSchema = z.strictObject({
  expectedVersion: lifecycleVersion,
  reason: z
    .string()
    .trim()
    .min(5)
    .max(500)
    .refine((s) => !/\p{Cc}/u.test(s)),
  confirm: z.literal(true),
});
export const combinedLifecycleRequestSchema = z.strictObject({
  expectedVersion: lifecycleVersion,
  managerId: z.string().min(1).max(128),
  expectedManagerVersion: lifecycleVersion,
  reason: z
    .string()
    .trim()
    .min(5)
    .max(500)
    .refine((s) => !/\p{Cc}/u.test(s)),
  confirmOrganization: z.literal(true),
  confirmManager: z.literal(true),
});
export const lifecycleOperationSchema = z
  .strictObject({
    PK: text,
    SK: z.uuid(),
    entityType: z.literal("MANAGEMENT_OPERATION"),
    campaignId: text,
    actorId: text,
    kind: z.enum([
      "ACTIVATE_ORGANIZATION",
      "DEACTIVATE_ORGANIZATION",
      "ACTIVATE_USER",
      "DEACTIVATE_USER",
      "DEACTIVATE_ORGANIZATION_AND_LAST_MANAGER",
    ]),
    targetId: text,
    managerId: text.optional(),
    organizationId: text.optional(),
    blockers: z
      .array(
        z.strictObject({ code: lifecycleBlockerCode, count: lifecycleVersion }),
      )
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
    expectedVersion: lifecycleVersion,
    expectedManagerVersion: lifecycleVersion.optional(),
    reason: z.string().trim().min(5).max(500),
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
    version: lifecycleVersion,
    createdAt: time,
    updatedAt: time,
    username: text.optional(),
    userId: text.optional(),
    inspectionRevisions: z
      .array(
        z.strictObject({
          targetType: z.enum(["ORGANIZATION", "USER"]),
          targetId: text,
          revision: lifecycleVersion,
        }),
      )
      .optional(),
    providerOutcome: z
      .enum(["NOT_REQUESTED", "UNKNOWN", "CONFIRMED"])
      .optional(),
  })
  .superRefine((row, ctx) => {
    const shared = [
      "RESERVED",
      "SAFETY_CHECKING",
      "BLOCKERS_FOUND",
      "REQUIRES_REVIEW",
    ];
    const disable = [
      "LOCAL_DISABLED",
      "SIGNOUT_REQUESTED",
      "SIGNOUT_CONFIRMED",
      "DISABLE_REQUESTED",
      "DISABLE_CONFIRMED",
    ];
    const stages = {
      ACTIVATE_ORGANIZATION: ["ORGANIZATION_ACTIVATED"],
      DEACTIVATE_ORGANIZATION: ["ORGANIZATION_DISABLED"],
      ACTIVATE_USER: [
        "IDENTITY_VERIFIED",
        "ENABLE_REQUESTED",
        "ENABLE_CONFIRMED",
        "LOCAL_ACTIVATED",
      ],
      DEACTIVATE_USER: disable,
      DEACTIVATE_ORGANIZATION_AND_LAST_MANAGER: disable,
    };
    if (![...shared, ...stages[row.kind]].includes(row.stage))
      ctx.addIssue({
        code: "custom",
        message: "Invalid lifecycle stage for operation kind.",
      });
    const finalStage = {
      ACTIVATE_ORGANIZATION: "ORGANIZATION_ACTIVATED",
      DEACTIVATE_ORGANIZATION: "ORGANIZATION_DISABLED",
      ACTIVATE_USER: "LOCAL_ACTIVATED",
      DEACTIVATE_USER: "DISABLE_CONFIRMED",
      DEACTIVATE_ORGANIZATION_AND_LAST_MANAGER: "DISABLE_CONFIRMED",
    }[row.kind];
    if (
      (row.state === "SUCCEEDED" && row.stage !== finalStage) ||
      (row.state === "BLOCKED") !== (row.stage === "BLOCKERS_FOUND") ||
      ([
        "LOCAL_ACTIVATED",
        "ORGANIZATION_ACTIVATED",
        "ORGANIZATION_DISABLED",
      ].includes(row.stage) &&
        row.state !== "SUCCEEDED")
    )
      ctx.addIssue({
        code: "custom",
        message: "Invalid lifecycle completion state.",
      });
    if (
      (row.username === undefined) !== (row.userId === undefined) ||
      (row.userId !== undefined &&
        row.userId !== (row.managerId ?? row.targetId)) ||
      ([
        "IDENTITY_VERIFIED",
        ...disable,
        "ENABLE_REQUESTED",
        "ENABLE_CONFIRMED",
        "LOCAL_ACTIVATED",
      ].includes(row.stage) &&
        !row.username)
    )
      ctx.addIssue({
        code: "custom",
        message: "Invalid lifecycle provider identity.",
      });
    const combined = row.kind === "DEACTIVATE_ORGANIZATION_AND_LAST_MANAGER";
    if (
      row.PK !== `CAMP#${row.campaignId}#MGMT` ||
      combined !==
        (row.managerId !== undefined &&
          row.expectedManagerVersion !== undefined) ||
      (!combined &&
        (row.managerId !== undefined ||
          row.expectedManagerVersion !== undefined))
    )
      ctx.addIssue({
        code: "custom",
        message: "Invalid lifecycle operation identity or targets.",
      });
  });
export type LifecycleGuard = z.infer<typeof lifecycleGuardSchema>;

export type LifecycleOperation = z.infer<typeof lifecycleOperationSchema>;
export type LifecycleBlocker = {
  code: z.infer<typeof lifecycleBlockerCode>;
  count: number;
};
