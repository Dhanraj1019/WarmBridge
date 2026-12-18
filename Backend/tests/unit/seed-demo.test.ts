import {
  DescribeStacksCommand,
  GetTemplateCommand,
} from "@aws-sdk/client-cloudformation";
import {
  AdminCreateUserCommand,
  AdminGetUserCommand,
  AdminSetUserPasswordCommand,
  DescribeUserPoolCommand,
  ListUsersCommand,
  type AdminGetUserCommandOutput,
  type UserPoolType,
} from "@aws-sdk/client-cognito-identity-provider";
import { DescribeTableCommand } from "@aws-sdk/client-dynamodb";
import {
  GetCommand,
  PutCommand,
  TransactWriteCommand,
} from "@aws-sdk/lib-dynamodb";
import { GetCallerIdentityCommand } from "@aws-sdk/client-sts";
import { describe, expect, it, vi } from "vitest";
import {
  DEMO_USERS,
  TARGET,
  parseOptions,
  seedDemo,
  validatePassword,
  type SeedDependencies,
} from "../../scripts/seed-demo.js";
import { userProfileSchema } from "../../src/schemas/profile.js";

const accountId = "123456789012";
const poolId = "ap-south-1_TestPool";
const tableName = "unit-test-demo-table";
const tableArn = `arn:aws:dynamodb:ap-south-1:${accountId}:table/${tableName}`;
const stackId = `arn:aws:cloudformation:ap-south-1:${accountId}:stack/warmbridge-dev/unit-test`;
const now = "2026-12-17T08:00:00.000Z";
const key = (value: Record<string, unknown>) => `${value.PK}|${value.SK}`;
const passwordFor = (email: string) =>
  `TestOnly_${email.split("@")[0]}_92-Unique!`;

function fixture() {
  const items = new Map<string, Record<string, unknown>>();
  const users = new Map<string, AdminGetUserCommandOutput>();
  const logs: string[] = [];
  const pool: UserPoolType = {
    Id: poolId,
    Arn: `arn:aws:cognito-idp:ap-south-1:${accountId}:userpool/${poolId}`,
    AdminCreateUserConfig: { AllowAdminCreateUserOnly: true },
    MfaConfiguration: "OFF",
    LambdaConfig: {},
    UsernameAttributes: ["email"],
    SchemaAttributes: [{ Name: "email", Required: true }],
    Policies: { PasswordPolicy: { MinimumLength: 12 } },
  };
  const stack = {
    StackName: TARGET.stack,
    StackId: stackId,
    StackStatus: "UPDATE_COMPLETE",
    Outputs: [
      { OutputKey: "UserPoolId", OutputValue: poolId },
      { OutputKey: "TableName", OutputValue: tableName },
      { OutputKey: "TableArn", OutputValue: tableArn },
    ],
  };
  let actualAccount = accountId;
  let campaign: string = TARGET.campaign;
  const template = () =>
    JSON.stringify({
      Resources: {
        IdentityFunction: {
          Properties: { Environment: { Variables: { CAMPAIGN_ID: campaign } } },
        },
      },
    });
  const sts = vi.fn(async (command: unknown) => {
    if (!(command instanceof GetCallerIdentityCommand))
      throw new Error("Unexpected STS command");
    return { Account: actualAccount, $metadata: {} };
  });
  const cloudformation = vi.fn(async (command: unknown) => {
    if (command instanceof DescribeStacksCommand)
      return { Stacks: [stack], $metadata: {} };
    if (command instanceof GetTemplateCommand)
      return { TemplateBody: template(), $metadata: {} };
    throw new Error("Unexpected CloudFormation command");
  });
  const dynamodb = vi.fn(async (command: unknown) => {
    if (!(command instanceof DescribeTableCommand))
      throw new Error("Unexpected DynamoDB command");
    return {
      Table: {
        TableArn: tableArn,
        TableStatus: "ACTIVE",
        AttributeDefinitions: [
          { AttributeName: "PK", AttributeType: "S" },
          { AttributeName: "SK", AttributeType: "S" },
        ],
        KeySchema: [
          { AttributeName: "PK", KeyType: "HASH" },
          { AttributeName: "SK", KeyType: "RANGE" },
        ],
      },
      $metadata: {},
    };
  });
  const cognito = vi.fn(async (command: unknown): Promise<unknown> => {
    if (command instanceof DescribeUserPoolCommand)
      return { UserPool: pool, $metadata: {} };
    if (command instanceof ListUsersCommand) {
      const email = command.input.Filter?.match(/^email = "([^"]+)"$/)?.[1];
      return {
        Users: [...users.values()]
          .filter((user) =>
            user.UserAttributes?.some(
              (attribute) =>
                attribute.Name === "email" && attribute.Value === email,
            ),
          )
          .map((user) => ({ Username: user.Username })),
        $metadata: {},
      };
    }
    if (command instanceof AdminGetUserCommand) {
      const user = [...users.values()].find(
        (candidate) =>
          candidate.Username === command.input.Username ||
          candidate.UserAttributes?.some(
            (attribute) =>
              attribute.Name === "sub" &&
              attribute.Value === command.input.Username,
          ) ||
          (pool.UsernameAttributes?.includes("email") &&
            candidate.UserAttributes?.some(
              (attribute) =>
                attribute.Name === "email" &&
                attribute.Value === command.input.Username,
            )),
      );
      if (!user)
        throw Object.assign(new Error("not found"), {
          name: "UserNotFoundException",
        });
      return user;
    }
    if (command instanceof AdminCreateUserCommand) {
      const email =
        command.input.UserAttributes?.find(
          (attribute) => attribute.Name === "email",
        )?.Value ?? "";
      const local = email.split("@")[0];
      const username = pool.UsernameAttributes?.includes("email")
        ? `canonical-${local}`
        : command.input.Username!;
      const user: AdminGetUserCommandOutput = {
        Username: username,
        Enabled: true,
        UserStatus: "FORCE_CHANGE_PASSWORD",
        UserAttributes: [
          { Name: "email", Value: email },
          { Name: "email_verified", Value: "false" },
          { Name: "sub", Value: `real-sub-${local}` },
        ],
        $metadata: {},
      };
      users.set(username, user);
      return {
        User: { Username: username, Attributes: user.UserAttributes },
        $metadata: {},
      };
    }
    if (command instanceof AdminSetUserPasswordCommand) {
      const user = [...users.values()].find((candidate) =>
        candidate.UserAttributes?.some(
          (attribute) =>
            attribute.Name === "sub" &&
            attribute.Value === command.input.Username,
        ),
      );
      user!.UserStatus = "CONFIRMED";
      return { $metadata: {} };
    }
    throw new Error("Unexpected Cognito command");
  });
  const document = vi.fn(async (command: unknown): Promise<unknown> => {
    if (command instanceof GetCommand)
      return { Item: items.get(key(command.input.Key!)), $metadata: {} };
    if (command instanceof PutCommand) {
      if (items.has(key(command.input.Item!)))
        throw Object.assign(new Error("conditional failure"), {
          name: "ConditionalCheckFailedException",
        });
      items.set(key(command.input.Item!), structuredClone(command.input.Item!));
      return { $metadata: {} };
    }
    if (command instanceof TransactWriteCommand) {
      for (const entry of command.input.TransactItems ?? []) {
        if (entry.ConditionCheck) {
          const organization = items.get(key(entry.ConditionCheck.Key!));
          if (
            !organization?.active ||
            organization.version !==
              entry.ConditionCheck.ExpressionAttributeValues?.[":version"]
          )
            throw new Error("organization changed");
        }
        if (entry.Put && items.has(key(entry.Put.Item!)))
          throw new Error("profile exists");
      }
      for (const entry of command.input.TransactItems ?? [])
        if (entry.Put)
          items.set(key(entry.Put.Item!), structuredClone(entry.Put.Item!));
      return { $metadata: {} };
    }
    throw new Error("Unexpected document command");
  });
  const confirm = vi.fn(async (_phrase: string) => true);
  const password = vi.fn(async (email: string, _repeat: boolean) =>
    passwordFor(email),
  );
  const dependencies: SeedDependencies = {
    clients: {
      sts: { send: sts },
      cloudformation: { send: cloudformation },
      dynamodb: { send: dynamodb },
      cognito: { send: cognito },
      document: { send: document },
    } as unknown as SeedDependencies["clients"],
    log: (message) => logs.push(message),
    confirm,
    password,
    now: () => now,
  };
  const writes = () =>
    [...document.mock.calls, ...cognito.mock.calls]
      .map(([command]) => command)
      .filter(
        (command) =>
          command instanceof PutCommand ||
          command instanceof TransactWriteCommand ||
          command instanceof AdminCreateUserCommand ||
          command instanceof AdminSetUserPasswordCommand,
      );
  return {
    dependencies,
    items,
    users,
    logs,
    pool,
    stack,
    sts,
    cognito,
    document,
    confirm,
    password,
    writes,
    setAccount: (value: string) => {
      actualAccount = value;
    },
    setCampaign: (value: string) => {
      campaign = value;
    },
  };
}

const dry = { accountId, apply: false };
const apply = { accountId, apply: true };

describe("operator target and dry-run safety", () => {
  it("allows approved public-donor signup while preserving read-only demo preflight", async () => {
    const f = fixture();
    f.pool.AdminCreateUserConfig = { AllowAdminCreateUserOnly: false };
    f.pool.LambdaConfig = {
      PostConfirmation: `arn:aws:lambda:ap-south-1:${accountId}:function:warmbridge-dev-post-confirmation`,
    };
    await seedDemo(dry, f.dependencies);
    expect(f.writes()).toEqual([]);
    expect(f.password).not.toHaveBeenCalled();
  });

  it("never promotes a public donor that occupies a privileged demo email", async () => {
    const f = fixture();
    f.pool.AdminCreateUserConfig = { AllowAdminCreateUserOnly: false };
    f.pool.LambdaConfig = {
      PostConfirmation: `arn:aws:lambda:ap-south-1:${accountId}:function:warmbridge-dev-post-confirmation`,
    };
    f.users.set("public-donor", {
      Username: "public-donor",
      Enabled: true,
      UserStatus: "CONFIRMED",
      $metadata: {},
      UserAttributes: [
        { Name: "sub", Value: "public-donor-sub" },
        { Name: "email", Value: "admin@warmbridge.example.com" },
        { Name: "email_verified", Value: "true" },
      ],
    });
    f.items.set("USER#public-donor-sub|PROFILE", {
      role: "DONOR",
      active: true,
    });
    await expect(seedDemo(apply, f.dependencies)).rejects.toThrow(
      /conflict|review/i,
    );
    expect(f.writes()).toEqual([]);
    expect(f.password).not.toHaveBeenCalled();
    expect(f.items.get("USER#public-donor-sub|PROFILE")).toEqual({
      role: "DONOR",
      active: true,
    });
  });

  it.each(["missing", "wrong-account", "unexpected-trigger"])(
    "rejects unsafe hybrid signup: %s",
    async (kind) => {
      const f = fixture();
      f.pool.AdminCreateUserConfig = { AllowAdminCreateUserOnly: false };
      f.pool.LambdaConfig =
        kind === "missing"
          ? {}
          : {
              PostConfirmation: `arn:aws:lambda:ap-south-1:${kind === "wrong-account" ? "999999999999" : accountId}:function:warmbridge-dev-post-confirmation`,
              ...(kind === "unexpected-trigger"
                ? { PreSignUp: "unapproved" }
                : {}),
            };
      await expect(seedDemo(apply, f.dependencies)).rejects.toThrow();
      expect(f.writes()).toEqual([]);
    },
  );
  it("defaults to dry-run and rejects unsupported arguments, wrong region and campaign", () => {
    expect(parseOptions(["--account-id", accountId], {})).toEqual(dry);
    expect(parseOptions(["--apply", "--account-id", accountId], {})).toEqual(
      apply,
    );
    for (const args of [
      [],
      ["--account-id", "bad"],
      ["--password", "do-not-echo"],
      ["--account-id", accountId, "--apply", "--apply"],
    ])
      expect(() => parseOptions(args, {})).toThrow();
    expect(() =>
      parseOptions(["--account-id", accountId], { AWS_REGION: "us-east-1" }),
    ).toThrow(/region/);
    expect(() =>
      parseOptions(["--account-id", accountId], { CAMPAIGN_ID: "other" }),
    ).toThrow(/Campaign/);
    expect(() =>
      parseOptions(["--account-id", accountId], {
        AWS_ENDPOINT_URL: "https://example.test",
      }),
    ).toThrow(/endpoints/);
  });

  it("performs only bounded reads and never prompts for passwords in dry-run", async () => {
    const f = fixture();
    await seedDemo(dry, f.dependencies);
    expect(f.writes()).toEqual([]);
    expect(f.confirm).not.toHaveBeenCalled();
    expect(f.password).not.toHaveBeenCalled();
    expect(f.logs.join("\n")).toContain("DRY RUN");
    expect(f.logs.join("\n")).toContain(
      "CREATE admin@warmbridge.example.com: ADMIN",
    );
    const reads = f.document.mock.calls.map(([command]) => command);
    expect(
      reads.every(
        (command) =>
          command instanceof GetCommand && command.input.ConsistentRead,
      ),
    ).toBe(true);
  });

  it.each([
    "account",
    "stack",
    "region",
    "campaign",
    "output",
    "trigger",
    "phone",
  ])("blocks invalid %s configuration before writes", async (kind) => {
    const f = fixture();
    if (kind === "account") f.setAccount("999999999999");
    if (kind === "stack")
      f.stack.StackName = "other-stack" as typeof TARGET.stack;
    if (kind === "region")
      f.stack.StackId = stackId.replace("ap-south-1", "us-east-1");
    if (kind === "campaign") f.setCampaign("other-campaign");
    if (kind === "output") f.stack.Outputs = [];
    if (kind === "trigger")
      f.pool.LambdaConfig = { PreSignUp: "unexpected-trigger" };
    if (kind === "phone") f.pool.UsernameAttributes = ["phone_number"];
    await expect(seedDemo(apply, f.dependencies)).rejects.toThrow();
    expect(f.writes()).toEqual([]);
    expect(f.confirm).not.toHaveBeenCalled();
  });

  it("requires exact operator confirmation before collecting passwords or writing", async () => {
    const f = fixture();
    f.confirm.mockResolvedValue(false);
    await expect(seedDemo(apply, f.dependencies)).rejects.toThrow(
      /confirmation/,
    );
    expect(f.confirm).toHaveBeenCalledWith(
      `APPLY warmbridge-dev ${accountId} ap-south-1 winter-demo-2026`,
    );
    expect(f.password).not.toHaveBeenCalled();
    expect(f.writes()).toEqual([]);
  });

  it("rejects duplicate, weak, or mismatched passwords before any writes", async () => {
    for (const kind of ["duplicate", "weak", "mismatch"]) {
      const f = fixture();
      f.password.mockImplementation(async (email, repeat) =>
        kind === "duplicate"
          ? "TestOnly_Same_92-Unique!"
          : kind === "weak"
            ? "weak"
            : passwordFor(email) + (repeat ? "different" : ""),
      );
      await expect(seedDemo(apply, f.dependencies)).rejects.toThrow(
        /password/i,
      );
      expect(f.writes()).toEqual([]);
    }
    expect(validatePassword("TestOnly_Demo_92-Unique!", 30)).toBe(false);
  });
});

describe("demo account and record provisioning", () => {
  it("stops before writes if the target changes while passwords are collected", async () => {
    const f = fixture();
    f.password.mockImplementation(async (email) => {
      f.setCampaign("other-campaign");
      return passwordFor(email);
    });
    await expect(seedDemo(apply, f.dependencies)).rejects.toThrow(/campaign/);
    expect(f.writes()).toEqual([]);
  });

  it("rejects ambiguous existing email matches during preflight", async () => {
    const f = fixture();
    const send = f.cognito.getMockImplementation()!;
    f.cognito.mockImplementation(async (command) => {
      if (command instanceof ListUsersCommand)
        return {
          Users: [{ Username: "duplicate-a" }, { Username: "duplicate-b" }],
          $metadata: {},
        };
      return send(command);
    });
    await expect(seedDemo(apply, f.dependencies)).rejects.toThrow(
      /Duplicate Cognito email/,
    );
    expect(f.writes()).toEqual([]);
  });

  it("does not create accounts when an organization conditional write fails", async () => {
    const f = fixture();
    f.document.mockImplementation(async (command) => {
      if (command instanceof GetCommand) return { $metadata: {} };
      throw Object.assign(new Error("conflict"), {
        name: "ConditionalCheckFailedException",
      });
    });
    await expect(seedDemo(apply, f.dependencies)).rejects.toThrow(
      /Organization write stopped/,
    );
    expect(f.users.size).toBe(0);
    expect(
      f.cognito.mock.calls.some(
        ([command]) => command instanceof AdminCreateUserCommand,
      ),
    ).toBe(false);
  });

  it("leaves a failed password setup for manual recovery and never retries the password on rerun", async () => {
    const f = fixture();
    const send = f.cognito.getMockImplementation()!;
    f.cognito.mockImplementation(async (command) => {
      if (command instanceof AdminSetUserPasswordCommand)
        throw new Error("private service detail");
      return send(command);
    });
    await expect(seedDemo(apply, f.dependencies)).rejects.toThrow(
      /permanent password setup/,
    );
    expect(f.users.size).toBe(1);
    expect(f.items.size).toBe(2);
    f.cognito.mockClear();
    f.document.mockClear();
    await expect(seedDemo(apply, f.dependencies)).rejects.toThrow(/incomplete/);
    expect(f.writes()).toEqual([]);
  });

  it("maps actual Cognito sub to five validated profiles and creates only two demo organizations", async () => {
    const f = fixture();
    await seedDemo(apply, f.dependencies);
    expect(f.items.size).toBe(7);
    for (const demo of DEMO_USERS) {
      const sub = `real-sub-${demo.email.split("@")[0]}`;
      const profile = userProfileSchema.parse(
        f.items.get(`USER#${sub}|PROFILE`),
      );
      expect(profile).toMatchObject({
        userId: sub,
        role: demo.role,
        campaignId: TARGET.campaign,
        active: true,
        version: 1,
        entityType: "PROFILE",
      });
      expect(profile.organizationId).toBe(demo.organizationId);
      expect(profile).not.toHaveProperty("password");
      expect(profile.userId).not.toBe(demo.email);
    }
    expect(f.items.get(`CAMP#${TARGET.campaign}#ORG|centre-a`)).toMatchObject({
      type: "CENTRE",
      active: true,
      version: 1,
    });
    expect(f.items.get(`CAMP#${TARGET.campaign}#ORG|shelter-a`)).toMatchObject({
      type: "SHELTER",
      active: true,
      version: 1,
    });
    expect(f.password).toHaveBeenCalledTimes(10);
    const creates = f.cognito.mock.calls
      .map(([command]) => command)
      .filter((command) => command instanceof AdminCreateUserCommand);
    expect(creates).toHaveLength(5);
    for (const command of creates) {
      expect(command.input).toMatchObject({
        UserPoolId: poolId,
        MessageAction: "SUPPRESS",
        ForceAliasCreation: false,
        DesiredDeliveryMediums: ["EMAIL"],
      });
      expect(command.input.UserAttributes).toContainEqual({
        Name: "email_verified",
        Value: "false",
      });
      expect(command.input.UserAttributes).not.toEqual(
        expect.arrayContaining([
          expect.objectContaining({ Name: "phone_number" }),
        ]),
      );
    }
    const passwordSets = f.cognito.mock.calls
      .map(([command]) => command)
      .filter((command) => command instanceof AdminSetUserPasswordCommand);
    expect(passwordSets).toHaveLength(5);
    expect(
      passwordSets.every(
        (command) =>
          command.input.Permanent &&
          command.input.Username?.startsWith("real-sub-"),
      ),
    ).toBe(true);
    for (const command of f.document.mock.calls.map(([value]) => value)) {
      if (command instanceof PutCommand)
        expect(command.input.ConditionExpression).toBe(
          "attribute_not_exists(PK) AND attribute_not_exists(SK)",
        );
      if (command instanceof TransactWriteCommand) {
        expect(
          command.input.TransactItems?.[0]?.ConditionCheck?.ConditionExpression,
        ).toContain("#version = :version");
        expect(command.input.TransactItems?.[1]?.Put?.ConditionExpression).toBe(
          "attribute_not_exists(PK) AND attribute_not_exists(SK)",
        );
      }
    }
    const output = JSON.stringify(f.logs);
    for (const demo of DEMO_USERS)
      expect(output).not.toContain(passwordFor(demo.email));
    expect(output).not.toContain("TemporaryPassword");
  });

  it("supports username pools without attempting an unverified email alias login", async () => {
    const f = fixture();
    f.pool.UsernameAttributes = [];
    f.pool.AliasAttributes = ["email"];
    await seedDemo(apply, f.dependencies);
    const usernames = f.cognito.mock.calls
      .map(([command]) => command)
      .filter((command) => command instanceof AdminCreateUserCommand)
      .map((command) => command.input.Username);
    expect(usernames).toEqual(DEMO_USERS.map((demo) => demo.username));
    expect(f.logs.join("\n")).toContain(
      "sign-in identifier: warmbridge-demo-donor",
    );
  });

  it("skips all matching accounts and records on rerun without resetting any password", async () => {
    const f = fixture();
    await seedDemo(apply, f.dependencies);
    const records = structuredClone([...f.items.entries()]);
    f.cognito.mockClear();
    f.document.mockClear();
    f.password.mockClear();
    f.confirm.mockClear();
    await seedDemo(apply, f.dependencies);
    expect(f.writes()).toEqual([]);
    expect(f.password).not.toHaveBeenCalled();
    expect(f.confirm).not.toHaveBeenCalled();
    expect([...f.items.entries()]).toEqual(records);
  });

  it.each([
    "missing-profile",
    "role",
    "organization",
    "inactive",
    "disabled",
    "unconfirmed",
    "verified-email",
    "organization-disabled",
  ])("blocks %s on rerun without overwriting or reactivating", async (kind) => {
    const f = fixture();
    await seedDemo(apply, f.dependencies);
    const recordKey = "USER#real-sub-donor|PROFILE";
    const donor = f.items.get(recordKey)!;
    const user = f.users.get("canonical-donor")!;
    if (kind === "missing-profile") f.items.delete(recordKey);
    if (kind === "role") donor.role = "ADMIN";
    if (kind === "organization") donor.organizationId = "centre-a";
    if (kind === "inactive") donor.active = false;
    if (kind === "disabled") user.Enabled = false;
    if (kind === "unconfirmed") user.UserStatus = "FORCE_CHANGE_PASSWORD";
    if (kind === "verified-email")
      user.UserAttributes!.find(
        (attribute) => attribute.Name === "email_verified",
      )!.Value = "true";
    if (kind === "organization-disabled")
      f.items.get(`CAMP#${TARGET.campaign}#ORG|centre-a`)!.active = false;
    f.cognito.mockClear();
    f.document.mockClear();
    await expect(seedDemo(apply, f.dependencies)).rejects.toThrow(
      /review|conflict|disabled|reactivated|reset/i,
    );
    expect(f.writes()).toEqual([]);
  });

  it("reports partial provisioning and requires reviewed recovery after profile failure", async () => {
    const f = fixture();
    const send = f.document.getMockImplementation()!;
    f.document.mockImplementation(async (command) => {
      if (command instanceof PutCommand && command.input.Item?.SK === "PROFILE")
        throw new Error(`AWS error with ${passwordFor(DEMO_USERS[0]!.email)}`);
      return send(command);
    });
    let failure = "";
    try {
      await seedDemo(apply, f.dependencies);
    } catch (error) {
      failure = (error as Error).message;
    }
    expect(failure).toContain("Earlier successful changes remain");
    expect(failure).toContain("conditional DynamoDB profile creation");
    expect(f.users.size).toBe(1);
    expect(f.items.size).toBe(2);
    expect(failure + f.logs.join("\n")).not.toContain(
      passwordFor(DEMO_USERS[0]!.email),
    );
    f.cognito.mockClear();
    f.document.mockClear();
    await expect(seedDemo(dry, f.dependencies)).rejects.toThrow(
      /Operator-reviewed recovery/,
    );
    expect(f.writes()).toEqual([]);
  });

  it("does not set a password or adopt an account after a concurrent duplicate-user error", async () => {
    const f = fixture();
    const send = f.cognito.getMockImplementation()!;
    f.cognito.mockImplementation(async (command) => {
      if (command instanceof AdminCreateUserCommand)
        throw Object.assign(new Error("secret AWS details"), {
          name: "UsernameExistsException",
        });
      return send(command);
    });
    await expect(seedDemo(apply, f.dependencies)).rejects.toThrow(
      /Cognito creation/,
    );
    expect(
      f.cognito.mock.calls.some(
        ([command]) => command instanceof AdminSetUserPasswordCommand,
      ),
    ).toBe(false);
    expect(f.items.size).toBe(2);
  });
});
