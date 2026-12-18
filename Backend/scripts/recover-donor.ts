import {
  CloudFormationClient,
  DescribeStacksCommand,
  GetTemplateCommand,
} from "@aws-sdk/client-cloudformation";
import {
  CognitoIdentityProviderClient,
  AdminGetUserCommand,
} from "@aws-sdk/client-cognito-identity-provider";
import { STSClient, GetCallerIdentityCommand } from "@aws-sdk/client-sts";
import { GetCommand, type DynamoDBDocumentClient } from "@aws-sdk/lib-dynamodb";
import { createInterface } from "node:readline/promises";
import { z } from "zod";
import { createDocumentClient } from "../src/config/dynamodb.js";
import { createProfileIfAbsent } from "../src/repositories/profile.repository.js";
import {
  cognitoSubSchema,
  donorProfileFromVerifiedAttributes,
} from "../src/services/donor-registration.js";
import { parseOptions as parseTargetOptions, TARGET } from "./seed-demo.js";

interface RecoveryOptions {
  accountId: string;
  sub: string;
  apply: boolean;
}
interface RecoveryDependencies {
  sts: Pick<STSClient, "send">;
  cloudformation: Pick<CloudFormationClient, "send">;
  cognito: Pick<CognitoIdentityProviderClient, "send">;
  document: Pick<DynamoDBDocumentClient, "send">;
  confirm: (phrase: string) => Promise<boolean>;
  log: (message: string) => void;
  now: () => string;
}
export class RecoveryError extends Error {
  constructor() {
    super(
      "Donor recovery stopped. Verify the approved target, confirmed identity and missing profile; no existing account is modified.",
    );
  }
}
function requireSafe(value: unknown): asserts value {
  if (!value) throw new RecoveryError();
}

export function parseRecoveryOptions(
  args: string[],
  env: NodeJS.ProcessEnv = process.env,
): RecoveryOptions {
  const targetArgs: string[] = [];
  let sub: string | undefined;
  for (let index = 0; index < args.length; index++) {
    if (args[index] === "--sub" && sub === undefined) sub = args[++index];
    else targetArgs.push(args[index]!);
  }
  const parsed = cognitoSubSchema.safeParse(sub);
  requireSafe(parsed.success);
  return { ...parseTargetOptions(targetArgs, env), sub: parsed.data };
}

/** Restricted operator-only recovery; default is read-only and never sends email. */
export async function recoverDonor(
  options: RecoveryOptions,
  dependencies: RecoveryDependencies,
) {
  requireSafe(
    /^\d{12}$/.test(options.accountId) &&
      cognitoSubSchema.safeParse(options.sub).success,
  );
  const inspect = async () => {
    requireSafe(
      (await dependencies.sts.send(new GetCallerIdentityCommand({})))
        .Account === options.accountId,
    );
    const result = await dependencies.cloudformation.send(
      new DescribeStacksCommand({ StackName: TARGET.stack }),
    );
    const stack = result.Stacks?.[0];
    requireSafe(
      result.Stacks?.length === 1 &&
        stack?.StackName === TARGET.stack &&
        stack.StackId?.startsWith(
          `arn:aws:cloudformation:${TARGET.region}:${options.accountId}:stack/${TARGET.stack}/`,
        ) &&
        [
          "CREATE_COMPLETE",
          "UPDATE_COMPLETE",
          "UPDATE_ROLLBACK_COMPLETE",
        ].includes(stack.StackStatus ?? ""),
    );
    const outputs = new Map<string, string>();
    for (const entry of stack.Outputs ?? []) {
      requireSafe(
        entry.OutputKey && entry.OutputValue && !outputs.has(entry.OutputKey),
      );
      outputs.set(entry.OutputKey, entry.OutputValue);
    }
    const tableName = outputs.get("TableName");
    const poolId = outputs.get("UserPoolId");
    requireSafe(
      tableName &&
        poolId &&
        /^ap-south-1_[A-Za-z0-9]+$/.test(poolId) &&
        outputs.get("TableArn") ===
          `arn:aws:dynamodb:${TARGET.region}:${options.accountId}:table/${tableName}`,
    );
    const templateResult = await dependencies.cloudformation.send(
      new GetTemplateCommand({
        StackName: stack.StackId,
        TemplateStage: "Processed",
      }),
    );
    const template = z
      .object({
        Resources: z.object({
          IdentityFunction: z.object({
            Properties: z.object({
              Environment: z.object({
                Variables: z.object({
                  CAMPAIGN_ID: z.literal(TARGET.campaign),
                }),
              }),
            }),
          }),
        }),
      })
      .safeParse(JSON.parse(templateResult.TemplateBody ?? "null"));
    requireSafe(template.success);
    const user = await dependencies.cognito.send(
      new AdminGetUserCommand({ UserPoolId: poolId, Username: options.sub }),
    );
    requireSafe(
      user.Enabled === true && user.UserStatus === "CONFIRMED" && user.Username,
    );
    const attributes: Record<string, string> = {};
    for (const attribute of user.UserAttributes ?? []) {
      requireSafe(
        attribute.Name &&
          attribute.Value !== undefined &&
          attributes[attribute.Name] === undefined,
      );
      attributes[attribute.Name] = attribute.Value;
    }
    requireSafe(attributes.sub === options.sub);
    // Validates verified email and opaque sub; role/scope are never taken from attributes.
    const profile = donorProfileFromVerifiedAttributes(
      attributes,
      dependencies.now(),
      template.data.Resources.IdentityFunction.Properties.Environment.Variables
        .CAMPAIGN_ID,
    );
    const existing = await dependencies.document.send(
      new GetCommand({
        TableName: tableName,
        Key: { PK: profile.PK, SK: profile.SK },
        ConsistentRead: true,
      }),
    );
    requireSafe(existing.Item === undefined);
    return {
      profile,
      environment: { TABLE_NAME: tableName, CAMPAIGN_ID: profile.campaignId },
      poolId,
      stackId: stack.StackId,
    };
  };
  try {
    const plan = await inspect();
    if (!options.apply) {
      dependencies.log(
        "DRY RUN: confirmed, verified identity has a missing DONOR profile. No writes performed.",
      );
      return;
    }
    const phrase = `RECOVER DONOR ${TARGET.stack} ${options.accountId} ${TARGET.region}`;
    requireSafe(await dependencies.confirm(phrase));
    const fresh = await inspect();
    requireSafe(
      plan.poolId === fresh.poolId &&
        plan.environment.TABLE_NAME === fresh.environment.TABLE_NAME &&
        plan.stackId === fresh.stackId &&
        plan.profile.displayName === fresh.profile.displayName,
    );
    await createProfileIfAbsent(fresh.profile, {
      client: dependencies.document,
      environment: fresh.environment,
    });
    dependencies.log(
      "DONOR profile conditionally created or already created by a matching concurrent confirmation. Sign in and verify /me.",
    );
  } catch {
    throw new RecoveryError();
  }
}

async function main() {
  if (process.argv[2] === "--help" && process.argv.length === 3) {
    console.log(
      "Usage: npm exec -- tsx scripts/recover-donor.ts --account-id EXPECTED_ACCOUNT --sub COGNITO_SUB [--apply]. Default: read-only dry-run. No passwords or codes accepted.",
    );
    return;
  }
  const options = parseRecoveryOptions(process.argv.slice(2));
  const config = {
    region: TARGET.region,
    maxAttempts: 2,
    requestHandler: {
      connectionTimeout: 500,
      requestTimeout: 1500,
      throwOnRequestTimeout: true,
    },
  };
  await recoverDonor(options, {
    sts: new STSClient(config),
    cloudformation: new CloudFormationClient(config),
    cognito: new CognitoIdentityProviderClient(config),
    document: createDocumentClient(config),
    log: (message) => console.log(message),
    now: () => new Date().toISOString(),
    confirm: async (phrase) => {
      requireSafe(process.stdin.isTTY && process.stdout.isTTY);
      const terminal = createInterface({
        input: process.stdin,
        output: process.stdout,
      });
      try {
        return (
          (await terminal.question(`Type exactly: ${phrase}\n> `)) === phrase
        );
      } finally {
        terminal.close();
      }
    },
  });
}
if (require.main === module)
  main().catch(() => {
    console.error(new RecoveryError().message);
    process.exitCode = 1;
  });
