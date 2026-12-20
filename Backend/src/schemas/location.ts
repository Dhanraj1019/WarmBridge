import { z } from "zod";

export const coordinatesSchema = z.strictObject({
  latitude: z.number().finite().min(-90).max(90),
  longitude: z.number().finite().min(-180).max(180),
});
export const locationContextSchema = z
  .strictObject({
    type: z.enum(["CENTRE", "SHELTER"]),
    organizationId: z.string().min(1).max(128).optional(),
    expectedVersion: z.number().int().positive().optional(),
    locationPrivacy: z.literal("PUBLIC"),
    confirmPublicDisclosure: z.literal(true),
  })
  .refine(
    (v) => Boolean(v.organizationId) === (v.expectedVersion !== undefined),
  );
export type LocationContext = z.infer<typeof locationContextSchema>;
export const providerLocationSchema = z.strictObject({
  mode: z.literal("MAPBOX"),
  ticket: z.string().min(1).max(4096),
  confirmed: z.literal(true),
});
export const geocodingProvenanceSchema = z.strictObject({
  provider: z.literal("MAPBOX"),
  permanent: z.literal(true),
  method: z.enum(["SEARCH", "MAP_MARKER"]),
  featureId: z.string().min(1).max(500),
  resolvedAt: z.iso.datetime(),
});
export const permanentLocationSchema = coordinatesSchema.extend({
  publicAddress: z.string().min(1).max(500),
  provenance: geocodingProvenanceSchema,
});
export type PermanentLocation = z.infer<typeof permanentLocationSchema>;
