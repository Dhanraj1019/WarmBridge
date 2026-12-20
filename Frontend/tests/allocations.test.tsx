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
import { allocationsApi } from "../src/features/allocations/api";
import {
  deliveryDtoSchema,
  previewSchema,
  type AllocationPreview,
  type DeliveryDto,
} from "../src/features/allocations/contracts";
import { requirementQuantities } from "../src/features/requirements/contracts";
import type { Profile, Role } from "../src/features/auth/profile";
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
const proposal = {
  centreId: "centre-a",
  shelterId: "shelter-a",
  requirementId: "req-a",
  category: "BLANKET" as const,
  unit: "blanket" as const,
  quantity: 30,
  urgency: "CRITICAL" as const,
  distanceKm: 12.345 as number | null,
  reason:
    "CRITICAL urgency; oldest need first; nearest available straight-line distance.",
  expectedInventoryVersion: 1,
  expectedRequirementVersion: 1,
};
const plan = (): AllocationPreview => ({
  proposals: [
    { ...proposal },
    { ...proposal, centreId: "centre-b", quantity: 10, distanceKm: null },
  ],
  remainingUnallocated: [
    {
      requirementId: "req-b",
      shelterId: "shelter-b",
      category: "BLANKET",
      unit: "blanket",
      quantity: 20,
    },
  ],
  generatedAt: timestamp,
});
const delivery = (changes: Partial<DeliveryDto> = {}): DeliveryDto => ({
  id: "delivery-a",
  centreId: "centre-a",
  shelterId: "shelter-a",
  requirementId: "req-a",
  category: "BLANKET",
  unit: "blanket",
  quantity: 30,
  state: "AVAILABLE",
  version: 1,
  createdAt: timestamp,
  updatedAt: timestamp,
  ...changes,
});
const ok = (data: unknown, list = false, cursor: string | null = null) =>
  new Response(
    JSON.stringify({
      success: true,
      data,
      requestId: "test",
      ...(list ? { meta: { nextCursor: cursor } } : {}),
    }),
    { status: 200, headers: { "content-type": "application/json" } },
  );
const failure = (status: number, code = "STALE_VERSION") =>
  new Response(
    JSON.stringify({
      success: false,
      error: { code, message: "Safe test error" },
      requestId: "test",
    }),
    { status, headers: { "content-type": "application/json" } },
  );
let preview: AllocationPreview,
  rows: DeliveryDto[],
  writes: Request[],
  gets: string[],
  activeProfile: Profile;
let generate: () => Promise<Response>,
  mutate: (request: Request) => Promise<Response>,
  history: (url: URL) => Response | Promise<Response>;
let inventoryResponse: () => Response | Promise<Response>,
  requirementsResponse: () => Response | Promise<Response>;
const mockFetch = vi.fn<typeof fetch>();
function authenticate(role: Role = "ADMIN") {
  const base = {
    userId: "test-opaque-sub",
    campaignId: "winter-demo-2026",
    displayName: "Synthetic administrator",
    active: true,
  };
  activeProfile =
    role === "CENTRE_MANAGER" || role === "SHELTER_MANAGER"
      ? { ...base, role, organizationId: "org-a" }
      : { ...base, role };
  store.dispatch(
    sessionActions.complete({
      epoch: store.getState().session.epoch,
      status: "authenticated",
      profile: activeProfile,
    }),
  );
}
function routes(path = "/admin/allocations") {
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
  const source = [...document.body.querySelectorAll("input,select")];
  snapshot.querySelectorAll("input,select").forEach((field, index) => {
    const current = source[index]!;
    if (
      field instanceof HTMLInputElement &&
      current instanceof HTMLInputElement
    )
      field.setAttribute("value", current.value);
    if (
      field instanceof HTMLSelectElement &&
      current instanceof HTMLSelectElement
    )
      [...field.options].forEach((option) =>
        option.toggleAttribute("selected", option.value === current.value),
      );
  });
  await mkdir("node_modules/.cache/allocations-visual", { recursive: true });
  await writeFile(
    `node_modules/.cache/allocations-visual/${name}.html`,
    snapshot.innerHTML,
  );
}
beforeEach(() => {
  store.dispatch(sessionActions.forget({}));
  store.dispatch(allocationsApi.util.resetApiState());
  authenticate();
  preview = plan();
  rows = [delivery()];
  writes = [];
  gets = [];
  generate = async () => ok(preview);
  history = () => ok(rows, true);
  inventoryResponse = () =>
    ok(
      [
        {
          centreId: "centre-a",
          category: "BLANKET",
          unit: "blanket",
          available: 60,
          reserved: 0,
          inTransit: 0,
          deliveredTotal: 0,
          receivedTotal: 60,
          version: 1,
          updatedAt: timestamp,
        },
      ],
      true,
    );
  const values = {
    id: "req-a",
    shelterId: "shelter-a",
    category: "BLANKET",
    unit: "blanket",
    requestedQty: 80,
    activeAllocatedQty: 0,
    deliveredQty: 0,
    urgency: "CRITICAL",
    version: 1,
    updatedAt: timestamp,
  };
  requirementsResponse = () =>
    ok([{ ...values, ...requirementQuantities(values) }], true);
  mutate = async (request) => {
    if (new URL(request.url).pathname === "/allocations/confirm") {
      const row = delivery({ id: "delivery-new" });
      rows = [...rows, row];
      return ok(row);
    }
    rows = rows.map((row) =>
      row.id === "delivery-a"
        ? { ...row, state: "CANCELLED", version: 2, cancelledAt: timestamp }
        : row,
    );
    return ok(rows[0]);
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
    if (request.method === "POST") {
      writes.push(request.clone());
      return url.pathname === "/allocations/generate"
        ? generate()
        : mutate(request);
    }
    gets.push(url.pathname + url.search);
    if (url.pathname === "/me") return ok(activeProfile);
    if (url.pathname === "/organizations") return ok([], true);
    if (url.pathname === "/inventory") return inventoryResponse();
    if (url.pathname === "/requirements") return requirementsResponse();
    if (url.pathname === "/allocations") return history(url);
    return failure(404, "NOT_FOUND");
  });
  vi.stubGlobal("fetch", mockFetch);
});
afterEach(() => {
  cleanup();
  store.dispatch(allocationsApi.util.resetApiState());
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});
const generatePreview = async () => {
  await userEvent.click(
    screen.getByRole("button", { name: "Generate allocation preview" }),
  );
  await screen.findByRole("button", { name: "Review proposal 1" });
};
const review = async () => {
  await generatePreview();
  await userEvent.click(
    screen.getByRole("button", { name: "Review proposal 1" }),
  );
  return screen.getByRole("dialog");
};
describe("admin allocation workspace", () => {
  it("shows real bounded supply/demand, history and explicit preview generation", async () => {
    await routes();
    await userEvent.click(screen.getByRole("tab", { name: "Supply & demand" }));
    const stock = (await screen.findByText("blanket available")).closest("li")!;
    expect(within(stock).getByText("Blankets")).toBeVisible();
    expect(stock).toHaveTextContent("60 blanket available");
    const need = (await screen.findByText("blanket unallocated")).closest(
      "li",
    )!;
    expect(within(need).getByText("Blankets")).toBeVisible();
    expect(need).toHaveTextContent("80 blanket unallocated");
    expect(screen.getByRole("link", { name: "Allocations" })).toHaveAttribute(
      "aria-current",
      "page",
    );
    expect(writes).toHaveLength(0);
    expect(
      screen.getByText(/Current pages only · up to 25 evaluated records/),
    ).toBeVisible();
    for (const path of ["/inventory", "/requirements"]) {
      const request = gets.find((url) => url.startsWith(path));
      expect(request).toBeDefined();
      expect(
        new URL(request!, "https://warmbridge.test").searchParams.get("limit"),
      ).toBe("25");
    }
    await capture("overview");
  });
  it.each<Role>(["DONOR", "CENTRE_MANAGER", "SHELTER_MANAGER", "VOLUNTEER"])(
    "denies %s access without allocation requests",
    async (role) => {
      authenticate(role);
      await routes();
      expect(
        await screen.findByRole("heading", { name: /access/i }),
      ).toBeInTheDocument();
      expect(gets.some((url) => url.startsWith("/allocations"))).toBe(false);
      expect(writes).toHaveLength(0);
    },
  );
  it("preserves preview, reference drafts, applied filters, pagination and selection across keyboard tabs without new writes", async () => {
    rows = [delivery(), delivery({ id: "delivery-second", state: "ASSIGNED" })];
    history = (url) =>
      ok(rows, true, url.searchParams.has("cursor") ? null : "next-page");
    await routes();
    await generatePreview();
    const planner = screen.getByRole("tab", { name: "Allocation planner" });
    planner.focus();
    await userEvent.keyboard("{ArrowRight}");
    expect(
      screen.getByRole("tab", { name: "Confirmed allocations" }),
    ).toHaveFocus();
    await userEvent.selectOptions(
      screen.getByLabelText("Delivery state"),
      "ASSIGNED",
    );
    await userEvent.type(screen.getByLabelText("Centre reference"), "centre-a");
    await userEvent.click(
      screen.getByRole("button", { name: "Apply references" }),
    );
    await screen.findByRole("table", { name: "Delivery records" });
    await userEvent.click(
      screen.getByRole("button", { name: "Next allocations" }),
    );
    await waitFor(() => expect(gets.at(-1)).toContain("cursor=next-page"));
    const table = await screen.findByRole("table", {
      name: "Delivery records",
    });
    await userEvent.click(
      within(table).getByRole("button", {
        name: "Select delivery delivery-second",
      }),
    );
    await userEvent.click(screen.getByRole("tab", { name: "Supply & demand" }));
    await userEvent.click(
      screen.getByRole("tab", { name: "Allocation planner" }),
    );
    expect(
      screen.getByRole("button", { name: "Review proposal 1" }),
    ).toBeVisible();
    expect(writes).toHaveLength(1);
    await userEvent.click(
      screen.getByRole("tab", { name: "Confirmed allocations" }),
    );
    expect(screen.getByLabelText("Delivery state")).toHaveValue("ASSIGNED");
    expect(screen.getByLabelText("Centre reference")).toHaveValue("centre-a");
    expect(
      within(screen.getByRole("table")).getByRole("button", {
        name: "Select delivery delivery-second",
      }),
    ).toHaveAttribute("aria-pressed", "true");
    expect(
      screen.getByRole("button", { name: "Previous allocations" }),
    ).toBeEnabled();
  });
  it("breaks summary quantities down by category instead of combining incompatible units", async () => {
    preview.proposals.push({
      ...proposal,
      category: "SOCKS",
      unit: "pair",
      quantity: 7,
      centreId: "other",
    });
    await routes();
    await generatePreview();
    const summary = screen.getByLabelText("Preview summary");
    expect(summary).toHaveTextContent("Blankets: 40 blankets · Socks: 7 pairs");
    expect(summary).toHaveTextContent("Unmet demandBlankets: 20 blankets");
  });
  it("keeps unavailable quantities distinct from a recorded zero and long references collapsed", async () => {
    rows = [
      delivery({
        id: "a".repeat(100),
        state: "VERIFIED",
        dispatchedQty: 30,
        actualReceivedQty: 0,
        missingQty: 30,
        discrepancyStatus: "PENDING_REVIEW",
        discrepancyReason: "Nothing received during handover",
      }),
    ];
    await routes();
    await userEvent.click(
      await screen.findByRole("tab", { name: "Confirmed allocations" }),
    );
    const panel = await screen.findByRole("region", {
      name: "Selected delivery",
    });
    expect(panel).toHaveTextContent("0 blankets");
    expect(
      within(panel).getByText("Additional information").parentElement,
    ).not.toHaveAttribute("open");
    expect(
      within(panel).getByRole("link", { name: "Review discrepancy" }),
    ).toHaveAttribute("href", `/admin/deliveries/${"a".repeat(100)}`);
    expect(
      within(panel).queryByRole("button", { name: "Review cancellation" }),
    ).not.toBeInTheDocument();
  });
  it("redirects anonymous access to sign-in", async () => {
    store.dispatch(sessionActions.forget({}));
    await routes();
    expect(
      await screen.findByRole("button", { name: /sign in/i }),
    ).toBeInTheDocument();
    expect(writes).toHaveLength(0);
  });
  it("generates filtered read-only proposals with distance labels, reasons and unmet demand", async () => {
    await routes();
    await userEvent.selectOptions(
      screen.getByLabelText("Item category"),
      "BLANKET",
    );
    await generatePreview();
    expect(await writes[0]!.json()).toEqual({
      category: "BLANKET",
      includeLocations: true,
    });
    expect(writes[0]!.headers.has("idempotency-key")).toBe(false);
    expect(
      screen.getByText("12.3 km straight-line distance"),
    ).toBeInTheDocument();
    expect(
      screen.getByText("Straight-line distance unavailable"),
    ).toBeInTheDocument();
    expect(screen.getByText(/20 blanket still needed/)).toBeInTheDocument();
    expect(
      screen.getByText(/Urgency first, then oldest need and nearest centre/),
    ).toBeInTheDocument();
    expect(writes).toHaveLength(1);
    await capture("proposals");
  });
  it("does not treat zero known distance as unavailable", async () => {
    preview.proposals = [{ ...proposal, distanceKm: 0 }];
    await routes();
    await generatePreview();
    expect(
      screen.getByText("0.0 km straight-line distance"),
    ).toBeInTheDocument();
  });
  it("shows an empty plan without inventing matches", async () => {
    preview = { ...preview, proposals: [], remainingUnallocated: [] };
    await routes();
    await userEvent.click(
      screen.getByRole("button", { name: "Generate allocation preview" }),
    );
    expect(await screen.findByText("No eligible matches")).toBeInTheDocument();
    expect(
      screen.queryByRole("button", { name: "Review proposal 1" }),
    ).not.toBeInTheDocument();
    await capture("empty");
  });
  it("shows planner-limit error with no partial results", async () => {
    generate = async () => failure(413, "PROCESSING_LIMIT_EXCEEDED");
    await routes();
    await userEvent.click(
      screen.getByRole("button", { name: "Generate allocation preview" }),
    );
    expect(await screen.findByRole("alert")).toHaveTextContent(/2,000 records/);
    expect(
      screen.queryByRole("button", { name: "Review proposal 1" }),
    ).not.toBeInTheDocument();
    await capture("limit-error");
  });
  it("renders loading then an error and allows explicit retry", async () => {
    let resolve!: (response: Response) => void;
    generate = () =>
      new Promise((done) => {
        resolve = done;
      });
    await routes();
    await userEvent.click(
      screen.getByRole("button", { name: "Generate allocation preview" }),
    );
    expect(
      screen.getByRole("button", { name: "Generating preview…" }),
    ).toBeDisabled();
    expect(screen.getByText(/Reading campaign inventory/)).toBeInTheDocument();
    await act(async () => resolve(failure(503, "SERVICE_UNAVAILABLE")));
    await screen.findByRole("alert");
    generate = async () => ok(preview);
    await generatePreview();
  });
  it("clears generated proposals on category change", async () => {
    await routes();
    await generatePreview();
    await userEvent.selectOptions(
      screen.getByLabelText("Item category"),
      "SOCKS",
    );
    expect(
      screen.queryByRole("button", { name: "Review proposal 1" }),
    ).not.toBeInTheDocument();
    expect(writes).toHaveLength(1);
  });
  it("requires individual review and sends only the exact approved confirmation body", async () => {
    await routes();
    const dialog = await review();
    expect(writes).toHaveLength(1);
    expect(
      within(dialog).getByText(/increases the requirement’s active commitment/),
    ).toBeInTheDocument();
    await capture("confirm-review");
    const before = gets.length;
    await userEvent.click(
      within(dialog).getByRole("button", { name: "Confirm allocation" }),
    );
    await screen.findByText(/Allocation confirmed. Stock is reserved/);
    const request = writes[1]!;
    expect(new URL(request.url).pathname).toBe("/allocations/confirm");
    expect(await request.json()).toEqual({
      centreId: "centre-a",
      requirementId: "req-a",
      quantity: 30,
      expectedInventoryVersion: 1,
      expectedRequirementVersion: 1,
    });
    expect(request.headers.get("idempotency-key")).toMatch(/^[\da-f-]{36}$/);
    expect(
      screen.queryByRole("button", { name: "Review proposal 2" }),
    ).not.toBeInTheDocument();
    expect(writes).toHaveLength(2);
    await waitFor(() =>
      expect(
        gets.slice(before).some((url) => url.startsWith("/inventory")),
      ).toBe(true),
    );
    expect(
      gets.slice(before).some((url) => url.startsWith("/requirements")),
    ).toBe(true);
    expect(
      gets.slice(before).some((url) => url.startsWith("/allocations")),
    ).toBe(true);
  });
  it("prevents duplicate submissions while confirmation is pending", async () => {
    let resolve!: (response: Response) => void;
    mutate = () =>
      new Promise((done) => {
        resolve = done;
      });
    await routes();
    const dialog = await review();
    const button = within(dialog).getByRole("button", {
      name: "Confirm allocation",
    });
    await userEvent.dblClick(button);
    await waitFor(() => expect(writes).toHaveLength(2));
    expect(
      within(dialog).getByRole("button", { name: "Saving…" }),
    ).toBeDisabled();
    await act(async () => resolve(ok(delivery({ id: "delivery-new" }))));
    await screen.findByText(/Allocation confirmed. Stock is reserved/);
  });
  it("retains the exact body and key across an uncertain confirmation retry", async () => {
    let attempts = 0;
    mutate = async () => {
      if (++attempts === 1) throw Error("network unavailable");
      return ok(delivery({ id: "delivery-new" }));
    };
    await routes();
    const dialog = await review();
    await userEvent.click(
      within(dialog).getByRole("button", { name: "Confirm allocation" }),
    );
    await screen.findByRole("alert");
    expect(
      within(dialog).queryByRole("button", { name: "Back to details" }),
    ).not.toBeInTheDocument();
    await userEvent.click(
      within(dialog).getByRole("button", { name: "Retry same submission" }),
    );
    await screen.findByText(/Allocation confirmed. Stock is reserved/);
    expect(writes[1]!.headers.get("idempotency-key")).toBe(
      writes[2]!.headers.get("idempotency-key"),
    );
    expect(await writes[1]!.text()).toBe(await writes[2]!.text());
  });
  it.each(["STALE_VERSION", "INSUFFICIENT_STOCK", "REQUIREMENT_CHANGED"])(
    "clears the entire preview on %s and requires explicit replanning",
    async (code) => {
      mutate = async () => failure(409, code);
      await routes();
      const dialog = await review();
      await userEvent.click(
        within(dialog).getByRole("button", { name: "Confirm allocation" }),
      );
      expect(await screen.findByRole("alert")).toHaveTextContent(
        /preview is cleared/,
      );
      expect(
        screen.queryByRole("button", { name: "Review proposal 2" }),
      ).not.toBeInTheDocument();
      await userEvent.click(
        within(dialog).getByRole("button", { name: "Review current record" }),
      );
      expect(writes).toHaveLength(2);
      await generatePreview();
      expect(writes).toHaveLength(3);
      await capture("replanned");
    },
  );
  it("lists actual states and exposes cancellation only for available unclaimed tasks", async () => {
    rows = [
      delivery(),
      delivery({ id: "assigned", state: "ASSIGNED" }),
      delivery({ id: "claimed", volunteerId: "opaque-sub" }),
      delivery({ id: "verified", state: "VERIFIED" }),
    ];
    await routes();
    await userEvent.click(
      screen.getByRole("tab", { name: "Confirmed allocations" }),
    );
    await screen.findAllByText("Verified", { selector: "span" });
    expect(
      screen.getAllByRole("button", { name: "Review cancellation" }),
    ).toHaveLength(1);
    expect(
      screen.getAllByText("Assigned", { selector: "span" }).length,
    ).toBeGreaterThan(0);
    await capture("history");
  });
  it("confirms cancellation, sends only expectedVersion, refreshes all data and clears proposals", async () => {
    await routes();
    await generatePreview();
    await userEvent.click(
      screen.getByRole("tab", { name: "Confirmed allocations" }),
    );
    await userEvent.click(
      screen.getByRole("button", { name: "Review cancellation" }),
    );
    const dialog = screen.getByRole("dialog");
    expect(
      within(dialog).getByText(/release 30 blanket back to available stock/),
    ).toBeInTheDocument();
    await capture("cancel-review");
    const before = gets.length;
    await userEvent.click(
      within(dialog).getByRole("button", { name: "Cancel allocation" }),
    );
    await screen.findByText(/Allocation cancelled and reserved stock released/);
    expect(new URL(writes[1]!.url).pathname).toBe(
      "/deliveries/delivery-a/cancel",
    );
    expect(await writes[1]!.json()).toEqual({ expectedVersion: 1 });
    expect(
      screen.queryByRole("button", { name: "Review proposal 1" }),
    ).not.toBeInTheDocument();
    expect(writes).toHaveLength(2);
    await waitFor(() =>
      expect(
        gets.slice(before).some((url) => url.startsWith("/allocations")),
      ).toBe(true),
    );
    expect(gets.slice(before).some((url) => url.startsWith("/inventory"))).toBe(
      true,
    );
    expect(
      gets.slice(before).some((url) => url.startsWith("/requirements")),
    ).toBe(true);
    await capture("cancelled");
    await userEvent.click(
      screen.getByRole("tab", { name: "Allocation planner" }),
    );
    await generatePreview();
    expect(writes).toHaveLength(3);
  });
  it("cancellation conflict refreshes data without releasing locally or automatically replanning", async () => {
    mutate = async () => failure(409, "INVALID_TRANSITION");
    await routes();
    await generatePreview();
    await userEvent.click(
      screen.getByRole("tab", { name: "Confirmed allocations" }),
    );
    await userEvent.click(
      screen.getByRole("button", { name: "Review cancellation" }),
    );
    const dialog = screen.getByRole("dialog");
    await userEvent.click(
      within(dialog).getByRole("button", { name: "Cancel allocation" }),
    );
    await screen.findByRole("alert");
    expect(
      screen.queryByRole("button", { name: "Review proposal 1" }),
    ).not.toBeInTheDocument();
    expect(writes).toHaveLength(2);
    expect(rows[0]?.state).toBe("AVAILABLE");
  });
  it("uses documented history filters and pagination and resets cursor when filters change", async () => {
    history = (url) =>
      ok(rows, true, url.searchParams.has("cursor") ? null : "opaque-next");
    await routes();
    await userEvent.click(
      screen.getByRole("tab", { name: "Confirmed allocations" }),
    );
    await screen.findByRole("table", { name: "Delivery records" });
    await userEvent.click(
      screen.getByRole("button", { name: "Next allocations" }),
    );
    await waitFor(() =>
      expect(gets.some((url) => url.includes("cursor=opaque-next"))).toBe(true),
    );
    await userEvent.selectOptions(
      screen.getByLabelText("Delivery state"),
      "CANCELLED",
    );
    await waitFor(() => expect(gets.at(-1)).toContain("state=CANCELLED"));
    expect(gets.at(-1)).not.toContain("cursor=");
    await userEvent.type(screen.getByLabelText("Centre reference"), "centre-a");
    await userEvent.type(
      screen.getByLabelText("Shelter reference"),
      "shelter-a",
    );
    await userEvent.click(
      screen.getByRole("button", { name: "Apply references" }),
    );
    await waitFor(() => expect(gets.at(-1)).toContain("centreId=centre-a"));
    expect(gets.at(-1)).toContain("shelterId=shelter-a");
  });
  it("handles empty filtered history with continuation", async () => {
    history = () => ok([], true, "more");
    await routes();
    expect(
      await screen.findByText(/No confirmed allocations on this page/),
    ).toBeInTheDocument();
    await userEvent.click(
      screen.getByRole("tab", { name: "Confirmed allocations" }),
    );
    expect(
      screen.getByRole("button", { name: "Next allocations" }),
    ).toBeEnabled();
  });
  it("shows supply, demand and history errors independently and supports retry", async () => {
    inventoryResponse = () => failure(503);
    requirementsResponse = () => failure(503);
    history = () => failure(503);
    await routes();
    await screen.findByText("Inventory could not be loaded.");
    await screen.findByText("Demand could not be loaded.");
    await screen.findByText("Allocation history could not be loaded.");
    history = () => ok([], true);
    await userEvent.click(
      screen.getByRole("tab", { name: "Confirmed allocations" }),
    );
    await userEvent.click(
      screen.getByRole("button", { name: "Retry history" }),
    );
    await screen.findByText(/No confirmed allocations on this page/);
  });
  it("manual refresh clears stale previews and performs no mutation", async () => {
    await routes();
    await generatePreview();
    await userEvent.click(
      screen.getByRole("tab", { name: "Confirmed allocations" }),
    );
    await userEvent.click(
      screen.getByRole("button", { name: "Refresh current records" }),
    );
    expect(
      screen.queryByRole("button", { name: "Review proposal 1" }),
    ).not.toBeInTheDocument();
    expect(writes).toHaveLength(1);
  });
});
describe("safe allocation contracts", () => {
  it("rejects unsafe counters, unknown states and incompatible units", () => {
    expect(
      deliveryDtoSchema.safeParse(delivery({ quantity: -1 })).success,
    ).toBe(false);
    expect(
      deliveryDtoSchema.safeParse({ ...delivery(), state: "UNKNOWN" }).success,
    ).toBe(false);
    expect(
      deliveryDtoSchema.safeParse({ ...delivery(), unit: "pair" }).success,
    ).toBe(false);
    expect(
      deliveryDtoSchema.safeParse({ ...delivery(), PK: "private" }).success,
    ).toBe(false);
    expect(
      previewSchema.safeParse({
        ...plan(),
        proposals: [{ ...proposal, distanceKm: -1 }],
      }).success,
    ).toBe(false);
    expect(previewSchema.safeParse(plan()).success).toBe(true);
  });
});
