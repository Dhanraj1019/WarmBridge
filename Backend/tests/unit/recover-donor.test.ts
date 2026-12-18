import {
  DescribeStacksCommand,
  GetTemplateCommand,
} from "@aws-sdk/client-cloudformation";
import { AdminGetUserCommand } from "@aws-sdk/client-cognito-identity-provider";
import { GetCommand, PutCommand } from "@aws-sdk/lib-dynamodb";
import { describe, expect, it, vi } from "vitest";
import {
  parseRecoveryOptions,
  recoverDonor,
} from "../../scripts/recover-donor.js";

const accountId = "123456789012";
const sub = "11111111-1111-4111-8111-111111111111";
const options = { accountId, sub, apply: false };
function fixture() {
  const user = {
    Enabled: true,
    UserStatus: "CONFIRMED",
    Username: "private-username",
    UserAttributes: [
      { Name: "sub", Value: sub },
      { Name: "email", Value: "owner@example.test" },
      { Name: "email_verified", Value: "true" },
      { Name: "name", Value: "Winter donor" },
    ],
  };
  const stack = {
    StackName: "warmbridge-dev",
    StackId: `arn:aws:cloudformation:ap-south-1:${accountId}:stack/warmbridge-dev/test`,
    StackStatus: "UPDATE_COMPLETE",
    Outputs: [
      { OutputKey: "TableName", OutputValue: "warmbridge-dev-data" },
      {
        OutputKey: "TableArn",
        OutputValue: `arn:aws:dynamodb:ap-south-1:${accountId}:table/warmbridge-dev-data`,
      },
      { OutputKey: "UserPoolId", OutputValue: "ap-south-1_Test" },
    ],
  };
  let existing: unknown;
  const document = vi.fn(async (command: unknown) => {
    if (command instanceof GetCommand) return { Item: existing };
    if (command instanceof PutCommand) {
      if (existing)
        throw Object.assign(new Error("conflict"), {
          name: "ConditionalCheckFailedException",
        });
      existing = command.input.Item;
      return {};
    }
    throw Error("unexpected database operation");
  });
  const cognito = vi.fn(async (command: unknown) => {
    expect(command).toBeInstanceOf(AdminGetUserCommand);
    return user;
  });
  const sts = vi.fn(async () => ({ Account: accountId }));
  const cloudformation = vi.fn(async (command: unknown) => {
    if (command instanceof DescribeStacksCommand) return { Stacks: [stack] };
    expect(command).toBeInstanceOf(GetTemplateCommand);
    return {
      TemplateBody: JSON.stringify({
        Resources: {
          IdentityFunction: {
            Properties: {
              Environment: { Variables: { CAMPAIGN_ID: "winter-demo-2026" } },
            },
          },
        },
      }),
    };
  });
  const confirm = vi.fn(async () => true);
  const log = vi.fn();
  const deps = {
    document: { send: document },
    cognito: { send: cognito },
    sts: { send: sts },
    cloudformation: { send: cloudformation },
    confirm,
    log,
    now: () => "2026-12-18T00:00:00.000Z",
  } as unknown as Parameters<typeof recoverDonor>[1];
  return {
    user,
    stack,
    document,
    cognito,
    sts,
    cloudformation,
    confirm,
    log,
    deps,
    setExisting: (value: unknown) => {
      existing = value;
    },
  };
}
describe("restricted confirmed-donor recovery", () => {
  it.each([false, true])(
    "recovers a non-RFC Cognito sub with apply=%s",
    async (apply) => {
      const opaqueSub = "00000000-0000-7000-3000-000000000001";
      const parsed = parseRecoveryOptions(
        [
          "--account-id",
          accountId,
          "--sub",
          opaqueSub,
          ...(apply ? ["--apply"] : []),
        ],
        {},
      );
      expect(parsed.sub).toBe(opaqueSub);
      const f = fixture();
      f.user.UserAttributes[0]!.Value = opaqueSub;
      await recoverDonor(parsed, f.deps);
      expect(f.cognito.mock.calls[0]?.[0]).toMatchObject({
        input: { Username: opaqueSub },
      });
      const puts = f.document.mock.calls
        .map(([command]) => command)
        .filter(
          (command): command is PutCommand => command instanceof PutCommand,
        );
      expect(puts).toHaveLength(apply ? 1 : 0);
      if (apply)
        expect(puts[0]?.input.Item).toMatchObject({
          PK: `USER#${opaqueSub}`,
          userId: opaqueSub,
          role: "DONOR",
        });
    },
  );
  it("defaults to dry-run and retains target/endpoint CLI guardrails", () => {
    expect(
      parseRecoveryOptions(["--account-id", accountId, "--sub", sub], {}),
    ).toEqual(options);
    expect(() =>
      parseRecoveryOptions(["--account-id", accountId, "--sub", ""], {}),
    ).toThrow();
    expect(() =>
      parseRecoveryOptions(["--account-id", accountId, "--sub", sub], {
        AWS_REGION: "us-east-1",
      }),
    ).toThrow();
    expect(() =>
      parseRecoveryOptions(
        ["--account-id", accountId, "--sub", sub, "--role", "ADMIN"],
        {},
      ),
    ).toThrow();
  });
  it("performs only target, identity and consistent missing-profile reads in dry-run", async () => {
    const f = fixture();
    await recoverDonor(options, f.deps);
    expect(f.confirm).not.toHaveBeenCalled();
    expect(
      f.document.mock.calls.every(
        ([command]) =>
          command instanceof GetCommand && command.input.ConsistentRead,
      ),
    ).toBe(true);
    expect(JSON.stringify(f.log.mock.calls)).not.toContain(
      "owner@example.test",
    );
  });
  it("rechecks confirmed identity after operator confirmation and creates only a conditional DONOR", async () => {
    const f = fixture();
    await recoverDonor({ ...options, apply: true }, f.deps);
    expect(f.confirm).toHaveBeenCalledWith(
      `RECOVER DONOR warmbridge-dev ${accountId} ap-south-1`,
    );
    expect(f.cognito).toHaveBeenCalledTimes(2);
    const puts = f.document.mock.calls
      .map(([command]) => command)
      .filter(
        (command): command is PutCommand => command instanceof PutCommand,
      );
    expect(puts).toHaveLength(1);
    expect(puts[0]?.input).toMatchObject({
      ConditionExpression:
        "attribute_not_exists(PK) AND attribute_not_exists(SK)",
      Item: {
        role: "DONOR",
        active: true,
        version: 1,
        userId: sub,
        campaignId: "winter-demo-2026",
      },
    });
    expect(puts[0]?.input.Item).not.toHaveProperty("organizationId");
  });
  it.each([
    "unconfirmed",
    "disabled",
    "unverified",
    "wrong-sub",
    "existing-admin",
    "existing-inactive",
    "wrong-account",
    "wrong-region",
    "cancelled",
  ])("blocks %s before writes", async (kind) => {
    const f = fixture();
    if (kind === "unconfirmed") f.user.UserStatus = "UNCONFIRMED";
    if (kind === "disabled") f.user.Enabled = false;
    if (kind === "unverified") f.user.UserAttributes[2]!.Value = "false";
    if (kind === "wrong-sub")
      f.user.UserAttributes[0]!.Value = "22222222-2222-4222-8222-222222222222";
    if (kind.startsWith("existing-"))
      f.setExisting({ role: "ADMIN", active: kind !== "existing-inactive" });
    if (kind === "wrong-account")
      f.sts.mockResolvedValue({ Account: "999999999999" });
    if (kind === "wrong-region")
      f.stack.StackId = f.stack.StackId.replace("ap-south-1", "us-east-1");
    if (kind === "cancelled") f.confirm.mockResolvedValue(false);
    await expect(
      recoverDonor({ ...options, apply: true }, f.deps),
    ).rejects.toThrow("Donor recovery stopped");
    expect(
      f.document.mock.calls.some(([command]) => command instanceof PutCommand),
    ).toBe(false);
  });
  it("stops if confirmation identity changes while the operator is reviewing", async () => {
    const f = fixture();
    f.confirm.mockImplementation(async () => {
      f.user.UserAttributes[2]!.Value = "false";
      return true;
    });
    await expect(
      recoverDonor({ ...options, apply: true }, f.deps),
    ).rejects.toThrow("Donor recovery stopped");
    expect(
      f.document.mock.calls.some(([command]) => command instanceof PutCommand),
    ).toBe(false);
  });
  it("sanitizes unexpected AWS failures", async () => {
    const f = fixture();
    f.cognito.mockRejectedValue(new Error("private email and AWS details"));
    await expect(
      recoverDonor({ ...options, apply: true }, f.deps),
    ).rejects.toThrow("Donor recovery stopped");
    expect(JSON.stringify(f.log.mock.calls)).not.toContain("private email");
  });
});
