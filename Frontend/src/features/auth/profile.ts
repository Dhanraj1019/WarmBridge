import { z } from "zod";

const fields = {
  userId: z.string().trim().min(1),
  displayName: z.string().trim().min(1),
  campaignId: z.string().trim().min(1),
  active: z.boolean(),
};
const organizationId = z.string().trim().min(1);
export const profileSchema = z.discriminatedUnion("role", [
  z.strictObject({
    ...fields,
    role: z.literal("DONOR"),
    organizationId: z.never().optional(),
  }),
  z.strictObject({
    ...fields,
    role: z.literal("CENTRE_MANAGER"),
    organizationId,
  }),
  z.strictObject({
    ...fields,
    role: z.literal("SHELTER_MANAGER"),
    organizationId,
  }),
  z.strictObject({
    ...fields,
    role: z.literal("VOLUNTEER"),
    organizationId: z.never().optional(),
  }),
  z.strictObject({
    ...fields,
    role: z.literal("ADMIN"),
    organizationId: z.never().optional(),
  }),
]);
export const profileResponseSchema = z.strictObject({
  success: z.literal(true),
  data: profileSchema,
  requestId: z.string().min(1),
});
export type Profile = z.infer<typeof profileSchema>;
export type Role = Profile["role"];
export type ProfileResponse = z.infer<typeof profileResponseSchema>;

export const roleDetails: Record<
  Role,
  { path: string; label: string; title: string }
> = {
  DONOR: { path: "/donor", label: "Donor", title: "Donor workspace" },
  CENTRE_MANAGER: {
    path: "/centre",
    label: "Collection centre",
    title: "Collection centre workspace",
  },
  SHELTER_MANAGER: {
    path: "/shelter",
    label: "Shelter",
    title: "Shelter workspace",
  },
  VOLUNTEER: {
    path: "/volunteer",
    label: "Volunteer",
    title: "Volunteer workspace",
  },
  ADMIN: {
    path: "/admin",
    label: "Administrator",
    title: "Campaign administration",
  },
};
