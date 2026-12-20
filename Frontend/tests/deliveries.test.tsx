import { renderLoaded } from "./render-loaded";
import {
  inventoryApi,
  inventoryDtoSchema,
} from "../src/features/inventory/api";
import { deliveryDtoSchema } from "../src/features/deliveries/contracts";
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
import { deliveriesApi } from "../src/features/deliveries/api";
import { requirementQuantities } from "../src/features/requirements/contracts";
import type {
  DeliveryDto,
  DeliveryAction,
} from "../src/features/deliveries/contracts";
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
const now = "2026-12-18T04:00:00.000Z";
const delivery = (changes: Partial<DeliveryDto> = {}): DeliveryDto => ({
  id: "delivery-a",
  centreId: "centre-a",
  shelterId: "shelter-a",
  requirementId: "req-a",
  category: "BLANKET",
  unit: "blanket",
  quantity: 40,
  state: "AVAILABLE",
  version: 1,
  createdAt: now,
  updatedAt: now,
  ...changes,
});
const available = () => ({
  id: row.id,
  centreId: row.centreId,
  shelterId: row.shelterId,
  category: row.category,
  unit: row.unit,
  quantity: row.quantity,
  state: "AVAILABLE",
  urgency: "HIGH",
  version: row.version,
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
let row: DeliveryDto,
  profile: Profile,
  writes: Request[],
  gets: string[],
  target: number,
  allocated: number,
  delivered: number;
let mutate: (request: Request) => Promise<Response>,
  read: (url: URL) => Promise<Response> | Response;
const mockFetch = vi.fn<typeof fetch>();
function authenticate(role: Role = "VOLUNTEER") {
  const base = {
    userId: "test-opaque-sub",
    campaignId: "winter-demo-2026",
    displayName: `Synthetic ${role}`,
    active: true,
  };
  profile =
    role === "CENTRE_MANAGER" || role === "SHELTER_MANAGER"
      ? {
          ...base,
          role,
          organizationId: role === "CENTRE_MANAGER" ? "centre-a" : "shelter-a",
        }
      : { ...base, role };
  store.dispatch(
    sessionActions.complete({
      epoch: store.getState().session.epoch,
      status: "authenticated",
      profile,
    }),
  );
}
function routes(path = "/volunteer/tasks") {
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
  const snapshot = document.body.cloneNode(true) as HTMLElement,
    source = [...document.body.querySelectorAll("input,select")];
  snapshot.querySelectorAll("input,select").forEach((field, index) => {
    const current = source[index]!;
    if (
      field instanceof HTMLInputElement &&
      current instanceof HTMLInputElement
    ) {
      field.setAttribute("value", current.value);
      field.toggleAttribute("checked", current.checked);
    }
    if (
      field instanceof HTMLSelectElement &&
      current instanceof HTMLSelectElement
    )
      [...field.options].forEach((option) =>
        option.toggleAttribute("selected", option.value === current.value),
      );
  });
  await mkdir("node_modules/.cache/deliveries-visual", { recursive: true });
  await writeFile(
    `node_modules/.cache/deliveries-visual/${name}.html`,
    snapshot.innerHTML,
  );
}
beforeEach(() => {
  store.dispatch(sessionActions.forget({}));
  store.dispatch(deliveriesApi.util.resetApiState());
  authenticate();
  row = delivery();
  writes = [];
  gets = [];
  target = 80;
  allocated = 40;
  delivered = 0;
  mutate = async (request) => {
    const action = new URL(request.url).pathname
      .split("/")
      .at(-1) as DeliveryAction;
    const state = {
      claim: "ASSIGNED",
      release: "AVAILABLE",
      pickup: "IN_TRANSIT",
      arrive: "AWAITING_VERIFICATION",
      verify: "VERIFIED",
    } as const;
    const timestamp = {
      claim: "assignedAt",
      release: "releasedAt",
      pickup: "pickedUpAt",
      arrive: "arrivedAt",
      verify: "verifiedAt",
    };
    row = {
      ...row,
      state: state[action],
      version: row.version + 1,
      [timestamp[action]!]: now,
    };
    if (action === "claim") row.volunteerId = profile.userId;
    if (action === "release") delete row.volunteerId;
    if (action === "verify") {
      allocated -= row.quantity;
      const body = (await request.clone().json()) as {
        actualQuantity: number;
        discrepancyReason?: string;
      };
      delivered += body.actualQuantity;
      row = {
        ...row,
        dispatchedQty: row.quantity,
        actualReceivedQty: body.actualQuantity,
        missingQty: row.quantity - body.actualQuantity,
        discrepancyStatus:
          body.actualQuantity < row.quantity ? "PENDING_REVIEW" : "NONE",
        ...(body.discrepancyReason
          ? { discrepancyReason: body.discrepancyReason }
          : {}),
        verifiedBy: profile.userId,
      };
    }
    return ok(row);
  };
  read = (url) => {
    if (url.pathname === "/me") return ok(profile);
    if (url.pathname === "/deliveries/available")
      return ok(row.state === "AVAILABLE" ? [available()] : [], true);
    if (url.pathname === "/deliveries") return ok([row], true);
    if (url.pathname === "/deliveries/delivery-a")
      return ok(
        profile.role === "VOLUNTEER" && row.state === "AVAILABLE"
          ? available()
          : {
              ...row,
              centre: {
                id: row.centreId,
                name: "Synthetic centre",
                publicAddress: "Synthetic centre public address",
              },
              shelter: {
                id: row.shelterId,
                name: "Synthetic shelter",
                publicAddress: "Synthetic shelter public address",
              },
            },
      );
    if (url.pathname === "/requirements/req-a") {
      const values = {
        id: "req-a",
        shelterId: "shelter-a",
        category: row.category,
        unit: row.unit,
        requestedQty: target,
        activeAllocatedQty: allocated,
        deliveredQty: delivered,
        urgency: "HIGH",
        version: 1,
        updatedAt: now,
      };
      return ok({ ...values, ...requirementQuantities(values) });
    }
    if (url.pathname === "/allocations") return ok([row], true);
    if (url.pathname === "/inventory") return ok([], true);
    if (url.pathname === "/requirements") return ok([], true);
    return failure(404, "NOT_FOUND");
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
    const request = input as Request;
    if (request.method === "POST") {
      writes.push(request.clone());
      return mutate(request);
    }
    const url = new URL(request.url);
    gets.push(url.pathname + url.search);
    return read(url);
  });
  vi.stubGlobal("fetch", mockFetch);
});
afterEach(() => {
  cleanup();
  store.dispatch(deliveriesApi.util.resetApiState());
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});
async function detail(path = "/volunteer/deliveries/delivery-a") {
  await routes(path);
  await screen.findByRole("heading", { name: "Next authorized action" });
}
async function confirmDialog(title: string, physical = false) {
  const dialog = screen.getByRole("dialog");
  if (physical) await userEvent.click(within(dialog).getByRole("checkbox"));
  await userEvent.click(within(dialog).getByRole("button", { name: title }));
}
describe("role-specific delivery workspace", () => {
  it("renders real available tasks and volunteer navigation without automatic claims", async () => {
    await routes();
    expect(
      await screen.findByRole("heading", { name: "40 blankets" }),
    ).toBeInTheDocument();
    expect(
      screen.getByRole("link", { name: "Available tasks" }),
    ).toHaveAttribute("aria-current", "page");
    expect(
      screen.getByRole("link", { name: "My deliveries" }),
    ).toBeInTheDocument();
    expect(writes).toHaveLength(0);
    await capture("available");
  });
  it.each<Role>(["DONOR", "CENTRE_MANAGER", "SHELTER_MANAGER", "ADMIN"])(
    "blocks %s from volunteer routes",
    async (role) => {
      authenticate(role);
      await routes();
      expect(
        await screen.findByRole("heading", { name: /access/i }),
      ).toBeInTheDocument();
      expect(gets.some((url) => url.startsWith("/deliveries"))).toBe(false);
    },
  );
  it("requires explicit claim review and submits only expectedVersion with a persistent key", async () => {
    await detail();
    await userEvent.click(screen.getByRole("button", { name: "Review claim" }));
    expect(writes).toHaveLength(0);
    await capture("claim-review");
    await confirmDialog("Claim delivery");
    await screen.findByText(/Delivery claimed. The collection centre/);
    expect(await writes[0]!.json()).toEqual({ expectedVersion: 1 });
    expect(writes[0]!.headers.get("idempotency-key")).toMatch(/^[\da-f-]{36}$/);
    await screen.findByRole("button", { name: "Review release" });
    expect(
      screen.queryByRole("button", { name: "Review pickup" }),
    ).not.toBeInTheDocument();
    await capture("assigned");
  });
  it("shows Google Maps navigation only after successful claim and removes it after release", async () => {
    const originalRead = read;
    read = async (url) => {
      const response = await originalRead(url);
      if (
        url.pathname !== "/deliveries/delivery-a" ||
        row.state === "AVAILABLE"
      )
        return response;
      const body = await response.json();
      body.data.centre.externalNavigationEligible = true;
      body.data.shelter.externalNavigationEligible = true;
      return ok(body.data);
    };
    await detail();
    expect(
      screen.queryByRole("button", { name: "Navigate with Google Maps" }),
    ).not.toBeInTheDocument();
    await userEvent.click(screen.getByRole("button", { name: "Review claim" }));
    expect(
      screen.queryByRole("button", { name: "Navigate with Google Maps" }),
    ).not.toBeInTheDocument();
    await confirmDialog("Claim delivery");
    await screen.findByRole("button", { name: "Navigate with Google Maps" });
    expect(
      document.querySelectorAll('a[href^="https://www.google.com/maps"]'),
    ).toHaveLength(0);
    const replace = vi.fn();
    const tab = {
      opener: window,
      document: document.implementation.createHTMLDocument(
        "Checking navigation",
      ),
      closed: false,
      location: { replace },
      close() {
        this.closed = true;
      },
    };
    vi.spyOn(window, "open").mockReturnValue(tab as unknown as Window);
    await userEvent.click(
      screen.getByRole("button", { name: "Navigate with Google Maps" }),
    );
    await waitFor(() => expect(replace).toHaveBeenCalledTimes(1));
    expect(tab.closed).toBe(false);
    expect(tab.opener).toBeNull();
    expect(
      tab.document
        .querySelector('meta[name="referrer"]')
        ?.getAttribute("content"),
    ).toBe("no-referrer");
    await userEvent.click(
      screen.getByRole("button", { name: "Review release" }),
    );
    await confirmDialog("Release delivery");
    await screen.findByText(
      /Assignment released. The reservation is preserved/,
    );
    await waitFor(() =>
      expect(
        screen.queryByRole("button", { name: "Navigate with Google Maps" }),
      ).not.toBeInTheDocument(),
    );
    expect(writes.map((request) => new URL(request.url).pathname)).toEqual([
      "/deliveries/delivery-a/claim",
      "/deliveries/delivery-a/release",
    ]);
  });
  it("handles another volunteer's winning claim by refreshing the task and available listing", async () => {
    mutate = async () => {
      row = delivery({
        state: "ASSIGNED",
        volunteerId: "another-volunteer",
        version: 2,
      });
      return failure(409, "DELIVERY_ALREADY_CLAIMED");
    };
    await detail();
    await userEvent.click(screen.getByRole("button", { name: "Review claim" }));
    await confirmDialog("Claim delivery");
    expect(await screen.findByRole("alert")).toHaveTextContent(
      /Another volunteer claimed/,
    );
    expect(
      gets.filter((url) => url === "/deliveries/delivery-a").length,
    ).toBeGreaterThan(1);
    await userEvent.click(
      screen.getByRole("button", { name: "Review current record" }),
    );
    expect(
      screen.queryByRole("button", { name: "Review release" }),
    ).not.toBeInTheDocument();
    expect(writes).toHaveLength(1);
  });
  it("prevents duplicate claim clicks while pending", async () => {
    let resolve!: (response: Response) => void;
    mutate = () =>
      new Promise((done) => {
        resolve = done;
      });
    await detail();
    await userEvent.click(screen.getByRole("button", { name: "Review claim" }));
    await userEvent.dblClick(
      within(screen.getByRole("dialog")).getByRole("button", {
        name: "Claim delivery",
      }),
    );
    await waitFor(() => expect(writes).toHaveLength(1));
    expect(screen.getByRole("button", { name: "Saving…" })).toBeDisabled();
    await act(async () =>
      resolve(
        ok(
          delivery({
            state: "ASSIGNED",
            volunteerId: profile.userId,
            version: 2,
          }),
        ),
      ),
    );
  });
  it("preserves exact key/body and reviewed data during uncertain retry even when a focus refresh loses access", async () => {
    let attempts = 0;
    mutate = async () => {
      if (++attempts === 1) throw Error("network");
      return ok(
        delivery({
          state: "ASSIGNED",
          volunteerId: profile.userId,
          version: 2,
        }),
      );
    };
    await detail();
    await userEvent.click(screen.getByRole("button", { name: "Review claim" }));
    await confirmDialog("Claim delivery");
    await screen.findByRole("alert");
    read = (url) =>
      url.pathname === "/me" ? ok(profile) : failure(404, "NOT_FOUND");
    await act(async () => {
      store.dispatch(deliveriesApi.util.invalidateTags(["Deliveries"]));
    });
    await waitFor(() =>
      expect(
        gets.filter((url) => url === "/deliveries/delivery-a").length,
      ).toBeGreaterThan(1),
    );
    expect(screen.getByRole("dialog")).toBeInTheDocument();
    await confirmDialog("Retry same submission");
    expect(writes).toHaveLength(2);
    expect(writes[0]!.headers.get("idempotency-key")).toBe(
      writes[1]!.headers.get("idempotency-key"),
    );
    expect(await writes[0]!.text()).toBe(await writes[1]!.text());
  });
  it("releases only before pickup and preserves reservation messaging", async () => {
    row = delivery({
      state: "ASSIGNED",
      volunteerId: profile.userId,
      assignedAt: now,
    });
    await detail();
    await userEvent.click(
      screen.getByRole("button", { name: "Review release" }),
    );
    await confirmDialog("Release delivery");
    await screen.findByText(
      /Assignment released. The reservation is preserved/,
    );
    expect(new URL(writes[0]!.url).pathname).toBe(
      "/deliveries/delivery-a/release",
    );
    expect(await writes[0]!.json()).toEqual({ expectedVersion: 1 });
  });
  it("centre manager counts, reviews and explicitly confirms pickup into transit", async () => {
    authenticate("CENTRE_MANAGER");
    row = delivery({
      state: "ASSIGNED",
      volunteerId: "volunteer-a",
      assignedAt: now,
    });
    await detail("/centre/deliveries/delivery-a");
    expect(
      screen.queryByRole("button", { name: "Review claim" }),
    ).not.toBeInTheDocument();
    await userEvent.type(
      screen.getByLabelText("Actual physical quantity"),
      "40",
    );
    await userEvent.click(
      screen.getByRole("button", { name: "Review pickup" }),
    );
    expect(
      within(screen.getByRole("dialog")).getByRole("button", {
        name: "Confirm pickup",
      }),
    ).toBeDisabled();
    await capture("pickup-review");
    await confirmDialog("Confirm pickup", true);
    await screen.findByText(/Pickup confirmed. Items are now in transit/);
    expect(await writes[0]!.json()).toEqual({
      expectedVersion: 1,
      actualQuantity: 40,
    });
    expect(new URL(writes[0]!.url).pathname).toBe(
      "/deliveries/delivery-a/pickup",
    );
    await screen.findByText("Physical pickup · in transit");
    await capture("in-transit");
  });
  it("volunteer submits arrival without reporting verified fulfillment", async () => {
    row = delivery({
      state: "IN_TRANSIT",
      volunteerId: profile.userId,
      assignedAt: now,
      pickedUpAt: now,
    });
    await detail();
    expect(
      screen.queryByRole("button", { name: "Review release" }),
    ).not.toBeInTheDocument();
    await userEvent.click(
      screen.getByRole("button", { name: "Review arrival" }),
    );
    await capture("arrival-review");
    await confirmDialog("Submit arrival");
    await screen.findByText(
      /Arrival submitted. Shelter verification is still required/,
    );
    expect(new URL(writes[0]!.url).pathname).toBe(
      "/deliveries/delivery-a/arrive",
    );
    expect(await writes[0]!.json()).toEqual({ expectedVersion: 1 });
    expect(delivered).toBe(0);
    expect(allocated).toBe(40);
    await screen.findByText(
      "Arrival submitted · awaiting shelter verification",
    );
    await capture("awaiting-verification");
  });
  it("shelter verifies physical receipt and refreshes requirement fulfillment from the server", async () => {
    authenticate("SHELTER_MANAGER");
    row = delivery({
      state: "AWAITING_VERIFICATION",
      volunteerId: "volunteer-a",
      assignedAt: now,
      pickedUpAt: now,
      arrivedAt: now,
    });
    await detail("/shelter/deliveries/delivery-a");
    await screen.findByText("Active allocation");
    await userEvent.type(
      screen.getByLabelText("Actual physical quantity"),
      "40",
    );
    await userEvent.click(
      screen.getByRole("button", { name: "Review verification" }),
    );
    await capture("verification-review");
    await confirmDialog("Verify physical receipt", true);
    await screen.findByText(
      /Physical receipt verified. Delivery and requirement/,
    );
    expect(await writes[0]!.json()).toEqual({
      expectedVersion: 1,
      actualQuantity: 40,
    });
    expect(new URL(writes[0]!.url).pathname).toBe(
      "/deliveries/delivery-a/verify",
    );
    await waitFor(() =>
      expect(
        gets.filter((url) => url === "/requirements/req-a").length,
      ).toBeGreaterThan(1),
    );
    expect(allocated).toBe(0);
    expect(delivered).toBe(40);
    expect(
      screen.queryByRole("button", { name: "Review verification" }),
    ).not.toBeInTheDocument();
    await screen.findByText("Physical receipt verified by shelter");
    await capture("verified");
  });
  it("requires an observation for partial physical receipt and makes no write", async () => {
    authenticate("SHELTER_MANAGER");
    row = delivery({
      state: "AWAITING_VERIFICATION",
      volunteerId: "volunteer-a",
    });
    await detail("/shelter/deliveries/delivery-a");
    await userEvent.type(
      screen.getByLabelText("Actual physical quantity"),
      "39",
    );
    await userEvent.click(
      screen.getByRole("button", { name: "Review verification" }),
    );
    expect(
      await screen.findByText(
        /Describe the discrepancy or factual observation/,
      ),
    ).toBeInTheDocument();
    expect(writes).toHaveLength(0);
  });
  it("handles a stale verification rejection without optimistic stock or fulfillment changes", async () => {
    authenticate("SHELTER_MANAGER");
    row = delivery({
      state: "AWAITING_VERIFICATION",
      volunteerId: "volunteer-a",
    });
    mutate = async () => failure(409);
    await detail("/shelter/deliveries/delivery-a");
    await userEvent.type(
      screen.getByLabelText("Actual physical quantity"),
      "40",
    );
    await userEvent.click(
      screen.getByRole("button", { name: "Review verification" }),
    );
    await confirmDialog("Verify physical receipt", true);
    expect(await screen.findByRole("alert")).toHaveTextContent(
      /Current records have been refreshed/,
    );
    expect(row.state).toBe("AWAITING_VERIFICATION");
    expect(delivered).toBe(0);
    expect(allocated).toBe(40);
  });
  it("scope guards hide another shelter's verification action", async () => {
    authenticate("SHELTER_MANAGER");
    row = delivery({
      state: "AWAITING_VERIFICATION",
      shelterId: "shelter-other",
      volunteerId: "volunteer-a",
    });
    await detail("/shelter/deliveries/delivery-a");
    expect(
      screen.queryByRole("button", { name: "Review verification" }),
    ).not.toBeInTheDocument();
  });
  it("filters personal history and preserves empty-page continuation", async () => {
    row = delivery({
      state: "VERIFIED",
      volunteerId: profile.userId,
      verifiedAt: now,
    });
    await routes("/volunteer/deliveries");
    await userEvent.click(await screen.findByRole("tab", { name: "History" }));
    await screen.findByRole("list", { name: "Delivery records" });
    await userEvent.selectOptions(
      screen.getByLabelText("Delivery state"),
      "VERIFIED",
    );
    await waitFor(() => expect(gets.at(-1)).toContain("state=VERIFIED"));
    await capture("history");
    read = () => ok([], true, "next-page");
    await userEvent.click(
      screen.getByRole("button", { name: "Refresh deliveries" }),
    );
    await screen.findByText("No results matching filters on this page");
    await userEvent.click(
      screen.getByRole("button", { name: "Next deliveries" }),
    );
    await waitFor(() => expect(gets.at(-1)).toContain("cursor=next-page"));
  });
  it("renders independent loading, error, retry and empty delivery states", async () => {
    let resolve!: (response: Response) => void;
    read = () =>
      new Promise((done) => {
        resolve = done;
      });
    await routes();
    expect(await screen.findByText("Loading deliveries…")).toBeInTheDocument();
    await act(async () => resolve(failure(503)));
    await screen.findByRole("alert");
    read = () => ok([], true);
    await userEvent.click(
      screen.getByRole("button", { name: "Retry deliveries" }),
    );
    await screen.findByText("No deliveries on this page");
  });
  it("admin history reflects assigned/verified states and only available unclaimed tasks expose cancellation", async () => {
    authenticate("ADMIN");
    row = delivery({ state: "ASSIGNED", volunteerId: "volunteer-a" });
    await routes("/admin/allocations");
    await userEvent.click(
      await screen.findByRole("tab", { name: "Confirmed allocations" }),
    );
    await within(
      await screen.findByRole("table", { name: "Delivery records" }),
    ).findByRole("button", { name: "Select delivery delivery-a" });
    expect(
      screen.queryByRole("button", { name: "Review cancellation" }),
    ).not.toBeInTheDocument();
    expect(
      within(screen.getByRole("table", { name: "Delivery records" })).getByRole(
        "link",
        { name: "View delivery" },
      ),
    ).toHaveAttribute("href", "/admin/deliveries/delivery-a");
    row = delivery({ state: "VERIFIED", volunteerId: "volunteer-a" });
    await act(async () => {
      store.dispatch(deliveriesApi.util.invalidateTags(["Allocations"]));
    });
    await within(
      screen.getByRole("table", { name: "Delivery records" }),
    ).findByText("Verified", { selector: "span" });
  });
  it.each(["CENTRE_MANAGER", "SHELTER_MANAGER"] as const)(
    "shows the scoped delivery workspace for %s without caller-supplied organization filters",
    async (role) => {
      authenticate(role);
      row = delivery({ state: "ASSIGNED", volunteerId: "volunteer-a" });
      const base = role === "CENTRE_MANAGER" ? "/centre" : "/shelter";
      await routes(`${base}/deliveries`);
      if (role === "CENTRE_MANAGER")
        await screen.findByRole("heading", {
          name: "Blankets / 40 blankets allocated",
        });
      else {
        await userEvent.click(
          await screen.findByRole("tab", { name: "Incoming" }),
        );
        await screen.findByRole("heading", {
          name: "Blankets",
        });
        expect(
          within(
            screen.getByRole("list", { name: "Delivery records" }),
          ).getByText("40 blankets"),
        ).toBeVisible();
      }
      expect(
        screen.getByRole("heading", {
          name:
            role === "CENTRE_MANAGER"
              ? "Outgoing deliveries"
              : "Incoming deliveries",
        }),
      ).toBeInTheDocument();
      expect(
        gets.some(
          (url) => url.includes("centreId=") || url.includes("shelterId="),
        ),
      ).toBe(false);
      expect(
        within(
          screen.getByRole("list", { name: "Delivery records" }),
        ).getByRole("link", { name: "View delivery" }),
      ).toHaveAttribute("href", `${base}/deliveries/delivery-a`);
      await capture(role === "CENTRE_MANAGER" ? "outgoing" : "incoming");
    },
  );
  it("keeps administrator delivery detail read-only", async () => {
    authenticate("ADMIN");
    row = delivery({
      state: "VERIFIED",
      volunteerId: "volunteer-a",
      assignedAt: now,
      pickedUpAt: now,
      arrivedAt: now,
      verifiedAt: now,
    });
    await detail("/admin/deliveries/delivery-a");
    expect(
      screen.queryByLabelText("Actual physical quantity"),
    ).not.toBeInTheDocument();
    expect(
      screen.queryByRole("button", {
        name: /Review (claim|pickup|verification|arrival|release)/,
      }),
    ).not.toBeInTheDocument();
    expect(writes).toHaveLength(0);
    await capture("admin-detail");
  });
  it("refreshes subscribed delivery lists, details and requirement fulfillment after verification", async () => {
    authenticate("SHELTER_MANAGER");
    row = delivery({
      state: "AWAITING_VERIFICATION",
      volunteerId: "volunteer-a",
    });
    await detail("/shelter/deliveries/delivery-a");
    const subscriptions = [
      store.dispatch(
        deliveriesApi.endpoints.getDeliveries.initiate({ limit: 25 }),
      ),
    ];
    await Promise.all(subscriptions);
    const before = gets.length;
    await act(async () => {
      await store
        .dispatch(
          deliveriesApi.endpoints.transitionDelivery.initiate({
            id: row.id,
            action: "verify",
            body: { expectedVersion: 1, actualQuantity: 40 },
            key: "00000000-0000-4000-8000-000000000001",
          }),
        )
        .unwrap();
    });
    await waitFor(() =>
      expect(
        gets.slice(before).some((url) => url.startsWith("/deliveries?")),
      ).toBe(true),
    );
    expect(
      gets.slice(before).some((url) => url === "/deliveries/delivery-a"),
    ).toBe(true);
    expect(
      gets.slice(before).some((url) => url === "/requirements/req-a"),
    ).toBe(true);
    subscriptions.forEach((subscription) => subscription.unsubscribe());
  });
});

describe("M12.1 actual shelter receipt", () => {
  function awaiting() {
    authenticate("SHELTER_MANAGER");
    target = 60;
    allocated = 50;
    row = delivery({
      state: "AWAITING_VERIFICATION",
      category: "JACKET",
      unit: "jacket",
      quantity: 50,
      dispatchedQty: 50,
      volunteerId: "volunteer-a",
      pickedUpAt: now,
      arrivedAt: now,
    });
  }
  it.each([46, 0])(
    "reviews and confirms explicit actual receipt %s without optimistic fulfillment",
    async (actual) => {
      awaiting();
      await detail("/shelter/deliveries/delivery-a");
      await userEvent.type(
        screen.getByLabelText("Actual physical quantity"),
        String(actual),
      );
      await screen.findByText(/Missing: /);
      await userEvent.type(
        screen.getByLabelText("Discrepancy reason or factual observation"),
        "Counted fewer jackets at handover",
      );
      await userEvent.click(
        screen.getByRole("button", { name: "Review verification" }),
      );
      expect(writes).toHaveLength(0);
      expect(delivered).toBe(0);
      const dialog = screen.getByRole("dialog");
      expect(
        within(dialog).getByText(
          new RegExp(`confirming actual receipt of ${actual} jackets`),
        ),
      ).toBeInTheDocument();
      if (actual === 0)
        expect(within(dialog).getByText(/Zero receipt:/)).toBeInTheDocument();
      await capture(
        actual === 0 ? "zero-receipt-review" : "partial-receipt-review",
      );
      await confirmDialog("Verify physical receipt", true);
      await screen.findByText(
        /Physical receipt verified. Delivery and requirement/,
      );
      expect(await writes[0]!.json()).toEqual({
        expectedVersion: 1,
        actualQuantity: actual,
        discrepancyReason: "Counted fewer jackets at handover",
      });
      expect(delivered).toBe(actual);
      expect(allocated).toBe(0);
      await screen.findByText(
        actual === 0 ? "Zero verified receipt" : "Partial verified receipt",
      );
      expect(
        within(
          screen.getByText("Verified receipt", { selector: "dt" })
            .parentElement!,
        ).getByText(`${actual} of 50 jackets`),
      ).toBeVisible();
      await waitFor(() =>
        expect(
          gets.filter((url) => url === "/requirements/req-a").length,
        ).toBeGreaterThan(1),
      );
      if (actual === 46) await screen.findByText(/76.67% verified fulfillment/);
      await capture(
        actual === 0 ? "zero-receipt-verified" : "partial-receipt-verified",
      );
    },
  );
  it.each(["", "-1", "1.5", "51"])(
    "rejects empty or invalid actual quantity %s",
    async (quantity) => {
      awaiting();
      await detail("/shelter/deliveries/delivery-a");
      if (quantity)
        await userEvent.type(
          screen.getByLabelText("Actual physical quantity"),
          quantity,
        );
      await userEvent.click(
        screen.getByRole("button", { name: "Review verification" }),
      );
      await waitFor(() =>
        expect(screen.queryByRole("dialog")).not.toBeInTheDocument(),
      );
      expect(writes).toHaveLength(0);
    },
  );
  it("rejects whitespace observations", async () => {
    awaiting();
    await detail("/shelter/deliveries/delivery-a");
    await userEvent.type(
      screen.getByLabelText("Actual physical quantity"),
      "46",
    );
    await userEvent.type(
      screen.getByLabelText("Discrepancy reason or factual observation"),
      "    ",
    );
    await userEvent.click(
      screen.getByRole("button", { name: "Review verification" }),
    );
    await screen.findByText(/Describe the discrepancy/);
    expect(writes).toHaveLength(0);
  });
  it("shows legacy verified receipt without applying fallback to an in-progress delivery", () => {
    const legacy = delivery({ state: "VERIFIED" });
    expect(deliveryDtoSchema.safeParse(legacy).success).toBe(true);
    expect(
      deliveryDtoSchema.safeParse({
        ...legacy,
        actualReceivedQty: 0,
        missingQty: 40,
      }).success,
    ).toBe(false);
    expect(
      deliveryDtoSchema.parse(delivery()).actualReceivedQty,
    ).toBeUndefined();
  });
  it("validates legacy and new inventory conservation with safe counters", () => {
    const legacy = {
      centreId: "centre-a",
      category: "JACKET",
      unit: "jacket",
      receivedTotal: 60,
      available: 10,
      reserved: 0,
      inTransit: 0,
      deliveredTotal: 46,
      version: 1,
      updatedAt: now,
    };
    expect(inventoryDtoSchema.safeParse(legacy).success).toBe(false);
    expect(
      inventoryDtoSchema.parse({ ...legacy, deliveredTotal: 50 }),
    ).toMatchObject({ unaccountedQty: 0, writtenOffTotal: 0 });
    expect(
      inventoryDtoSchema.parse({
        ...legacy,
        unaccountedQty: 3,
        writtenOffTotal: 1,
      }),
    ).toMatchObject({ available: 10 });
    for (const unaccountedQty of [-1, 1.5, Number.MAX_SAFE_INTEGER + 1])
      expect(
        inventoryDtoSchema.safeParse({ ...legacy, unaccountedQty }).success,
      ).toBe(false);
  });
});

describe("M12.1 administrator review and stock presentation", () => {
  const pending = (): DeliveryDto =>
    delivery({
      state: "VERIFIED",
      quantity: 50,
      category: "JACKET",
      unit: "jacket",
      volunteerId: "volunteer-a",
      dispatchedQty: 50,
      actualReceivedQty: 46,
      missingQty: 4,
      discrepancyStatus: "PENDING_REVIEW",
      discrepancyReason: "Four jackets absent at handover",
      verifiedAt: now,
      verifiedBy: "shelter-manager",
      pickedUpAt: now,
      arrivedAt: now,
    });
  it("filters pending/resolved cases with bounded requests and review links", async () => {
    authenticate("ADMIN");
    row = pending();
    await routes("/admin/allocations");
    await userEvent.click(
      await screen.findByRole("tab", { name: "Confirmed allocations" }),
    );
    await screen.findByRole("heading", { name: "Delivery history" });
    await userEvent.selectOptions(
      screen.getByLabelText("Discrepancy review status"),
      "PENDING_REVIEW",
    );
    await waitFor(() =>
      expect(
        gets.some(
          (url) =>
            url.includes("discrepancyStatus=PENDING_REVIEW") &&
            url.includes("limit=25"),
        ),
      ).toBe(true),
    );
    await within(
      screen.getByRole("table", { name: "Delivery records" }),
    ).findByRole("link", { name: "Review discrepancy" });
    await capture("pending-discrepancy-list");
    await userEvent.selectOptions(
      screen.getByLabelText("Discrepancy review status"),
      "RESOLVED",
    );
    await waitFor(() =>
      expect(
        gets.some((url) => url.includes("discrepancyStatus=RESOLVED")),
      ).toBe(true),
    );
  });
  it("requires meaningful notes, reviews explicit write-off, invalidates inventory and preserves fulfillment", async () => {
    authenticate("ADMIN");
    row = pending();
    delivered = 46;
    allocated = 0;
    mutate = async (request) => {
      expect(new URL(request.url).pathname).toBe(
        "/deliveries/delivery-a/resolve-discrepancy",
      );
      const body = (await request.json()) as { resolutionNotes: string };
      row = {
        ...row,
        discrepancyStatus: "RESOLVED",
        resolutionNotes: body.resolutionNotes,
        resolvedBy: profile.userId,
        resolvedAt: now,
        version: 2,
      };
      return ok(row);
    };
    const inventorySubscription = store.dispatch(
      inventoryApi.endpoints.getInventory.initiate({}),
    );
    await inventorySubscription;
    await detail("/admin/deliveries/delivery-a");
    await capture("admin-discrepancy-detail");
    await userEvent.click(
      screen.getByRole("button", { name: "Review discrepancy" }),
    );
    await screen.findByText(/Enter meaningful resolution notes/);
    await userEvent.type(
      screen.getByLabelText(
        "Resolution notes for confirmed unrecoverable items",
      ),
      "Count review confirmed items unrecoverable",
    );
    await userEvent.click(
      screen.getByRole("button", { name: "Review discrepancy" }),
    );
    const dialog = screen.getByRole("dialog");
    expect(
      within(dialog).getByText(/Available inventory will not increase/),
    ).toBeInTheDocument();
    expect(writes).toHaveLength(0);
    await capture("admin-write-off-review");
    await confirmDialog("Confirm unrecoverable stock write-off");
    await screen.findByText(/Resolved as unrecoverable/);
    expect(await writes[0]!.json()).toEqual({
      expectedVersion: 1,
      confirmWriteOff: true,
      resolutionNotes: "Count review confirmed items unrecoverable",
    });
    expect(delivered).toBe(46);
    expect(allocated).toBe(0);
    expect(row.missingQty).toBe(4);
    await waitFor(() =>
      expect(gets.filter((url) => url === "/inventory").length).toBeGreaterThan(
        1,
      ),
    );
    inventorySubscription.unsubscribe();
    await capture("admin-discrepancy-resolved");
  });
  it("preserves key and notes on uncertain write-off retry and prevents duplicate requests", async () => {
    authenticate("ADMIN");
    row = pending();
    let complete!: (response: Response) => void;
    mutate = () =>
      new Promise((resolve) => {
        complete = resolve;
      });
    await detail("/admin/deliveries/delivery-a");
    await userEvent.type(
      screen.getByLabelText(
        "Resolution notes for confirmed unrecoverable items",
      ),
      "Confirmed unrecoverable after review",
    );
    await userEvent.click(
      screen.getByRole("button", { name: "Review discrepancy" }),
    );
    await confirmDialog("Confirm unrecoverable stock write-off");
    await waitFor(() => expect(writes).toHaveLength(1));
    expect(
      within(screen.getByRole("dialog")).getByRole("button", {
        name: /Saving/,
      }),
    ).toBeDisabled();
    await act(async () => complete(failure(503, "DEPENDENCY_UNAVAILABLE")));
    await screen.findByText(/could not confirm the result/);
    mutate = async () => failure(503, "DEPENDENCY_UNAVAILABLE");
    await userEvent.click(
      within(screen.getByRole("dialog")).getByRole("button", {
        name: /Retry same submission/,
      }),
    );
    await waitFor(() => expect(writes).toHaveLength(2));
    expect(writes[0]!.headers.get("Idempotency-Key")).toBe(
      writes[1]!.headers.get("Idempotency-Key"),
    );
    expect(await writes[0]!.json()).toEqual(await writes[1]!.json());
  });
  it.each(["ADMIN", "CENTRE_MANAGER"] as const)(
    "shows seven inventory counters for %s",
    async (role) => {
      authenticate(role);
      const original = read;
      read = (url) =>
        url.pathname === "/inventory"
          ? ok(
              [
                {
                  centreId: "centre-a",
                  category: "JACKET",
                  unit: "jacket",
                  receivedTotal: 60,
                  available: 10,
                  reserved: 0,
                  inTransit: 0,
                  deliveredTotal: 46,
                  unaccountedQty: 3,
                  writtenOffTotal: 1,
                  version: 1,
                  updatedAt: now,
                },
              ],
              true,
            )
          : original(url);
      await routes(role === "ADMIN" ? "/admin/inventory" : "/centre/inventory");
      await screen.findByText("Unaccounted quantity");
      await screen.findByText("Written-off total");
      await capture(
        role === "ADMIN"
          ? "admin-discrepancy-inventory"
          : "centre-discrepancy-inventory",
      );
    },
  );
});
