import { z } from "zod";
import { geocodingProvenanceSchema } from "./location.js";

const text = z.string().trim().min(1);

export const organizationSchema = z
  .strictObject({
    PK: text,
    SK: text,
    entityType: z.literal("ORGANIZATION"),
    id: text,
    campaignId: text,
    type: z.enum(["CENTRE", "SHELTER"]),
    name: text,
    publicAddress: text,
    active: z.boolean(),
    version: z.number().int().min(1).max(Number.MAX_SAFE_INTEGER),
    createdAt: z.iso.datetime(),
    updatedAt: z.iso.datetime(),
    locationPrivacy: z
      .enum(["PUBLIC", "PROTECTED", "DEMONSTRATION"])
      .optional(),
    locationSource: z.enum(["MANUAL", "MAPBOX"]).optional(),
    geocodingProvenance: geocodingProvenanceSchema.optional(),
    locationReviewedBy: text.optional(),
    locationReviewedAt: z.iso.datetime().optional(),
    latitude: z.number().finite().min(-90).max(90).optional(),
    longitude: z.number().finite().min(-180).max(180).optional(),
  })
  .superRefine((organization, context) => {
    if (
      (organization.locationSource === "MAPBOX") !==
        !!organization.geocodingProvenance ||
      (organization.locationSource === "MAPBOX" &&
        (organization.locationPrivacy !== "PUBLIC" ||
          organization.latitude === undefined ||
          organization.longitude === undefined))
    ) {
      context.addIssue({
        code: "custom",
        message: "Permanent public geocoding provenance is required.",
      });
    }
    if (
      organization.PK !== `CAMP#${organization.campaignId}#ORG` ||
      organization.SK !== organization.id
    ) {
      context.addIssue({
        code: "custom",
        message: "Organization keys do not match its identity.",
      });
    }
    if (
      (organization.latitude === undefined) !==
      (organization.longitude === undefined)
    ) {
      context.addIssue({
        code: "custom",
        message: "Coordinates must be provided as a pair.",
      });
    }
  });

export type Organization = z.infer<typeof organizationSchema>;
