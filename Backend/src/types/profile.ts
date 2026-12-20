import type { authenticatedEpoch } from "../utils/authorization-context.js";
import type { z } from "zod";
import type { roleSchema, userProfileSchema } from "../schemas/profile.js";

export type Role = z.infer<typeof roleSchema>;
export type UserProfile = z.infer<typeof userProfileSchema>;

type PublicProfile<T> = T extends UserProfile
  ? Omit<
      T,
      | "PK"
      | "SK"
      | "entityType"
      | "version"
      | "createdAt"
      | "updatedAt"
      | "tokensValidAfter"
      | "authorizationEpoch"
    >
  : never;

// Preserve the role/organization discriminated union for downstream role checks.
export type Actor = PublicProfile<UserProfile> & {
  readonly [authenticatedEpoch]?: number;
};
