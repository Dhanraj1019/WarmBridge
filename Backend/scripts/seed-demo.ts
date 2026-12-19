import {
  CloudFormationClient,
  DescribeStacksCommand,
  GetTemplateCommand,
} from "@aws-sdk/client-cloudformation";
import {
  AdminCreateUserCommand,
  AdminGetUserCommand,
  AdminSetUserPasswordCommand,
  CognitoIdentityProviderClient,
  DescribeUserPoolCommand,
  ListUsersCommand,
  type AdminGetUserCommandOutput,
  type AttributeType,
  type UserPoolType,
} from "@aws-sdk/client-cognito-identity-provider";
import { DynamoDBClient, DescribeTableCommand } from "@aws-sdk/client-dynamodb";
import {
  DynamoDBDocumentClient,
  GetCommand,
  PutCommand,
  TransactWriteCommand,
} from "@aws-sdk/lib-dynamodb";
import { GetCallerIdentityCommand, STSClient } from "@aws-sdk/client-sts";
import { createInterface } from "node:readline/promises";
import { Writable } from "node:stream";
import { z } from "zod";
import {
  organizationSchema,
  type Organization,
} from "../src/schemas/organization.js";
import { userProfileSchema } from "../src/schemas/profile.js";
import type { Role, UserProfile } from "../src/types/profile.js";

export const TARGET = {
  stack: "warmbridge-dev",
  region: "ap-south-1",
  campaign: "winter-demo-2026",
} as const;

interface DemoUser {
  email: string;
  username: string;
  displayName: string;
  role: Role;
  organizationId?: string;
}

export const DEMO_USERS: readonly DemoUser[] = [
  {
    email: "donor@warmbridge.example.com",
    username: "warmbridge-demo-donor",
    displayName: "Demo donor",
    role: "DONOR",
  },
  {
    email: "centre@warmbridge.example.com",
    username: "warmbridge-demo-centre",
    displayName: "Demo centre manager",
    role: "CENTRE_MANAGER",
    organizationId: "centre-a",
  },
  {
    email: "shelter@warmbridge.example.com",
    username: "warmbridge-demo-shelter",
    displayName: "Demo shelter manager",
    role: "SHELTER_MANAGER",
    organizationId: "shelter-a",
  },
  {
    email: "volunteer@warmbridge.example.com",
    username: "warmbridge-demo-volunteer",
    displayName: "Demo volunteer",
    role: "VOLUNTEER",
  },
  {
    email: "admin@warmbridge.example.com",
    username: "warmbridge-demo-admin",
    displayName: "Demo administrator",
    role: "ADMIN",
  },
];

const DEMO_ORGANIZATIONS = [
  {
    id: "centre-a",
    type: "CENTRE",
    name: "Demo collection centre A",
    publicAddress:
      "DEMO ONLY - synthetic collection address A; not a real location",
  },
  {
    id: "shelter-a",
    type: "SHELTER",
    name: "Demo shelter A",
    publicAddress:
      "DEMO ONLY - synthetic shelter address A; not a real location",
  },
] as const;

export class SeedError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "SeedError";
  }
}

export interface SeedOptions {
  accountId: string;
  apply: boolean;
}
export interface SeedDependencies {
  clients: {
    cloudformation: Pick<CloudFormationClient, "send">;
    sts: Pick<STSClient, "send">;
    cognito: Pick<CognitoIdentityProviderClient, "send">;
    dynamodb: Pick<DynamoDBClient, "send">;
    document: Pick<DynamoDBDocumentClient, "send">;
  };
  log: (message: string) => void;
  confirm: (phrase: string) => Promise<boolean>;
  password: (email: string, repeat: boolean) => Promise<string>;
  now: () => string;
}

interface TargetContext {
  poolId: string;
  tableName: string;
  stackId: string;
  pool: UserPoolType;
  emailUsername: boolean;
}
interface UserPlan {
  demo: DemoUser;
  existing?: { sub: string; username: string };
}
interface Plan {
  organizations: { record: Organization; exists: boolean }[];
  users: UserPlan[];
}

const absent = "attribute_not_exists(PK) AND attribute_not_exists(SK)";
const optionsSchema = z.strictObject({
  accountId: z.string().regex(/^\d{12}$/),
  apply: z.boolean(),
});

export function parseOptions(
  args: readonly string[],
  env: NodeJS.ProcessEnv = process.env,
): SeedOptions {
  let accountId: string | undefined;
  let apply = false;
  for (let index = 0; index < args.length; index++) {
    if (args[index] === "--apply" && !apply) apply = true;
    else if (args[index] === "--account-id" && accountId === undefined)
      accountId = args[++index];
    else
      throw new SeedError(
        "Unsupported or duplicate argument. Use --account-id and optionally --apply; passwords are never CLI arguments.",
      );
  }
  const result = optionsSchema.safeParse({ accountId, apply });
  if (!result.success)
    throw new SeedError(
      "Provide the expected 12-digit AWS account using --account-id.",
    );
  for (const region of [env.AWS_REGION, env.AWS_DEFAULT_REGION]) {
    if (region && region !== TARGET.region)
      throw new SeedError(
        "AWS region configuration does not match ap-south-1.",
      );
  }
  if (env.CAMPAIGN_ID && env.CAMPAIGN_ID !== TARGET.campaign)
    throw new SeedError(
      "Campaign configuration does not match winter-demo-2026.",
    );
  if (
    env.AWS_ENDPOINT_URL ||
    env.AWS_ENDPOINT_URL_COGNITO_IDENTITY_PROVIDER ||
    env.AWS_ENDPOINT_URL_DYNAMODB ||
    env.AWS_ENDPOINT_URL_CLOUDFORMATION ||
    env.AWS_ENDPOINT_URL_STS
  ) {
    throw new SeedError(
      "Custom AWS service endpoints are not supported by this operator script.",
    );
  }
  return result.data;
}

function requireCondition(
  condition: unknown,
  message: string,
): asserts condition {
  if (!condition) throw new SeedError(message);
}

function attributes(
  values: AttributeType[] | undefined,
): Record<string, string> {
  const result: Record<string, string> = {};
  for (const attribute of values ?? []) {
    if (attribute.Name && attribute.Value !== undefined) {
      requireCondition(
        result[attribute.Name] === undefined,
        "Duplicate Cognito attributes require operator review.",
      );
      result[attribute.Name] = attribute.Value;
    }
  }
  return result;
}

export async function inspectTarget(
  options: SeedOptions,
  dependencies: SeedDependencies,
): Promise<TargetContext> {
  const { clients } = dependencies;
  const identity = await clients.sts.send(new GetCallerIdentityCommand({}));
  requireCondition(
    identity.Account === options.accountId,
    "AWS account mismatch; no provisioning was performed.",
  );
  const stackResult = await clients.cloudformation.send(
    new DescribeStacksCommand({ StackName: TARGET.stack }),
  );
  const stack = stackResult.Stacks?.[0];
  requireCondition(
    stackResult.Stacks?.length === 1 && stack?.StackName === TARGET.stack,
    "Unexpected CloudFormation stack.",
  );
  const prefix = `arn:aws:cloudformation:${TARGET.region}:${options.accountId}:stack/${TARGET.stack}/`;
  requireCondition(stack.StackId, "CloudFormation stack ARN is missing.");
  requireCondition(
    stack.StackId?.startsWith(prefix),
    "CloudFormation account, region or stack ARN mismatch.",
  );
  requireCondition(
    ["CREATE_COMPLETE", "UPDATE_COMPLETE", "UPDATE_ROLLBACK_COMPLETE"].includes(
      stack.StackStatus ?? "",
    ),
    "Stack is not in a stable, deployed state.",
  );
  const outputs = new Map<string, string>();
  for (const output of stack.Outputs ?? []) {
    requireCondition(
      output.OutputKey && output.OutputValue && !outputs.has(output.OutputKey),
      "Invalid or duplicate stack outputs.",
    );
    outputs.set(output.OutputKey, output.OutputValue);
  }
  const poolId = outputs.get("UserPoolId");
  const tableName = outputs.get("TableName");
  requireCondition(
    poolId && tableName,
    "The deployed stack must expose UserPoolId and TableName.",
  );

  const deployedTemplate = await clients.cloudformation.send(
    new GetTemplateCommand({
      StackName: stack.StackId,
      TemplateStage: "Processed",
    }),
  );
  // CloudFormation's processed SAM template is JSON. Reject unsupported input safely.
  const template = z
    .object({
      Resources: z.object({
        IdentityFunction: z.object({
          Properties: z.object({
            Environment: z.object({
              Variables: z.object({ CAMPAIGN_ID: z.literal(TARGET.campaign) }),
            }),
          }),
        }),
      }),
    })
    .safeParse(JSON.parse(deployedTemplate.TemplateBody ?? "null"));
  requireCondition(
    template.success,
    "Deployed IdentityFunction campaign does not match winter-demo-2026.",
  );

  const describedPool = await clients.cognito.send(
    new DescribeUserPoolCommand({ UserPoolId: poolId }),
  );
  const pool = describedPool.UserPool;
  requireCondition(
    pool?.Id === poolId &&
      pool.Arn ===
        `arn:aws:cognito-idp:${TARGET.region}:${options.accountId}:userpool/${poolId}`,
    "Cognito target ARN mismatch.",
  );
  const confirmationArn = `arn:aws:lambda:${TARGET.region}:${options.accountId}:function:${TARGET.stack}-post-confirmation`;
  const adminOnly = pool.AdminCreateUserConfig?.AllowAdminCreateUserOnly;
  requireCondition(
    adminOnly === true ||
      (adminOnly === false &&
        pool.LambdaConfig?.PostConfirmation === confirmationArn),
    "Public donor registration requires the approved post-confirmation trigger.",
  );
  requireCondition(
    pool.MfaConfiguration === "OFF" &&
      Object.entries(pool.LambdaConfig ?? {}).every(
        ([key, value]) =>
          key === "PostConfirmation" && value === confirmationArn,
      ),
    "Pool MFA or unexpected Lambda triggers require separate operator review; no messages may be triggered.",
  );
  const usernameAttributes = pool.UsernameAttributes ?? [];
  requireCondition(
    usernameAttributes.length === 0 ||
      (usernameAttributes.length === 1 && usernameAttributes[0] === "email"),
    "Unsupported pool sign-in configuration; no changes made.",
  );
  requireCondition(
    !(pool.AliasAttributes ?? []).includes("phone_number"),
    "Phone sign-in is outside the demo configuration.",
  );
  requireCondition(
    (pool.SchemaAttributes ?? []).every(
      (attribute) =>
        !attribute.Required || ["email", "sub"].includes(attribute.Name ?? ""),
    ),
    "Pool has unsupported required user attributes.",
  );
  const tableResult = await clients.dynamodb.send(
    new DescribeTableCommand({ TableName: tableName }),
  );
  const table = tableResult.Table;
  requireCondition(
    table?.TableArn ===
      `arn:aws:dynamodb:${TARGET.region}:${options.accountId}:table/${tableName}` &&
      table.TableArn === outputs.get("TableArn") &&
      table.TableStatus === "ACTIVE",
    "DynamoDB target ARN or state mismatch.",
  );
  requireCondition(
    table.KeySchema?.length === 2 &&
      table.KeySchema.some(
        (key) => key.AttributeName === "PK" && key.KeyType === "HASH",
      ) &&
      table.KeySchema.some(
        (key) => key.AttributeName === "SK" && key.KeyType === "RANGE",
      ),
    "DynamoDB key schema does not match PK/SK.",
  );
  requireCondition(
    ["PK", "SK"].every((name) =>
      table.AttributeDefinitions?.some(
        (attribute) =>
          attribute.AttributeName === name && attribute.AttributeType === "S",
      ),
    ),
    "DynamoDB key attributes must both be strings.",
  );
  return {
    poolId,
    tableName,
    pool,
    stackId: stack.StackId,
    emailUsername: usernameAttributes.includes("email"),
  };
}

function makeProfile(demo: DemoUser, sub: string, now: string): UserProfile {
  const result = userProfileSchema.safeParse({
    PK: `USER#${sub}`,
    SK: "PROFILE",
    entityType: "PROFILE",
    userId: sub,
    displayName: demo.displayName,
    role: demo.role,
    campaignId: TARGET.campaign,
    active: true,
    version: 1,
    createdAt: now,
    updatedAt: now,
    ...(demo.organizationId ? { organizationId: demo.organizationId } : {}),
  });
  requireCondition(
    result.success,
    "Generated demo profile failed schema validation.",
  );
  return result.data;
}

function verifyUser(
  user: AdminGetUserCommandOutput,
  demo: DemoUser,
  confirmed: boolean,
) {
  const values = attributes(user.UserAttributes);
  requireCondition(
    user.Username && values.sub && values.email === demo.email,
    `Cognito identity conflict for ${demo.email}; operator review required.`,
  );
  requireCondition(
    user.Enabled === true && (!confirmed || user.UserStatus === "CONFIRMED"),
    `Existing Cognito account is disabled or incomplete for ${demo.email}; no reset or reactivation is allowed.`,
  );
  requireCondition(
    values.email_verified !== "true" &&
      !values.phone_number &&
      !values.phone_number_verified,
    `Demo account recovery attributes conflict for ${demo.email}; operator review required.`,
  );
  return { sub: values.sub, username: user.Username };
}

async function existingUser(
  target: TargetContext,
  demo: DemoUser,
  dependencies: SeedDependencies,
) {
  const candidates = new Set<string>();
  let paginationToken: string | undefined;
  // Bound the exact email lookup. Never scan all users or accept ambiguous matches.
  for (let page = 0; page < 5; page++) {
    const result = await dependencies.clients.cognito.send(
      new ListUsersCommand({
        UserPoolId: target.poolId,
        Filter: `email = "${demo.email}"`,
        Limit: 2,
        PaginationToken: paginationToken,
      }),
    );
    for (const user of result.Users ?? []) {
      requireCondition(
        user.Username,
        "Cognito returned an incomplete user; operator review required.",
      );
      candidates.add(user.Username);
    }
    requireCondition(
      candidates.size <= 1,
      `Duplicate Cognito email for ${demo.email}; operator review required.`,
    );
    paginationToken = result.PaginationToken;
    if (!paginationToken) break;
  }
  requireCondition(
    !paginationToken,
    "Cognito email lookup exceeded its page limit; no writes performed.",
  );
  let direct: AdminGetUserCommandOutput | undefined;
  try {
    direct = await dependencies.clients.cognito.send(
      new AdminGetUserCommand({
        UserPoolId: target.poolId,
        Username: target.emailUsername ? demo.email : demo.username,
      }),
    );
    requireCondition(direct.Username, "Cognito returned an incomplete user.");
    candidates.add(direct.Username);
  } catch (error) {
    if (!(error instanceof Error && error.name === "UserNotFoundException"))
      throw error;
  }
  requireCondition(
    candidates.size <= 1,
    `Conflicting Cognito usernames for ${demo.email}; operator review required.`,
  );
  const username = [...candidates][0];
  if (!username) return undefined;
  const user =
    direct?.Username === username
      ? direct
      : await dependencies.clients.cognito.send(
          new AdminGetUserCommand({
            UserPoolId: target.poolId,
            Username: username,
          }),
        );
  return verifyUser(user, demo, true);
}

async function readOrganization(
  target: TargetContext,
  id: string,
  dependencies: SeedDependencies,
) {
  const result = await dependencies.clients.document.send(
    new GetCommand({
      TableName: target.tableName,
      Key: { PK: `CAMP#${TARGET.campaign}#ORG`, SK: id },
      ConsistentRead: true,
    }),
  );
  if (result.Item === undefined) return undefined;
  const parsed = organizationSchema.safeParse(result.Item);
  requireCondition(
    parsed.success,
    `Malformed organization ${id}; operator review required.`,
  );
  return parsed.data;
}

async function inspectPlan(
  target: TargetContext,
  dependencies: SeedDependencies,
): Promise<Plan> {
  const organizations: Plan["organizations"] = [];
  for (const demo of DEMO_ORGANIZATIONS) {
    const now = dependencies.now();
    const record = organizationSchema.parse({
      ...demo,
      PK: `CAMP#${TARGET.campaign}#ORG`,
      SK: demo.id,
      entityType: "ORGANIZATION",
      campaignId: TARGET.campaign,
      active: true,
      version: 1,
      createdAt: now,
      updatedAt: now,
    });
    const current = await readOrganization(target, demo.id, dependencies);
    if (current) {
      requireCondition(
        current.active &&
          current.campaignId === TARGET.campaign &&
          current.id === demo.id &&
          current.type === demo.type &&
          current.name === demo.name &&
          current.publicAddress === demo.publicAddress,
        `Organization conflict for ${demo.id}; existing record will not be overwritten or reactivated.`,
      );
    }
    organizations.push({
      record: current ?? record,
      exists: current !== undefined,
    });
  }
  const users: UserPlan[] = [];
  for (const demo of DEMO_USERS) {
    // Validate every role and organization assignment before any writes.
    makeProfile(demo, "validation-only-sub", dependencies.now());
    const existing = await existingUser(target, demo, dependencies);
    if (existing) {
      const result = await dependencies.clients.document.send(
        new GetCommand({
          TableName: target.tableName,
          Key: { PK: `USER#${existing.sub}`, SK: "PROFILE" },
          ConsistentRead: true,
        }),
      );
      requireCondition(
        result.Item !== undefined,
        `Existing Cognito account ${demo.email} has no matching profile. Operator-reviewed recovery is required; this script will not adopt it or reset its password.`,
      );
      const parsed = userProfileSchema.safeParse(result.Item);
      const value = parsed.success ? parsed.data : undefined;
      requireCondition(
        value &&
          value.PK === `USER#${existing.sub}` &&
          value.userId === existing.sub &&
          value.campaignId === TARGET.campaign &&
          value.role === demo.role &&
          value.organizationId === demo.organizationId &&
          value.displayName === demo.displayName &&
          value.active,
        `Profile conflict for ${demo.email}; role, assignment and active state will not be changed.`,
      );
      if (demo.organizationId)
        requireCondition(
          organizations.some(
            (organization) =>
              organization.exists &&
              organization.record.id === demo.organizationId,
          ),
          `Existing manager ${demo.email} references a missing organization; operator review required.`,
        );
    }
    users.push({ demo, ...(existing ? { existing } : {}) });
  }
  return { organizations, users };
}

export function validatePassword(
  password: string,
  minimumLength: number,
): boolean {
  return (
    password.length >= Math.max(16, minimumLength) &&
    password.length <= 256 &&
    !/\s/.test(password) &&
    /[a-z]/.test(password) &&
    /[A-Z]/.test(password) &&
    /[0-9]/.test(password) &&
    /[^A-Za-z0-9\s]/.test(password)
  );
}

function planSignature(plan: Plan): string {
  return JSON.stringify({
    organizations: plan.organizations.map(({ record, exists }) => ({
      id: record.id,
      version: record.version,
      exists,
    })),
    users: plan.users.map(({ demo, existing }) => ({
      email: demo.email,
      existing,
    })),
  });
}

async function provisionProfile(
  target: TargetContext,
  record: UserProfile,
  dependencies: SeedDependencies,
) {
  const put = {
    TableName: target.tableName,
    Item: record,
    ConditionExpression: absent,
  };
  if (!record.organizationId) {
    await dependencies.clients.document.send(new PutCommand(put));
    return;
  }
  const organization = await readOrganization(
    target,
    record.organizationId,
    dependencies,
  );
  const type = record.role === "CENTRE_MANAGER" ? "CENTRE" : "SHELTER";
  requireCondition(
    organization?.active &&
      organization.type === type &&
      organization.campaignId === TARGET.campaign,
    "Manager organization is missing or changed; operator review required.",
  );
  await dependencies.clients.document.send(
    new TransactWriteCommand({
      TransactItems: [
        {
          ConditionCheck: {
            TableName: target.tableName,
            Key: { PK: organization.PK, SK: organization.SK },
            ConditionExpression:
              "#active = :active AND #type = :type AND campaignId = :campaign AND #version = :version",
            ExpressionAttributeNames: {
              "#active": "active",
              "#type": "type",
              "#version": "version",
            },
            ExpressionAttributeValues: {
              ":active": true,
              ":type": type,
              ":campaign": TARGET.campaign,
              ":version": organization.version,
            },
          },
        },
        { Put: put },
      ],
    }),
  );
}

export async function seedDemo(
  options: SeedOptions,
  dependencies: SeedDependencies,
): Promise<void> {
  requireCondition(
    optionsSchema.safeParse(options).success,
    "Invalid target options.",
  );
  const secrets = new Map<string, string>();
  try {
    const target = await inspectTarget(options, dependencies);
    const plan = await inspectPlan(target, dependencies);
    dependencies.log(
      `${options.apply ? "APPLY requested" : "DRY RUN"}: account ${options.accountId}, ${TARGET.region}, ${TARGET.stack}, ${TARGET.campaign}`,
    );
    for (const organization of plan.organizations)
      dependencies.log(
        `${organization.exists ? "SKIP" : "CREATE"} organization ${organization.record.id}`,
      );
    for (const { demo, existing } of plan.users)
      dependencies.log(
        `${existing ? "SKIP" : "CREATE"} ${demo.email}: ${demo.role}${demo.organizationId ? ` / ${demo.organizationId}` : ""}`,
      );
    if (!options.apply) {
      dependencies.log(
        "Dry run complete: no writes or password prompts performed.",
      );
      return;
    }
    const pending = plan.users.filter((user) => !user.existing);
    if (
      pending.length === 0 &&
      plan.organizations.every((organization) => organization.exists)
    ) {
      dependencies.log("All demo records already match; no writes performed.");
      return;
    }
    const phrase = `APPLY ${TARGET.stack} ${options.accountId} ${TARGET.region} ${TARGET.campaign}`;
    requireCondition(
      await dependencies.confirm(phrase),
      "Operator confirmation did not match; no writes performed.",
    );
    for (const { demo } of pending) {
      const password = await dependencies.password(demo.email, false);
      const repeated = await dependencies.password(demo.email, true);
      requireCondition(
        password === repeated &&
          validatePassword(
            password,
            target.pool.Policies?.PasswordPolicy?.MinimumLength ?? 12,
          ),
        "Passwords must match, be unique, contain at least 16 characters (or the pool minimum), and include uppercase, lowercase, numbers and symbols with no whitespace. No writes performed.",
      );
      requireCondition(
        ![...secrets.values()].includes(password),
        "Each new account requires a different password. No writes performed.",
      );
      secrets.set(demo.email, password);
    }
    const refreshedTarget = await inspectTarget(options, dependencies);
    requireCondition(
      refreshedTarget.stackId === target.stackId &&
        refreshedTarget.poolId === target.poolId &&
        refreshedTarget.tableName === target.tableName &&
        JSON.stringify(refreshedTarget.pool) === JSON.stringify(target.pool),
      "AWS target changed during confirmation; rerun dry-run.",
    );
    const refreshedPlan = await inspectPlan(refreshedTarget, dependencies);
    requireCondition(
      planSignature(refreshedPlan) === planSignature(plan),
      "Provisioning plan changed during confirmation; rerun dry-run.",
    );
    for (const { record, exists } of refreshedPlan.organizations) {
      if (exists) continue;
      try {
        await dependencies.clients.document.send(
          new PutCommand({
            TableName: target.tableName,
            Item: record,
            ConditionExpression: absent,
          }),
        );
        dependencies.log(`Created organization ${record.id}.`);
      } catch {
        throw new SeedError(
          `Organization write stopped at ${record.id}. Earlier successful writes remain; inspect the conditional-write conflict or dependency failure before recovery. No records were overwritten or deleted.`,
        );
      }
    }
    for (const { demo, existing } of refreshedPlan.users) {
      if (existing) continue;
      let stage = "Cognito creation (outcome may be unknown)";
      try {
        const password = secrets.get(demo.email);
        requireCondition(password, "A locally collected password is missing.");
        const created = await dependencies.clients.cognito.send(
          new AdminCreateUserCommand({
            UserPoolId: target.poolId,
            Username: target.emailUsername ? demo.email : demo.username,
            MessageAction: "SUPPRESS",
            DesiredDeliveryMediums: ["EMAIL"],
            ForceAliasCreation: false,
            TemporaryPassword: password,
            UserAttributes: [
              { Name: "email", Value: demo.email },
              { Name: "email_verified", Value: "false" },
            ],
          }),
        );
        requireCondition(
          created.User?.Username,
          "Cognito creation did not return a canonical username.",
        );
        const createdSub = attributes(created.User.Attributes).sub;
        requireCondition(
          createdSub,
          "Cognito creation did not return an immutable sub.",
        );
        dependencies.log(`Created Cognito account ${demo.email}.`);
        stage = "new Cognito identity verification";
        const beforePassword = await dependencies.clients.cognito.send(
          new AdminGetUserCommand({
            UserPoolId: target.poolId,
            Username: createdSub,
          }),
        );
        const newUser = verifyUser(beforePassword, demo, false);
        requireCondition(
          beforePassword.UserStatus === "FORCE_CHANGE_PASSWORD" &&
            newUser.sub === createdSub &&
            newUser.username === created.User.Username,
          "New Cognito identity changed; operator review required.",
        );
        stage = "permanent password setup";
        await dependencies.clients.cognito.send(
          new AdminSetUserPasswordCommand({
            UserPoolId: target.poolId,
            Username: createdSub,
            Password: password,
            Permanent: true,
          }),
        );
        secrets.delete(demo.email);
        stage = "Cognito identity verification";
        const current = await dependencies.clients.cognito.send(
          new AdminGetUserCommand({
            UserPoolId: target.poolId,
            Username: createdSub,
          }),
        );
        const user = verifyUser(current, demo, true);
        requireCondition(
          user.sub === createdSub,
          "New Cognito sub changed; operator review required.",
        );
        stage = "conditional DynamoDB profile creation";
        await provisionProfile(
          target,
          makeProfile(demo, user.sub, dependencies.now()),
          dependencies,
        );
        dependencies.log(
          `Provisioned ${demo.email} as ${demo.role}; sign-in identifier: ${target.emailUsername ? demo.email : user.username}.`,
        );
      } catch {
        throw new SeedError(
          `Provisioning stopped for ${demo.email} during ${stage}. Earlier successful changes remain. Do not reset passwords or retry apply blindly: run dry-run, inspect Cognito and USER#<sub>/PROFILE, and perform separately reviewed recovery. No automatic cleanup was attempted.`,
        );
      }
    }
    dependencies.log(
      "Demo provisioning complete. No inventory, donations, requirements or deliveries were seeded.",
    );
  } catch (error) {
    if (error instanceof SeedError) throw error;
    throw new SeedError(
      "Read-only preflight failed. Check operator permissions, deployed target settings and record schemas; raw AWS errors are intentionally not logged.",
    );
  } finally {
    secrets.clear();
  }
}

export function createClients(): SeedDependencies["clients"] {
  // Operator credential provider chain only. Ignore endpoint overrides from shared config.
  const options = { region: TARGET.region, ignoreConfiguredEndpointUrls: true };
  return {
    cloudformation: new CloudFormationClient(options),
    sts: new STSClient(options),
    cognito: new CognitoIdentityProviderClient({ ...options, maxAttempts: 1 }),
    dynamodb: new DynamoDBClient(options),
    document: DynamoDBDocumentClient.from(new DynamoDBClient(options), {
      marshallOptions: { removeUndefinedValues: true },
    }),
  };
}

export async function confirm(phrase: string): Promise<boolean> {
  requireCondition(
    process.stdin.isTTY && process.stdout.isTTY,
    "Apply requires an interactive local terminal.",
  );
  const readline = createInterface({
    input: process.stdin,
    output: process.stdout,
  });
  const cancellation = new AbortController();
  readline.on("SIGINT", () => cancellation.abort());
  readline.on("close", () => cancellation.abort());
  try {
    return (
      (await readline.question(`Type exactly: ${phrase}\n> `, {
        signal: cancellation.signal,
      })) === phrase
    );
  } catch {
    throw new SeedError(
      "Operator cancelled confirmation; no writes performed.",
    );
  } finally {
    readline.close();
  }
}

async function hiddenPassword(email: string, repeat: boolean): Promise<string> {
  requireCondition(
    process.stdin.isTTY && process.stdout.isTTY,
    "Password collection requires an interactive local terminal.",
  );
  // A muted readline output suppresses terminal echo and redraws, including pasted input.
  const muted = new Writable({
    write(_chunk, _encoding, callback) {
      callback();
    },
  });
  const readline = createInterface({
    input: process.stdin,
    output: muted,
    terminal: true,
  });
  const cancellation = new AbortController();
  readline.on("SIGINT", () => cancellation.abort());
  readline.on("close", () => cancellation.abort());
  process.stdout.write(
    `${repeat ? "Repeat password" : "Password"} for ${email} (hidden): `,
  );
  try {
    return await readline.question("", { signal: cancellation.signal });
  } catch {
    throw new SeedError(
      "Operator cancelled password entry; no writes performed.",
    );
  } finally {
    readline.close();
    muted.end();
    process.stdout.write("\n");
  }
}

async function main() {
  if (process.argv.length === 3 && process.argv[2] === "--help") {
    console.log(
      "Usage: npm run seed:demo -- --account-id EXPECTED_12_DIGIT_ACCOUNT [--apply]\nDefault: read-only dry-run. Apply requires typed confirmation and unique hidden passwords. Uses AWS_PROFILE/standard SDK credentials; never pass passwords as arguments.",
    );
    return;
  }
  const options = parseOptions(process.argv.slice(2));
  await seedDemo(options, {
    clients: createClients(),
    log: (message) => console.log(message),
    confirm,
    password: hiddenPassword,
    now: () => new Date().toISOString(),
  });
}

if (require.main === module) {
  main().catch((error: unknown) => {
    console.error(
      error instanceof SeedError
        ? error.message
        : "Demo provisioning stopped; raw error details are not logged.",
    );
    process.exitCode = 1;
  });
}
