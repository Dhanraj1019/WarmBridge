import { spawn } from "node:child_process";
import { resolve } from "node:path";
import { planBootstrap, validateManifest } from "./bootstrap.js";
import { integrationPlanSchema, prepareIntegration } from "./integration.js";
import { hash, requireSafe, type Target } from "./contracts.js";
export function localIntegrationPlan() {
  const target: Target = {
    accountId: "000000000000",
    region: "ap-south-1",
    campaignId: "winter-demo-2026",
    stackName: "synthetic-local-only",
    stackArn:
      "arn:aws:cloudformation:ap-south-1:000000000000:stack/synthetic-local-only/fixture",
    tableName: "synthetic-local-only",
    tableArn:
      "arn:aws:dynamodb:ap-south-1:000000000000:table/synthetic-local-only",
    poolId: "ap-south-1_LocalFixture",
  };
  return prepareIntegration({
    target,
    isolated: true,
    approvalReference: "00000000-0000-4000-8000-000000000001",
    releaseHash: hash("synthetic-local-only"),
    budgets: { maxWrites: 1000, maxProviderMutations: 0, maxSeconds: 300 },
    retentionOwner: "Local mocked run; no cloud fixtures",
  });
}

/** Deterministic, synthetic-only inventory bound to the reviewed target/prefix. */
export function integrationFixtures(raw: unknown) {
  const plan = integrationPlanSchema.parse(raw),
    p = plan.fixturePrefix;
  const at = "2026-12-20T00:00:00.000Z",
    campaignId = plan.target.campaignId;
  const organizations = (["CENTRE", "SHELTER"] as const).map((type) => ({
    PK: `CAMP#${campaignId}#ORG`,
    SK: p + type,
    entityType: "ORGANIZATION",
    id: p + type,
    campaignId,
    type,
    name: `Synthetic ${type}`,
    publicAddress: "Synthetic address only",
    active: true,
    version: 1,
    createdAt: at,
    updatedAt: at,
    latitude: 0,
    longitude: 0,
  }));
  const profiles = (
    ["CENTRE_MANAGER", "SHELTER_MANAGER", "VOLUNTEER"] as const
  ).map((role) => ({
    PK: `USER#${p}${role}`,
    SK: "PROFILE",
    entityType: "PROFILE",
    userId: p + role,
    role,
    campaignId,
    displayName: `Synthetic ${role}`,
    active: true,
    version: 1,
    createdAt: at,
    updatedAt: at,
    ...(role !== "VOLUNTEER"
      ? {
          organizationId:
            p + (role === "CENTRE_MANAGER" ? "CENTRE" : "SHELTER"),
        }
      : {}),
  }));
  const identities = profiles.map((profile) => ({
    username: profile.userId,
    sub: profile.userId,
    enabled: true,
    status: "FORCE_CHANGE_PASSWORD",
  }));
  const snapshot = {
    target: plan.target,
    capturedAt: at,
    tableComplete: true,
    poolComplete: true,
    records: [...organizations, ...profiles],
    identities,
  };
  const review = {
    bindings: identities.map((i) => ({
      sub: i.sub,
      username: i.username,
      userPoolId: plan.target.poolId,
      reviewReference: plan.approvalReference,
    })),
    exclusions: [],
  };
  const manifest = planBootstrap(snapshot, review);
  const validated = validateManifest(manifest);
  requireSafe(
    validated.planned.scopes.length === 5 &&
      validated.planned.desiredMembers.length === 3,
    "SYNTHETIC_FIXTURE_COVERAGE",
  );
  return { plan, snapshot, review, manifest };
}

/** Runs actual mocked service/tool suites, serially, without an AWS execution path. */
export async function runLocalIntegration(
  raw: unknown,
  expectedTarget: Target,
) {
  const fixture = integrationFixtures(raw);
  requireSafe(
    hash(fixture.plan.target) === hash(expectedTarget),
    "INTEGRATION_TARGET_MISMATCH",
  );
  const env: NodeJS.ProcessEnv = {
    ...process.env,
    AWS_EC2_METADATA_DISABLED: "true",
  };
  for (const name of Object.keys(env))
    if (
      /^AWS_(ACCESS_KEY|SECRET|SESSION_TOKEN|PROFILE|DEFAULT_PROFILE|CONTAINER_CREDENTIALS)/.test(
        name,
      )
    )
      delete env[name];
  const suites = [
    "operational-tooling",
    "management",
    "lifecycle-foundation",
    "lifecycle-backend",
  ].map((name) => `tests/unit/${name}.test.ts`);
  const started = Date.now();
  const result = await new Promise<{ exitCode: number; output: string }>(
    (resolveResult, reject) => {
      const child = spawn(
        process.execPath,
        [
          resolve(__dirname, "../../node_modules/vitest/vitest.mjs"),
          "run",
          "--no-file-parallelism",
          ...suites,
        ],
        {
          cwd: resolve(__dirname, "../.."),
          env,
          windowsHide: true,
          stdio: ["ignore", "pipe", "pipe"],
        },
      );
      let output = "",
        timedOut = false;
      const timer = setTimeout(
        () => {
          timedOut = true;
          child.kill();
        },
        Math.min(fixture.plan.budgets.maxSeconds, 300) * 1000,
      );
      const capture = (chunk: Buffer) => {
        if (output.length < 32768) output += chunk.toString();
      };
      child.stdout.on("data", capture);
      child.stderr.on("data", capture);
      child.on("error", (error) => {
        clearTimeout(timer);
        reject(error);
      });
      child.on("close", (code) => {
        clearTimeout(timer);
        resolveResult({ exitCode: timedOut ? 124 : (code ?? 1), output });
      });
    },
  );
  requireSafe(result.exitCode === 0, "LOCAL_INTEGRATION_SUITES_FAILED");
  return {
    mode: "LOCAL_MOCKED",
    certification: "NOT_AWS_CERTIFIED",
    planHash: hash(fixture.plan),
    fixtureHash: hash(fixture.snapshot),
    syntheticOrganizations: 2,
    syntheticUsers: 3,
    suites,
    seconds: Math.ceil((Date.now() - started) / 1000),
    resultHash: hash(result.output),
    exitCode: result.exitCode,
  };
}
