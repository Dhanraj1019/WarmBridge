import { auditSchema } from "../src/repositories/audit.repository.js";
import { randomUUID } from "node:crypto";
import { readFile, writeFile } from "node:fs/promises";
import { GetCommand, TransactWriteCommand } from "@aws-sdk/lib-dynamodb";
import { GetCallerIdentityCommand } from "@aws-sdk/client-sts";
import { z } from "zod";
import { organizationSchema } from "../src/schemas/organization.js";
import { domainIdSchema } from "../src/schemas/donation.js";
import {
  TARGET,
  parseOptions,
  inspectTarget,
  createClients,
  confirm,
  type SeedDependencies,
} from "./seed-demo.js";
import {
  addressHash,
  geocodePublicAddress,
  geocodeResultSchema,
} from "./location-geocoding.js";
export interface LocationOptions {
  accountId: string;
  campaign: string;
  organization: string;
  expectedVersion: number;
  apply: boolean;
  latitude?: number;
  longitude?: number;
  reviewedResult?: string;
  candidate?: number;
  geocode: boolean;
  publicAddressApproved: boolean;
  contactUrl?: string;
  output?: string;
}
export function locationOptions(args: readonly string[]): LocationOptions {
  const values: Record<string, string> = {};
  const flags = new Set<string>();
  const allowed = [
    "account-id",
    "campaign",
    "organization",
    "expected-version",
    "latitude",
    "longitude",
    "reviewed-result",
    "candidate",
    "contact-url",
    "output",
  ];
  for (let i = 0; i < args.length; i++) {
    const key = args[i]?.replace(/^--/, "");
    if (["apply", "geocode", "public-address-approved"].includes(key ?? "")) {
      if (flags.has(key!)) throw Error("Duplicate option.");
      flags.add(key!);
    } else if (
      key &&
      allowed.includes(key) &&
      values[key] === undefined &&
      args[i + 1] &&
      !args[i + 1]!.startsWith("--")
    )
      values[key] = args[++i]!;
    else throw Error("Unsupported, missing or duplicate argument. Use --help.");
  }
  parseOptions(["--account-id", values["account-id"] ?? ""]);
  if (
    values.campaign !== TARGET.campaign ||
    !domainIdSchema.safeParse(values.organization).success
  )
    throw Error("Explicit target campaign and organization are required.");
  const version = Number(values["expected-version"]);
  if (
    !Number.isSafeInteger(version) ||
    version < 1 ||
    version === Number.MAX_SAFE_INTEGER
  )
    throw Error("Provide the expected organization version.");
  const latitude =
      values.latitude === undefined ? undefined : Number(values.latitude),
    longitude =
      values.longitude === undefined ? undefined : Number(values.longitude);
  const geocode = flags.has("geocode"),
    reviewedResult = values["reviewed-result"];
  if (
    Number(geocode) +
      Number(!!reviewedResult) +
      Number(latitude !== undefined || longitude !== undefined) !==
    1
  )
    throw Error(
      "Choose an explicit coordinate pair, reviewed result, or occasional geocoding request.",
    );
  if (latitude !== undefined || longitude !== undefined)
    z.strictObject({
      latitude: z.number().finite().min(-90).max(90),
      longitude: z.number().finite().min(-180).max(180),
    }).parse({ latitude, longitude });
  const candidate =
    values.candidate === undefined ? undefined : Number(values.candidate);
  if (
    reviewedResult &&
    (!Number.isSafeInteger(candidate) || candidate! < 0 || candidate! > 4)
  )
    throw Error("Select a reviewed geocoding candidate index 0..4.");
  if (
    geocode &&
    (flags.has("apply") ||
      !values.output ||
      !values["contact-url"] ||
      !flags.has("public-address-approved"))
  )
    throw Error(
      "Geocoding is suggestion-only: public-address approval, contact URL and output file required; --apply is prohibited.",
    );
  return {
    accountId: values["account-id"]!,
    campaign: values.campaign!,
    organization: values.organization!,
    expectedVersion: version,
    apply: flags.has("apply"),
    latitude,
    longitude,
    reviewedResult,
    candidate,
    geocode,
    publicAddressApproved: flags.has("public-address-approved"),
    contactUrl: values["contact-url"],
    output: values.output,
  };
}
export async function configureLocation(
  options: LocationOptions,
  deps: SeedDependencies,
  geocode = geocodePublicAddress,
) {
  const target = await inspectTarget(
    { accountId: options.accountId, apply: false },
    deps,
  );
  const key = { PK: `CAMP#${options.campaign}#ORG`, SK: options.organization };
  const read = async () => {
    const row = organizationSchema.parse(
      (
        await deps.clients.document.send(
          new GetCommand({
            TableName: target.tableName,
            Key: key,
            ConsistentRead: true,
          }),
        )
      ).Item,
    );
    if (
      row.PK !== key.PK ||
      row.SK !== key.SK ||
      !row.active ||
      row.version !== options.expectedVersion
    )
      throw Error(
        "Organization inactive or version changed. Review a fresh dry-run.",
      );
    return row;
  };
  const current = await read();
  if (current.locationSource === "MAPBOX")
    throw Error(
      "Use the administrator location form to replace a Mapbox location. This legacy operator tool cannot preserve permanent geocoding provenance after a coordinate-only change.",
    );
  if (options.geocode) {
    const suggestion = await geocode({
      address: current.publicAddress,
      publicAddressApproved: options.publicAddressApproved,
      contactUrl: options.contactUrl!,
    });
    await writeFile(options.output!, JSON.stringify(suggestion, null, 2), {
      encoding: "utf8",
      flag: "wx",
    });
    deps.log(
      "Suggestions saved locally with OpenStreetMap attribution. Review the candidate coordinates and label; no AWS writes performed.",
    );
    return;
  }
  let latitude = options.latitude,
    longitude = options.longitude;
  if (options.reviewedResult) {
    const suggestion = geocodeResultSchema.parse(
      JSON.parse(await readFile(options.reviewedResult, "utf8")),
    );
    if (suggestion.addressHash !== addressHash(current.publicAddress))
      throw Error(
        "Reviewed result does not match the current organization address.",
      );
    const candidate = suggestion.candidates[options.candidate!];
    if (!candidate) throw Error("Candidate unavailable.");
    ({ latitude, longitude } = candidate);
    deps.log(
      `Reviewed suggestion: ${candidate.label}; attribution: ${suggestion.attribution}`,
    );
  }
  const next = organizationSchema.parse({
    ...current,
    latitude,
    longitude,
    version: current.version + 1,
    updatedAt: deps.now(),
  });
  deps.log(
    JSON.stringify(
      {
        mode: options.apply ? "PROPOSED APPLY" : "DRY RUN",
        stack: TARGET.stack,
        account: options.accountId,
        region: TARGET.region,
        campaign: options.campaign,
        organization: current.id,
        name: current.name,
        publicAddress: current.publicAddress,
        previous: {
          latitude: current.latitude,
          longitude: current.longitude,
          version: current.version,
        },
        proposed: { latitude, longitude, version: next.version },
      },
      null,
      2,
    ),
  );
  if (!options.apply) {
    deps.log("No AWS writes performed. Re-run with --apply only after review.");
    return;
  }
  const phrase = `SET LOCATION ${TARGET.stack} ${options.accountId} ${options.campaign} ${current.id} v${current.version}`;
  if (!(await deps.confirm(phrase)))
    throw Error("Confirmation rejected; no writes performed.");
  const refreshed = await inspectTarget(
    { accountId: options.accountId, apply: false },
    deps,
  );
  if (
    refreshed.stackId !== target.stackId ||
    refreshed.tableName !== target.tableName
  )
    throw Error("Target changed.");
  const fresh = await read();
  if (JSON.stringify(fresh) !== JSON.stringify(current))
    throw Error("Organization changed during review.");
  const identity = await deps.clients.sts.send(
    new GetCallerIdentityCommand({}),
  );
  if (identity.Account !== options.accountId || !identity.Arn)
    throw Error("Operator identity unavailable.");
  const id = randomUUID(),
    now = deps.now();
  await deps.clients.document.send(
    new TransactWriteCommand({
      TransactItems: [
        {
          Update: {
            TableName: target.tableName,
            Key: key,
            ConditionExpression:
              "#version = :version AND active = :active AND entityType = :entity AND campaignId = :campaign AND id = :id AND #type = :type AND publicAddress = :address",
            UpdateExpression:
              "SET latitude = :latitude, longitude = :longitude, #version = :nextVersion, updatedAt = :now",
            ExpressionAttributeNames: {
              "#version": "version",
              "#type": "type",
            },
            ExpressionAttributeValues: {
              ":version": current.version,
              ":active": true,
              ":entity": "ORGANIZATION",
              ":campaign": options.campaign,
              ":id": current.id,
              ":type": current.type,
              ":address": current.publicAddress,
              ":latitude": latitude,
              ":longitude": longitude,
              ":nextVersion": next.version,
              ":now": now,
            },
          },
        },
        {
          Put: {
            TableName: target.tableName,
            Item: auditSchema.parse({
              PK: `CAMP#${options.campaign}#AUDIT`,
              SK: `${now}#${id}`,
              entityType: "AUDIT",
              id,
              campaignId: options.campaign,
              actorId: identity.Arn,
              actorRole: "OPERATOR",
              action: "ORGANIZATION_LOCATION_CONFIGURED",
              entityId: current.id,
              occurredAt: now,
              requestId: id,
              metadata: {
                previousVersion: current.version,
                latitude,
                longitude,
                source: options.reviewedResult
                  ? "REVIEWED_GEOCODING"
                  : "MANUAL",
              },
            }),
            ConditionExpression:
              "attribute_not_exists(PK) AND attribute_not_exists(SK)",
          },
        },
      ],
    }),
  );
  deps.log(
    "Organization coordinates updated with immutable operator audit. Inventory, profiles and delivery records were not changed.",
  );
}
async function main() {
  if (process.argv.length === 3 && process.argv[2] === "--help") {
    console.log(
      "Operator-only: --account-id ACCOUNT --campaign winter-demo-2026 --organization ID --expected-version N [--latitude N --longitude N | --reviewed-result FILE --candidate 0 | --geocode --public-address-approved --contact-url HTTPS --output FILE] [--apply]. Dry-run by default. Use one operator workstation for Nominatim; no synthetic or confidential addresses.",
    );
    return;
  }
  const options = locationOptions(process.argv.slice(2));
  await configureLocation(options, {
    clients: createClients(),
    log: console.log,
    confirm,
    password: async () => {
      throw Error("Passwords are not used.");
    },
    now: () => new Date().toISOString(),
  });
}
if (require.main === module)
  main().catch(() => {
    console.error(
      "Location configuration stopped. Review input, target/version and provider availability. No raw provider/AWS errors are logged; reconcile uncertain writes before retrying.",
    );
    process.exitCode = 1;
  });
