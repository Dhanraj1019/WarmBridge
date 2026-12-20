import { renderLoaded } from "./render-loaded";
import { Provider } from "react-redux";
import { MemoryRouter } from "react-router-dom";
import {
  act,
  cleanup,
  screen,
  waitFor,
  within,
} from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { fetchAuthSession } from "aws-amplify/auth";
import { mkdir, writeFile } from "node:fs/promises";
import { store } from "../src/app/store";
import { AppRoutes } from "../src/app/router";
import { sessionActions } from "../src/features/auth/sessionSlice";
import { requirementsApi } from "../src/features/requirements/api";
import {
  requirementDtoSchema,
  requirementQuantities,
  type RequirementDto,
} from "../src/features/requirements/contracts";
import type { Profile, Role } from "../src/features/auth/profile";
import { adminShelter } from "./fixtures/admin-requirements";
vi.mock("aws-amplify/auth", () => ({
  fetchAuthSession: vi.fn(),
  signIn: vi.fn(),
  signOut: vi.fn(),
  signUp: vi.fn(),
  confirmSignUp: vi.fn(),
  resendSignUpCode: vi.fn(),
}));
vi.mock("aws-amplify/utils", () => ({
  Hub: { listen: vi.fn(() => () => {}) },
}));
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
const timestamp = "2026-12-18T04:00:00.000Z";
function requirement(changes: Partial<RequirementDto> = {}): RequirementDto {
  const values = {
    id: "req-a",
    shelterId: "shelter-a",
    category: "BLANKET" as const,
    unit: "blanket" as const,
    requestedQty: 60,
    activeAllocatedQty: 20,
    deliveredQty: 10,
    urgency: "CRITICAL" as const,
    reason: "Synthetic winter need",
    version: 1,
    updatedAt: timestamp,
    ...changes,
  };
  return { ...values, ...requirementQuantities(values) };
}
const ok = (data: unknown, list = false, nextCursor: string | null = null) =>
  new Response(
    JSON.stringify({
      success: true,
      data,
      requestId: "test",
      ...(list ? { meta: { nextCursor } } : {}),
    }),
    { status: 200, headers: { "content-type": "application/json" } },
  );
const failure = (status: number, code: string) =>
  new Response(
    JSON.stringify({
      success: false,
      error: { code, message: "Safe test error" },
      requestId: "test",
    }),
    { status, headers: { "content-type": "application/json" } },
  );
let row: RequirementDto;
let writes: Request[], gets: string[];
let mutate: (request: Request) => Promise<Response>;
let list: (url: URL) => Response | Promise<Response>;
let profileResult: () => Response;
let activeProfile: Profile;
const mockFetch = vi.fn<typeof fetch>();
function authenticate(role: Role = "SHELTER_MANAGER") {
  const base = {
    userId: "test-opaque-sub",
    campaignId: "winter-demo-2026",
    active: true,
    displayName: "Demo shelter manager",
  };
  activeProfile =
    role === "SHELTER_MANAGER" || role === "CENTRE_MANAGER"
      ? { ...base, role, organizationId: "shelter-a" }
      : ({ ...base, role } as Profile);
  store.dispatch(
    sessionActions.complete({
      epoch: store.getState().session.epoch,
      status: "authenticated",
      profile: activeProfile,
    }),
  );
}
function routes(path = "/shelter/requirements/new") {
  return renderLoaded(
    <Provider store={store}>
      <MemoryRouter initialEntries={[path]}>
        <AppRoutes />
      </MemoryRouter>
    </Provider>,
  );
}
async function capture(name: string) {
  if (process.env.WARMBRIDGE_VISUAL_CAPTURE !== "1") return;
  const snapshot = document.body.cloneNode(true) as HTMLElement;
  const source = [...document.body.querySelectorAll("input,select,textarea")];
  snapshot.querySelectorAll("input,select,textarea").forEach((field, index) => {
    const value = source[index]!;
    if (
      field instanceof HTMLInputElement &&
      value instanceof HTMLInputElement
    ) {
      field.setAttribute("value", value.value);
      field.toggleAttribute("checked", value.checked);
    }
    if (
      field instanceof HTMLSelectElement &&
      value instanceof HTMLSelectElement
    )
      [...field.options].forEach((option) =>
        option.toggleAttribute("selected", option.value === value.value),
      );
    if (
      field instanceof HTMLTextAreaElement &&
      value instanceof HTMLTextAreaElement
    )
      field.textContent = value.value;
  });
  await mkdir("node_modules/.cache/requirements-visual", { recursive: true });
  await writeFile(
    `node_modules/.cache/requirements-visual/${name}.html`,
    snapshot.innerHTML,
  );
}
beforeEach(() => {
  store.dispatch(sessionActions.forget({}));
  store.dispatch(requirementsApi.util.resetApiState());
  authenticate();
  row = requirement();
  writes = [];
  gets = [];
  profileResult = () => ok(activeProfile);
  list = () => ok([row], true);
  mutate = async (request) => {
    const body = await request.clone().json();
    if (request.method === "POST")
      row = requirement({
        ...body,
        id: "req-new",
        activeAllocatedQty: 0,
        deliveredQty: 0,
      });
    else {
      row = requirement({
        ...row,
        ...(body.requestedQty === undefined
          ? {}
          : { requestedQty: body.requestedQty }),
        ...(body.urgency === undefined ? {} : { urgency: body.urgency }),
        ...(body.reason === undefined
          ? {}
          : { reason: body.reason || undefined }),
        version: row.version + 1,
      });
    }
    return ok(row);
  };
  vi.mocked(fetchAuthSession).mockResolvedValue({
    tokens: {
      accessToken: {
        payload: { sub: "test-opaque-sub" },
        toString: () => "mock-access-token",
      },
    },
  } as Awaited<ReturnType<typeof fetchAuthSession>>);
  mockFetch.mockReset().mockImplementation(async (input) => {
    const request = input as Request,
      url = new URL(request.url);
    if (request.method === "POST" || request.method === "PATCH") {
      writes.push(request.clone());
      return mutate(request);
    }
    gets.push(url.pathname + url.search);
    if (url.pathname === "/me") return profileResult();
    if (url.pathname === "/requirements") return list(url);
    if (url.pathname === "/organizations/shelter-a") return ok(adminShelter);
    return ok(row);
  });
  vi.stubGlobal("fetch", mockFetch);
});
afterEach(() => {
  cleanup();
  store.dispatch(sessionActions.forget({}));
  store.dispatch(requirementsApi.util.resetApiState());
  vi.unstubAllGlobals();
});
async function fillCreate() {
  const user = userEvent.setup();
  await capture("create");
  await user.selectOptions(screen.getByLabelText("Item category"), "BLANKET");
  await user.clear(screen.getByLabelText(/Target quantity/));
  await user.type(screen.getByLabelText(/Target quantity/), "60");
  await user.selectOptions(screen.getByLabelText("Urgency"), "CRITICAL");
  await user.type(
    screen.getByLabelText("Reason (optional)"),
    "Synthetic winter need",
  );
  await user.click(screen.getByRole("button", { name: "Review requirement" }));
  await screen.findByRole("dialog", { name: "Confirm requirement" });
  await capture("create-review");
  return user;
}
describe("shelter requirement creation", () => {
  it("offers existing shelter navigation and assigned shelter without organization selection", async () => {
    await routes();
    const nav = screen.getByRole("navigation", { name: "Shelter navigation" });
    for (const name of ["Overview", "Requirements", "New requirement"])
      expect(within(nav).getByRole("link", { name })).toBeInTheDocument();
    expect(
      within(nav).queryByRole("link", { name: "My profile" }),
    ).not.toBeInTheDocument();
    expect(
      screen.getByRole("link", { name: "View my profile" }),
    ).toHaveAttribute("href", "/shelter/profile");
    expect(screen.getByText("shelter-a", { selector: "p" })).toBeVisible();
    expect(screen.queryByLabelText(/Choose.*shelter/)).not.toBeInTheDocument();
  });
  it.each(["0", "-1", "1.5", "1001"])(
    "validates target %s before review",
    async (count) => {
      await routes();
      await userEvent.clear(screen.getByLabelText(/Target quantity/));
      await userEvent.type(screen.getByLabelText(/Target quantity/), count);
      await userEvent.click(
        screen.getByRole("button", { name: "Review requirement" }),
      );
      expect(await screen.findByText("Choose an item category.")).toBeVisible();
      expect(screen.getByText("Choose an urgency.")).toBeVisible();
      expect(screen.getAllByRole("alert").length).toBeGreaterThanOrEqual(3);
      expect(writes).toHaveLength(0);
    },
  );
  it("requires review, creates strict payload and displays only confirmed server values", async () => {
    await routes();
    const user = await fillCreate();
    expect(writes).toHaveLength(0);
    await user.click(
      screen.getByRole("button", { name: "Confirm requirement" }),
    );
    await screen.findByRole("heading", { name: "Requirement created" });
    expect(writes).toHaveLength(1);
    expect(await writes[0]!.json()).toEqual({
      category: "BLANKET",
      requestedQty: 60,
      urgency: "CRITICAL",
      reason: "Synthetic winter need",
    });
    expect(writes[0]!.headers.get("Idempotency-Key")).toMatch(
      /^[a-f0-9-]{36}$/,
    );
    expect(
      screen.getByRole("progressbar", { name: "Verified delivery progress" }),
    ).toHaveAttribute("value", "0");
    await user.click(
      screen.getByText("Reference details", { selector: "summary" }),
    );
    expect(screen.getByText("req-new", { selector: "dd" })).toBeVisible();
  });
  it("blocks duplicate creation and retains key/body after an uncertain response", async () => {
    let resolve!: (value: Response) => void;
    mutate = () =>
      new Promise((done) => {
        resolve = done;
      });
    await routes();
    const user = await fillCreate();
    await user.dblClick(
      screen.getByRole("button", { name: "Confirm requirement" }),
    );
    await waitFor(() => expect(writes).toHaveLength(1));
    expect(screen.getByRole("button", { name: "Saving…" })).toBeDisabled();
    await act(async () => resolve(failure(503, "SERVICE_UNAVAILABLE")));
    await screen.findByRole("button", { name: "Retry same submission" });
    expect(
      screen.queryByRole("button", { name: "Back to details" }),
    ).not.toBeInTheDocument();
    mutate = async () =>
      ok(
        requirement({ id: "req-new", activeAllocatedQty: 0, deliveredQty: 0 }),
      );
    await user.click(
      screen.getByRole("button", { name: "Retry same submission" }),
    );
    await screen.findByRole("heading", { name: "Requirement created" });
    expect(writes[1]!.headers.get("Idempotency-Key")).toBe(
      writes[0]!.headers.get("Idempotency-Key"),
    );
    expect(await writes[1]!.json()).toEqual(await writes[0]!.json());
  });
});
describe("scoped list, detail and admin read-only workspace", () => {
  it("shows quantities, units and delivery distinction on list and details", async () => {
    await routes("/shelter/requirements");
    await screen.findByRole("heading", { name: "Blankets" });
    await capture("list");
    for (const name of [
      "Target quantity",
      "Active allocation",
      "Verified delivery",
      "Remaining to deliver",
      "Unallocated need",
    ])
      expect(screen.getByText(name, { selector: "dt" })).toBeVisible();
    await userEvent.click(
      screen.getByRole("link", { name: "View requirement" }),
    );
    await screen.findByText(/Active allocations are commitments/);
    await capture("detail");
    expect(
      screen.getByRole("progressbar", { name: "Verified delivery progress" }),
    ).toHaveAttribute("value", "10");
    expect(screen.getByText("Synthetic winter need")).toBeVisible();
    expect(screen.getByText(/Last updated/)).toBeVisible();
  });
  it("shows overcommitment while preserving historical commitments", async () => {
    row = requirement({ requestedQty: 5 });
    await routes("/shelter/requirements/req-a");
    await screen.findByText(/Overcommitted: 25/);
    await capture("overcommitted");
    expect(
      screen.getByText(
        /Existing allocations and verified deliveries remain unchanged/,
      ),
    ).toBeVisible();
    expect(screen.getByText("20 blankets", { selector: "dd" })).toBeVisible();
    expect(screen.getByText("10 blankets", { selector: "dd" })).toBeVisible();
  });
  it("continues filtered-empty pages and clears cursor on category/status changes", async () => {
    list = (url) =>
      url.searchParams.get("cursor")
        ? ok([row], true)
        : ok([], true, "opaque-next");
    await routes("/shelter/requirements");
    await screen.findByText("No requirements on this page");
    await userEvent.click(
      screen.getByRole("button", { name: "Next requirements" }),
    );
    await screen.findByRole("heading", { name: "Blankets" });
    expect(gets).toContain("/requirements?limit=25&cursor=opaque-next");
    await userEvent.selectOptions(screen.getByLabelText("Category"), "SOCKS");
    await userEvent.selectOptions(screen.getByLabelText("Status"), "OPEN");
    await waitFor(() =>
      expect(gets.at(-1)).toBe(
        "/requirements?limit=25&category=SOCKS&status=OPEN",
      ),
    );
    expect(
      screen.getByRole("button", { name: "Previous requirements" }),
    ).toBeDisabled();
  });
  it("renders a loading skeleton then an empty page", async () => {
    let resolve!: (value: Response) => void;
    list = () =>
      new Promise((done) => {
        resolve = done;
      });
    await routes("/shelter/requirements");
    expect(screen.getByRole("status")).toHaveTextContent(
      "Loading requirements",
    );
    await waitFor(() => expect(resolve).toBeTypeOf("function"));
    await act(async () => resolve(ok([], true)));
    await screen.findByText("No requirements on this page");
  });
  it("offers retry after a read failure", async () => {
    list = () => failure(503, "SERVICE_UNAVAILABLE");
    await routes("/shelter/requirements");
    await screen.findByRole("alert");
    list = () => ok([row], true);
    await userEvent.click(
      screen.getByRole("button", { name: "Retry requirements" }),
    );
    await screen.findByRole("heading", { name: "Blankets" });
  });
  it("has admin requirements navigation with no create/edit/withdraw controls", async () => {
    authenticate("ADMIN");
    await routes("/admin/requirements");
    await screen.findByRole("heading", { name: "Campaign requirements" });
    await screen.findByRole("heading", { name: "Blankets" });
    await capture("admin");
    expect(screen.getByRole("link", { name: "Requirements" })).toHaveAttribute(
      "href",
      "/admin/requirements",
    );
    expect(
      screen.queryByRole("link", { name: "New requirement" }),
    ).not.toBeInTheDocument();
    expect(
      screen.queryByRole("link", { name: "Edit requirement" }),
    ).not.toBeInTheDocument();
    await userEvent.click(
      screen.getByRole("link", { name: "View requirement" }),
    );
    await screen.findByRole("progressbar");
    expect(
      screen.queryByRole("link", { name: "Edit requirement" }),
    ).not.toBeInTheDocument();
    expect(writes).toHaveLength(0);
  });
  it.each(["DONOR", "CENTRE_MANAGER", "VOLUNTEER", "ADMIN"] as const)(
    "blocks %s from shelter create route",
    async (role) => {
      authenticate(role);
      await routes();
      expect(
        screen.queryByRole("button", { name: "Review requirement" }),
      ).not.toBeInTheDocument();
      expect(mockFetch).not.toHaveBeenCalled();
    },
  );
});
describe("dynamic editing and conflict recovery", () => {
  it("rejects an unrepresentable overcommitment preview without crashing or submitting", async () => {
    row = requirement({
      requestedQty: 1000,
      activeAllocatedQty: Number.MAX_SAFE_INTEGER,
      deliveredQty: 1000,
    });
    await routes("/shelter/requirements/req-a/edit");
    await screen.findByLabelText(/Target quantity/);
    await userEvent.clear(screen.getByLabelText(/Target quantity/));
    await userEvent.type(screen.getByLabelText(/Target quantity/), "0");
    expect(await screen.findByRole("alert")).toHaveTextContent(
      "supported commitment quantity",
    );
    expect(
      screen.getByRole("button", { name: "Review changes" }),
    ).toBeDisabled();
    expect(writes).toHaveLength(0);
  });
  it("previews original/proposed target and submits only changed fields with expectedVersion", async () => {
    await routes("/shelter/requirements/req-a/edit");
    const user = userEvent.setup();
    await screen.findByLabelText(/Target quantity/);
    await capture("edit");
    expect(screen.getByText(/Original target: 60/)).toBeVisible();
    await user.clear(screen.getByLabelText(/Target quantity/));
    await user.type(screen.getByLabelText(/Target quantity/), "5");
    expect(
      screen.getByRole("heading", { name: "Proposed target: 5 blankets" }),
    ).toBeVisible();
    expect(screen.getByText(/Overcommitted: 25/)).toBeVisible();
    await user.selectOptions(screen.getByLabelText("Urgency"), "HIGH");
    await user.clear(screen.getByLabelText("Reason (optional)"));
    await user.click(screen.getByRole("button", { name: "Review changes" }));
    await screen.findByRole("dialog", { name: "Confirm requirement changes" });
    expect(writes).toHaveLength(0);
    await user.click(
      screen.getByRole("button", { name: "Confirm requirement changes" }),
    );
    await screen.findByRole("heading", { name: "Requirement updated" });
    expect(await writes[0]!.json()).toEqual({
      expectedVersion: 1,
      requestedQty: 5,
      urgency: "HIGH",
      reason: "",
    });
    expect(screen.getByText("No reason provided.")).toBeVisible();
    expect(screen.getByText(/Overcommitted: 25/)).toBeVisible();
  });
  it("requires explicit withdrawal confirmation and preserves delivered/allocated quantities", async () => {
    await routes("/shelter/requirements/req-a/edit");
    await screen.findByLabelText(/Target quantity/);
    await userEvent.clear(screen.getByLabelText(/Target quantity/));
    await userEvent.type(screen.getByLabelText(/Target quantity/), "0");
    await userEvent.click(
      screen.getByRole("button", { name: "Review changes" }),
    );
    await screen.findByRole("dialog", { name: "Confirm withdrawal" });
    await capture("withdrawal");
    expect(
      screen.getByText(/Withdrawing sets the target to zero/),
    ).toBeVisible();
    expect(writes).toHaveLength(0);
    await userEvent.click(
      screen.getByRole("button", { name: "Confirm withdrawal" }),
    );
    await screen.findByRole("heading", { name: "Requirement updated" });
    expect(screen.getByText("Withdrawn")).toBeVisible();
    expect(row).toMatchObject({
      requestedQty: 0,
      activeAllocatedQty: 20,
      deliveredQty: 10,
    });
  });
  it.each(["urgency", "reason"])(
    "supports %s-only changes without resending protected fields",
    async (field) => {
      await routes("/shelter/requirements/req-a/edit");
      await screen.findByLabelText(/Target quantity/);
      if (field === "urgency")
        await userEvent.selectOptions(
          screen.getByLabelText("Urgency"),
          "NORMAL",
        );
      else {
        await userEvent.clear(screen.getByLabelText("Reason (optional)"));
        await userEvent.type(
          screen.getByLabelText("Reason (optional)"),
          "Reassessed",
        );
      }
      await userEvent.click(
        screen.getByRole("button", { name: "Review changes" }),
      );
      await userEvent.click(
        await screen.findByRole("button", {
          name: "Confirm requirement changes",
        }),
      );
      await screen.findByRole("heading", { name: "Requirement updated" });
      expect(await writes[0]!.json()).toEqual(
        field === "urgency"
          ? { expectedVersion: 1, urgency: "NORMAL" }
          : { expectedVersion: 1, reason: "Reassessed" },
      );
    },
  );
  it("does not submit an unchanged edit", async () => {
    await routes("/shelter/requirements/req-a/edit");
    await screen.findByLabelText(/Target quantity/);
    await userEvent.click(
      screen.getByRole("button", { name: "Review changes" }),
    );
    expect(await screen.findByRole("alert")).toHaveTextContent(
      "Change the target",
    );
    expect(writes).toHaveLength(0);
  });
  it("reopens a withdrawn requirement from the authoritative response", async () => {
    row = requirement({
      requestedQty: 0,
      activeAllocatedQty: 0,
      deliveredQty: 0,
    });
    await routes("/shelter/requirements/req-a/edit");
    await screen.findByLabelText(/Target quantity/);
    await userEvent.clear(screen.getByLabelText(/Target quantity/));
    await userEvent.type(screen.getByLabelText(/Target quantity/), "40");
    await userEvent.click(
      screen.getByRole("button", { name: "Review changes" }),
    );
    await userEvent.click(
      await screen.findByRole("button", {
        name: "Confirm requirement changes",
      }),
    );
    await screen.findByRole("heading", { name: "Requirement updated" });
    expect(screen.getByText("Open")).toBeVisible();
    expect(row.unallocatedNeed).toBe(40);
  });
  it("refreshes stale details, discards the stale precondition and requires another deliberate review", async () => {
    let first = true;
    mutate = async (request) => {
      if (first) {
        first = false;
        row = requirement({ version: 2, requestedQty: 70 });
        return failure(409, "STALE_VERSION");
      }
      const payload = await request.json();
      row = requirement({
        ...row,
        requestedQty: payload.requestedQty,
        version: 3,
      });
      return ok(row);
    };
    await routes("/shelter/requirements/req-a/edit");
    await screen.findByLabelText(/Target quantity/);
    await userEvent.clear(screen.getByLabelText(/Target quantity/));
    await userEvent.type(screen.getByLabelText(/Target quantity/), "40");
    await userEvent.click(
      screen.getByRole("button", { name: "Review changes" }),
    );
    await userEvent.click(
      await screen.findByRole("button", {
        name: "Confirm requirement changes",
      }),
    );
    await screen.findByText(
      /The requirement changed or the action was rejected/,
    );
    await waitFor(() =>
      expect(screen.getByLabelText(/Target quantity/)).toHaveValue(70),
    );
    expect(writes).toHaveLength(1);
    await userEvent.clear(screen.getByLabelText(/Target quantity/));
    await userEvent.type(screen.getByLabelText(/Target quantity/), "40");
    await userEvent.click(
      screen.getByRole("button", { name: "Review changes" }),
    );
    await userEvent.click(
      await screen.findByRole("button", {
        name: "Confirm requirement changes",
      }),
    );
    await screen.findByRole("heading", { name: "Requirement updated" });
    expect(await writes[1]!.json()).toMatchObject({
      expectedVersion: 2,
      requestedQty: 40,
    });
  });
  it("preserves the exact update key and body after a lost response", async () => {
    mutate = async () => {
      throw new TypeError("offline");
    };
    await routes("/shelter/requirements/req-a/edit");
    await screen.findByLabelText(/Target quantity/);
    await userEvent.selectOptions(screen.getByLabelText("Urgency"), "HIGH");
    await userEvent.click(
      screen.getByRole("button", { name: "Review changes" }),
    );
    await userEvent.click(
      await screen.findByRole("button", {
        name: "Confirm requirement changes",
      }),
    );
    await screen.findByRole("button", { name: "Retry same submission" });
    mutate = async () => ok(requirement({ urgency: "HIGH", version: 2 }));
    await userEvent.click(
      screen.getByRole("button", { name: "Retry same submission" }),
    );
    await screen.findByRole("heading", { name: "Requirement updated" });
    expect(writes[1]!.headers.get("Idempotency-Key")).toBe(
      writes[0]!.headers.get("Idempotency-Key"),
    );
    expect(await writes[1]!.json()).toEqual(await writes[0]!.json());
  });
});
describe("cache and authorization boundary regressions", () => {
  it("fails closed if a forbidden action reveals a different cached account identity", async () => {
    store.dispatch(
      sessionActions.complete({
        epoch: store.getState().session.epoch,
        status: "authenticated",
        profile: { ...activeProfile, userId: "different-cached-user" },
      }),
    );
    mutate = async () => failure(403, "FORBIDDEN");
    await routes();
    const user = await fillCreate();
    await user.click(
      screen.getByRole("button", { name: "Confirm requirement" }),
    );
    await waitFor(() =>
      expect(store.getState().session.status).toBe("forbidden"),
    );
    expect(writes).toHaveLength(1);
  });
  it("invalidates subscribed requirement list/detail after create and update", async () => {
    const listSubscription = store.dispatch(
      requirementsApi.endpoints.getRequirements.initiate({ limit: 25 }),
    );
    const detailSubscription = store.dispatch(
      requirementsApi.endpoints.getRequirement.initiate("req-a"),
    );
    try {
      await Promise.all([
        listSubscription.unwrap(),
        detailSubscription.unwrap(),
      ]);
      for (const create of [true, false]) {
        const before = gets.length;
        const mutation = create
          ? store.dispatch(
              requirementsApi.endpoints.createRequirement.initiate({
                body: {
                  category: "BLANKET",
                  requestedQty: 60,
                  urgency: "NORMAL",
                },
                key: crypto.randomUUID(),
              }),
            )
          : store.dispatch(
              requirementsApi.endpoints.updateRequirement.initiate({
                id: "req-a",
                body: { expectedVersion: 1, requestedQty: 40 },
                key: crypto.randomUUID(),
              }),
            );
        await mutation.unwrap();
        await waitFor(() => expect(gets.length).toBe(before + 2));
        mutation.reset();
      }
      expect(gets.some((url) => url.startsWith("/inventory"))).toBe(false);
    } finally {
      listSubscription.unsubscribe();
      detailSubscription.unsubscribe();
    }
  });
  it("keeps a valid identity after business 403 and never retries the forbidden mutation", async () => {
    mutate = async () => failure(403, "FORBIDDEN");
    await routes();
    const user = await fillCreate();
    await user.click(
      screen.getByRole("button", { name: "Confirm requirement" }),
    );
    await screen.findByRole("alert");
    expect(store.getState().session.status).toBe("authenticated");
    expect(writes).toHaveLength(1);
    expect(gets.filter((url) => url === "/me")).toHaveLength(1);
  });
  it("fails closed when the authoritative identity is actually inactive", async () => {
    mutate = async () => failure(403, "FORBIDDEN");
    profileResult = () => failure(403, "FORBIDDEN");
    await routes();
    const user = await fillCreate();
    await user.click(
      screen.getByRole("button", { name: "Confirm requirement" }),
    );
    await waitFor(() =>
      expect(store.getState().session.status).toBe("forbidden"),
    );
    expect(writes).toHaveLength(1);
  });
  it("does not turn resource 404 into an authentication failure", async () => {
    mockFetch.mockImplementation(async () => failure(404, "NOT_FOUND"));
    await routes("/shelter/requirements/req-a");
    await screen.findByRole("alert");
    expect(store.getState().session.status).toBe("authenticated");
  });
  it("rejects inconsistent requirement DTOs instead of displaying fabricated quantities", () => {
    expect(requirementDtoSchema.safeParse(row).success).toBe(true);
    for (const changes of [
      { deliveredQty: -1 },
      { unallocatedNeed: 100 },
      { status: "OPEN" },
      { unit: "pair" },
    ])
      expect(
        requirementDtoSchema.safeParse({ ...row, ...changes }).success,
      ).toBe(false);
  });
});
