import { z } from "zod";
import { createHash } from "node:crypto";
import { mkdir, open, readFile, writeFile, unlink } from "node:fs/promises";
import { join } from "node:path";
import { tmpdir } from "node:os";
export const geocodeResultSchema = z.strictObject({
  provider: z.url().refine((value) => {
    const url = new URL(value);
    return (
      url.protocol === "https:" &&
      !url.username &&
      !url.password &&
      !url.search &&
      !url.hash
    );
  }),
  addressHash: z.string().regex(/^[a-f0-9]{64}$/),
  attribution: z.literal("OpenStreetMap contributors, ODbL"),
  candidates: z
    .array(
      z.strictObject({
        latitude: z.number().finite().min(-90).max(90),
        longitude: z.number().finite().min(-180).max(180),
        label: z.string().min(1).max(2000),
      }),
    )
    .max(5),
});
export type GeocodeResult = z.infer<typeof geocodeResultSchema>;
export const addressHash = (address: string) =>
  createHash("sha256")
    .update(address.trim().replace(/\s+/g, " ").toLowerCase())
    .digest("hex");
export const syntheticAddress = (address: string) =>
  /\b(demo|synthetic|example)\b|not a real|not real/i.test(address);
export async function geocodePublicAddress(
  options: {
    address: string;
    publicAddressApproved: boolean;
    contactUrl: string;
    provider?: string;
  },
  dependencies: {
    fetch: typeof fetch;
    cacheDirectory: string;
    now: () => number;
    wait: (ms: number) => Promise<void>;
  } = {
    fetch,
    cacheDirectory: join(tmpdir(), "warmbridge-operator-geocoding"),
    now: Date.now,
    wait: (ms) => new Promise((resolve) => setTimeout(resolve, ms)),
  },
): Promise<GeocodeResult> {
  const address = z.string().trim().min(5).max(500).parse(options.address);
  if (!options.publicAddressApproved || syntheticAddress(address))
    throw Error(
      "Only explicitly approved genuine public addresses can be geocoded. Synthetic/private locations require manual coordinates.",
    );
  const contact = new URL(options.contactUrl);
  const provider = new URL(
    options.provider ??
      process.env.NOMINATIM_URL ??
      "https://nominatim.openstreetmap.org/search",
  );
  if (
    [provider, contact].some(
      (url) =>
        url.protocol !== "https:" ||
        url.username ||
        url.password ||
        url.search ||
        url.hash,
    ) ||
    /example\.(com|org)|localhost/.test(contact.hostname)
  )
    throw Error(
      "Provide a genuine HTTPS operator contact URL and an approved HTTPS provider.",
    );
  const fingerprint = addressHash(address),
    directory = dependencies.cacheDirectory;
  await mkdir(directory, { recursive: true });
  // One application-wide operator workstation. The cross-process lock also spans repository clones.
  let lock;
  try {
    lock = await open(join(directory, "request.lock"), "wx");
  } catch {
    throw Error(
      "Geocoding is already active or its lock needs operator review. Use the single approved workstation.",
    );
  }
  try {
    const cache = join(
      directory,
      createHash("sha256")
        .update(provider.href + fingerprint)
        .digest("hex") + ".json",
    );
    try {
      const result = geocodeResultSchema.parse(
        JSON.parse(await readFile(cache, "utf8")),
      );
      if (
        result.provider === provider.href &&
        result.addressHash === fingerprint
      )
        return result;
    } catch (error) {
      if ((error as NodeJS.ErrnoException).code !== "ENOENT")
        throw Error(
          "Cached geocoding result is invalid; stop for operator review.",
        );
    }
    let previous = 0;
    try {
      previous = Number(
        await readFile(join(directory, "last-request"), "utf8"),
      );
      if (!Number.isFinite(previous)) throw Error();
    } catch (error) {
      if ((error as NodeJS.ErrnoException).code !== "ENOENT")
        throw Error(
          "Invalid geocoding request clock; stop for operator review.",
        );
    }
    await dependencies.wait(
      Math.max(0, 1100 - (dependencies.now() - previous)),
    );
    await writeFile(
      join(directory, "last-request"),
      String(dependencies.now()),
      "utf8",
    );
    const url = new URL(provider);
    url.searchParams.set("q", address);
    url.searchParams.set("format", "jsonv2");
    url.searchParams.set("limit", "5");
    const response = await dependencies.fetch(url, {
      headers: {
        "User-Agent": `WarmBridge-Operator/13 (+${contact.href})`,
        Accept: "application/json",
      },
      signal: AbortSignal.timeout(10000),
      redirect: "error",
    });
    if (!response.ok)
      throw Error(
        "Geocoding provider failed. No coordinates were saved. Do not automatically retry.",
      );
    if (Number(response.headers.get("content-length") ?? 0) > 100000)
      throw Error("Geocoding result too large.");
    const text = await response.text();
    if (Buffer.byteLength(text) > 100000)
      throw Error("Geocoding result too large.");
    const number = z
      .string()
      .regex(/^-?\d+(?:\.\d+)?$/)
      .transform(Number)
      .pipe(z.number().finite());
    const raw = z
      .array(
        z.object({
          lat: number.pipe(z.number().min(-90).max(90)),
          lon: number.pipe(z.number().min(-180).max(180)),
          display_name: z.string().min(1).max(2000),
        }),
      )
      .max(5)
      .parse(JSON.parse(text));
    const result = geocodeResultSchema.parse({
      provider: provider.href,
      addressHash: fingerprint,
      attribution: "OpenStreetMap contributors, ODbL",
      candidates: raw.map((row) => ({
        latitude: row.lat,
        longitude: row.lon,
        label: row.display_name,
      })),
    });
    await writeFile(cache, JSON.stringify(result, null, 2), "utf8");
    return result;
  } finally {
    await lock.close();
    await unlink(join(directory, "request.lock"));
  }
}
