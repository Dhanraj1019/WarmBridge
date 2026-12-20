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
import { donationsApi } from "../src/features/donations/api";
import {
  inventoryApi,
  inventoryDtoSchema,
} from "../src/features/inventory/api";
import type { DonationDto } from "../src/features/donations/contracts";
import type { Role } from "../src/features/auth/profile";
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
// jsdom does not implement the browser's native dialog methods.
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
const timestamp = "2026-12-18T00:00:00.000Z";
const pledge: DonationDto = {
  id: "pledge-1",
  centreId: "centre-a",
  origin: "PLEDGE",
  category: "BLANKET",
  unit: "blanket",
  pledgedQty: 10,
  receivedQty: 0,
  condition: "GOOD",
  status: "PLEDGED",
  version: 1,
  createdAt: timestamp,
  updatedAt: timestamp,
};
const received: DonationDto = {
  ...pledge,
  status: "RECEIVED",
  receivedQty: 8,
  receivedAt: timestamp,
  version: 2,
};
const walkIn: DonationDto = {
  ...received,
  id: "walk-in-1",
  origin: "WALK_IN",
  pledgedQty: 0,
  receivedQty: 5,
  version: 1,
};
const cancelled: DonationDto = {
  ...pledge,
  status: "CANCELLED",
  cancelledAt: timestamp,
  version: 2,
};
const inventory = {
  centreId: "centre-a",
  category: "BLANKET",
  unit: "blanket",
  receivedTotal: 13,
  available: 8,
  reserved: 2,
  inTransit: 1,
  deliveredTotal: 2,
  version: 2,
  updatedAt: timestamp,
};
const centre = {
  id: "centre-a",
  name: "Demo collection centre",
  publicAddress: "Synthetic address",
};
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
const conflict = (code = "STALE_VERSION") =>
  new Response(
    JSON.stringify({
      success: false,
      error: { code, message: "Changed" },
      requestId: "test",
    }),
    { status: 409, headers: { "content-type": "application/json" } },
  );
let current: DonationDto;
let posts: Request[];
let gets: string[];
let postResult: (request: Request) => Promise<Response>;
let inventoryResult: (url: URL) => Response;
const mockFetch = vi.fn<typeof fetch>();
function authenticate(role: Role = "CENTRE_MANAGER") {
  const common = {
    userId: "sub-actor",
    displayName: "Demo operator",
    campaignId: "winter-demo-2026",
    active: true,
  };
  const profile =
    role === "CENTRE_MANAGER" || role === "SHELTER_MANAGER"
      ? { ...common, role, organizationId: "centre-a" }
      : { ...common, role };
  store.dispatch(
    sessionActions.complete({
      epoch: store.getState().session.epoch,
      status: "authenticated",
      profile,
    }),
  );
}
function routes(path = "/centre/receive/pledge-1") {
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
  await mkdir("node_modules/.cache/receipt-visual", { recursive: true });
  const snapshot = document.body.cloneNode(true) as HTMLElement;
  const sourceFields = [...document.body.querySelectorAll("input,select")];
  snapshot.querySelectorAll("input,select").forEach((field, index) => {
    const source = sourceFields[index]!;
    if (
      field instanceof HTMLInputElement &&
      source instanceof HTMLInputElement
    ) {
      field.setAttribute("value", source.value);
      field.toggleAttribute("checked", source.checked);
    } else if (
      field instanceof HTMLSelectElement &&
      source instanceof HTMLSelectElement
    ) {
      [...field.options].forEach((option) =>
        option.toggleAttribute("selected", option.value === source.value),
      );
    }
  });
  await writeFile(
    `node_modules/.cache/receipt-visual/${name}.html`,
    snapshot.innerHTML,
  );
}
beforeEach(() => {
  store.dispatch(sessionActions.forget({}));
  store.dispatch(donationsApi.util.resetApiState());
  authenticate();
  current = { ...pledge };
  posts = [];
  gets = [];
  postResult = async (request) => {
    current = request.url.endsWith("/cancel")
      ? cancelled
      : request.url.endsWith("/walk-in")
        ? walkIn
        : received;
    return ok(current);
  };
  inventoryResult = () => ok([inventory], true);
  vi.mocked(fetchAuthSession).mockResolvedValue({
    tokens: {
      accessToken: {
        payload: { sub: "sub-actor" },
        toString: () => "mock-access",
      },
    },
  } as Awaited<ReturnType<typeof fetchAuthSession>>);
  mockFetch.mockReset().mockImplementation(async (input) => {
    const request = input as Request;
    const url = new URL(request.url);
    if (request.method === "POST") {
      posts.push(request.clone());
      return postResult(request);
    }
    gets.push(url.pathname + url.search);
    if (url.pathname === "/collection-centres") return ok([centre], true);
    if (url.pathname === "/donations") return ok([current], true);
    if (url.pathname === "/inventory") return inventoryResult(url);
    return ok(current);
  });
  vi.stubGlobal("fetch", mockFetch);
});
afterEach(() => {
  cleanup();
  store.dispatch(sessionActions.forget({}));
  store.dispatch(donationsApi.util.resetApiState());
  vi.unstubAllGlobals();
});
async function receiptReview(count = "8") {
  const user = userEvent.setup();
  await screen.findByLabelText(/Actual received quantity/);
  await capture("receipt-form");
  await user.type(screen.getByLabelText(/Actual received quantity/), count);
  await user.click(screen.getByRole("button", { name: "Review receipt" }));
  await screen.findByRole("dialog", { name: "Confirm receipt" });
  await capture("receipt-review");
  return user;
}
async function confirmPhysical(
  user: ReturnType<typeof userEvent.setup>,
  name = "Confirm receipt",
) {
  await user.click(
    screen.getByRole("checkbox", { name: /physically counted/ }),
  );
  await user.click(screen.getByRole("button", { name }));
}
describe("centre workspace and receipt confirmation", () => {
  it("lists pending centre donations and performs one reference lookup", async () => {
    await routes("/centre/receive");
    await screen.findByRole("link", { name: pledge.id });
    expect(gets).toContain("/donations?status=PLEDGED&limit=25");
    await capture("pending");
    expect(screen.getByRole("link", { name: "Inventory" })).toHaveAttribute(
      "href",
      "/centre/inventory",
    );
    expect(
      screen.getByRole("link", { name: "Walk-in donation" }),
    ).toHaveAttribute("href", "/centre/walk-in");
    await userEvent.type(
      screen.getByLabelText("Donation reference"),
      "pledge-1",
    );
    await userEvent.click(
      screen.getByRole("button", { name: "Find donation" }),
    );
    await screen.findByLabelText(/Actual received quantity/);
    expect(gets).toContain("/donations/pledge-1");
    expect(gets.filter((url) => url.startsWith("/donations?"))).toHaveLength(1);
  });
  it.each(["0", "-1", "1.5", "11"])(
    "rejects invalid actual count %s before any mutation",
    async (count) => {
      await routes();
      await screen.findByLabelText(/Actual received quantity/);
      await userEvent.type(
        screen.getByLabelText(/Actual received quantity/),
        count,
      );
      await userEvent.click(
        screen.getByRole("button", { name: "Review receipt" }),
      );
      expect(await screen.findByRole("alert")).toBeVisible();
      expect(posts).toHaveLength(0);
    },
  );
  it("shows partial difference, requires physical confirmation and sends the reviewed version and count", async () => {
    await routes();
    const user = await receiptReview();
    expect(screen.getAllByText(/Difference: 2 fewer than pledged/).length).toBe(
      2,
    );
    expect(
      screen.getByRole("button", { name: "Confirm receipt" }),
    ).toBeDisabled();
    expect(posts).toHaveLength(0);
    await confirmPhysical(user);
    await screen.findByRole("heading", { name: "Physical receipt confirmed" });
    await capture("receipt-success");
    expect(posts).toHaveLength(1);
    expect(await posts[0]!.json()).toEqual({
      expectedVersion: 1,
      actualQuantity: 8,
    });
    expect(posts[0]!.headers.get("Idempotency-Key")).toMatch(/^[a-f0-9-]{36}$/);
    expect(screen.getByText(/Quantity difference: 2/)).toBeVisible();
    expect(
      screen.queryByLabelText(/Actual received quantity/),
    ).not.toBeInTheDocument();
  });
  it("blocks duplicate submission while the original request is pending", async () => {
    let resolve!: (response: Response) => void;
    postResult = () =>
      new Promise((done) => {
        resolve = done;
      });
    await routes();
    const user = await receiptReview();
    await confirmPhysical(user);
    await waitFor(() => expect(posts).toHaveLength(1));
    expect(screen.getByRole("button", { name: "Saving…" })).toBeDisabled();
    await user.dblClick(screen.getByRole("button", { name: "Saving…" }));
    expect(posts).toHaveLength(1);
    await act(async () => resolve(ok(received)));
    await screen.findByRole("heading", { name: "Physical receipt confirmed" });
  });
  it("retains exact receipt key/body and locks editing after an uncertain response", async () => {
    postResult = async () => {
      throw new TypeError("offline");
    };
    await routes();
    const user = await receiptReview();
    await confirmPhysical(user);
    await screen.findByRole("button", { name: "Retry same submission" });
    expect(
      screen.queryByRole("button", { name: "Back to details" }),
    ).not.toBeInTheDocument();
    expect(screen.getByRole("checkbox")).toBeDisabled();
    postResult = async () => ok(received);
    await user.click(
      screen.getByRole("button", { name: "Retry same submission" }),
    );
    await screen.findByRole("heading", { name: "Physical receipt confirmed" });
    expect(posts).toHaveLength(2);
    expect(posts[1]!.headers.get("Idempotency-Key")).toBe(
      posts[0]!.headers.get("Idempotency-Key"),
    );
    expect(await posts[1]!.json()).toEqual(await posts[0]!.json());
  });
  it.each(["STALE_VERSION", "INVALID_TRANSITION"])(
    "refreshes a %s conflict and never silently sends a new receipt",
    async (code) => {
      postResult = async () => {
        current = received;
        return conflict(code);
      };
      await routes();
      const user = await receiptReview();
      await confirmPhysical(user);
      await screen.findByRole("button", { name: "Review current record" });
      await waitFor(() =>
        expect(
          gets.filter((url) => url === "/donations/pledge-1").length,
        ).toBeGreaterThanOrEqual(2),
      );
      await user.click(
        screen.getByRole("button", { name: "Review current record" }),
      );
      expect(
        screen.getByText(/Received quantities cannot be edited/),
      ).toBeVisible();
      expect(
        screen.queryByRole("button", { name: "Review receipt" }),
      ).not.toBeInTheDocument();
      expect(posts).toHaveLength(1);
    },
  );
  it("leaves received and cancelled donations immutable", async () => {
    current = received;
    await routes();
    await screen.findByText(/Received quantities cannot be edited/);
    expect(
      screen.queryByRole("button", { name: "Review receipt" }),
    ).not.toBeInTheDocument();
  });
});
describe("walk-in receipt", () => {
  async function reviewWalkIn() {
    const user = userEvent.setup();
    await screen.findByText(centre.name);
    await capture("walk-in");
    await user.selectOptions(screen.getByLabelText("Item category"), "BLANKET");
    await user.clear(screen.getByLabelText(/Quantity/));
    await user.type(screen.getByLabelText(/Quantity/), "5");
    await user.selectOptions(screen.getByLabelText("Condition"), "NEW");
    await user.click(
      screen.getByRole("button", { name: "Review walk-in receipt" }),
    );
    return user;
  }
  it("uses profile centre, requires physical review and sends only category, quantity and condition", async () => {
    await routes("/centre/walk-in");
    const user = await reviewWalkIn();
    expect(
      screen.getByRole("button", { name: "Confirm walk-in receipt" }),
    ).toBeDisabled();
    await confirmPhysical(user, "Confirm walk-in receipt");
    await screen.findByRole("heading", { name: "Walk-in receipt recorded" });
    expect(await posts[0]!.json()).toEqual({
      category: "BLANKET",
      quantity: 5,
      condition: "NEW",
    });
    expect(
      screen.getByText("Walk-in donation", { selector: "dd" }),
    ).toBeVisible();
    expect(screen.queryByText(/Quantity difference/)).not.toBeInTheDocument();
    expect(screen.queryByText("Pledged quantity")).not.toBeInTheDocument();
    expect(screen.queryByText(/Pledged on/)).not.toBeInTheDocument();
  });
  it("validates missing category/condition and zero quantity", async () => {
    await routes("/centre/walk-in");
    await userEvent.clear(screen.getByLabelText(/Quantity/));
    await userEvent.type(screen.getByLabelText(/Quantity/), "0");
    await userEvent.click(
      screen.getByRole("button", { name: "Review walk-in receipt" }),
    );
    expect(await screen.findByText("Choose an item category.")).toBeVisible();
    expect(screen.getByText("Choose the item condition.")).toBeVisible();
    expect(screen.getByText("Enter at least 1.")).toBeVisible();
    expect(posts).toHaveLength(0);
  });
  it("retries an uncertain walk-in with the same key and no duplicate creation", async () => {
    postResult = async () => {
      throw new TypeError("offline");
    };
    await routes("/centre/walk-in");
    const user = await reviewWalkIn();
    await confirmPhysical(user, "Confirm walk-in receipt");
    await screen.findByRole("button", { name: "Retry same submission" });
    postResult = async () => ok(walkIn);
    await user.click(
      screen.getByRole("button", { name: "Retry same submission" }),
    );
    await screen.findByRole("heading", { name: "Walk-in receipt recorded" });
    expect(posts[1]!.headers.get("Idempotency-Key")).toBe(
      posts[0]!.headers.get("Idempotency-Key"),
    );
    expect(await posts[1]!.json()).toEqual(await posts[0]!.json());
  });
});
describe("donor cancellation and receipt history", () => {
  it("retains the cancellation key and version after an uncertain response", async () => {
    authenticate("DONOR");
    postResult = async () => {
      throw new TypeError("offline");
    };
    await routes("/donor/donations/pledge-1");
    await userEvent.click(
      await screen.findByRole("button", { name: "Cancel pledge" }),
    );
    await userEvent.click(
      screen.getByRole("button", { name: "Confirm cancellation" }),
    );
    await screen.findByRole("button", { name: "Retry same submission" });
    postResult = async () => ok(cancelled);
    await userEvent.click(
      screen.getByRole("button", { name: "Retry same submission" }),
    );
    await screen.findByText("Cancelled");
    expect(posts).toHaveLength(2);
    expect(posts[1]!.headers.get("Idempotency-Key")).toBe(
      posts[0]!.headers.get("Idempotency-Key"),
    );
    expect(await posts[1]!.json()).toEqual(await posts[0]!.json());
  });
  it("confirms cancellation, sends only expected version and displays the resulting terminal state", async () => {
    authenticate("DONOR");
    await routes("/donor/donations/pledge-1");
    const user = userEvent.setup();
    await user.click(
      await screen.findByRole("button", { name: "Cancel pledge" }),
    );
    await capture("cancel-review");
    expect(posts).toHaveLength(0);
    await user.click(
      screen.getByRole("button", { name: "Confirm cancellation" }),
    );
    await screen.findByText("Cancelled");
    expect(await posts[0]!.json()).toEqual({ expectedVersion: 1 });
    expect(
      screen.queryByRole("button", { name: "Cancel pledge" }),
    ).not.toBeInTheDocument();
  });
  it("refreshes history on cancellation and never cancels a received pledge", async () => {
    authenticate("DONOR");
    current = received;
    await routes("/donor/donations");
    await screen.findByText("2 blankets fewer than pledged");
    await capture("donor-history");
    await userEvent.click(screen.getByRole("link", { name: "View donation" }));
    await screen.findByText(/Received on/);
    expect(
      screen.queryByRole("button", { name: "Cancel pledge" }),
    ).not.toBeInTheDocument();
  });
  it("refreshes a donor cancellation that loses to physical receipt", async () => {
    authenticate("DONOR");
    await routes("/donor/donations/pledge-1");
    await userEvent.click(
      await screen.findByRole("button", { name: "Cancel pledge" }),
    );
    postResult = async () => {
      current = received;
      return conflict("INVALID_TRANSITION");
    };
    await userEvent.click(
      screen.getByRole("button", { name: "Confirm cancellation" }),
    );
    await userEvent.click(
      await screen.findByRole("button", { name: "Review current record" }),
    );
    await screen.findByText(/Quantity difference: 2/);
    expect(
      screen.queryByRole("button", { name: "Cancel pledge" }),
    ).not.toBeInTheDocument();
  });
});
describe("inventory projection, pagination, read-only admin and cache tags", () => {
  it("keeps an authorized admin signed in when a centre filter does not exist", async () => {
    authenticate("ADMIN");
    await routes("/admin/inventory");
    await screen.findByRole("heading", { name: "Blankets" });
    inventoryResult = () =>
      new Response(
        JSON.stringify({
          success: false,
          error: { code: "NOT_FOUND", message: "Collection centre not found." },
          requestId: "test",
        }),
        { status: 404, headers: { "content-type": "application/json" } },
      );
    await userEvent.type(
      screen.getByLabelText("Centre reference"),
      "unknown-centre",
    );
    await userEvent.click(screen.getByRole("button", { name: "Apply centre" }));
    await screen.findByRole("alert");
    expect(
      screen.getByRole("heading", { name: "Campaign inventory" }),
    ).toBeVisible();
    expect(store.getState().session.status).toBe("authenticated");
    expect(
      screen.getByRole("button", { name: "Retry inventory" }),
    ).toBeEnabled();
  });
  it("renders actual counters with responsive card grids and no stock editing controls", async () => {
    await routes("/centre/inventory");
    await screen.findByRole("heading", { name: "Blankets" });
    await capture("inventory");
    for (const label of [
      "Received total",
      "Available",
      "Reserved",
      "In transit",
      "Delivered total",
      "Unaccounted quantity",
      "Written-off total",
    ])
      expect(screen.getByText(label, { selector: "dt" })).toBeVisible();
    expect(screen.getByText("13", { selector: "dd" })).toBeVisible();
    expect(screen.getByText("8", { selector: "dd" })).toBeVisible();
    expect(screen.queryByLabelText("Centre reference")).not.toBeInTheDocument();
    expect(
      screen.getByText("Available", { selector: "dt" }).closest("dl"),
    ).toHaveClass("grid-cols-2", "sm:grid-cols-4", "xl:grid-cols-7");
    expect(
      screen.queryByRole("button", { name: /edit|receive|reset/i }),
    ).not.toBeInTheDocument();
  });
  it("allows admin centre/category filters while retaining read-only actions", async () => {
    authenticate("ADMIN");
    await routes("/admin/inventory");
    await screen.findByRole("heading", { name: "Blankets" });
    await capture("admin-inventory");
    await userEvent.type(screen.getByLabelText("Centre reference"), "centre-a");
    await userEvent.click(screen.getByRole("button", { name: "Apply centre" }));
    await userEvent.selectOptions(screen.getByLabelText("Category"), "BLANKET");
    await waitFor(() =>
      expect(
        gets.some(
          (url) =>
            url.includes("centreId=centre-a") &&
            url.includes("category=BLANKET"),
        ),
      ).toBe(true),
    );
    expect(
      screen.queryByRole("link", { name: "Receive donations" }),
    ).not.toBeInTheDocument();
    expect(
      screen.queryByRole("link", { name: "Walk-in donation" }),
    ).not.toBeInTheDocument();
    expect(posts).toHaveLength(0);
  });
  it("continues a filtered empty page, navigates back, and clears the cursor on filter changes", async () => {
    inventoryResult = (url) =>
      url.searchParams.has("cursor")
        ? ok([inventory], true)
        : ok([], true, "opaque-next");
    await routes("/centre/inventory");
    await screen.findByText("No inventory records on this page");
    await userEvent.click(
      screen.getByRole("button", { name: "Next inventory" }),
    );
    await screen.findByRole("heading", { name: "Blankets" });
    expect(gets.some((url) => url.includes("cursor=opaque-next"))).toBe(true);
    await userEvent.selectOptions(screen.getByLabelText("Category"), "SOCKS");
    await waitFor(() =>
      expect(gets.at(-1)).toBe("/inventory?limit=25&category=SOCKS"),
    );
    expect(
      screen.getByRole("button", { name: "Previous inventory" }),
    ).toBeDisabled();
  });
  it("shows inventory errors and allows a deliberate retry", async () => {
    inventoryResult = () => new Response("unavailable", { status: 503 });
    await routes("/centre/inventory");
    await screen.findByRole("alert");
    inventoryResult = () => ok([inventory], true);
    await userEvent.click(
      screen.getByRole("button", { name: "Retry inventory" }),
    );
    await screen.findByRole("heading", { name: "Blankets" });
  });
  it.each(["DONOR", "SHELTER_MANAGER", "VOLUNTEER", "ADMIN"] as Role[])(
    "blocks %s from centre operations",
    async (role) => {
      authenticate(role);
      await routes("/centre/receive");
      expect(
        screen.queryByRole("button", { name: "Find donation" }),
      ).not.toBeInTheDocument();
      expect(mockFetch).not.toHaveBeenCalled();
    },
  );
  it("invalidates subscribed donations and inventory after receipt/walk-in, only donations after cancellation", async () => {
    const inventorySubscription = store.dispatch(
      inventoryApi.endpoints.getInventory.initiate({ limit: 25 }),
    );
    const donationSubscription = store.dispatch(
      donationsApi.endpoints.getDonations.initiate({ limit: 25 }),
    );
    try {
      await Promise.all([
        inventorySubscription.unwrap(),
        donationSubscription.unwrap(),
      ]);
      for (const endpoint of [
        "receiveDonation",
        "recordWalkIn",
        "cancelDonation",
      ] as const) {
        const inventoryBefore = gets.filter((url) =>
          url.startsWith("/inventory"),
        ).length;
        const donationsBefore = gets.filter((url) =>
          url.startsWith("/donations?"),
        ).length;
        const mutation =
          endpoint === "recordWalkIn"
            ? store.dispatch(
                donationsApi.endpoints.recordWalkIn.initiate({
                  body: { category: "BLANKET", quantity: 5, condition: "NEW" },
                  key: crypto.randomUUID(),
                }),
              )
            : endpoint === "receiveDonation"
              ? store.dispatch(
                  donationsApi.endpoints.receiveDonation.initiate({
                    id: pledge.id,
                    body: { expectedVersion: 1, actualQuantity: 8 },
                    key: crypto.randomUUID(),
                  }),
                )
              : store.dispatch(
                  donationsApi.endpoints.cancelDonation.initiate({
                    id: pledge.id,
                    body: { expectedVersion: 1 },
                    key: crypto.randomUUID(),
                  }),
                );
        await mutation.unwrap();
        await waitFor(() =>
          expect(
            gets.filter((url) => url.startsWith("/donations?")).length,
          ).toBe(donationsBefore + 1),
        );
        expect(gets.filter((url) => url.startsWith("/inventory")).length).toBe(
          inventoryBefore + (endpoint === "cancelDonation" ? 0 : 1),
        );
        mutation.reset();
      }
    } finally {
      inventorySubscription.unsubscribe();
      donationSubscription.unsubscribe();
    }
  });
  it("rejects malformed, negative or nonconserving server inventory", () => {
    expect(inventoryDtoSchema.safeParse(inventory).success).toBe(true);
    for (const change of [
      { available: -1 },
      { available: 1.5 },
      { receivedTotal: 14 },
      { reserved: Number.MAX_SAFE_INTEGER + 1 },
      { unit: "jacket" },
    ])
      expect(
        inventoryDtoSchema.safeParse({ ...inventory, ...change }).success,
      ).toBe(false);
  });
  it("offers all five centre destinations through the profile shell without operational requests", async () => {
    await routes("/centre/profile");
    const nav = screen.getByRole("navigation", {
      name: "Collection centre navigation",
    });
    for (const label of [
      "Overview",
      "Receive donations",
      "Walk-in donation",
      "Inventory",
    ])
      expect(
        within(nav).getByRole("link", { name: label }),
      ).toBeInTheDocument();
    expect(
      within(nav).queryByRole("link", { name: "My profile" }),
    ).not.toBeInTheDocument();
    expect(
      screen.getByRole("link", { name: "View my profile" }),
    ).toHaveAttribute("href", "/centre/profile");
    expect(mockFetch).not.toHaveBeenCalled();
  });
});
