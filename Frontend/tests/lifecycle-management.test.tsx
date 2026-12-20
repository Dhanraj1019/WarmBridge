import { Provider } from "react-redux";
import { MemoryRouter } from "react-router-dom";
import {
  act,
  cleanup,
  fireEvent,
  render,
  screen,
  waitFor,
  within,
} from "@testing-library/react";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { store } from "../src/app/store";
import { api } from "../src/services/api";
import { managementApi } from "../src/features/management/api";
import {
  LifecycleControls,
  LifecycleStatus,
} from "../src/features/management/LifecyclePanels";
import { blockerMessages } from "../src/features/management/lifecycle";
import {
  lifecycleBlockerCode,
  lifecycleOperationSchema,
  managementOperationSchema,
  type ManagedOrganization,
  type ManagedUser,
  type LifecycleOperation,
} from "../src/features/management/contracts";
import { ProvisioningStatus } from "../src/features/management/ManagementPanels";
vi.mock("aws-amplify/auth", () => ({
  fetchAuthSession: vi.fn(async () => ({
    tokens: {
      accessToken: {
        payload: { sub: "admin-sub" },
        toString: () => "synthetic-token",
      },
    },
  })),
  signOut: vi.fn(),
}));
const now = "2026-12-20T00:00:00.000Z";
const operationId = "71399192-0368-4075-af60-cb200911a10d";
const org: ManagedOrganization = {
  id: "org-a",
  type: "SHELTER",
  name: "Private shelter",
  publicAddress: "Private address",
  active: true,
  version: 4,
  createdAt: now,
  updatedAt: now,
  locationPrivacy: "PROTECTED",
  locationSource: "MANUAL",
};
const user: ManagedUser = {
  userId: "user-a",
  displayName: "Manager Alpha",
  role: "SHELTER_MANAGER",
  active: true,
  version: 7,
  createdAt: now,
  updatedAt: now,
  operationId,
  organizationId: org.id,
};
let operation: LifecycleOperation;
let writes: Request[];
let fail: number | "network" | undefined;
let hold: (() => void) | undefined;
const response = (data: unknown, status = 200) =>
  new Response(JSON.stringify({ success: true, data, requestId: "fixture" }), {
    status,
    headers: { "Content-Type": "application/json" },
  });
beforeEach(() => {
  vi.stubEnv("VITE_ADMIN_LIFECYCLE_ENABLED", "true");
  // jsdom does not implement native modal methods; real focus behavior is checked in Chrome.
  Object.defineProperty(HTMLDialogElement.prototype, "showModal", {
    configurable: true,
    value: function (this: HTMLDialogElement) {
      this.open = true;
    },
  });
  Object.defineProperty(HTMLDialogElement.prototype, "close", {
    configurable: true,
    value: function (this: HTMLDialogElement) {
      this.open = false;
    },
  });
  store.dispatch(api.util.resetApiState());
  writes = [];
  fail = undefined;
  hold = undefined;
  operation = {
    operationId,
    kind: "DEACTIVATE_USER",
    targetId: user.userId,
    state: "RUNNING",
    stage: "LOCAL_DISABLED",
    version: 3,
    updatedAt: now,
    retryAllowed: true,
    reviewRequired: false,
  };
  vi.stubGlobal(
    "fetch",
    vi.fn(async (input: RequestInfo | URL) => {
      const request = input instanceof Request ? input : new Request(input);
      if (request.method !== "GET") {
        writes.push(request.clone());
        if (fail === "network")
          throw new TypeError("synthetic network failure");
        if (typeof fail === "number")
          return new Response(
            JSON.stringify({
              success: false,
              error: { code: "MANAGEMENT_CONFLICT", message: "synthetic" },
            }),
            { status: fail },
          );
        if (hold)
          await new Promise<void>((resolve) => {
            hold = resolve;
          });
        return response({ operationId }, 202);
      }
      return response(operation);
    }),
  );
});
afterEach(() => {
  cleanup();
  store.dispatch(api.util.resetApiState());
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
  vi.unstubAllEnvs();
});
function view(children: React.ReactNode) {
  return render(
    <Provider store={store}>
      <MemoryRouter>{children}</MemoryRouter>
    </Provider>,
  );
}
function fill() {
  fireEvent.change(screen.getByLabelText("Reason (required)"), {
    target: { value: "Reviewed idle operation" },
  });
  for (const box of screen.getAllByRole("checkbox")) fireEvent.click(box);
}
async function submit() {
  fireEvent.click(
    screen.getByRole("button", { name: "Confirm lifecycle request" }),
  );
  await waitFor(() => expect(writes.length).toBeGreaterThan(0));
}

it.each([undefined, "false", "TRUE", "invalid"])(
  "defaults unavailable for feature value %s without sending writes",
  (value) => {
    vi.stubEnv("VITE_ADMIN_LIFECYCLE_ENABLED", value);
    view(<LifecycleControls target={org} />);
    expect(
      screen.getByText(/unavailable until the operator/),
    ).toBeInTheDocument();
    expect(
      screen.queryByRole("button", { name: "Deactivate organization" }),
    ).not.toBeInTheDocument();
    expect(writes).toHaveLength(0);
  },
);
it.each(["CENTRE", "SHELTER"] as const)(
  "submits activation and deactivation for %s with reviewed versions",
  async (type) => {
    const target = { ...org, type, active: false };
    const rendered = view(<LifecycleControls target={target} />);
    fireEvent.click(
      screen.getByRole("button", { name: "Activate organization" }),
    );
    fill();
    await submit();
    expect(new URL(writes[0].url).pathname).toBe(
      "/organizations/org-a/activate",
    );
    expect(await writes[0].json()).toEqual({
      expectedVersion: 4,
      reason: "Reviewed idle operation",
      confirm: true,
    });
    expect(screen.getByText(/Organization status:/)).toHaveTextContent(
      "Inactive",
    );
    rendered.unmount();
    writes = [];
    view(<LifecycleControls target={{ ...org, type }} />);
    fireEvent.click(
      screen.getByRole("button", { name: "Deactivate organization" }),
    );
    fill();
    await submit();
    expect(new URL(writes[0].url).pathname).toBe(
      "/organizations/org-a/deactivate",
    );
  },
);
it.each(["CENTRE_MANAGER", "SHELTER_MANAGER", "VOLUNTEER"] as const)(
  "submits both user actions for %s without sensitive provider identifiers",
  async (role) => {
    const rendered = view(
      <LifecycleControls target={{ ...user, role, active: false }} />,
    );
    fireEvent.click(screen.getByRole("button", { name: "Activate account" }));
    fill();
    await submit();
    expect(new URL(writes[0].url).pathname).toBe("/users/user-a/activate");
    expect(await writes[0].json()).toMatchObject({
      expectedVersion: 7,
      confirm: true,
    });
    rendered.unmount();
    writes = [];
    view(<LifecycleControls target={{ ...user, role }} />);
    fireEvent.click(screen.getByRole("button", { name: "Deactivate account" }));
    fill();
    await submit();
    expect(new URL(writes[0].url).pathname).toBe("/users/user-a/deactivate");
    expect(
      screen.getByText(/Reactivated users must authenticate again/),
    ).toBeInTheDocument();
  },
);
it("requires deliberate combined selection, two confirmations and both versions", async () => {
  view(<LifecycleControls target={user} organization={org} />);
  expect(screen.queryByRole("dialog")).not.toBeInTheDocument();
  fireEvent.click(
    screen.getByRole("button", {
      name: "Deactivate organization and this manager",
    }),
  );
  const dialog = screen.getByRole("dialog");
  expect(within(dialog).getByText(org.name)).toBeInTheDocument();
  expect(within(dialog).getByText(user.displayName)).toBeInTheDocument();
  fireEvent.change(screen.getByLabelText("Reason (required)"), {
    target: { value: "Reviewed safe closure" },
  });
  fireEvent.click(screen.getAllByRole("checkbox")[0]);
  fireEvent.submit(dialog.querySelector("form")!);
  expect(writes).toHaveLength(0);
  fireEvent.click(screen.getAllByRole("checkbox")[1]);
  await submit();
  expect(new URL(writes[0].url).pathname).toBe(
    "/organizations/org-a/deactivate-with-last-manager",
  );
  expect(await writes[0].json()).toEqual({
    expectedVersion: 4,
    managerId: "user-a",
    expectedManagerVersion: 7,
    reason: "Reviewed safe closure",
    confirmOrganization: true,
    confirmManager: true,
  });
});
it.each(["", "tiny", "review\nwith newline"])(
  "rejects invalid reason %j without a write",
  (reason) => {
    view(<LifecycleControls target={org} />);
    fireEvent.click(
      screen.getByRole("button", { name: "Deactivate organization" }),
    );
    fireEvent.change(screen.getByLabelText("Reason (required)"), {
      target: { value: reason },
    });
    fireEvent.click(screen.getByRole("checkbox"));
    fireEvent.submit(screen.getByRole("dialog").querySelector("form")!);
    expect(writes).toHaveLength(0);
  },
);
it("retains draft, reviewed version and submission key after unknown result, and prevents duplicates", async () => {
  fail = "network";
  view(<LifecycleControls target={org} />);
  fireEvent.click(
    screen.getByRole("button", { name: "Deactivate organization" }),
  );
  fill();
  await submit();
  await screen.findByText(/result could not be confirmed/);
  expect(screen.getByLabelText("Reason (required)")).toHaveValue(
    "Reviewed idle operation",
  );
  fail = undefined;
  hold = () => {};
  const button = screen.getByRole("button", {
    name: "Confirm lifecycle request",
  });
  fireEvent.click(button);
  fireEvent.click(button);
  await waitFor(() => expect(writes).toHaveLength(2));
  expect(writes[0].headers.get("Idempotency-Key")).toBe(
    writes[1].headers.get("Idempotency-Key"),
  );
  expect(await writes[0].json()).toEqual(await writes[1].json());
  await act(async () => hold?.());
  await screen.findByText(/Lifecycle request accepted/);
});
it("preserves draft after stale-version response without claiming a status change", async () => {
  fail = 409;
  view(<LifecycleControls target={org} />);
  fireEvent.click(
    screen.getByRole("button", { name: "Deactivate organization" }),
  );
  fill();
  await submit();
  await screen.findByText(/record or operation changed/);
  expect(screen.getByLabelText("Reason (required)")).toHaveValue(
    "Reviewed idle operation",
  );
  expect(
    screen.queryByText("Lifecycle change confirmed"),
  ).not.toBeInTheDocument();
  expect(screen.getByText(/Organization status:/)).toHaveTextContent("Active");
});
it("freezes both reviewed versions while the modal is open", () => {
  const rendered = view(<LifecycleControls target={user} organization={org} />);
  fireEvent.click(
    screen.getByRole("button", {
      name: "Deactivate organization and this manager",
    }),
  );
  fill();
  rendered.rerender(
    <Provider store={store}>
      <MemoryRouter>
        <LifecycleControls
          target={{ ...user, version: 8 }}
          organization={org}
        />
      </MemoryRouter>
    </Provider>,
  );
  expect(
    screen.getByRole("button", { name: "Confirm lifecycle request" }),
  ).toBeDisabled();
  expect(
    screen.getByText(/Details changed while this dialog/),
  ).toBeInTheDocument();
  expect(screen.getByLabelText("Reason (required)")).toHaveValue(
    "Reviewed idle operation",
  );
});
it.each(lifecycleBlockerCode.options)(
  "explains backend blocker %s",
  async (code) => {
    operation = {
      ...operation,
      state: "BLOCKED",
      stage: "BLOCKERS_FOUND",
      retryAllowed: false,
      blockers: [{ code, count: 2 }],
    };
    view(<LifecycleStatus id={operationId} />);
    expect(
      await screen.findByText(blockerMessages[code], { exact: false }),
    ).toBeInTheDocument();
    expect(
      screen.queryByRole("button", { name: "Resume lifecycle operation" }),
    ).not.toBeInTheDocument();
  },
);
it.each([
  "ENABLE_REQUESTED",
  "DISABLE_REQUESTED",
  "SIGNOUT_REQUESTED",
] as const)(
  "quarantines uncertain %s without retry even with inconsistent retryAllowed",
  async (stage) => {
    operation = {
      ...operation,
      stage,
      state: "REQUIRES_REVIEW",
      retryAllowed: true,
      reviewRequired: true,
      errorCode: "PROVIDER_OUTCOME_UNKNOWN",
    };
    view(<LifecycleStatus id={operationId} />);
    await screen.findByText("Operator review required");
    expect(
      screen.queryByRole("button", { name: "Resume lifecycle operation" }),
    ).not.toBeInTheDocument();
    expect(writes).toHaveLength(0);
  },
);
it("retries a confirmed provider stage idempotently without claiming completion", async () => {
  operation = {
    ...operation,
    stage: "ENABLE_CONFIRMED",
    kind: "ACTIVATE_USER",
    state: "RETRYABLE",
    errorCode: "DEPENDENCY_UNAVAILABLE",
  };
  fail = "network";
  view(<LifecycleStatus id={operationId} />);
  fireEvent.click(
    await screen.findByRole("button", { name: "Resume lifecycle operation" }),
  );
  await screen.findByText(/result could not be confirmed/);
  fail = undefined;
  fireEvent.click(
    screen.getByRole("button", { name: "Resume lifecycle operation" }),
  );
  await screen.findByText(/Recovery request accepted/);
  expect(writes).toHaveLength(2);
  expect(writes[0].headers.get("Idempotency-Key")).toBe(
    writes[1].headers.get("Idempotency-Key"),
  );
  expect(await writes[0].json()).toEqual({ expectedVersion: 3 });
  expect(
    screen.queryByText("Lifecycle change confirmed"),
  ).not.toBeInTheDocument();
});
it("does not replace a newer operation with a delayed lower-version response", async () => {
  operation = {
    ...operation,
    version: 9,
    state: "REQUIRES_REVIEW",
    stage: "DISABLE_REQUESTED",
    reviewRequired: true,
    retryAllowed: false,
  };
  view(<LifecycleStatus id={operationId} />);
  await screen.findByText("Operator review required");
  operation = {
    ...operation,
    version: 2,
    state: "RUNNING",
    stage: "RESERVED",
    reviewRequired: false,
    retryAllowed: true,
  };
  fireEvent.click(screen.getByRole("button", { name: "Refresh status" }));
  await waitFor(() =>
    expect(
      store.getState().api.queries[`managementOperation("${operationId}")`]
        ?.status,
    ).toBe("fulfilled"),
  );
  expect(screen.getByText("Operator review required")).toBeInTheDocument();
  expect(
    screen.queryByRole("button", { name: "Resume lifecycle operation" }),
  ).not.toBeInTheDocument();
});
it("keeps the provisioning DTO and READY invitation workflow compatible", async () => {
  const provision = {
    operationId,
    displayName: "Provisioned person",
    role: "VOLUNTEER",
    stage: "READY",
    version: 3,
    updatedAt: now,
    retryAllowed: false,
    reviewRequired: false,
  };
  expect(managementOperationSchema.parse(provision)).toEqual(provision);
  vi.stubGlobal(
    "fetch",
    vi.fn(async () => response(provision)),
  );
  view(<ProvisioningStatus id={operationId} />);
  await screen.findByText("Invitation queued");
  expect(
    screen.getByText(/Email delivery is not confirmed/),
  ).toBeInTheDocument();
});
it("rejects sensitive or unsupported provider fields in lifecycle responses", () => {
  expect(
    lifecycleOperationSchema.safeParse({
      ...operation,
      username: "private-provider-id",
    }).success,
  ).toBe(false);
});
it("requires the ordinary record confirmation as well as a valid reason", () => {
  view(<LifecycleControls target={org} />);
  fireEvent.click(
    screen.getByRole("button", { name: "Deactivate organization" }),
  );
  fireEvent.change(screen.getByLabelText("Reason (required)"), {
    target: { value: "Reviewed idle record" },
  });
  fireEvent.submit(screen.getByRole("dialog").querySelector("form")!);
  expect(writes).toHaveLength(0);
});
it("returns focus to the lifecycle launcher after cancellation", async () => {
  view(<LifecycleControls target={org} />);
  const launcher = screen.getByRole("button", {
    name: "Deactivate organization",
  });
  fireEvent.click(launcher);
  fireEvent.click(screen.getByRole("button", { name: "Cancel" }));
  await waitFor(() => expect(launcher).toHaveFocus());
});
it("keeps lifecycle recovery disabled while still permitting read-only status when rollout is off", async () => {
  vi.stubEnv("VITE_ADMIN_LIFECYCLE_ENABLED", "false");
  operation = { ...operation, state: "RETRYABLE", stage: "DISABLE_CONFIRMED" };
  view(<LifecycleStatus id={operationId} />);
  await screen.findByText("Lifecycle recovery available");
  expect(
    screen.queryByRole("button", { name: "Resume lifecycle operation" }),
  ).not.toBeInTheDocument();
  expect(screen.getByRole("button", { name: "Refresh status" })).toBeEnabled();
});
it("preserves an unknown submission draft when the backend reports lifecycle unavailable", async () => {
  fail = 404;
  view(<LifecycleControls target={org} />);
  fireEvent.click(
    screen.getByRole("button", { name: "Deactivate organization" }),
  );
  fill();
  await submit();
  await screen.findByText(/Lifecycle actions are unavailable/);
  expect(screen.getByLabelText("Reason (required)")).toHaveValue(
    "Reviewed idle operation",
  );
});
it("tracks lifecycle responses on the existing management operation view", async () => {
  operation = {
    ...operation,
    state: "SUCCEEDED",
    stage: "DISABLE_CONFIRMED",
    retryAllowed: false,
  };
  view(<ProvisioningStatus id={operationId} />);
  await screen.findByText("Lifecycle change confirmed");
  expect(screen.queryByText("Invitation queued")).not.toBeInTheDocument();
  const cached = managementApi.endpoints.managementOperation.select(
    operationId,
  )(store.getState());
  expect(cached.data?.data).toMatchObject({ state: "SUCCEEDED" });
});
