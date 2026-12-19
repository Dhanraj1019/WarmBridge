import { z } from "zod";

// Public browser token only. Never echo configuration or provider errors.
// Syntax validation does not imply server acceptance.
export const mapConfigSchema = z.strictObject({
  accessToken: z.string().regex(/^pk\.[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+$/),
});
export type MapConfig = z.infer<typeof mapConfigSchema>;
export const mapboxStyle = "mapbox://styles/mapbox/light-v11";
export function getMapConfig(
  token: unknown = import.meta.env.VITE_MAPBOX_ACCESS_TOKEN,
): MapConfig | undefined {
  const result = mapConfigSchema.safeParse({ accessToken: token });
  return result.success ? result.data : undefined;
}
