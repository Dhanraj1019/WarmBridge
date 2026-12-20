import { readFile, writeFile, realpath } from "node:fs/promises";
import { dirname, resolve, relative, isAbsolute, sep } from "node:path";
import { parseArgs } from "node:util";
import { createInterface } from "node:readline/promises";
import {
  targetSchema,
  hash,
  ToolError,
  requireSafe,
} from "./lifecycle/contracts.js";
import { createAwsPort } from "./lifecycle/aws-port.js";
import {
  planBootstrap,
  applyBootstrap,
  validateManifest,
  verifyBootstrap,
} from "./lifecycle/bootstrap.js";
import {
  planRecovery,
  recoverLifecycle,
  recoveryManifestSchema,
} from "./lifecycle/recovery.js";
import { prepareIntegration } from "./lifecycle/integration.js";
import {
  runLocalIntegration,
  localIntegrationPlan,
} from "./lifecycle/local-integration.js";
import {
  planProvisioningRecovery,
  recoverProvisioning,
  provisioningRecoverySchema,
} from "./lifecycle/provisioning-recovery.js";

export function parseToolArgs(args: string[]) {
  const parsed = parseArgs({
    args,
    allowPositionals: true,
    strict: true,
    options: {
      target: { type: "string" },
      snapshot: { type: "string" },
      review: { type: "string" },
      manifest: { type: "string" },
      approval: { type: "string" },
      out: { type: "string" },
      operation: { type: "string" },
      evidence: { type: "string" },
      input: { type: "string" },
      "allow-service-reads": { type: "boolean", default: false },
      help: { type: "boolean", default: false },
    },
  });
  const command = parsed.positionals[0] ?? "help";
  requireSafe(
    parsed.positionals.length <= 1 &&
      [
        "help",
        "collect",
        "plan",
        "apply",
        "recover-plan",
        "recover-apply",
        "provisioning-recover-plan",
        "provisioning-recover-apply",
        "integration-prepare",
        "integration-local",
        "validate",
        "verify",
      ].includes(command),
    "UNKNOWN_COMMAND",
  );
  return { command, ...parsed.values };
}
const readJson = async (path: string | undefined) => {
  requireSafe(path, "REQUIRED_INPUT_MISSING");
  return JSON.parse(await readFile(path, "utf8")) as unknown;
};
async function savePrivate(path: string | undefined, data: unknown) {
  requireSafe(path, "OUTPUT_PATH_REQUIRED");
  const parent = await realpath(dirname(resolve(path)));
  const workspace = await realpath(resolve(__dirname, "../.."));
  const inside = relative(workspace, parent);
  requireSafe(
    inside === ".." || inside.startsWith(".." + sep) || isAbsolute(inside),
    "PRIVATE_ARTIFACT_MUST_BE_OUTSIDE_WORKSPACE",
  );
  await writeFile(
    resolve(parent, resolve(path).split(/[\\/]/).at(-1)!),
    JSON.stringify(data, null, 2) + "\n",
    { flag: "wx", mode: 0o600 },
  );
}
async function confirm(phrase: string) {
  requireSafe(
    process.stdin.isTTY && process.stdout.isTTY,
    "INTERACTIVE_CONFIRMATION_REQUIRED",
  );
  const prompt = createInterface({
    input: process.stdin,
    output: process.stdout,
  });
  try {
    requireSafe(
      (await prompt.question(`Type exactly ${phrase}\n`)) === phrase,
      "CONFIRMATION_DECLINED",
    );
  } finally {
    prompt.close();
  }
}
export async function main(args = process.argv.slice(2)) {
  const options = parseToolArgs(args);
  if (options.command === "help" || options.help) {
    console.log(
      "Lifecycle operator tooling: plan --snapshot FILE --review FILE --out PRIVATE_FILE (offline dry-run); validate --manifest FILE (offline); collect --target FILE --out PRIVATE_FILE --allow-service-reads; apply --manifest FILE --approval FILE (also resumes); verify --manifest FILE --allow-service-reads (read-only); recover-plan / provisioning-recover-plan --target FILE --operation UUID --evidence FILE --out PRIVATE_FILE --allow-service-reads; recover-apply / provisioning-recover-apply --manifest FILE --approval FILE; integration-prepare --input FILE --out PRIVATE_FILE; integration-local [--manifest FILE --target FILE] (mocked services only). No real-service integration execution command is enabled. See scripts/lifecycle/README.md.",
    );
    return;
  }
  if (options.command === "plan") {
    const m = planBootstrap(
      await readJson(options.snapshot),
      await readJson(options.review),
    );
    await savePrivate(options.out, m);
    console.log(JSON.stringify(await applyBootstrap(m, createAwsPort())));
    return;
  }
  if (options.command === "validate") {
    const validated = validateManifest(await readJson(options.manifest));
    console.log(
      JSON.stringify({
        mode: "OFFLINE_VALIDATION",
        manifestHash: validated.digest,
        guards: validated.planned.scopes.length,
        members: validated.planned.desiredMembers.length,
      }),
    );
    return;
  }
  if (options.command === "verify") {
    requireSafe(
      options["allow-service-reads"],
      "SERVICE_READS_REQUIRE_EXPLICIT_OPT_IN",
    );
    console.log(
      JSON.stringify(
        await verifyBootstrap(
          await readJson(options.manifest),
          createAwsPort(),
        ),
      ),
    );
    return;
  }
  if (options.command === "integration-local") {
    requireSafe(
      Boolean(options.manifest) === Boolean(options.target),
      "MANIFEST_AND_TARGET_REQUIRED_TOGETHER",
    );
    const plan = options.manifest
      ? await readJson(options.manifest)
      : localIntegrationPlan();
    const target = options.target
      ? targetSchema.parse(await readJson(options.target))
      : localIntegrationPlan().target;
    const result = await runLocalIntegration(plan, target);
    console.log(JSON.stringify(result));
    return;
  }
  if (options.command === "integration-prepare") {
    const input = (await readJson(options.input)) as Parameters<
      typeof prepareIntegration
    >[0];
    const plan = prepareIntegration(input);
    await savePrivate(options.out, plan);
    console.log(
      JSON.stringify({
        mode: "PREPARED_ONLY",
        planHash: hash(plan),
        cases: plan.cases.length,
      }),
    );
    return;
  }
  if (
    options.command === "collect" ||
    options.command === "recover-plan" ||
    options.command === "provisioning-recover-plan"
  ) {
    requireSafe(
      options["allow-service-reads"],
      "SERVICE_READS_REQUIRE_EXPLICIT_OPT_IN",
    );
    const target = targetSchema.parse(await readJson(options.target)),
      port = createAwsPort();
    const context = await port.inspect(target);
    if (options.command === "collect")
      await savePrivate(options.out, await port.snapshot(target));
    else {
      requireSafe(options.operation, "OPERATION_REQUIRED");
      const m =
        options.command === "provisioning-recover-plan"
          ? await planProvisioningRecovery(
              port,
              target,
              options.operation,
              await readJson(options.evidence),
            )
          : await planRecovery(
              port,
              target,
              options.operation,
              (await readJson(options.evidence)) as Parameters<
                typeof planRecovery
              >[3],
            );
      await savePrivate(options.out, m);
    }
    console.log(
      JSON.stringify({
        mode: "READ_ONLY",
        targetHash: hash(target),
        ...context,
      }),
    );
    return;
  }
  const raw = await readJson(options.manifest),
    approval = await readJson(options.approval);
  const m =
    options.command === "apply"
      ? validateManifest(raw).manifest
      : options.command === "provisioning-recover-apply"
        ? provisioningRecoverySchema.parse(raw)
        : recoveryManifestSchema.parse(raw);
  await confirm(
    `APPLY LIFECYCLE ${m.target.accountId} ${m.target.stackName} ${m.id} ${hash(m)}`,
  );
  const port = createAwsPort();
  const result =
    options.command === "apply"
      ? await applyBootstrap(m, port, approval)
      : options.command === "provisioning-recover-apply"
        ? await recoverProvisioning(m, port, approval)
        : await recoverLifecycle(m, port, approval);
  console.log(JSON.stringify(result));
}
if (require.main === module)
  main().catch((failure: unknown) => {
    console.error(
      failure instanceof ToolError
        ? failure.message
        : "Lifecycle tooling stopped; private input/provider details are not logged.",
    );
    process.exitCode = 1;
  });
