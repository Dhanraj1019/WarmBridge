import {
  guardKey,
  newGuard,
  organizationScope,
  userScope,
} from "../../src/repositories/lifecycle.repository.js";
import { randomUUID } from "node:crypto";
import {
  AdminCreateUserCommand,
  AdminGetUserCommand,
} from "@aws-sdk/client-cognito-identity-provider";
import { TransactWriteCommand } from "@aws-sdk/lib-dynamodb";
import { beforeEach, describe, expect, it, vi } from "vitest";
import type {
  APIGatewayProxyEventV2WithJWTAuthorizer,
  Context,
} from "aws-lambda";
import { lambdaHandler } from "../../src/handlers/management.js";
import {
  memoryDatabase,
  type MemoryDatabase,
} from "../helpers/memory-dynamodb.js";
import {
  admin,
  campaignId,
  profile,
  org,
} from "../helpers/allocation-fixtures.js";
import {
  saveOrganization,
  organizationDetails,
  organizationManagementList,
} from "../../src/services/organization-management.service.js";
import {
  provisionManagedUser,
  getManagementOperation,
  retryProvisioning,
  managedUserDetails,
  managedUsers,
  editManagedUser,
} from "../../src/services/provisioning.service.js";
import {
  invitationStatus,
  resendInvitation,
  retryInvitation,
} from "../../src/services/invitation.service.js";
import {
  manualLocationSchema,
  provisionUserSchema,
} from "../../src/schemas/management.js";
import { auditSchema } from "../../src/repositories/audit.repository.js";
const { send, providerSend } = vi.hoisted(() => ({
  send: vi.fn(),
  providerSend: vi.fn(),
}));
vi.mock("../../src/config/dynamodb.js", () => ({ documentClient: { send } }));
vi.mock("@aws-sdk/client-cognito-identity-provider", async (original) => ({
  ...(await original<
    typeof import("@aws-sdk/client-cognito-identity-provider")
  >()),
  CognitoIdentityProviderClient: class {
    send = providerSend;
  },
}));
let db: MemoryDatabase;
const rows = (type: string) =>
  [...db.records.values()].filter((row) => row.entityType === type);
const organizationInput = {
  type: "SHELTER",
  name: "New shelter",
  location: {
    mode: "MANUAL",
    publicAddress: "Private manual address",
    coordinates: { latitude: 0, longitude: 0 },
  },
  locationPrivacy: "PROTECTED",
  reviewReason: "Reviewed by administrator",
};
const volunteer = {
  role: "VOLUNTEER",
  email: "New.Person@example.com",
  displayName: "New person",
};
describe("durable invitation resend", () => {
  it("keeps existing lifecycle bindings authoritative while flags are disabled", async () => {
    await provision();
    providerSend.mockClear();
    db.save({
      ...newGuard(userScope("owned-sub")),
      pendingOperationId: randomUUID(),
    });
    await expect(
      resendInvitation(
        admin,
        "owned-sub",
        { expectedVersion: 2, confirm: true },
        randomUUID(),
        "bound",
      ),
    ).rejects.toMatchObject({ statusCode: 409 });
    expect(
      rows("MANAGEMENT_OPERATION").filter(
        (r) => r.kind === "RESEND_INVITATION",
      ),
    ).toHaveLength(0);
    expect(providerSend).not.toHaveBeenCalled();
  });
  it("retains dispatch quarantine when the provider succeeded but local confirmation failed", async () => {
    await provision();
    providerSend.mockClear();
    db.beforeCommit = (command) => {
      if (
        command.input.TransactItems?.some(
          (item) =>
            item.Put?.Item?.kind === "RESEND_INVITATION" &&
            item.Put.Item.stage === "READY",
        )
      )
        throw Error("lost local confirmation");
    };
    const result = await resendInvitation(
      admin,
      "owned-sub",
      { expectedVersion: 2, confirm: true },
      randomUUID(),
      "resend",
    );
    expect(result.statusCode).toBe(202);
    const pending = rows("MANAGEMENT_OPERATION").find(
      (row) => row.kind === "RESEND_INVITATION",
    )!;
    expect(pending.stage).toBe("INVITE_REQUESTED");
    await expect(
      resendInvitation(
        admin,
        "owned-sub",
        { expectedVersion: 2, confirm: true },
        randomUUID(),
        "again",
      ),
    ).rejects.toMatchObject({ statusCode: 409 });
    expect(
      providerSend.mock.calls.filter(
        ([c]) => c instanceof AdminCreateUserCommand,
      ),
    ).toHaveLength(1);
  });
  it("rejects missing enforced guards without reserving or sending", async () => {
    await provision();
    providerSend.mockClear();
    vi.stubEnv("LIFECYCLE_REVISION_MODE", "ENFORCED");
    try {
      await expect(
        resendInvitation(
          admin,
          "owned-sub",
          { expectedVersion: 2, confirm: true },
          randomUUID(),
          "missing",
        ),
      ).rejects.toThrow();
      expect(
        rows("MANAGEMENT_OPERATION").filter(
          (r) => r.kind === "RESEND_INVITATION",
        ),
      ).toHaveLength(0);
      expect(
        providerSend.mock.calls.filter(
          ([c]) => c instanceof AdminCreateUserCommand,
        ),
      ).toHaveLength(0);
    } finally {
      vi.stubEnv("LIFECYCLE_REVISION_MODE", "DISABLED");
    }
  });
  const resend = (key = randomUUID(), changes = {}) =>
    resendInvitation(
      admin,
      "owned-sub",
      { expectedVersion: 2, confirm: true, ...changes },
      key,
      "resend-test",
    );
  const sends = () =>
    providerSend.mock.calls.filter(
      ([c]) =>
        c instanceof AdminCreateUserCommand &&
        c.input.MessageAction === "RESEND",
    );
  const latest = () =>
    rows("MANAGEMENT_OPERATION").find((r) => r.kind === "RESEND_INVITATION")!;
  it.each(["VOLUNTEER", "CENTRE_MANAGER", "SHELTER_MANAGER"])(
    "resends owned first-login %s with durable idempotency",
    async (role) => {
      db.save(org("shelter-a", "SHELTER"));
      await provision({
        ...volunteer,
        role,
        ...(role === "VOLUNTEER"
          ? {}
          : {
              organizationId:
                role === "CENTRE_MANAGER" ? "centre-a" : "shelter-a",
              expectedOrganizationVersion: 1,
            }),
      });
      providerSend.mockClear();
      const key = randomUUID(),
        result = await resend(key);
      expect(result.statusCode).toBe(202);
      expect(latest()).toMatchObject({
        stage: "READY",
        kind: "RESEND_INVITATION",
        intentVersion: 2,
      });
      expect(await resend(key)).toEqual(result);
      expect(sends()).toHaveLength(1);
      expect(sends()[0]![0].input).not.toHaveProperty("TemporaryPassword");
      expect(rows("AUDIT").every((a) => auditSchema.safeParse(a).success)).toBe(
        true,
      );
      expect(JSON.stringify(rows("AUDIT"))).not.toContain(
        "new.person@example.com",
      );
    },
  );
  it.each([
    "TimeoutError",
    "InternalErrorException",
    "TooManyRequestsException",
    "CodeDeliveryFailureException",
  ])("quarantines dispatched %s without replay", async (name) => {
    await provision();
    providerSend.mockClear();
    providerSend.mockImplementation(async (c) => {
      if (c instanceof AdminGetUserCommand)
        return {
          Username: "owned-username",
          Enabled: true,
          UserStatus: "FORCE_CHANGE_PASSWORD",
          UserAttributes: [{ Name: "sub", Value: "owned-sub" }],
        };
      throw Object.assign(Error("private details"), { name });
    });
    const key = randomUUID(),
      accepted = await resend(key);
    expect(latest().stage).toBe("REQUIRES_REVIEW");
    expect(await resend(key)).toEqual(accepted);
    await expect(resend()).rejects.toMatchObject({ statusCode: 409 });
    await expect(
      retryInvitation(
        admin,
        latest().SK as string,
        { expectedVersion: latest().version },
        randomUUID(),
        "retry",
      ),
    ).rejects.toMatchObject({ statusCode: 409 });
    expect(sends()).toHaveLength(1);
    expect(await invitationStatus(admin, "owned-sub")).toMatchObject({
      eligible: false,
      operationId: latest().SK,
    });
  });
  it.each([
    { Username: "wrong" },
    { Enabled: false },
    { UserStatus: "CONFIRMED" },
    { UserAttributes: [{ Name: "sub", Value: "other" }] },
    {
      UserAttributes: [
        { Name: "sub", Value: "owned-sub" },
        { Name: "sub", Value: "owned-sub" },
      ],
    },
  ])("rejects ineligible identity %j", async (changes) => {
    await provision();
    providerSend.mockClear();
    providerSend.mockResolvedValue({
      Username: "owned-username",
      Enabled: true,
      UserStatus: "FORCE_CHANGE_PASSWORD",
      UserAttributes: [{ Name: "sub", Value: "owned-sub" }],
      ...changes,
    });
    await expect(resend()).rejects.toMatchObject({ statusCode: 409 });
    expect(sends()).toHaveLength(0);
  });
  it("rejects stale versions and missing confirmation", async () => {
    await provision();
    providerSend.mockClear();
    await expect(
      resend(randomUUID(), { expectedVersion: 1 }),
    ).rejects.toMatchObject({ statusCode: 409 });
    await expect(
      resend(randomUUID(), { confirm: false }),
    ).rejects.toMatchObject({ statusCode: 400 });
    expect(sends()).toHaveLength(0);
  });
  it.each([{ role: "VOLUNTEER" }, { campaignId: "other" }, { active: false }])(
    "rejects unauthorized actor %j",
    async (changes) => {
      await provision();
      providerSend.mockClear();
      await expect(
        resendInvitation(
          { ...admin, ...changes } as typeof admin,
          "owned-sub",
          { expectedVersion: 2, confirm: true },
          randomUUID(),
          "deny",
        ),
      ).rejects.toMatchObject({ statusCode: 403 });
      expect(sends()).toHaveLength(0);
    },
  );
  it("elects one dispatcher for concurrent submissions", async () => {
    await provision();
    providerSend.mockClear();
    await Promise.allSettled([resend(), resend()]);
    expect(sends()).toHaveLength(1);
    expect(
      rows("MANAGEMENT_OPERATION").filter(
        (r) => r.kind === "RESEND_INVITATION",
      ),
    ).toHaveLength(1);
  });
  it("advances and releases user revision guards atomically", async () => {
    await provision();
    providerSend.mockClear();
    vi.stubEnv("LIFECYCLE_REVISION_MODE", "ENFORCED");
    db.save(newGuard(userScope("owned-sub")));
    try {
      await resend();
      expect(db.read(guardKey(userScope("owned-sub")))).toMatchObject({
        revision: 4,
      });
      expect(db.read(guardKey(userScope("owned-sub")))).not.toHaveProperty(
        "pendingOperationId",
      );
    } finally {
      vi.stubEnv("LIFECYCLE_REVISION_MODE", "DISABLED");
    }
  });
});
beforeEach(() => {
  vi.stubEnv("TABLE_NAME", "mock-table");
  vi.stubEnv("CAMPAIGN_ID", campaignId);
  vi.stubEnv("USER_POOL_ID", "ap-south-1_TestPool");
  db = memoryDatabase();
  db.save(profile());
  db.save(org());
  db.save(org("shelter-a", "SHELTER", { active: false }));
  send.mockReset().mockImplementation(db.send);
  providerSend.mockReset().mockImplementation((async (command: unknown) => {
    if (command instanceof AdminGetUserCommand)
      return {
        Username: "owned-username",
        Enabled: true,
        UserStatus: "FORCE_CHANGE_PASSWORD",
        UserAttributes: [{ Name: "sub", Value: "owned-sub" }],
      };
    return {
      User: {
        Username: "owned-username",
        UserStatus: "FORCE_CHANGE_PASSWORD",
        Attributes: [
          { Name: "sub", Value: "owned-sub" },
          { Name: "email", Value: "new.person@example.com" },
        ],
      },
    };
  }) as never);
});
const create = (raw: unknown = organizationInput, key = randomUUID()) =>
  saveOrganization(admin, undefined, raw, key, "request-test");
const provision = (raw: unknown = volunteer, key = randomUUID()) =>
  provisionManagedUser(admin, raw, key, "request-test");
async function operation() {
  return getManagementOperation(
    admin,
    rows("MANAGEMENT_OPERATION")[0]!.SK as string,
  );
}
async function retry() {
  const op = await operation();
  return retryProvisioning(
    admin,
    op.SK,
    { expectedVersion: op.version },
    randomUUID(),
    "request-retry",
  );
}

describe("manual organization management", () => {
  it("creates an inactive organization with valid zero coordinates and immutable safe audit", async () => {
    const result = await create();
    const details = await organizationDetails(admin, result.data.id);
    expect(details).toMatchObject({
      active: false,
      latitude: 0,
      longitude: 0,
      locationPrivacy: "PROTECTED",
      version: 1,
    });
    expect(providerSend).not.toHaveBeenCalled();
    expect(
      rows("AUDIT").every((item) => auditSchema.safeParse(item).success),
    ).toBe(true);
    expect(JSON.stringify(rows("AUDIT"))).not.toContain(
      organizationInput.location.publicAddress,
    );
  });
  it.each([
    { latitude: 0 },
    { latitude: Infinity, longitude: 0 },
    { latitude: NaN, longitude: 0 },
    { latitude: 91, longitude: 0 },
    { latitude: 0, longitude: -181 },
  ])("rejects invalid coordinate pair %j", (coordinates) => {
    expect(
      manualLocationSchema.safeParse({
        ...organizationInput.location,
        coordinates,
      }).success,
    ).toBe(false);
  });
  it.each([
    { latitude: -90, longitude: -180 },
    { latitude: 90, longitude: 180 },
    { latitude: 0, longitude: 0 },
    null,
  ])("accepts coordinate boundaries %j", (coordinates) => {
    expect(
      manualLocationSchema.safeParse({
        ...organizationInput.location,
        coordinates,
      }).success,
    ).toBe(true);
  });
  it("requires explicit reviewed public disclosure", async () => {
    await expect(
      create({ ...organizationInput, locationPrivacy: "PUBLIC" }),
    ).rejects.toMatchObject({ statusCode: 400 });
    expect(
      (
        await create({
          ...organizationInput,
          locationPrivacy: "PUBLIC",
          confirmPublicDisclosure: true,
        })
      ).data.active,
    ).toBe(false);
  });
  it("replays a persistent idempotent create and rejects changed intent", async () => {
    const key = randomUUID();
    const first = await create(organizationInput, key);
    expect(await create(organizationInput, key)).toEqual(first);
    expect(rows("ORGANIZATION")).toHaveLength(3);
    await expect(
      create({ ...organizationInput, name: "Different shelter" }, key),
    ).rejects.toMatchObject({ statusCode: 409 });
  });
  it("preserves legacy coordinates and unreviewed classification on a name edit", async () => {
    db.save(org("centre-a", "CENTRE", { latitude: 19, longitude: 72 }));
    await saveOrganization(
      admin,
      "centre-a",
      { name: "Reviewed name", expectedVersion: 1 },
      randomUUID(),
      "request",
    );
    expect(await organizationDetails(admin, "centre-a")).toMatchObject({
      name: "Reviewed name",
      latitude: 19,
      longitude: 72,
      locationPrivacy: "UNREVIEWED",
      locationSource: "LEGACY_UNKNOWN",
    });
  });
  it("blocks active location movement and stale edits without introducing lifecycle writes", async () => {
    const body = {
      name: organizationInput.name,
      location: organizationInput.location,
      locationPrivacy: organizationInput.locationPrivacy,
      reviewReason: organizationInput.reviewReason,
    };
    await expect(
      saveOrganization(
        admin,
        "centre-a",
        { ...body, expectedVersion: 1 },
        randomUUID(),
        "request",
      ),
    ).rejects.toMatchObject({ code: "LOCATION_REVIEW_REQUIRED" });
    await expect(
      saveOrganization(
        admin,
        "centre-a",
        { name: "Changed", expectedVersion: 2 },
        randomUUID(),
        "request",
      ),
    ).rejects.toMatchObject({ statusCode: 409 });
    expect(
      rows("ORGANIZATION").find((row) => row.id === "centre-a")?.version,
    ).toBe(1);
  });
  it("clears both coordinates on an explicitly reviewed inactive edit", async () => {
    const first = await create();
    const body = {
      name: organizationInput.name,
      location: organizationInput.location,
      locationPrivacy: organizationInput.locationPrivacy,
      reviewReason: organizationInput.reviewReason,
    };
    await saveOrganization(
      admin,
      first.data.id,
      {
        ...body,
        expectedVersion: 1,
        location: { ...body.location, coordinates: null },
      },
      randomUUID(),
      "request",
    );
    expect(
      (await organizationDetails(admin, first.data.id)).latitude,
    ).toBeUndefined();
  });
  it("reauthorizes at the transaction boundary", async () => {
    db.beforeCommit = () => {
      db.save(profile({ active: false }));
    };
    await expect(create()).rejects.toMatchObject({ statusCode: 409 });
    expect(rows("ORGANIZATION")).toHaveLength(2);
  });
  it("lists inactive shelters and binds cursors to actor and type", async () => {
    expect(
      (await organizationManagementList(admin, { limit: 25 }, "SHELTER")).data,
    ).toHaveLength(1);
    await expect(
      organizationManagementList(
        { ...admin, campaignId: "other" },
        { limit: 25 },
      ),
    ).rejects.toMatchObject({ statusCode: 403 });
  });
});

describe("management route authorization and validation", () => {
  const request = (
    routeKey: string,
    options: {
      claims?: Record<string, string>;
      query?: string;
      body?: unknown;
      key?: string | null;
    } = {},
  ) =>
    lambdaHandler(
      {
        routeKey,
        rawQueryString: options.query ?? "",
        headers: {
          "content-type": "application/json",
          ...(options.key === null
            ? {}
            : { "Idempotency-Key": options.key ?? randomUUID() }),
        },
        body: JSON.stringify(options.body ?? volunteer),
        isBase64Encoded: false,
        requestContext: {
          requestId: "management-request",
          authorizer: {
            jwt: {
              claims: options.claims ?? {
                sub: admin.userId,
                token_use: "access",
              },
            },
          },
        },
      } as unknown as APIGatewayProxyEventV2WithJWTAuthorizer,
      {} as Context,
      () => {},
    );

  it("rejects an ID token before reading or writing application data", async () => {
    expect(
      await request("POST /users", {
        claims: { sub: admin.userId, token_use: "id" },
      }),
    ).toMatchObject({ statusCode: 401 });
    expect(send).not.toHaveBeenCalled();
    expect(providerSend).not.toHaveBeenCalled();
  });
  it.each(["DONOR", "CENTRE_MANAGER", "SHELTER_MANAGER", "VOLUNTEER"])(
    "denies %s even when the verified subject has a profile",
    async (role) => {
      db.save(
        profile({
          role,
          ...(["CENTRE_MANAGER", "SHELTER_MANAGER"].includes(role)
            ? { organizationId: "centre-a" }
            : {}),
        }),
      );
      expect(await request("POST /users")).toMatchObject({ statusCode: 403 });
      expect(rows("MANAGEMENT_OPERATION")).toHaveLength(0);
      expect(providerSend).not.toHaveBeenCalled();
    },
  );
  it.each(["limit=51", "limit=2&limit=3", "role=DONOR", "campaignId=other"])(
    "rejects invalid or duplicate query fields: %s",
    async (query) => {
      expect(await request("GET /users", { query })).toMatchObject({
        statusCode: 400,
      });
      expect(providerSend).not.toHaveBeenCalled();
    },
  );
  it("requires a persistent mutation key and rejects administrator account creation", async () => {
    expect(await request("POST /users", { key: null })).toMatchObject({
      statusCode: 400,
    });
    expect(
      await request("POST /users", { body: { ...volunteer, role: "ADMIN" } }),
    ).toMatchObject({ statusCode: 400 });
    expect(rows("MANAGEMENT_OPERATION")).toHaveLength(0);
    expect(providerSend).not.toHaveBeenCalled();
  });
  it("does not expose an unapproved lifecycle route", async () => {
    expect(await request("POST /organizations/{id}/deactivate")).toMatchObject({
      statusCode: 404,
    });
    expect(providerSend).not.toHaveBeenCalled();
    expect(rows("AUDIT")).toHaveLength(0);
  });
});

describe("durable Cognito provisioning", () => {
  it.each(["VOLUNTEER", "CENTRE_MANAGER", "SHELTER_MANAGER"])(
    "provisions %s with linked profile, generated temporary credentials and explicit invitation",
    async (role) => {
      const intent = {
        ...volunteer,
        role,
        ...(role === "VOLUNTEER"
          ? {}
          : {
              organizationId:
                role === "CENTRE_MANAGER" ? "centre-a" : "shelter-a",
              expectedOrganizationVersion: 1,
            }),
      };
      const response = await provision(intent);
      expect(response.statusCode).toBe(202);
      expect((await operation()).stage).toBe("READY");
      expect(await managedUserDetails(admin, "owned-sub")).toMatchObject({
        role,
        active: true,
      });
      const creates = providerSend.mock.calls
        .map(([command]) => command)
        .filter((command) => command instanceof AdminCreateUserCommand);
      expect(creates.map((command) => command.input.MessageAction)).toEqual([
        "SUPPRESS",
        "RESEND",
      ]);
      expect(
        creates.every(
          (command) =>
            command.input.TemporaryPassword === undefined &&
            command.input.ForceAliasCreation === false,
        ),
      ).toBe(true);
      expect(JSON.stringify([...db.records.values()])).not.toMatch(
        /TemporaryPassword|password/,
      );
      expect(
        rows("AUDIT").every((row) => auditSchema.safeParse(row).success),
      ).toBe(true);
    },
  );
  it("never accepts arbitrary roles, passwords, campaign assignment or user adoption", () => {
    for (const extra of [
      { role: "ADMIN" },
      { password: "secret" },
      { campaignId: "other" },
      { existingUserId: "someone" },
    ])
      expect(
        provisionUserSchema.safeParse({ ...volunteer, ...extra }).success,
      ).toBe(false);
  });
  it("replays the accepted operation without provisioning twice and retains the email claim", async () => {
    const key = randomUUID();
    const first = await provision(volunteer, key);
    expect(await provision(volunteer, key)).toEqual(first);
    expect(providerSend).toHaveBeenCalledTimes(3);
    await expect(provision()).rejects.toMatchObject({ statusCode: 409 });
    expect(providerSend).toHaveBeenCalledTimes(3);
  });
  it("does not adopt an existing Cognito identity even with matching email", async () => {
    providerSend.mockRejectedValueOnce(
      Object.assign(new Error("private provider message"), {
        name: "UsernameExistsException",
      }),
    );
    await provision();
    expect((await operation()).stage).toBe("REQUIRES_REVIEW");
    expect(rows("PROFILE")).toHaveLength(1);
    expect(providerSend).toHaveBeenCalledTimes(1);
    await expect(retry()).rejects.toMatchObject({ statusCode: 409 });
  });
  it("keeps an ambiguous create outcome closed and never retries it automatically", async () => {
    providerSend.mockRejectedValueOnce(
      new Error("timeout after possible create"),
    );
    await provision();
    expect((await operation()).stage).toBe("REQUIRES_REVIEW");
    await expect(retry()).rejects.toMatchObject({ statusCode: 409 });
    expect(providerSend).toHaveBeenCalledTimes(1);
  });
  it("recovers profile transaction failure from recorded provider ownership", async () => {
    db.beforeCommit = (command) => {
      if (
        command.input.TransactItems?.some(
          (item) => item.Put?.Item?.entityType === "MEMBER",
        )
      )
        throw new Error("database unavailable");
    };
    await provision();
    expect((await operation()).stage).toBe("IDENTITY_RECORDED");
    expect(rows("MEMBER")).toHaveLength(0);
    db.beforeCommit = undefined;
    await retry();
    expect((await operation()).stage).toBe("READY");
    expect(
      providerSend.mock.calls.filter(
        ([command]) =>
          command instanceof AdminCreateUserCommand &&
          command.input.MessageAction === "SUPPRESS",
      ),
    ).toHaveLength(1);
  });
  it("does not recreate an identity after the ownership checkpoint response is lost", async () => {
    db.beforeCommit = (command) => {
      if (
        command.input.TransactItems?.some(
          (item) => item.Put?.Item?.stage === "IDENTITY_RECORDED",
        )
      )
        throw new Error("checkpoint unavailable");
    };
    await provision();
    expect((await operation()).stage).toBe("CREATE_REQUESTED");
    db.beforeCommit = undefined;
    await expect(retry()).rejects.toMatchObject({ statusCode: 409 });
    expect(providerSend).toHaveBeenCalledTimes(1);
  });
  it("keeps the profile inactive after an uncertain invitation outcome", async () => {
    const defaultImplementation = providerSend.getMockImplementation()!;
    providerSend.mockImplementation(((command: unknown) => {
      if (
        command instanceof AdminCreateUserCommand &&
        command.input.MessageAction === "RESEND"
      )
        throw new Error("uncertain invitation");
      return defaultImplementation(command as never);
    }) as never);
    await provision();
    expect((await operation()).stage).toBe("REQUIRES_REVIEW");
    expect((await managedUserDetails(admin, "owned-sub")).active).toBe(false);
    await expect(retry()).rejects.toMatchObject({ statusCode: 409 });
  });
  it("recovers the final profile activation without sending another invitation", async () => {
    db.beforeCommit = (command) => {
      if (
        command.input.TransactItems?.some(
          (item) => item.Put?.Item?.stage === "READY",
        )
      )
        throw new Error("final commit unavailable");
    };
    await provision();
    expect((await operation()).stage).toBe("INVITE_QUEUED");
    expect((await managedUserDetails(admin, "owned-sub")).active).toBe(false);
    db.beforeCommit = undefined;
    await retry();
    expect((await operation()).stage).toBe("READY");
    expect(providerSend).toHaveBeenCalledTimes(3);
  });
  it("serializes concurrent submissions before external side effects", async () => {
    const key = randomUUID();
    await Promise.all([provision(volunteer, key), provision(volunteer, key)]);
    expect(rows("MANAGEMENT_OPERATION")).toHaveLength(1);
    expect(
      providerSend.mock.calls.filter(
        ([command]) =>
          command instanceof AdminCreateUserCommand &&
          command.input.MessageAction === "SUPPRESS",
      ),
    ).toHaveLength(1);
  });
  it("uses profile and member compare-and-swap for permitted display-name editing", async () => {
    await provision();
    const result = await editManagedUser(
      admin,
      "owned-sub",
      { displayName: "Updated person", expectedVersion: 2 },
      randomUUID(),
      "request",
    );
    expect(result.data.version).toBe(3);
    expect((await managedUserDetails(admin, "owned-sub")).displayName).toBe(
      "Updated person",
    );
    expect(
      db.calls.some((command) => command instanceof TransactWriteCommand),
    ).toBe(true);
  });
});

describe("lifecycle guard participation in provisioning", () => {
  it.each(["VOLUNTEER", "CENTRE_MANAGER", "SHELTER_MANAGER"] as const)(
    "guards every %s provisioning checkpoint and profile activation",
    async (role) => {
      vi.stubEnv("LIFECYCLE_REVISION_MODE", "ENFORCED");
      const scope = organizationScope(
        role === "CENTRE_MANAGER" ? "centre-a" : "shelter-a",
      );
      if (role !== "VOLUNTEER") db.save(newGuard(scope));
      const result = await provisionManagedUser(
        admin,
        {
          ...volunteer,
          role,
          ...(role === "VOLUNTEER"
            ? {}
            : {
                organizationId: scope.targetId,
                expectedOrganizationVersion: 1,
              }),
        },
        randomUUID(),
        "guard-test",
      );
      const operation = await getManagementOperation(
        admin,
        result.data.operationId,
      );
      expect(operation.stage).toBe("READY");
      expect(db.read(guardKey(userScope(operation.userId!)))).toMatchObject({
        revision: 4,
      });
      if (role !== "VOLUNTEER")
        expect(db.read(guardKey(scope))).toMatchObject({ revision: 8 });
      const before = db.read(guardKey(userScope(operation.userId!)))!.revision;
      await editManagedUser(
        admin,
        operation.userId!,
        { expectedVersion: 2, displayName: "Updated managed name" },
        randomUUID(),
        "edit",
      );
      expect(db.read(guardKey(userScope(operation.userId!)))!.revision).toBe(
        Number(before) + 1,
      );
    },
  );
});

it("retrieves existing organizations and all reviewed legacy managed roles through the administrator readers", async () => {
  const reference = randomUUID();
  for (const role of [
    "CENTRE_MANAGER",
    "SHELTER_MANAGER",
    "VOLUNTEER",
  ] as const) {
    const userId = `reviewed-${role.toLowerCase()}`;
    const p = profile({
      PK: `USER#${userId}`,
      userId,
      role,
      ...(role === "VOLUNTEER"
        ? {}
        : {
            organizationId:
              role === "CENTRE_MANAGER" ? "centre-a" : "shelter-a",
          }),
    });
    db.save(p);
    db.save({
      PK: `CAMP#${campaignId}#MEMBER`,
      SK: userId,
      entityType: "MEMBER",
      campaignId,
      profile: p,
      provenance: {
        kind: "REVIEWED_LEGACY",
        reconciliationReference: reference,
        reviewedAt: p.createdAt,
      },
    });
  }
  expect(
    (await organizationManagementList(admin, { limit: 25 }, "CENTRE")).data.map(
      (o) => o.id,
    ),
  ).toEqual(["centre-a"]);
  expect(
    (
      await organizationManagementList(admin, { limit: 25 }, "SHELTER")
    ).data.map((o) => o.id),
  ).toEqual(["shelter-a"]);
  expect(
    (await managedUsers(admin, { limit: 25 }, "VOLUNTEER")).data,
  ).toMatchObject([
    { role: "VOLUNTEER", provenance: { kind: "REVIEWED_LEGACY" } },
  ]);
  expect(
    (await managedUsers(admin, { limit: 25 }, undefined, "centre-a")).data,
  ).toMatchObject([{ role: "CENTRE_MANAGER", organizationId: "centre-a" }]);
  expect(
    (await managedUsers(admin, { limit: 25 }, undefined, "shelter-a")).data,
  ).toMatchObject([{ role: "SHELTER_MANAGER", organizationId: "shelter-a" }]);
  expect(providerSend).not.toHaveBeenCalled();
  expect(
    db.calls.filter((c) => c instanceof TransactWriteCommand),
  ).toHaveLength(0);
});
it("reads and edits reviewed legacy directory provenance without adopting a Cognito identity", async () => {
  vi.stubEnv("LIFECYCLE_REVISION_MODE", "ENFORCED");
  const userId = "legacy-volunteer",
    reference = randomUUID();
  const legacyProfile = profile({
    PK: `USER#${userId}`,
    userId,
    role: "VOLUNTEER",
  });
  db.save(legacyProfile);
  db.save(newGuard(userScope(userId)));
  db.save({
    PK: `CAMP#${campaignId}#MEMBER`,
    SK: userId,
    entityType: "MEMBER",
    campaignId,
    profile: legacyProfile,
    provenance: {
      kind: "REVIEWED_LEGACY",
      reconciliationReference: reference,
      reviewedAt: legacyProfile.createdAt,
    },
  });
  const details = await managedUserDetails(admin, userId);
  expect(details).toMatchObject({
    provenance: { kind: "REVIEWED_LEGACY", reconciliationReference: reference },
  });
  expect("operationId" in details).toBe(false);
  await editManagedUser(
    admin,
    userId,
    { expectedVersion: 1, displayName: "Reviewed name" },
    randomUUID(),
    "legacy-edit",
  );
  expect(db.read(guardKey(userScope(userId)))).toMatchObject({ revision: 2 });
  expect(providerSend).not.toHaveBeenCalled();
});
