import {
  managedUserSchema,
  type ManagedUser,
} from "../src/features/management/contracts";
import { Provider } from "react-redux";
import { MemoryRouter } from "react-router-dom";
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { AppRoutes } from "../src/app/router";
import { store } from "../src/app/store";
import { sessionActions } from "../src/features/auth/sessionSlice";
import { api } from "../src/services/api";

vi.mock("aws-amplify/auth", () => ({
  fetchAuthSession: vi.fn(async () => ({
    tokens: {
      accessToken: {
        payload: { sub: "admin-sub" },
        toString: () => "synthetic-token",
      },
    },
  })),
  signIn: vi.fn(),
  confirmSignIn: vi.fn(),
  signOut: vi.fn(),
}));
vi.mock("aws-amplify/utils", () => ({
  Hub: { listen: vi.fn(() => () => {}) },
}));
const now = "2026-12-19T00:00:00.000Z",
  operationId = "71399192-0368-4075-af60-cb200911a10d";
const organization = {
  id: "org-a",
  type: "SHELTER",
  name: "Private shelter",
  publicAddress: "Private manual address",
  active: false,
  version: 1,
  latitude: 0,
  longitude: 0,
  locationPrivacy: "PROTECTED",
  locationSource: "MANUAL",
  createdAt: now,
  updatedAt: now,
};
const operation = {
  operationId,
  stage: "REQUIRES_REVIEW",
  version: 3,
  updatedAt: now,
  retryAllowed: false,
  reviewRequired: true,
  displayName: "New person",
  role: "VOLUNTEER",
};
let currentOperation = { ...operation };
let currentUser: ManagedUser = {
  userId: "volunteer-a",
  displayName: "Volunteer name",
  role: "VOLUNTEER",
  active: true,
  version: 2,
  createdAt: now,
  updatedAt: now,
  operationId,
};
let readFailure = false;
let directoryFailure: number | "NETWORK" | undefined;
let pagination = false;
let requests: Request[];
let failWrite: boolean;
let invitationEligible = true;
let currentOrganization = { ...organization };
const response = (data: unknown, list = false, status = 200) =>
  new Response(
    JSON.stringify({
      success: true,
      data,
      requestId: "request-test",
      ...(list ? { meta: { nextCursor: null } } : {}),
    }),
    { status, headers: { "Content-Type": "application/json" } },
  );
beforeEach(() => {
  requests = [];
  sessionStorage.clear();
  invitationEligible = true;
  Object.defineProperty(HTMLDialogElement.prototype, "showModal", {
    configurable: true,
    value() {
      this.setAttribute("open", "");
    },
  });
  Object.defineProperty(HTMLDialogElement.prototype, "close", {
    configurable: true,
    value() {
      this.removeAttribute("open");
    },
  });
  currentOperation = { ...operation };
  currentUser = {
    userId: "volunteer-a",
    displayName: "Volunteer name",
    role: "VOLUNTEER",
    active: true,
    version: 2,
    createdAt: now,
    updatedAt: now,
    operationId,
  };
  readFailure = false;
  directoryFailure = undefined;
  pagination = false;
  failWrite = false;
  currentOrganization = { ...organization };
  store.dispatch(api.util.resetApiState());
  store.dispatch(sessionActions.forget({}));
  store.dispatch(
    sessionActions.complete({
      epoch: store.getState().session.epoch,
      status: "authenticated",
      profile: {
        userId: "admin-sub",
        campaignId: "winter-demo-2026",
        role: "ADMIN",
        displayName: "Admin",
        active: true,
      },
    }),
  );
  vi.stubGlobal(
    "fetch",
    vi.fn(async (input: RequestInfo | URL) => {
      const request = input instanceof Request ? input : new Request(input);
      requests.push(request.clone());
      const url = new URL(request.url);
      if (url.pathname === "/locations/config")
        return response({ enabled: false });
      if (
        request.method === "GET" &&
        (url.pathname === "/management/organizations" ||
          url.pathname === "/users")
      ) {
        if (directoryFailure === "NETWORK")
          throw new TypeError("Synthetic CORS/network failure");
        if (typeof directoryFailure === "number")
          return new Response(JSON.stringify({ message: "Not Found" }), {
            status: directoryFailure,
            headers: { "Content-Type": "application/json" },
          });
      }
      if (request.method !== "GET") {
        if (failWrite) throw new TypeError("test network failure");
        if (url.pathname.endsWith("/invitation"))
          return response({ operationId }, false, 202);
        if (url.pathname === "/users/volunteer-a") {
          const body = (await request.clone().json()) as {
            displayName: string;
            expectedVersion: number;
          };
          currentUser = {
            ...currentUser,
            displayName: body.displayName,
            version: body.expectedVersion + 1,
          };
          return response({
            id: currentUser.userId,
            version: currentUser.version,
            active: currentUser.active,
          });
        }
        if (url.pathname === "/users" || url.pathname.endsWith("/retry"))
          return response({ operationId }, false, 202);
        return response({ id: "org-a", version: 1, active: false });
      }
      if (readFailure) return new Response("{}", { status: 503 });
      if (url.pathname.endsWith("/invitation"))
        return response({
          eligible: invitationEligible,
          reason: invitationEligible
            ? "Awaiting first password change."
            : "Confirmed accounts are ineligible.",
        });
      if (url.pathname === "/users/volunteer-a") return response(currentUser);
      if (url.pathname === "/management/organizations")
        return response([organization], true);
      if (url.pathname === "/organizations/org-a")
        return response(currentOrganization);
      if (url.pathname === "/users") {
        if (pagination && !url.searchParams.has("cursor"))
          return new Response(
            JSON.stringify({
              success: true,
              data: [],
              requestId: "request-test",
              meta: { nextCursor: "next-managed-page" },
            }),
            { headers: { "Content-Type": "application/json" } },
          );
        return response(pagination ? [currentUser] : [], true);
      }
      if (url.pathname === "/management-operations")
        return response([currentOperation], true);
      if (url.pathname.startsWith("/management-operations/"))
        return response(currentOperation);
      return response({});
    }),
  );
});
afterEach(() => {
  cleanup();
  store.dispatch(api.util.resetApiState());
  vi.unstubAllGlobals();
});
function view(path: string) {
  return render(
    <Provider store={store}>
      <MemoryRouter initialEntries={[path]}>
        <AppRoutes />
      </MemoryRouter>
    </Provider>,
  );
}
it("confirms invitation resend without claiming email delivery or completion", async () => {
  view("/admin/volunteers/volunteer-a");
  const button = await screen.findByRole("button", {
    name: "Resend invitation",
  });
  await screen.findByText("Awaiting first password change.");
  fireEvent.click(button);
  expect(await screen.findByRole("dialog")).toHaveTextContent(
    "Cognito will replace the temporary password",
  );
  fireEvent.click(
    screen.getByRole("button", { name: "Confirm resend invitation" }),
  );
  await screen.findByText(
    /Request accepted. Check the confirmed operation status/,
  );
  const writes = requests.filter(
    (r) => r.method === "POST" && r.url.endsWith("/invitation"),
  );
  expect(writes).toHaveLength(1);
  expect(await writes[0]!.json()).toEqual({
    expectedVersion: 2,
    confirm: true,
  });
  expect(writes[0]!.headers.get("Idempotency-Key")).toBeTruthy();
  expect(
    screen.queryByText("Invitation successfully resent"),
  ).not.toBeInTheDocument();
});
it("keeps the resend identity across uncertain requests and duplicate clicks", async () => {
  failWrite = true;
  view("/admin/volunteers/volunteer-a");
  await screen.findByText("Awaiting first password change.");
  fireEvent.click(screen.getByRole("button", { name: "Resend invitation" }));
  const confirm = await screen.findByRole("button", {
    name: "Confirm resend invitation",
  });
  fireEvent.click(confirm);
  fireEvent.click(confirm);
  await screen.findByText(/could not|failed|connection/i, {
    selector: '[role="alert"]',
  });
  failWrite = false;
  fireEvent.click(
    screen.getByRole("button", { name: "Confirm resend invitation" }),
  );
  await screen.findByText(
    /Request accepted. Check the confirmed operation status/,
  );
  const writes = requests.filter(
    (r) => r.method === "POST" && r.url.endsWith("/invitation"),
  );
  expect(writes).toHaveLength(2);
  expect(writes[0]!.headers.get("Idempotency-Key")).toBe(
    writes[1]!.headers.get("Idempotency-Key"),
  );
});
it("shows ineligible invitation guidance with no send action", async () => {
  invitationEligible = false;
  view("/admin/volunteers/volunteer-a");
  await screen.findByText("Confirmed accounts are ineligible.");
  expect(
    screen.getByRole("button", { name: "Resend invitation" }),
  ).toBeDisabled();
});
it("retains an uncertain resend key after leaving and reopening account details", async () => {
  failWrite = true;
  const first = view("/admin/volunteers/volunteer-a");
  await screen.findByText("Awaiting first password change.");
  fireEvent.click(screen.getByRole("button", { name: "Resend invitation" }));
  fireEvent.click(
    await screen.findByRole("button", { name: "Confirm resend invitation" }),
  );
  await screen.findByText(/could not|failed|connection/i, {
    selector: '[role="alert"]',
  });
  first.unmount();
  failWrite = false;
  view("/admin/volunteers/volunteer-a");
  await screen.findByText("Awaiting first password change.");
  fireEvent.click(screen.getByRole("button", { name: "Resend invitation" }));
  fireEvent.click(
    await screen.findByRole("button", { name: "Confirm resend invitation" }),
  );
  await screen.findByText(
    /Request accepted. Check the confirmed operation status/,
  );
  const writes = requests.filter(
    (r) => r.method === "POST" && r.url.endsWith("/invitation"),
  );
  expect(writes).toHaveLength(2);
  expect(writes[0]!.headers.get("Idempotency-Key")).toBe(
    writes[1]!.headers.get("Idempotency-Key"),
  );
});
it.each(["/admin/collection-centres", "/admin/shelters", "/admin/volunteers"])(
  "explains missing management deployment on %s without showing an empty directory",
  async (path) => {
    directoryFailure = 404;
    view(path);
    expect(await screen.findByRole("alert")).toHaveTextContent(
      "management API must be deployed",
    );
    expect(screen.getByRole("button", { name: "Try again" })).toBeEnabled();
    expect(screen.queryByText(/No .* on this page/)).not.toBeInTheDocument();
  },
);
it.each(["/admin/collection-centres", "/admin/shelters", "/admin/volunteers"])(
  "explains the CORS-masked request failure on %s",
  async (path) => {
    directoryFailure = "NETWORK";
    view(path);
    expect(await screen.findByRole("alert")).toHaveTextContent(
      "verify backend deployment and the allowed browser origin",
    );
    expect(screen.queryByText(/No .* on this page/)).not.toBeInTheDocument();
  },
);
it("includes reviewed legacy volunteers in the directory description", async () => {
  view("/admin/volunteers");
  expect(
    await screen.findByText(
      /includes provisioned and reviewed legacy volunteers/,
    ),
  ).toBeInTheDocument();
  expect(
    screen.queryByText(
      /lists accounts created through administrator management/,
    ),
  ).not.toBeInTheDocument();
});
function fillOrganization() {
  fireEvent.change(screen.getByLabelText("Name"), {
    target: { value: "New shelter" },
  });
  fireEvent.change(screen.getByLabelText("Address"), {
    target: { value: "Private manual address" },
  });
  fireEvent.change(screen.getByLabelText("Privacy review reason"), {
    target: { value: "Reviewed safe classification" },
  });
}
it("creates a protected manual shelter with valid zero coordinates and no provider requests", async () => {
  view("/admin/shelters/new");
  fillOrganization();
  fireEvent.change(screen.getByLabelText("Latitude (optional)"), {
    target: { value: "0" },
  });
  fireEvent.change(screen.getByLabelText("Longitude (optional)"), {
    target: { value: "0" },
  });
  fireEvent.click(screen.getByRole("button", { name: "Save organization" }));
  await screen.findByRole("heading", { name: "Private shelter" });
  const write = requests.find((request) => request.method === "POST")!;
  expect(await write.json()).toMatchObject({
    type: "SHELTER",
    locationPrivacy: "PROTECTED",
    location: { mode: "MANUAL", coordinates: { latitude: 0, longitude: 0 } },
  });
  expect(write.headers.get("Idempotency-Key")).toMatch(/^[a-f0-9-]{36}$/);
  expect(
    requests.every(
      (request) => new URL(request.url).hostname === "warmbridge.test",
    ),
  ).toBe(true);
  expect(document.querySelector("canvas")).toBeNull();
});
it("rejects an unpaired coordinate before writing", async () => {
  view("/admin/collection-centres/new");
  fillOrganization();
  fireEvent.change(screen.getByLabelText("Latitude (optional)"), {
    target: { value: "0" },
  });
  fireEvent.click(screen.getByRole("button", { name: "Save organization" }));
  expect(await screen.findByText(/Enter both coordinates/)).toBeInTheDocument();
  expect(requests.filter((request) => request.method !== "GET")).toHaveLength(
    0,
  );
});
it("retains the idempotency key after an uncertain write", async () => {
  view("/admin/shelters/new");
  fillOrganization();
  failWrite = true;
  fireEvent.click(screen.getByRole("button", { name: "Save organization" }));
  await screen.findByText(/result could not be confirmed/);
  failWrite = false;
  fireEvent.click(screen.getByRole("button", { name: "Save organization" }));
  await screen.findByRole("heading", { name: "Private shelter" });
  const writes = requests.filter((request) => request.method === "POST");
  expect(writes).toHaveLength(2);
  expect(writes[0].headers.get("Idempotency-Key")).toBe(
    writes[1].headers.get("Idempotency-Key"),
  );
});
it("retains an edited draft and submission key after an uncertain update", async () => {
  view("/admin/shelters/org-a/edit");
  await screen.findByLabelText("Name");
  fireEvent.change(screen.getByLabelText("Name"), {
    target: { value: "Renamed shelter" },
  });
  fireEvent.change(screen.getByLabelText("Privacy review reason"), {
    target: { value: "Reviewed existing location" },
  });
  failWrite = true;
  fireEvent.click(screen.getByRole("button", { name: "Save organization" }));
  await screen.findByText(/result could not be confirmed/);
  expect(screen.getByLabelText("Name")).toHaveValue("Renamed shelter");
  failWrite = false;
  fireEvent.click(screen.getByRole("button", { name: "Save organization" }));
  await screen.findByRole("heading", { name: "Private shelter" });
  const writes = requests.filter((request) => request.method === "PATCH");
  expect(writes).toHaveLength(2);
  expect(writes[0].headers.get("Idempotency-Key")).toBe(
    writes[1].headers.get("Idempotency-Key"),
  );
  expect(await writes[0].json()).toEqual(await writes[1].json());
});
it("shows the actual legacy classification and submits only the active organization's name", async () => {
  currentOrganization = {
    ...organization,
    active: true,
    locationPrivacy: "UNREVIEWED",
    locationSource: "LEGACY_UNKNOWN",
  };
  view("/admin/shelters/org-a/edit");
  await screen.findByLabelText("Name");
  expect(screen.getByLabelText("Location privacy")).toHaveValue("UNREVIEWED");
  expect(screen.getByLabelText("Location privacy")).toBeDisabled();
  fireEvent.change(screen.getByLabelText("Name"), {
    target: { value: "Renamed active shelter" },
  });
  fireEvent.click(screen.getByRole("button", { name: "Save organization" }));
  await screen.findByRole("heading", { name: "Private shelter" });
  expect(
    await requests.find((request) => request.method === "PATCH")!.json(),
  ).toEqual({ name: "Renamed active shelter", expectedVersion: 1 });
});
it("creates only a volunteer role from the volunteer form and navigates to durable status", async () => {
  view("/admin/volunteers/new");
  fireEvent.change(screen.getByLabelText("Full name"), {
    target: { value: "New person" },
  });
  fireEvent.change(screen.getByLabelText("Email address"), {
    target: { value: "person@example.com" },
  });
  fireEvent.click(
    screen.getByRole("button", { name: "Create account and invite" }),
  );
  await screen.findByRole("heading", { name: "Review required" });
  expect(
    await requests.find((request) => request.method === "POST")!.json(),
  ).toEqual({
    role: "VOLUNTEER",
    displayName: "New person",
    email: "person@example.com",
  });
  expect(
    screen.queryByRole("button", { name: "Resume provisioning" }),
  ).toBeNull();
});
it("binds manager invitations to the organization and shows no activation controls", async () => {
  view("/admin/shelters/org-a");
  await screen.findByRole("heading", { name: "Invite a manager" });
  fireEvent.change(screen.getByLabelText("Full name"), {
    target: { value: "New person" },
  });
  fireEvent.change(screen.getByLabelText("Email address"), {
    target: { value: "person@example.com" },
  });
  fireEvent.click(
    screen.getByRole("button", { name: "Create account and invite" }),
  );
  await screen.findByRole("heading", { name: "Review required" });
  expect(
    await requests.find((request) => request.method === "POST")!.json(),
  ).toMatchObject({
    role: "SHELTER_MANAGER",
    organizationId: "org-a",
    expectedOrganizationVersion: 1,
  });
  expect(
    screen.queryByRole("button", { name: /deactivate|activate/i }),
  ).toBeNull();
});
it("exposes accepted operations even before any member profile exists", async () => {
  view("/admin/management-operations");
  const link = await screen.findByRole("link", { name: "New person" });
  await userEvent.click(link);
  expect(
    await screen.findByRole("heading", { name: "Review required" }),
  ).toBeInTheDocument();
});
it("keeps management pages behind the administrator role guard", async () => {
  store.dispatch(
    sessionActions.complete({
      epoch: store.getState().session.epoch,
      status: "authenticated",
      profile: {
        userId: "donor-sub",
        campaignId: "winter-demo-2026",
        role: "DONOR",
        displayName: "Donor",
        active: true,
      },
    }),
  );
  view("/admin/shelters/new");
  expect(screen.queryByLabelText("Privacy review reason")).toBeNull();
  expect(requests).toHaveLength(0);
});

it("keeps protected location data unchanged during a name-only inactive edit", async () => {
  currentOrganization.locationPrivacy = "UNREVIEWED";
  view("/admin/shelters/org-a/edit");
  await screen.findByLabelText("Name");
  fireEvent.click(
    screen.getByLabelText("Update address, coordinates and privacy review"),
  );
  fireEvent.change(screen.getByLabelText("Name"), {
    target: { value: "Name-only edit" },
  });
  fireEvent.click(screen.getByRole("button", { name: "Save organization" }));
  await screen.findByText("Organization updated.");
  expect(await requests.find((r) => r.method === "PATCH")!.json()).toEqual({
    name: "Name-only edit",
    expectedVersion: 1,
  });
});
it("requires explicit public disclosure consent before submitting manual coordinates", async () => {
  view("/admin/shelters/new");
  fillOrganization();
  fireEvent.change(screen.getByLabelText("Location privacy"), {
    target: { value: "PUBLIC" },
  });
  fireEvent.click(screen.getByRole("button", { name: "Save organization" }));
  expect(
    await screen.findByText(
      "Confirm the public disclosure review before saving.",
    ),
  ).toBeInTheDocument();
  expect(
    requests.filter((r) => new URL(r.url).pathname !== "/locations/config"),
  ).toHaveLength(0);
  expect(requests.every((r) => r.method === "GET")).toBe(true);
  fireEvent.click(
    screen.getByLabelText(/I have reviewed and approve public disclosure/),
  );
  fireEvent.click(screen.getByRole("button", { name: "Save organization" }));
  await screen.findByText("Organization created. It remains inactive.");
  expect(await requests.find((r) => r.method === "POST")!.json()).toMatchObject(
    { locationPrivacy: "PUBLIC", confirmPublicDisclosure: true },
  );
});
it("provisions only a centre manager from a collection centre and explains inactive limits", async () => {
  currentOrganization.type = "CENTRE";
  view("/admin/collection-centres/org-a");
  await screen.findByRole("heading", { name: "Invite a manager" });
  expect(
    screen.getByText(/manager account can be prepared/),
  ).toBeInTheDocument();
  fireEvent.change(screen.getByLabelText("Full name"), {
    target: { value: "Centre manager" },
  });
  fireEvent.change(screen.getByLabelText("Email address"), {
    target: { value: "manager@example.com" },
  });
  fireEvent.click(
    screen.getByRole("button", { name: "Create account and invite" }),
  );
  await screen.findByRole("heading", { name: "Review required" });
  expect(await requests.find((r) => r.method === "POST")!.json()).toMatchObject(
    {
      role: "CENTRE_MANAGER",
      organizationId: "org-a",
      expectedOrganizationVersion: 1,
    },
  );
});
it("continues a filtered-empty volunteer page using the server cursor", async () => {
  pagination = true;
  view("/admin/volunteers");
  await screen.findByText("No volunteers on this page.");
  fireEvent.click(screen.getByRole("button", { name: "Next page" }));
  expect(
    await screen.findByRole("link", { name: "Volunteer name" }),
  ).toBeInTheDocument();
  expect(screen.getByRole("table")).toBeInTheDocument();
  const read = requests.find((r) => new URL(r.url).searchParams.has("cursor"))!;
  expect(new URL(read.url).searchParams.get("cursor")).toBe(
    "next-managed-page",
  );
  expect(new URL(read.url).searchParams.get("role")).toBe("VOLUNTEER");
});
it("preserves volunteer drafts and retry keys and reports only confirmed profile success", async () => {
  view("/admin/volunteers/volunteer-a");
  await screen.findByLabelText("Full name");
  fireEvent.change(screen.getByLabelText("Full name"), {
    target: { value: "Updated volunteer" },
  });
  failWrite = true;
  fireEvent.click(screen.getByRole("button", { name: "Save name" }));
  await screen.findByText(/result could not be confirmed/);
  expect(screen.getByLabelText("Full name")).toHaveValue("Updated volunteer");
  expect(screen.queryByText("Volunteer profile updated.")).toBeNull();
  failWrite = false;
  fireEvent.click(screen.getByRole("button", { name: "Save name" }));
  expect(
    await screen.findByText("Volunteer profile updated."),
  ).toBeInTheDocument();
  await screen.findByRole("heading", { name: "Updated volunteer" });
  const writes = requests.filter((r) => r.method === "PATCH");
  expect(writes).toHaveLength(2);
  expect(writes[0].headers.get("Idempotency-Key")).toBe(
    writes[1].headers.get("Idempotency-Key"),
  );
});
it("shows pending access and prevents unsupported edits on an unfinished volunteer account", async () => {
  currentUser.active = false;
  view("/admin/volunteers/volunteer-a");
  await screen.findByLabelText("Full name");
  expect(screen.getByRole("button", { name: "Save name" })).toBeDisabled();
  expect(
    screen.getByText(/This account is not ready for access/),
  ).toBeInTheDocument();
  expect(
    await screen.findByRole("heading", { name: "Review required" }),
  ).toBeInTheDocument();
});
it("resumes only an authorized safe stage and preserves uncertain retry keys without claiming completion", async () => {
  currentOperation = {
    ...operation,
    stage: "IDENTITY_RECORDED",
    retryAllowed: true,
    reviewRequired: false,
  };
  view(`/admin/management-operations/${operationId}`);
  await screen.findByRole("button", { name: "Resume provisioning" });
  failWrite = true;
  fireEvent.click(screen.getByRole("button", { name: "Resume provisioning" }));
  await screen.findByText(/result could not be confirmed/);
  failWrite = false;
  fireEvent.click(screen.getByRole("button", { name: "Resume provisioning" }));
  await screen.findByText(/Resume request accepted/);
  expect(
    screen.queryByRole("heading", { name: "Invitation queued" }),
  ).toBeNull();
  const writes = requests.filter((r) => r.method === "POST");
  expect(writes).toHaveLength(2);
  expect(writes[0].headers.get("Idempotency-Key")).toBe(
    writes[1].headers.get("Idempotency-Key"),
  );
  expect(await writes[1].json()).toEqual({ expectedVersion: 3 });
});
it("hides recovery actions if the latest status read fails", async () => {
  currentOperation = {
    ...operation,
    stage: "PROFILE_CREATED",
    retryAllowed: true,
    reviewRequired: false,
  };
  view(`/admin/management-operations/${operationId}`);
  await screen.findByRole("button", { name: "Resume provisioning" });
  readFailure = true;
  fireEvent.click(screen.getByRole("button", { name: "Refresh status" }));
  await screen.findByText("These details could not be loaded.");
  expect(
    screen.queryByRole("button", { name: "Resume provisioning" }),
  ).toBeNull();
  readFailure = false;
  fireEvent.click(screen.getByRole("button", { name: "Try again" }));
  expect(
    await screen.findByRole("button", { name: "Resume provisioning" }),
  ).toBeInTheDocument();
});
it("keeps READY distinct from merely queued or accepted work and never renders credentials", async () => {
  currentOperation = {
    ...operation,
    stage: "READY",
    retryAllowed: false,
    reviewRequired: false,
  };
  view(`/admin/management-operations/${operationId}`);
  await screen.findByRole("heading", { name: "Invitation queued" });
  expect(
    screen.getByText(/Email delivery is not confirmed/),
  ).toBeInTheDocument();
  expect(
    screen.queryByRole("button", { name: "Resume provisioning" }),
  ).toBeNull();
  expect(document.querySelector('input[type="password"]')).toBeNull();
});

it("renders reviewed legacy profiles without fabricating an invitation operation", async () => {
  const { operationId: ignored, ...fields } = currentUser;
  expect(ignored).toBe(operationId);
  currentUser = {
    ...fields,
    provenance: {
      kind: "REVIEWED_LEGACY",
      reconciliationReference: operationId,
      reviewedAt: now,
    },
  };
  view("/admin/volunteers/volunteer-a");
  await screen.findByText("Reviewed legacy account");
  expect(screen.queryByRole("link", { name: "Invitation status" })).toBeNull();
  expect(
    requests.some((request) =>
      new URL(request.url).pathname.includes("management-operations"),
    ),
  ).toBe(false);
  expect(
    screen.queryByRole("button", { name: /activate|deactivate/i }),
  ).toBeNull();
});
it("keeps directory provenance strict for both old and reviewed legacy records", () => {
  expect(managedUserSchema.safeParse(currentUser).success).toBe(true);
  const { operationId: ignored, ...fields } = currentUser;
  expect(ignored).toBe(operationId);
  expect(managedUserSchema.safeParse(fields).success).toBe(false);
  expect(
    managedUserSchema.safeParse({
      ...fields,
      provenance: {
        kind: "REVIEWED_LEGACY",
        reconciliationReference: operationId,
        reviewedAt: now,
      },
    }).success,
  ).toBe(true);
  expect(
    managedUserSchema.safeParse({ ...currentUser, password: "not-allowed" })
      .success,
  ).toBe(false);
});
