import { z } from "zod";
import { api } from "../../services/api";
import {
  coordinatesSchema,
  locationContextSchema,
} from "../../../../Backend/src/schemas/location";
export type LocationContext = z.infer<typeof locationContextSchema>;
export const selectionSchema = coordinatesSchema.extend({
  address: z.string().min(1).max(500),
  featureId: z.string().min(1),
  method: z.enum(["SEARCH", "MAP_MARKER"]),
  ticket: z.string().min(1).max(4096),
});
export type LocationSelection = z.infer<typeof selectionSchema>;
const envelope = <T extends z.ZodType>(data: T) =>
  z.strictObject({ success: z.literal(true), requestId: z.string(), data });
const locations = api.injectEndpoints({
  endpoints: (builder) => ({
    locationConfiguration: builder.query<
      { data: { enabled: boolean } },
      "admin"
    >({
      query: () => "/locations/config",
      transformResponse: (raw: unknown) =>
        envelope(z.strictObject({ enabled: z.boolean() })).parse(raw),
      keepUnusedDataFor: 0,
    }),
    previewLocation: builder.mutation<
      { data: LocationSelection[] },
      {
        context: LocationContext;
        query?: string;
        point?: { latitude: number; longitude: number };
      }
    >({
      query: (body) => ({
        url: body.point
          ? "/locations/preview-reverse"
          : "/locations/suggestions",
        method: "POST",
        body,
      }),
      transformResponse: (raw: unknown) =>
        envelope(z.array(selectionSchema).max(10)).parse(raw),
    }),
  }),
});
export const { useLocationConfigurationQuery, usePreviewLocationMutation } =
  locations;
