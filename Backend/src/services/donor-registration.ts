import { z } from "zod";
import { getEnvironment } from "../config/env.js";
import { userProfileSchema } from "../schemas/profile.js";
import type { UserProfile } from "../types/profile.js";

// Cognito subjects are opaque identifiers, not RFC UUIDs. Never normalize them.
export const cognitoSubSchema = z
  .string()
  .min(1)
  .refine((value) => value.trim().length > 0);
export const displayNameSchema = z
  .string()
  .trim()
  .min(2)
  .max(100)
  .refine((value) => !/\p{Cc}/u.test(value));

const identitySchema = z.object({
  sub: cognitoSubSchema,
  email: z.email(),
  email_verified: z.literal("true"),
  name: z.unknown().optional(),
});

/** Attributes are supplied by Cognito, never clientMetadata or a browser profile. */
export function donorProfileFromVerifiedAttributes(
  attributes: Record<string, unknown>,
  timestamp = new Date().toISOString(),
  campaignId = getEnvironment().CAMPAIGN_ID,
): UserProfile {
  const identity = identitySchema.parse(attributes);
  const displayName = displayNameSchema.safeParse(identity.name);
  return userProfileSchema.parse({
    PK: `USER#${identity.sub}`,
    SK: "PROFILE",
    entityType: "PROFILE",
    userId: identity.sub,
    displayName: displayName.success ? displayName.data : "WarmBridge donor",
    role: "DONOR",
    campaignId,
    active: true,
    version: 1,
    createdAt: timestamp,
    updatedAt: timestamp,
  });
}
