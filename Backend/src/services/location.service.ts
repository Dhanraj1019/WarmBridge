import { createHmac, timingSafeEqual } from "node:crypto";
import { z } from "zod";
import { getEnvironment } from "../config/env.js";
import {
  coordinatesSchema,
  locationContextSchema,
  permanentLocationSchema,
  type LocationContext,
  type PermanentLocation,
} from "../schemas/location.js";
import { getOrganizationById } from "../repositories/organization.repository.js";
import {
  managementActor,
  managementGet,
  managementAudit,
  replaceVersioned,
  conflict,
} from "../repositories/management.repository.js";
import {
  conditionalPut,
  commitTransaction,
  type TransactionItem,
} from "../repositories/transaction.js";
import { HttpError } from "../utils/errors.js";
import { requestHash } from "../utils/idempotency.js";
import { validateRequest } from "../utils/request.js";
import type { Actor } from "../types/profile.js";

const unavailable = () =>
  new HttpError(
    503,
    "LOCATION_PROVIDER_UNAVAILABLE",
    "Location search is unavailable. No temporary location will be saved.",
  );
const review = () =>
  new HttpError(
    409,
    "LOCATION_REVIEW_REQUIRED",
    "This location submission requires operator review. Do not start another paid attempt.",
  );
export function locationProviderEnabled() {
  return (
    process.env.LOCATION_PROVIDER_ENABLED === "true" &&
    process.env.MAPBOX_BILLING_APPROVED === "true" &&
    !!process.env.MAPBOX_SERVER_TOKEN &&
    (process.env.LOCATION_SELECTION_SIGNING_KEY?.length ?? 0) >= 32
  );
}
const partition = () => `CAMP#${getEnvironment().CAMPAIGN_ID}#GEO`;
const ticketSchema = z.strictObject({
  actorId: z.string(),
  campaignId: z.string(),
  context: locationContextSchema,
  method: z.enum(["SEARCH", "MAP_MARKER"]),
  featureId: z.string().min(1).max(500),
  previewFingerprint: z.string().regex(/^[a-f0-9]{64}$/),
  point: coordinatesSchema.optional(),
  expires: z.number().int(),
});
type Selection = z.infer<typeof ticketSchema>;
function sign(payload: string) {
  return createHmac("sha256", process.env.LOCATION_SELECTION_SIGNING_KEY!)
    .update(payload)
    .digest("base64url");
}
function makeTicket(
  actor: Actor,
  context: LocationContext,
  method: Selection["method"],
  featureId: string,
  previewFingerprint: string,
  point?: z.infer<typeof coordinatesSchema>,
) {
  const payload = Buffer.from(
    JSON.stringify(
      ticketSchema.parse({
        actorId: actor.userId,
        campaignId: actor.campaignId,
        context,
        method,
        featureId,
        previewFingerprint,
        ...(point ? { point } : {}),
        expires: Date.now() + 30 * 60_000,
      }),
    ),
  ).toString("base64url");
  return `${payload}.${sign(payload)}`;
}
function readTicket(
  ticket: string,
  actor: Actor,
  context: LocationContext,
  allowExpired: boolean,
) {
  try {
    const parts = ticket.split(".");
    if (parts.length !== 2) throw Error();
    const [payload, signature] = parts as [string, string];
    const expected = Buffer.from(sign(payload));
    const actual = Buffer.from(signature);
    if (actual.length !== expected.length || !timingSafeEqual(actual, expected))
      throw Error();
    const selection = ticketSchema.parse(
      JSON.parse(Buffer.from(payload, "base64url").toString()),
    );
    if (
      selection.actorId !== actor.userId ||
      selection.campaignId !== actor.campaignId ||
      requestHash(selection.context) !== requestHash(context) ||
      (!allowExpired && selection.expires < Date.now())
    )
      throw Error();
    return selection;
  } catch {
    throw new HttpError(
      400,
      "INVALID_LOCATION_SELECTION",
      "Select and confirm the location again.",
    );
  }
}
export async function authorizeLocation(actor: Actor, raw: unknown) {
  await managementActor(actor);
  if (!locationProviderEnabled()) throw unavailable();
  const context = validateRequest(locationContextSchema, raw);
  if (context.organizationId) {
    const org = await getOrganizationById(context.organizationId);
    // Request consent cannot override stored protected, unreviewed or synthetic locations.
    if (
      !org ||
      org.campaignId !== actor.campaignId ||
      org.type !== context.type ||
      org.active ||
      org.locationPrivacy !== "PUBLIC" ||
      org.version !== context.expectedVersion
    )
      throw conflict();
  }
  return context;
}
const quotaSchema = z.strictObject({
  PK: z.string(),
  SK: z.string(),
  entityType: z.literal("GEOCODING_QUOTA"),
  version: z.number().int().positive(),
  count: z.number().int().nonnegative(),
  expiresAt: z.number().int().positive(),
});
async function reserveAttempt(
  actor: Actor,
  permanent: boolean,
  extra: TransactionItem[] = [],
) {
  const minute = Math.floor(Date.now() / 60_000),
    day = Math.floor(Date.now() / 86_400_000);
  const specs = [
    {
      key: `QUOTA#${permanent ? "PERMANENT" : "TEMPORARY"}#ACTOR#${actor.userId}#${minute}`,
      limit: permanent ? 5 : 30,
    },
    {
      key: `QUOTA#${permanent ? "PERMANENT" : "TEMPORARY"}#CAMPAIGN#${day}`,
      limit: permanent ? 10 : 100,
    },
  ];
  const items: TransactionItem[] = [];
  for (const spec of specs) {
    const raw = await managementGet(partition(), spec.key);
    const old = raw ? quotaSchema.parse(raw) : undefined;
    if (old && old.count >= spec.limit)
      throw new HttpError(
        429,
        "LOCATION_RATE_LIMITED",
        "Location request allowance reached. Try again later.",
      );
    const next = quotaSchema.parse({
      PK: partition(),
      SK: spec.key,
      entityType: "GEOCODING_QUOTA",
      version: (old?.version ?? 0) + 1,
      count: (old?.count ?? 0) + 1,
      expiresAt: Math.floor(Date.now() / 1000) + 172800,
    });
    items.push(
      old ? replaceVersioned(next, old.version) : conditionalPut(next),
    );
  }
  try {
    await commitTransaction(
      [await managementActor(actor), ...items, ...extra],
      { scopes: [], management: true },
    );
  } catch (error) {
    if (error instanceof Error && error.name === "TransactionCanceledException")
      throw new HttpError(
        409,
        "LOCATION_REQUEST_CONFLICT",
        "Another location request is pending. Retry the unchanged submission.",
      );
    throw error;
  }
}
const featureSchema = z.object({
  geometry: z.object({
    type: z.literal("Point"),
    coordinates: z.tuple([
      z.number().finite().min(-180).max(180),
      z.number().finite().min(-90).max(90),
    ]),
  }),
  properties: z.object({
    mapbox_id: z.string().min(1).max(500),
    full_address: z.string().min(1).max(500),
    feature_type: z.literal("address"),
    context: z.object({ country: z.object({ country_code: z.string() }) }),
  }),
});
type Feature = z.infer<typeof featureSchema>;
const featureFingerprint = (feature: Feature) => requestHash({address:feature.properties.full_address.trim().replace(/\s+/g," ").toLowerCase(),coordinates:feature.geometry.coordinates});
async function provider(
  method: "forward" | "reverse",
  params: Record<string, string>,
  permanent: boolean,
) {
  const url = new URL(`https://api.mapbox.com/search/geocode/v6/${method}`);
  for (const [key, value] of Object.entries({
    ...params,
    country: "in",
    worldview: "in",
    language: "en",
    types: "address",
    permanent: String(permanent),
    access_token: process.env.MAPBOX_SERVER_TOKEN!,
  }))
    url.searchParams.set(key, value);
  try {
    const response = await fetch(url, {
      signal: AbortSignal.timeout(2500),
      redirect: "error",
      headers: { Accept: "application/json" },
      cache: "no-store",
    });
    if (!response.ok) throw Error();
    if (Number(response.headers.get("content-length") ?? 0) > 262144)
      throw Error();
    const reader = response.body?.getReader();
    if (!reader) throw Error();
    const chunks: Uint8Array[] = [];
    let bytes = 0;
    for (;;) {
      const part = await reader.read();
      if (part.done) break;
      bytes += part.value.byteLength;
      if (bytes > 262144) {
        await reader.cancel();
        throw Error();
      }
      chunks.push(part.value);
    }
    return z
      .object({
        type: z.literal("FeatureCollection"),
        features: z.array(featureSchema).max(10),
      })
      .parse(JSON.parse(Buffer.concat(chunks).toString()))
      .features.filter(
        (f) => f.properties.context.country.country_code.toLowerCase() === "in",
      );
  } catch {
    throw unavailable();
  } // Never log token-bearing URLs, provider bodies or exceptions.
}
export async function locationPreview(
  actor: Actor,
  raw: unknown,
  reverse: boolean,
) {
  const schema = z.strictObject({
    context: locationContextSchema,
    ...(reverse
      ? { point: coordinatesSchema }
      : {
          query: z
            .string()
            .trim()
            .min(3)
            .max(256)
            .refine(
              (v) => !/[;\p{Cc}]/u.test(v) && v.split(/\s+/).length <= 20,
            ),
        }),
  });
  const body = validateRequest(schema, raw);
  const context = await authorizeLocation(actor, body.context);
  const point =
    "point" in body ? coordinatesSchema.parse(body.point) : undefined;
  await reserveAttempt(actor, false);
  const features = await provider(
    reverse ? "reverse" : "forward",
    point
      ? {
          latitude: String(point.latitude),
          longitude: String(point.longitude),
          limit: "1",
        }
      : {
          q: String("query" in body ? body.query : ""),
          autocomplete: "true",
          limit: "10",
        },
    false,
  );
  return features.map((f) => ({
    address: f.properties.full_address,
    latitude: point?.latitude ?? f.geometry.coordinates[1],
    longitude: point?.longitude ?? f.geometry.coordinates[0],
    featureId: f.properties.mapbox_id,
    method: reverse ? ("MAP_MARKER" as const) : ("SEARCH" as const),
    ticket: makeTicket(
      actor,
      context,
      reverse ? "MAP_MARKER" : "SEARCH",
      f.properties.mapbox_id,
      featureFingerprint(f),
      point,
    ),
  }));
}
const operationSchema = z.strictObject({
  PK: z.string(),
  SK: z.string(),
  entityType: z.literal("GEOCODING_OPERATION"),
  actorId: z.string(),
  campaignId: z.string(),
  stage: z.enum(["DISPATCHING", "RESOLVED", "COMMITTED"]),
  version: z.number().int().positive(),
  createdAt: z.iso.datetime(),
  result: permanentLocationSchema.optional(),
  organizationId: z.string().optional(),
  submissionHash: z.string().optional(),
  organizationVersion: z.number().int().positive().optional(),
});
type GeoOperation = z.infer<typeof operationSchema>;
export interface ResolvedLocation {
  location: PermanentLocation;
  operation: GeoOperation;
}
export async function resolveSubmittedLocation(
  actor: Actor,
  context: LocationContext,
  ticket: string,
  requestId: string,
): Promise<ResolvedLocation> {
  await authorizeLocation(actor, context);
  // Durable successful resolution may be reused after ticket expiry, but never after a context/identity mismatch.
  const key = `OP-${requestHash({ actor: actor.userId, context, ticket })}`;
  const existing = await managementGet(partition(), key);
  const old = existing ? operationSchema.parse(existing) : undefined;
  if (
    old &&
    (old.actorId !== actor.userId || old.campaignId !== actor.campaignId)
  )
    throw conflict();
  const selection = readTicket(ticket, actor, context, !!old);
  if (old) {
    if (old.stage === "DISPATCHING" || !old.result) throw review();
    return { location: old.result, operation: old };
  }
  const op = operationSchema.parse({
    PK: partition(),
    SK: key,
    entityType: "GEOCODING_OPERATION",
    actorId: actor.userId,
    campaignId: actor.campaignId,
    stage: "DISPATCHING",
    version: 1,
    createdAt: new Date().toISOString(),
  });
  await reserveAttempt(actor, true, [
    conditionalPut(op),
    managementAudit(
      actor,
      key,
      "LOCATION_RESOLUTION_RESERVED",
      requestId,
      op.createdAt,
    ),
  ]);
  // Once dispatch is recorded, a timeout/crash requires operator review. Never automatically repeat a paid call.
  const features = await provider(
    selection.method === "SEARCH" ? "forward" : "reverse",
    selection.method === "SEARCH"
      ? { q: selection.featureId, autocomplete: "false", limit: "10" }
      : {
          latitude: String(selection.point!.latitude),
          longitude: String(selection.point!.longitude),
          limit: "1",
        },
    true,
  );
  const matches = features.filter(
    (f) => f.properties.mapbox_id === selection.featureId,
  );
  if (matches.length !== 1) throw review();
  const f = matches[0]!;
  if (featureFingerprint(f) !== selection.previewFingerprint) throw review();
  // Marker coordinates are administrator-provided; permanent reverse result supplies the stored address.
  const location = permanentLocationSchema.parse({
    publicAddress: f.properties.full_address,
    latitude: selection.point?.latitude ?? f.geometry.coordinates[1],
    longitude: selection.point?.longitude ?? f.geometry.coordinates[0],
    provenance: {
      provider: "MAPBOX",
      permanent: true,
      method: selection.method,
      featureId: f.properties.mapbox_id,
      resolvedAt: new Date().toISOString(),
    },
  });
  const next = operationSchema.parse({
    ...op,
    stage: "RESOLVED",
    version: 2,
    result: location,
  });
  await commitTransaction(
    [
      await managementActor(actor),
      replaceVersioned(next, op.version),
      managementAudit(
        actor,
        key,
        "LOCATION_RESOLUTION_COMPLETED",
        requestId,
        new Date().toISOString(),
      ),
    ],
    { scopes: [], management: true },
  );
  return { location, operation: next };
}
export function consumeResolution(
  resolved: ResolvedLocation,
  id: string,
  version: number,
  submissionHash: string,
) {
  const op = resolved.operation;
  if (op.stage !== "RESOLVED") throw conflict();
  return replaceVersioned(
    operationSchema.parse({
      ...op,
      stage: "COMMITTED",
      version: op.version + 1,
      organizationId: id,
      organizationVersion: version,
      submissionHash,
    }),
    op.version,
  );
}
