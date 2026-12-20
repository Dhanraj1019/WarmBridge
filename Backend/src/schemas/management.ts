import { z } from "zod";
import { lifecycleOperationSchema } from "./lifecycle.js";
import { providerLocationSchema } from "./location.js";

export const managementText = (min: number, max: number) =>
  z
    .string()
    .trim()
    .min(min)
    .max(max)
    .refine((value) => !/\p{Cc}/u.test(value));
export const managementVersion = z
  .number()
  .int()
  .positive()
  .max(Number.MAX_SAFE_INTEGER);
export const privacySchema = z.enum(["PUBLIC", "PROTECTED", "DEMONSTRATION"]);
export const manualLocationSchema = z.strictObject({
  mode: z.literal("MANUAL"),
  publicAddress: managementText(1, 500),
  coordinates: z
    .strictObject({
      latitude: z.number().finite().min(-90).max(90),
      longitude: z.number().finite().min(-180).max(180),
    })
    .nullable(),
});
const organizationFields = {
  name: managementText(2, 150),
  location: z.union([manualLocationSchema, providerLocationSchema]),
  locationPrivacy: privacySchema,
  reviewReason: managementText(5, 500),
  confirmPublicDisclosure: z.boolean().optional(),
};
const reviewedPublic = (value: {
  locationPrivacy: string;
  confirmPublicDisclosure?: boolean;
}) =>
  value.locationPrivacy !== "PUBLIC" || value.confirmPublicDisclosure === true;
export const createOrganizationSchema = z
  .strictObject({ ...organizationFields, type: z.enum(["CENTRE", "SHELTER"]) })
  .refine(reviewedPublic, "Public disclosure must be reviewed.");
export const editOrganizationSchema = z.union([
  z
    .strictObject({ ...organizationFields, expectedVersion: managementVersion })
    .refine(reviewedPublic, "Public disclosure must be reviewed."),
  z.strictObject({
    name: managementText(2, 150),
    expectedVersion: managementVersion,
  }),
]);
const userFields = {
  email: z
    .string()
    .trim()
    .max(128)
    .pipe(z.email())
    .transform((value) => value.toLowerCase()),
  displayName: managementText(2, 100),
};
export const provisionUserSchema = z.discriminatedUnion("role", [
  z.strictObject({ ...userFields, role: z.literal("VOLUNTEER") }),
  z.strictObject({
    ...userFields,
    role: z.literal("CENTRE_MANAGER"),
    organizationId: managementText(1, 128),
    expectedOrganizationVersion: managementVersion,
  }),
  z.strictObject({
    ...userFields,
    role: z.literal("SHELTER_MANAGER"),
    organizationId: managementText(1, 128),
    expectedOrganizationVersion: managementVersion,
  }),
]);
export const editUserSchema = z.strictObject({
  displayName: managementText(2, 100),
  expectedVersion: managementVersion,
});
export const retryOperationSchema = z.strictObject({
  expectedVersion: managementVersion,
});
export const resendInvitationSchema = z.strictObject({
  expectedVersion: managementVersion,
  confirm: z.literal(true),
});
export const acceptedOperationSchema = z.strictObject({
  operationId: z.uuid(),
});
export const managementMutationSchema = z.strictObject({
  id: z.string(),
  version: managementVersion,
  active: z.boolean(),
});
export const operationSchema = z
  .strictObject({
    PK: z.string(),
    SK: z.uuid(),
    entityType: z.literal("MANAGEMENT_OPERATION"),
    kind: z.enum(["PROVISION_USER", "RESEND_INVITATION"]).optional(),
    campaignId: z.string(),
    actorId: z.string(),
    intentVersion: managementVersion.optional(),
    intent: provisionUserSchema,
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
    version: managementVersion,
    createdAt: z.iso.datetime(),
    updatedAt: z.iso.datetime(),
    username: z.string().min(1).optional(),
    userId: z.string().min(1).optional(),
  })
  .refine(
    (op) =>
      op.kind !== "RESEND_INVITATION" ||
      (op.intentVersion !== undefined &&
        op.userId !== undefined &&
        op.username !== undefined &&
        ["RESERVED", "INVITE_REQUESTED", "READY", "REQUIRES_REVIEW"].includes(
          op.stage,
        )),
    "Invalid invitation resend operation.",
  );
export type ManagementOperation = z.infer<typeof operationSchema>;

export const managementOperationRecordSchema = z.union([
  operationSchema,
  lifecycleOperationSchema,
]);
export type ManagementOperationRecord = z.infer<
  typeof managementOperationRecordSchema
>;
