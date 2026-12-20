import { beforeEach, afterEach, describe, expect, it, vi } from "vitest";
import { mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import {
  DescribeStacksCommand,
  GetTemplateCommand,
} from "@aws-sdk/client-cloudformation";
import { DescribeTableCommand } from "@aws-sdk/client-dynamodb";
import { DescribeUserPoolCommand } from "@aws-sdk/client-cognito-identity-provider";
import { GetCallerIdentityCommand } from "@aws-sdk/client-sts";
import { TransactWriteCommand } from "@aws-sdk/lib-dynamodb";
import {
  configureLocation,
  locationOptions,
} from "../../scripts/configure-location.js";
import {
  geocodePublicAddress,
  addressHash,
} from "../../scripts/location-geocoding.js";
import type { SeedDependencies } from "../../scripts/seed-demo.js";
import {
  memoryDatabase,
  type MemoryDatabase,
} from "../helpers/memory-dynamodb.js";
import { org, campaignId } from "../helpers/allocation-fixtures.js";
const account = "123456789012",
  table = "mock-table",
  pool = "ap-south-1_TestPool",
  stamp = "2026-12-18T00:00:00.000Z";
let directory: string, db: MemoryDatabase, deps: SeedDependencies;
const args = [
  "--account-id",
  account,
  "--campaign",
  campaignId,
  "--organization",
  "centre-a",
  "--expected-version",
  "1",
  "--latitude",
  "0",
  "--longitude",
  "0",
];
beforeEach(async () => {
  directory = await mkdtemp(join(tmpdir(), "warmbridge-map-test-"));
  db = memoryDatabase();
  db.save(org());
  const send = vi.fn(async (command: unknown) => {
    if (command instanceof GetCallerIdentityCommand)
      return { Account: account, Arn: `arn:aws:iam::${account}:user/operator` };
    if (command instanceof DescribeStacksCommand)
      return {
        Stacks: [
          {
            StackName: "warmbridge-dev",
            StackId: `arn:aws:cloudformation:ap-south-1:${account}:stack/warmbridge-dev/test`,
            StackStatus: "UPDATE_COMPLETE",
            Outputs: [
              { OutputKey: "UserPoolId", OutputValue: pool },
              { OutputKey: "TableName", OutputValue: table },
              {
                OutputKey: "TableArn",
                OutputValue: `arn:aws:dynamodb:ap-south-1:${account}:table/${table}`,
              },
            ],
          },
        ],
      };
    if (command instanceof GetTemplateCommand)
      return {
        TemplateBody: JSON.stringify({
          Resources: {
            IdentityFunction: {
              Properties: {
                Environment: { Variables: { CAMPAIGN_ID: campaignId } },
              },
            },
          },
        }),
      };
    if (command instanceof DescribeUserPoolCommand)
      return {
        UserPool: {
          Id: pool,
          Arn: `arn:aws:cognito-idp:ap-south-1:${account}:userpool/${pool}`,
          AdminCreateUserConfig: { AllowAdminCreateUserOnly: true },
          MfaConfiguration: "OFF",
          LambdaConfig: {},
        },
      };
    if (command instanceof DescribeTableCommand)
      return {
        Table: {
          TableArn: `arn:aws:dynamodb:ap-south-1:${account}:table/${table}`,
          TableStatus: "ACTIVE",
          KeySchema: [
            { AttributeName: "PK", KeyType: "HASH" },
            { AttributeName: "SK", KeyType: "RANGE" },
          ],
          AttributeDefinitions: [
            { AttributeName: "PK", AttributeType: "S" },
            { AttributeName: "SK", AttributeType: "S" },
          ],
        },
      };
    throw Error("Unexpected operator dependency");
  });
  deps = {
    clients: {
      sts: { send },
      cloudformation: { send },
      cognito: { send },
      dynamodb: { send },
      document: { send: db.send },
    } as unknown as SeedDependencies["clients"],
    log: vi.fn(),
    confirm: vi.fn(async () => true),
    password: vi.fn(),
    now: () => stamp,
  };
});
afterEach(async () => {
  if (directory.startsWith(join(tmpdir(), "warmbridge-map-test-")))
    await rm(directory, { recursive: true, force: true });
  vi.unstubAllEnvs();
});
describe("operator-only organization location configuration", () => {
  it("defaults to read-only dry-run and displays zero coordinates without writing", async () => {
    await configureLocation(locationOptions(args), deps);
    expect(db.calls.some((c) => c instanceof TransactWriteCommand)).toBe(false);
    expect(deps.confirm).not.toHaveBeenCalled();
    expect(deps.log).toHaveBeenCalledWith(
      expect.stringContaining('"latitude": 0'),
    );
  });
  it("refuses to retain Mapbox provenance after a legacy coordinate-only rewrite", async () => {
    db.save(
      org("centre-a", "CENTRE", {
        locationPrivacy: "PUBLIC",
        locationSource: "MAPBOX",
        latitude: 26.9,
        longitude: 75.8,
        geocodingProvenance: {
          provider: "MAPBOX",
          permanent: true,
          method: "SEARCH",
          featureId: "synthetic-feature",
          resolvedAt: stamp,
        },
      }),
    );
    await expect(
      configureLocation(locationOptions([...args, "--apply"]), deps),
    ).rejects.toThrow("cannot preserve permanent geocoding provenance");
    expect(
      db.calls.some((command) => command instanceof TransactWriteCommand),
    ).toBe(false);
  });
  it("applies a versioned coordinate-only update with immutable operator audit after typed approval", async () => {
    await configureLocation(locationOptions([...args, "--apply"]), deps);
    expect(deps.confirm).toHaveBeenCalledWith(
      expect.stringContaining("SET LOCATION warmbridge-dev"),
    );
    expect(
      db.read({ PK: `CAMP#${campaignId}#ORG`, SK: "centre-a" }),
    ).toMatchObject({
      latitude: 0,
      longitude: 0,
      version: 2,
      name: "Synthetic centre-a",
      publicAddress: "Synthetic address",
      active: true,
    });
    expect(
      [...db.records.values()].filter((r) => r.entityType === "AUDIT")[0],
    ).toMatchObject({
      actorRole: "OPERATOR",
      action: "ORGANIZATION_LOCATION_CONFIGURED",
    });
  });
  it("does not write when operator declines", async () => {
    deps.confirm = async () => false;
    await expect(
      configureLocation(locationOptions([...args, "--apply"]), deps),
    ).rejects.toThrow();
    expect(db.calls.some((c) => c instanceof TransactWriteCommand)).toBe(false);
  });
  it("rejects inactive organizations and stale expected version", async () => {
    db.save(org("centre-a", "CENTRE", { active: false }));
    await expect(
      configureLocation(locationOptions(args), deps),
    ).rejects.toThrow();
    db.save(org("centre-a", "CENTRE", { version: 2 }));
    await expect(
      configureLocation(locationOptions(args), deps),
    ).rejects.toThrow();
  });
  it("guards organization changes at transaction commit with no audit or partial coordinates", async () => {
    db.beforeCommit = () => {
      db.save(org("centre-a", "CENTRE", { version: 2 }));
      db.beforeCommit = undefined;
    };
    await expect(
      configureLocation(locationOptions([...args, "--apply"]), deps),
    ).rejects.toThrow();
    expect([...db.records.values()].some((r) => r.entityType === "AUDIT")).toBe(
      false,
    );
    expect(
      db.read({ PK: `CAMP#${campaignId}#ORG`, SK: "centre-a" }),
    ).not.toHaveProperty("latitude");
  });
  it("requires campaign, version, organization and a complete finite pair", () => {
    for (const invalid of [
      args.filter((v) => v !== "--campaign" && v !== campaignId),
      [...args, "--latitude", "2"],
      args.slice(0, -2),
      args.map((v) => (v === "centre-a" ? "../x" : v)),
      args.map((v, i) => (i === 11 ? "Infinity" : v)),
    ])
      expect(() => locationOptions(invalid)).toThrow();
  });
  it("does not automatically geocode in the configuration path", async () => {
    const geocode = vi.fn();
    await configureLocation(locationOptions(args), deps, geocode);
    expect(geocode).not.toHaveBeenCalled();
  });
  it("requires a reviewed suggestion matching the current address before save", async () => {
    const result = join(directory, "suggestion.json");
    await writeFile(
      result,
      JSON.stringify({
        provider: "https://nominatim.openstreetmap.org/search",
        addressHash: addressHash("different address"),
        attribution: "OpenStreetMap contributors, ODbL",
        candidates: [{ latitude: 1, longitude: 2, label: "Public site" }],
      }),
    );
    const options = locationOptions([
      ...args.slice(0, 8),
      "--reviewed-result",
      result,
      "--candidate",
      "0",
    ]);
    await expect(configureLocation(options, deps)).rejects.toThrow(
      /does not match/,
    );
  });
});
describe("explicit occasional public-address geocoding", () => {
  const options = {
    address: "Approved public community hall",
    publicAddressApproved: true,
    contactUrl: "https://warmbridge.test/contact",
  };
  const response = () =>
    new Response(
      JSON.stringify([
        {
          lat: "28.6",
          lon: "77.2",
          display_name: "Approved public community hall",
        },
      ]),
      { status: 200 },
    );
  const dependencies = () => ({
    fetch: vi.fn(async () => response()) as unknown as typeof fetch,
    cacheDirectory: directory,
    now: () => 10000,
    wait: vi.fn(async (_delay: number) => {
      void _delay;
    }),
  });
  it("identifies requests, validates suggestions, attributes and caches duplicate addresses", async () => {
    const dep = dependencies();
    const first = await geocodePublicAddress(options, dep);
    const second = await geocodePublicAddress(
      { ...options, address: "  APPROVED public community hall " },
      dep,
    );
    expect(second).toEqual(first);
    expect(dep.fetch).toHaveBeenCalledTimes(1);
    expect(vi.mocked(dep.fetch).mock.calls[0]?.[1]?.headers).toMatchObject({
      "User-Agent": expect.stringContaining("WarmBridge-Operator/13"),
    });
    expect(first.candidates[0]).toMatchObject({
      latitude: 28.6,
      longitude: 77.2,
    });
  });
  it.each([
    "DEMO ONLY - synthetic address",
    "Example Road",
    "Not a real location",
  ])("refuses synthetic address %s before network", async (address) => {
    const dep = dependencies();
    await expect(
      geocodePublicAddress({ ...options, address }, dep),
    ).rejects.toThrow();
    expect(dep.fetch).not.toHaveBeenCalled();
  });
  it("refuses unapproved public disclosure before any request", async () => {
    const dep = dependencies();
    await expect(
      geocodePublicAddress({ ...options, publicAddressApproved: false }, dep),
    ).rejects.toThrow();
    expect(dep.fetch).not.toHaveBeenCalled();
  });
  it("serializes all provider requests at least 1100ms apart including across addresses", async () => {
    let clock = 10000;
    const dep = dependencies();
    dep.now = () => clock;
    dep.wait = vi.fn(async (delay: number) => {
      clock += delay;
    });
    await geocodePublicAddress(options, dep);
    await geocodePublicAddress(
      { ...options, address: "Another approved public location" },
      dep,
    );
    expect(dep.wait).toHaveBeenLastCalledWith(1100);
  });
  it("does not automatically retry provider failures", async () => {
    const dep = dependencies();
    dep.fetch = vi.fn(
      async () => new Response("Failure", { status: 429 }),
    ) as unknown as typeof fetch;
    await expect(geocodePublicAddress(options, dep)).rejects.toThrow(
      /provider failed/,
    );
    expect(dep.fetch).toHaveBeenCalledTimes(1);
  });
  it("rejects malformed, nonfinite and out-of-range provider results", async () => {
    for (const lat of ["NaN", "Infinity", "91"]) {
      const dep = dependencies();
      dep.fetch = vi.fn(
        async () =>
          new Response(
            JSON.stringify([{ lat, lon: "0", display_name: "Public site" }]),
          ),
      ) as unknown as typeof fetch;
      await expect(geocodePublicAddress(options, dep)).rejects.toThrow();
    }
  });
  it("blocks concurrent geocoding processes instead of exceeding the shared limit", async () => {
    const dep = dependencies();
    await writeFile(join(directory, "request.lock"), "busy");
    await expect(geocodePublicAddress(options, dep)).rejects.toThrow(
      /already active/,
    );
    expect(dep.fetch).not.toHaveBeenCalled();
  });
});
