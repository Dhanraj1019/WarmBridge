import { z } from "zod";

const nonEmptyString = z
  .string()
  .min(1)
  .refine((value) => value.trim().length > 0);

export const roleSchema = z.enum([
  "DONOR",
  "CENTRE_MANAGER",
  "SHELTER_MANAGER",
  "VOLUNTEER",
  "ADMIN",
]);

const profileFields = {
  PK: z.string().startsWith("USER#"),
  SK: z.literal("PROFILE"),
  entityType: z.literal("PROFILE"),
  userId: nonEmptyString,
  displayName: nonEmptyString,
  campaignId: nonEmptyString,
  active: z.boolean(),
  tokensValidAfter: z
    .number()
    .int()
    .nonnegative()
    .max(Number.MAX_SAFE_INTEGER)
    .optional(),
  authorizationEpoch: z
    .number()
    .int()
    .nonnegative()
    .max(Number.MAX_SAFE_INTEGER)
    .optional(),
  version: z.number().int().min(1).max(Number.MAX_SAFE_INTEGER),
  createdAt: z.iso.datetime(),
  updatedAt: z.iso.datetime(),
};

export const userProfileSchema = z.discriminatedUnion("role", [
  z.strictObject({
    ...profileFields,
    role: z.literal("DONOR"),
    organizationId: z.never().optional(),
  }),
  z.strictObject({
    ...profileFields,
    role: z.literal("CENTRE_MANAGER"),
    organizationId: nonEmptyString,
  }),
  z.strictObject({
    ...profileFields,
    role: z.literal("SHELTER_MANAGER"),
    organizationId: nonEmptyString,
  }),
  z.strictObject({
    ...profileFields,
    role: z.literal("VOLUNTEER"),
    organizationId: z.never().optional(),
  }),
  z.strictObject({
    ...profileFields,
    role: z.literal("ADMIN"),
    organizationId: z.never().optional(),
  }),
]);
