import type {
  APIGatewayProxyEventV2WithJWTAuthorizer,
  APIGatewayProxyStructuredResultV2,
  Context,
} from "aws-lambda";
import { GetCommand, type GetCommandOutput } from "@aws-sdk/lib-dynamodb";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { lambdaHandler } from "../../src/handlers/identity.js";
import { authenticate, requireRole } from "../../src/middleware/auth.js";
import { getProfileBySub } from "../../src/repositories/profile.repository.js";
import type { Actor } from "../../src/types/profile.js";

const { send } = vi.hoisted(() => ({
  send: vi.fn<(command: GetCommand) => Promise<GetCommandOutput>>(),
}));

vi.mock("../../src/config/dynamodb.js", () => ({ documentClient: { send } }));

const sub = "cognito-sub-a";
const campaignId = "winter-demo-2026";
const requestId = "request-identity-test";

function profile(overrides: Record<string, unknown> = {}) {
  return {
    PK: `USER#${sub}`,
    SK: "PROFILE",
    entityType: "PROFILE",
    userId: sub,
    displayName: "Demo donor",
    role: "DONOR",
    campaignId,
    active: true,
    version: 1,
    createdAt: "2026-12-17T08:00:00.000Z",
    updatedAt: "2026-12-17T08:00:00.000Z",
    ...overrides,
  };
}

function event(
  authorizer: unknown = {
    jwt: { claims: { token_use: "access", sub }, scopes: [] },
  },
) {
  // Deliberately allow malformed gateway contexts for defensive unit tests only.
  return {
    version: "2.0",
    routeKey: "GET /me",
    rawPath: "/me",
    rawQueryString: "",
    headers: {},
    isBase64Encoded: false,
    requestContext: {
      accountId: "test-account",
      apiId: "test-api",
      authorizer,
      domainName: "example.test",
      domainPrefix: "example",
      http: {
        method: "GET",
        path: "/me",
        protocol: "HTTP/1.1",
        sourceIp: "127.0.0.1",
        userAgent: "unit-test",
      },
      requestId,
      routeKey: "GET /me",
      stage: "$default",
      time: "17/Dec/2026:08:00:00 +0000",
      timeEpoch: 1797494400000,
    },
  } as APIGatewayProxyEventV2WithJWTAuthorizer;
}

async function invoke(input = event()) {
  return (await lambdaHandler(
    input,
    {} as Context,
    () => {},
  )) as APIGatewayProxyStructuredResultV2;
}

function body(response: APIGatewayProxyStructuredResultV2) {
  return JSON.parse(response.body ?? "{}");
}

beforeEach(() => {
  vi.stubEnv("TABLE_NAME", "warmbridge-unit-test");
  vi.stubEnv("CAMPAIGN_ID", campaignId);
  // Every database call is mocked, including unexpected additional calls.
  send.mockReset().mockResolvedValue({ Item: profile(), $metadata: {} });
  vi.spyOn(console, "error").mockImplementation(() => {});
});

afterEach(() => {
  vi.unstubAllEnvs();
});

describe("trusted gateway identity", () => {
  it("uses the exact non-RFC Cognito subject and still denies a missing profile", async () => {
    const opaqueSub = "00000000-0000-7000-3000-000000000001";
    const input = event({
      jwt: { claims: { token_use: "access", sub: opaqueSub } },
    });
    send.mockResolvedValueOnce({
      Item: profile({ PK: `USER#${opaqueSub}`, userId: opaqueSub }),
      $metadata: {},
    });
    expect((await invoke(input)).statusCode).toBe(200);
    expect(send.mock.calls[0]?.[0].input.Key).toEqual({
      PK: `USER#${opaqueSub}`,
      SK: "PROFILE",
    });
    send.mockResolvedValueOnce({ $metadata: {} });
    expect((await invoke(input)).statusCode).toBe(403);
  });
  it.each([
    ["missing authorizer", null],
    ["missing jwt", {}],
    ["missing claims", { jwt: {} }],
    ["missing sub", { jwt: { claims: { token_use: "access" } } }],
    ["empty sub", { jwt: { claims: { token_use: "access", sub: "" } } }],
    [
      "whitespace sub",
      { jwt: { claims: { token_use: "access", sub: "   " } } },
    ],
    ["numeric sub", { jwt: { claims: { token_use: "access", sub: 42 } } }],
    ["missing token_use", { jwt: { claims: { sub } } }],
    ["ID token", { jwt: { claims: { token_use: "id", sub } } }],
  ])(
    "rejects %s with 401 before accessing DynamoDB",
    async (_label, authorizer) => {
      const response = await invoke(event(authorizer));
      expect(response.statusCode).toBe(401);
      expect(body(response)).toMatchObject({
        success: false,
        error: { code: "UNAUTHORIZED" },
        requestId,
      });
      expect(send).not.toHaveBeenCalled();
    },
  );

  it("does not decode a caller Authorization header when gateway claims are missing", async () => {
    const input = event(null);
    input.headers = {
      authorization: "Bearer unverified-caller-token",
      sub,
      role: "ADMIN",
    };
    expect((await invoke(input)).statusCode).toBe(401);
    expect(send).not.toHaveBeenCalled();
  });

  it("uses the stored role and gateway sub despite caller-supplied identity and scope", async () => {
    const input = event({
      jwt: {
        claims: {
          token_use: "access",
          sub,
          role: "ADMIN",
          "cognito:groups": "ADMIN",
        },
      },
    });
    input.headers = {
      role: "ADMIN",
      "x-user-id": "other-user",
      "x-campaign-id": "other-campaign",
    };
    input.queryStringParameters = {
      userId: "other-user",
      role: "ADMIN",
      campaignId: "other-campaign",
      organizationId: "other-org",
    };
    input.body = JSON.stringify({
      sub: "other-user",
      role: "ADMIN",
      active: true,
    });
    const response = await invoke(input);
    expect(response.statusCode).toBe(200);
    expect(body(response).data).toMatchObject({
      userId: sub,
      role: "DONOR",
      campaignId,
    });
    expect(send.mock.calls[0]?.[0].input).toMatchObject({
      Key: { PK: `USER#${sub}`, SK: "PROFILE" },
    });
  });
});

describe("profile repository and authorization", () => {
  it("constructs keys on the server and performs exactly one strongly consistent GetCommand", async () => {
    const result = await getProfileBySub(sub);
    expect(result?.userId).toBe(sub);
    expect(send).toHaveBeenCalledTimes(1);
    const command = send.mock.calls[0]?.[0];
    expect(command).toBeInstanceOf(GetCommand);
    expect(command?.input).toEqual({
      TableName: "warmbridge-unit-test",
      Key: { PK: `USER#${sub}`, SK: "PROFILE" },
      ConsistentRead: true,
    });
  });

  it("distinguishes a missing profile from database failure", async () => {
    send.mockResolvedValue({ $metadata: {} });
    expect(await getProfileBySub(sub)).toBeNull();
    expect((await invoke()).statusCode).toBe(403);
  });

  it.each([
    ["inactive profile", { active: false }],
    ["invalid role", { role: "SUPER_ADMIN" }],
    ["missing centre organization", { role: "CENTRE_MANAGER" }],
    ["missing shelter organization", { role: "SHELTER_MANAGER" }],
    ["blank organization", { role: "CENTRE_MANAGER", organizationId: " " }],
    ["null organization", { role: "SHELTER_MANAGER", organizationId: null }],
    ["donor organization", { organizationId: "centre-a" }],
    ["admin organization", { role: "ADMIN", organizationId: "centre-a" }],
    [
      "volunteer organization",
      { role: "VOLUNTEER", organizationId: "centre-a" },
    ],
    ["campaign mismatch", { campaignId: "other-campaign" }],
    ["user mismatch", { userId: "other-user" }],
    ["partition mismatch", { PK: "USER#other-user" }],
    ["sort key mismatch", { SK: "OTHER" }],
    ["entity mismatch", { entityType: "DONATION" }],
    ["invalid active flag", { active: "true" }],
    ["invalid version", { version: 0 }],
    ["invalid timestamp", { createdAt: "not-a-date" }],
    ["empty display name", { displayName: "" }],
    ["unknown stored fields", { privateEmail: "private@example.test" }],
  ])("fails closed for %s", async (_label, overrides) => {
    send.mockResolvedValue({ Item: profile(overrides), $metadata: {} });
    const response = await invoke();
    expect(response.statusCode).toBe(403);
    expect(body(response).error.code).toBe("FORBIDDEN");
    expect(body(response).data).toBeUndefined();
  });

  it.each([
    { name: "ProvisionedThroughputExceededException" },
    { name: "TimeoutError" },
    { code: "ECONNRESET" },
    { $metadata: { httpStatusCode: 503 } },
    { $retryable: { throttling: true } },
  ])(
    "maps temporary database failure %j to 503 without error details",
    async (failure) => {
      const error = Object.assign(
        new Error("sensitive AWS error details"),
        failure,
      );
      send.mockRejectedValue(error);
      const response = await invoke();
      expect(response.statusCode).toBe(503);
      expect(body(response).error.code).toBe("SERVICE_UNAVAILABLE");
      expect(response.body).not.toContain("sensitive");
      expect(JSON.stringify(vi.mocked(console.error).mock.calls)).not.toContain(
        "sensitive",
      );
    },
  );

  it("maps unexpected database errors to a sanitized 500", async () => {
    send.mockRejectedValue(
      Object.assign(new Error("private AWS details"), {
        name: "AccessDeniedException",
      }),
    );
    const response = await invoke();
    expect(response.statusCode).toBe(500);
    expect(body(response).error).toEqual({
      code: "INTERNAL_ERROR",
      message: "An unexpected error occurred.",
    });
    expect(JSON.stringify(vi.mocked(console.error).mock.calls)).not.toContain(
      "private AWS details",
    );
  });

  it.each(["TABLE_NAME", "CAMPAIGN_ID"])(
    "fails safely when %s is missing",
    async (name) => {
      vi.stubEnv(name, "");
      const response = await invoke();
      expect(response.statusCode).toBe(500);
      expect(send).not.toHaveBeenCalled();
    },
  );
});

describe("GET /me response and reusable actor", () => {
  it("returns exactly the public profile DTO with no shared-cache permission", async () => {
    const response = await invoke();
    expect(response.statusCode).toBe(200);
    expect(body(response)).toEqual({
      success: true,
      data: {
        userId: sub,
        displayName: "Demo donor",
        role: "DONOR",
        campaignId,
        active: true,
      },
      requestId,
    });
    expect(response.headers).toMatchObject({
      "Content-Type": "application/json",
      "Cache-Control": "no-store",
    });
    expect(response.body).not.toMatch(
      /"(PK|SK|entityType|version|createdAt|updatedAt|token|password)"/,
    );
    expect(console.error).not.toHaveBeenCalled();
  });

  it.each(["DONOR", "VOLUNTEER", "ADMIN"])(
    "returns %s without organizationId",
    async (role) => {
      send.mockResolvedValue({ Item: profile({ role }), $metadata: {} });
      const response = await invoke();
      expect(response.statusCode).toBe(200);
      expect(body(response).data.role).toBe(role);
      expect(body(response).data).not.toHaveProperty("organizationId");
    },
  );

  it.each(["CENTRE_MANAGER", "SHELTER_MANAGER"])(
    "returns the stored organization for %s",
    async (role) => {
      send.mockResolvedValue({
        Item: profile({ role, organizationId: "org-a" }),
        $metadata: {},
      });
      const response = await invoke();
      expect(response.statusCode).toBe(200);
      expect(body(response).data).toMatchObject({
        role,
        organizationId: "org-a",
      });
    },
  );

  it("restricts reusable role checks to the authenticated actor's role", async () => {
    const actor: Actor = await authenticate(event());
    expect(() => requireRole(actor, ["DONOR", "ADMIN"])).not.toThrow();
    expect(() => requireRole(actor, ["ADMIN"])).toThrow(
      expect.objectContaining({ statusCode: 403 }),
    );
    expect(() => requireRole(actor, [])).toThrow(
      expect.objectContaining({ statusCode: 403 }),
    );
  });

  it("never reuses another invocation's profile", async () => {
    const otherSub = "cognito-sub-b";
    send
      .mockResolvedValueOnce({ Item: profile(), $metadata: {} })
      .mockResolvedValueOnce({
        Item: profile({
          PK: `USER#${otherSub}`,
          userId: otherSub,
          role: "ADMIN",
        }),
        $metadata: {},
      });
    const first = body(await invoke());
    const second = body(
      await invoke(
        event({ jwt: { claims: { sub: otherSub, token_use: "access" } } }),
      ),
    );
    expect(first.data).toMatchObject({ userId: sub, role: "DONOR" });
    expect(second.data).toMatchObject({ userId: otherSub, role: "ADMIN" });
    expect(send).toHaveBeenCalledTimes(2);
  });
});
