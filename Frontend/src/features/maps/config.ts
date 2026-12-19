import { z } from "zod";
const https = z.string().refine((value) => {
  try {
    const url = new URL(value);
    return (
      url.protocol === "https:" && !url.username && !url.password && !url.hash
    );
  } catch {
    return false;
  }
});
export const mapConfigSchema = z.strictObject({
  tileUrl: https.refine((value) =>
    ["{z}", "{x}", "{y}"].every((part) => value.includes(part)),
  ),
  attributionText: z.string().min(1).max(200),
  attributionUrl: https,
});
export type MapConfig = z.infer<typeof mapConfigSchema>;
export async function loadMapConfig(signal: AbortSignal): Promise<MapConfig> {
  const response = await fetch("/map-config.json", {
    signal,
    credentials: "omit",
  });
  if (!response.ok) throw Error("Map provider configuration unavailable.");
  return mapConfigSchema.parse(await response.json());
}
