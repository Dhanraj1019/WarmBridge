import type { Context, PostConfirmationTriggerEvent } from "aws-lambda";
import { GetCommand, PutCommand } from "@aws-sdk/lib-dynamodb";
import { beforeEach, describe, expect, it, vi } from "vitest";
import {
  lambdaHandler,
  confirmationClientConfig,
} from "../../src/handlers/post-confirmation.js";
import { donorProfileFromVerifiedAttributes } from "../../src/services/donor-registration.js";
import { createProfileIfAbsent } from "../../src/repositories/profile.repository.js";

const { send } = vi.hoisted(() => ({ send: vi.fn() }));
vi.mock("../../src/config/dynamodb.js", () => ({
  documentClient: { send },
  createDocumentClient: () => ({ send }),
}));
const sub = "11111111-1111-4111-8111-111111111111";
const timestamp = "2026-12-18T00:00:00.000Z";
const attributes = {
  sub,
  email: "owner@example.test",
  email_verified: "true",
  name: "Winter donor",
};
function event(
  attributesOverride: Record<string, string> = {},
): PostConfirmationTriggerEvent {
  return {
    version: "1",
    region: "ap-south-1",
    userPoolId: "ap-south-1_Test",
    userName: "private-username",
    callerContext: { awsSdkVersion: "test", clientId: "test-client" },
    triggerSource: "PostConfirmation_ConfirmSignUp",
    request: {
      userAttributes: { ...attributes, ...attributesOverride },
      clientMetadata: {
        role: "ADMIN",
        active: "true",
        campaignId: "attacker",
        organizationId: "centre-a",
      },
    },
    response: {},
  };
}
const context = {
  awsRequestId: "test-request",
  getRemainingTimeInMillis: () => 4000,
} as Context;
const invoke = (input = event()) => lambdaHandler(input, context, () => {});
const conditional = () =>
  Object.assign(new Error("private record"), {
    name: "ConditionalCheckFailedException",
  });
beforeEach(() => {
  vi.stubEnv("TABLE_NAME", "unit-test-table");
  vi.stubEnv("CAMPAIGN_ID", "trusted-campaign");
  send.mockReset().mockResolvedValue({ $metadata: {} });
  vi.spyOn(console, "error").mockImplementation(() => {});
});

describe("Cognito donor confirmation", () => {
  it("preserves a Cognito-shaped non-RFC sub through conditional profile creation", async () => {
    const opaqueSub = "00000000-0000-7000-3000-000000000001";
    const input = event({ sub: opaqueSub });
    expect(await invoke(input)).toBe(input);
    expect((send.mock.calls[0]?.[0] as PutCommand).input).toMatchObject({
      ConditionExpression:
        "attribute_not_exists(PK) AND attribute_not_exists(SK)",
      Item: { PK: `USER#${opaqueSub}`, userId: opaqueSub, role: "DONOR" },
    });
  });
  it.each(["not-a-uuid", "  opaque-sub  "])(
    "preserves opaque subject %j without normalization",
    async (opaqueSub) => {
      await invoke(event({ sub: opaqueSub }));
      expect((send.mock.calls[0]?.[0] as PutCommand).input.Item).toMatchObject({
        PK: `USER#${opaqueSub}`,
        userId: opaqueSub,
      });
    },
  );
  it.each(["sub", "email_verified", "email"])(
    "rejects a missing %s attribute before database access",
    async (attribute) => {
      const input = event();
      delete input.request.userAttributes[attribute];
      await expect(invoke(input)).rejects.toThrow(
        "Account setup could not be completed",
      );
      expect(send).not.toHaveBeenCalled();
      expect(
        JSON.parse(vi.mocked(console.error).mock.calls[0]?.[0] as string),
      ).toMatchObject({
        stage: "profile_validation",
        errorCode: "VALIDATION_FAILED",
        fields: [attribute],
      });
    },
  );
  it("creates the exact validated donor record from verified attributes and trusted config", async () => {
    const input = event();
    expect(await invoke(input)).toBe(input);
    const command = send.mock.calls[0]?.[0] as PutCommand;
    expect(command).toBeInstanceOf(PutCommand);
    expect(command.input).toMatchObject({
      TableName: "unit-test-table",
      ConditionExpression:
        "attribute_not_exists(PK) AND attribute_not_exists(SK)",
      Item: {
        PK: `USER#${sub}`,
        SK: "PROFILE",
        entityType: "PROFILE",
        userId: sub,
        role: "DONOR",
        displayName: "Winter donor",
        campaignId: "trusted-campaign",
        active: true,
        version: 1,
      },
    });
    expect(command.input.Item?.createdAt).toBe(command.input.Item?.updatedAt);
    expect(command.input.Item).not.toHaveProperty("organizationId");
    expect(command.input.Item).not.toHaveProperty("email");
    expect(console.error).not.toHaveBeenCalled();
  });
  it("ignores password resets even with missing or malicious identity attributes", async () => {
    const input = event({ sub: "", email_verified: "false" });
    input.triggerSource = "PostConfirmation_ConfirmForgotPassword";
    expect(await invoke(input)).toBe(input);
    expect(send).not.toHaveBeenCalled();
  });
  it.each<Record<string, string>>([
    { sub: "" },
    { sub: "   " },
    { email_verified: "false" },
    { email_verified: "" },
    { email: "not-an-email" },
  ])(
    "rejects invalid confirmed identity %j before database access",
    async (overrides) => {
      await expect(invoke(event(overrides))).rejects.toThrow(
        "Account setup could not be completed",
      );
      expect(send).not.toHaveBeenCalled();
      const logs = JSON.stringify(vi.mocked(console.error).mock.calls);
      expect(logs).not.toContain(attributes.email);
      expect(logs).not.toContain(sub);
    },
  );
  it.each([true, "TRUE", 1])(
    "requires the exact verified-email string, rejecting %j",
    async (value) => {
      const input = event();
      Object.assign(input.request.userAttributes, { email_verified: value });
      await expect(invoke(input)).rejects.toThrow("Account setup");
      expect(send).not.toHaveBeenCalled();
      expect(
        JSON.parse(vi.mocked(console.error).mock.calls[0]?.[0] as string),
      ).toMatchObject({
        stage: "profile_validation",
        fields: ["email_verified"],
        errorCode: "VALIDATION_FAILED",
      });
    },
  );
  it.each(["TABLE_NAME", "CAMPAIGN_ID"])(
    "identifies invalid %s configuration without its value",
    async (field) => {
      vi.stubEnv(field, "");
      await expect(invoke()).rejects.toThrow("Account setup");
      expect(send).not.toHaveBeenCalled();
      expect(
        JSON.parse(vi.mocked(console.error).mock.calls[0]?.[0] as string),
      ).toEqual({
        action: "donor.confirm",
        result: "error",
        requestId: "test-request",
        reason: "PROVISIONING_FAILED",
        stage: "configuration",
        errorCode: "VALIDATION_FAILED",
        fields: [field],
      });
    },
  );
  it.each(["", "x", "a".repeat(101), "bad\nname"])(
    "uses the non-sensitive fallback for an invalid display name",
    async (name) => {
      await invoke(event({ name }));
      expect(
        (send.mock.calls[0]?.[0] as PutCommand).input.Item?.displayName,
      ).toBe("WarmBridge donor");
    },
  );
  it("ignores role, scope and active values in attributes and metadata", async () => {
    await invoke(
      event({
        role: "ADMIN",
        "custom:role": "ADMIN",
        organizationId: "centre-a",
        campaignId: "attacker",
        active: "false",
      }),
    );
    expect((send.mock.calls[0]?.[0] as PutCommand).input.Item).toMatchObject({
      role: "DONOR",
      active: true,
      campaignId: "trusted-campaign",
    });
    expect(
      (send.mock.calls[0]?.[0] as PutCommand).input.Item,
    ).not.toHaveProperty("organizationId");
  });
  it("bounds the SDK operation independently of HTTP timeouts", async () => {
    await invoke();
    expect(confirmationClientConfig.maxAttempts).toBe(1);
    expect(
      confirmationClientConfig.requestHandler.requestTimeout * 2,
    ).toBeLessThan(4000);
    expect(send.mock.calls[0]?.[1].abortSignal).toBeInstanceOf(AbortSignal);
    await expect(
      lambdaHandler(
        event(),
        { ...context, getRemainingTimeInMillis: () => 600 },
        () => {},
      ),
    ).rejects.toThrow("Account setup");
    expect(send).toHaveBeenCalledTimes(1);
    expect(
      JSON.parse(vi.mocked(console.error).mock.calls[0]?.[0] as string),
    ).toMatchObject({
      stage: "deadline_check",
      errorCode: "INSUFFICIENT_EXECUTION_TIME",
    });
  });
  it.each([
    "AccessDeniedException",
    "ResourceNotFoundException",
    "ValidationException",
    "ThrottlingException",
    "TimeoutError",
    "AbortError",
  ])("sanitizes %s and never returns a false success", async (name) => {
    send.mockRejectedValue(
      Object.assign(new Error("private AWS attributes and credentials"), {
        name,
      }),
    );
    await expect(invoke()).rejects.toThrow(
      "Account setup could not be completed",
    );
    expect(JSON.stringify(vi.mocked(console.error).mock.calls)).not.toMatch(
      /private AWS|owner@example|11111111/,
    );
    expect(
      JSON.parse(vi.mocked(console.error).mock.calls[0]?.[0] as string),
    ).toMatchObject({
      stage: "profile_creation",
      operation: "PutItem",
      errorCode: name,
    });
  });
  it("does not log an unrecognized dependency exception name or payload", async () => {
    const secret =
      "private-email@example.test token verification-code private-profile";
    send.mockRejectedValue(
      Object.assign(new Error(secret), {
        name: secret,
        code: secret,
        profile: attributes,
      }),
    );
    await expect(invoke()).rejects.toThrow("Account setup");
    const log = JSON.parse(
      vi.mocked(console.error).mock.calls[0]?.[0] as string,
    );
    expect(log.errorCode).toBe("UNKNOWN_DEPENDENCY_ERROR");
    expect(log.operation).toBe("PutItem");
    expect(JSON.stringify(log)).not.toMatch(
      /private-|verification-code|owner@example|Winter donor/,
    );
  });
});

describe("conditional creation and replay safety", () => {
  it("accepts a matching duplicate through one consistent read without overwriting timestamps", async () => {
    const stored = donorProfileFromVerifiedAttributes(attributes, timestamp);
    send
      .mockRejectedValueOnce(conditional())
      .mockResolvedValueOnce({ Item: stored });
    expect(
      await createProfileIfAbsent(
        donorProfileFromVerifiedAttributes(
          attributes,
          "2026-12-18T01:00:00.000Z",
        ),
      ),
    ).toBe("existing");
    expect(send.mock.calls[1]?.[0]).toBeInstanceOf(GetCommand);
    expect(send.mock.calls[1]?.[0].input).toMatchObject({
      ConsistentRead: true,
      Key: { PK: `USER#${sub}`, SK: "PROFILE" },
    });
    expect(stored.createdAt).toBe(timestamp);
  });
  it("is safe when two confirmations race", async () => {
    let stored: unknown;
    send.mockImplementation(async (command: PutCommand | GetCommand) => {
      if (command instanceof PutCommand) {
        if (stored) throw conditional();
        stored = structuredClone(command.input.Item);
        return {};
      }
      return { Item: stored };
    });
    const input = event();
    expect(await Promise.all([invoke(input), invoke(input)])).toEqual([
      input,
      input,
    ]);
    expect(stored).toMatchObject({ role: "DONOR", version: 1, active: true });
    expect(
      send.mock.calls.filter(([command]) => command instanceof PutCommand),
    ).toHaveLength(2);
    expect(
      send.mock.calls.filter(([command]) => command instanceof GetCommand),
    ).toHaveLength(1);
  });
  it.each([
    { role: "ADMIN" },
    { role: "VOLUNTEER" },
    { role: "CENTRE_MANAGER", organizationId: "centre-a" },
    { role: "SHELTER_MANAGER", organizationId: "shelter-a" },
    { active: false },
    { campaignId: "other" },
    { userId: "other" },
    { PK: "USER#other" },
    { displayName: "Different account" },
    { version: 2 },
    { createdAt: "bad" },
    { updatedAt: "2026-12-18T01:00:00.000Z" },
    { organizationId: "centre-a" },
    { unknown: "field" },
  ])(
    "protects a conflicting, privileged, inactive or malformed record %j",
    async (overrides) => {
      const stored = {
        ...donorProfileFromVerifiedAttributes(attributes, timestamp),
        ...overrides,
      };
      const before = structuredClone(stored);
      send
        .mockRejectedValueOnce(conditional())
        .mockResolvedValueOnce({ Item: stored });
      await expect(invoke()).rejects.toThrow("Account setup");
      expect(stored).toEqual(before);
      expect(send).toHaveBeenCalledTimes(2);
    },
  );
  it("rejects invalid generated storage schema before writing", async () => {
    const profile = donorProfileFromVerifiedAttributes(attributes, timestamp);
    await expect(
      createProfileIfAbsent({ ...profile, createdAt: "invalid" }),
    ).rejects.toThrow();
    expect(send).not.toHaveBeenCalled();
    expect(() =>
      donorProfileFromVerifiedAttributes(attributes, "invalid"),
    ).toThrow();
  });
  it("fails closed if a conflicting record cannot be read", async () => {
    send
      .mockRejectedValueOnce(conditional())
      .mockRejectedValueOnce(
        Object.assign(new Error("private failure"), {
          name: "AccessDeniedException",
        }),
      );
    await expect(invoke()).rejects.toThrow("Account setup");
    expect(
      JSON.parse(vi.mocked(console.error).mock.calls[0]?.[0] as string),
    ).toMatchObject({
      stage: "profile_creation",
      operation: "GetItem",
      errorCode: "AccessDeniedException",
    });
    send
      .mockReset()
      .mockRejectedValueOnce(conditional())
      .mockResolvedValueOnce({});
    await expect(invoke()).rejects.toThrow("Account setup");
  });
});
