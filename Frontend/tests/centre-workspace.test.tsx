import { Provider } from "react-redux";
import { MemoryRouter } from "react-router-dom";
import {
  act,
  cleanup,
  render,
  screen,
  waitFor,
  within,
} from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { fetchAuthSession } from "aws-amplify/auth";
import { store } from "../src/app/store";
import { AppRoutes } from "../src/app/router";
import { sessionActions } from "../src/features/auth/sessionSlice";
import { deliveriesApi } from "../src/features/deliveries/api";
import { centreGuidance } from "../src/features/centre/delivery-view";
import { CentreDeliveryCard } from "../src/features/centre/CentreDeliveryCard";
import type { DeliveryDto } from "../src/features/deliveries/contracts";
import type { Profile, Role } from "../src/features/auth/profile";
import type { CanvasProps } from "../src/features/maps/MapPanel";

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
vi.mock("../src/features/maps/MapCanvas", () => ({
  default: (props: CanvasProps) => (
    <div data-testid="centre-map" data-tiles={!!props.config}>
      {props.connections?.map((line) => (
        <button
          key={line.id}
          aria-pressed={props.selectedConnection === line.id}
          onClick={() => props.onConnectionSelect?.(line.id)}
        >
          Line {line.id}
        </button>
      ))}
      {props.config && (
        <button onClick={props.onTileError}>Simulate tile failure</button>
      )}
    </div>
  ),
}));
const now = "2026-12-18T00:00:00.000Z";
const centre = {
  id: "centre-a",
  name: "Jaipur collection centre",
  publicAddress: "DEMO ONLY: synthetic centre",
  latitude: 26.9124,
  longitude: 75.7873,
};
const shelter = {
  id: "shelter-a",
  name: "Authorized shelter",
  publicAddress: "DEMO ONLY: synthetic shelter",
  latitude: 26.9304,
  longitude: 75.8073,
};
const delivery = (changes: Partial<DeliveryDto> = {}): DeliveryDto => ({
  id: "assigned",
  centreId: centre.id,
  shelterId: shelter.id,
  requirementId: "req-a",
  category: "JACKET",
  unit: "jacket",
  quantity: 50,
  state: "ASSIGNED",
  volunteerId: "test-user",
  version: 1,
  createdAt: now,
  updatedAt: now,
  centre,
  shelter,
  ...changes,
});
const ok = (data: unknown, list = false, cursor: string | null = null) =>
  new Response(
    JSON.stringify({
      success: true,
      requestId: "test",
      data,
      ...(list ? { meta: { nextCursor: cursor } } : {}),
    }),
    { headers: { "content-type": "application/json" } },
  );
const failure = () =>
  new Response(
    JSON.stringify({
      success: false,
      error: { code: "SERVICE_UNAVAILABLE", message: "Synthetic error" },
      requestId: "test",
    }),
    { status: 503, headers: { "content-type": "application/json" } },
  );
let rows: DeliveryDto[], gets: URL[], writes: Request[], profile: Profile;
let read: (url: URL) => Response | Promise<Response>;
let receiptRead: () => Response | Promise<Response>,
  organizationRead: () => Response | Promise<Response>;
function authenticate(role: Role = "CENTRE_MANAGER") {
  const common = {
    userId: "test-user",
    displayName: "Asha Sharma",
    campaignId: "winter-demo-2026",
    active: true,
  };
  profile =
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
function route(path = "/centre") {
  return render(
    <Provider store={store}>
      <MemoryRouter initialEntries={[path]}>
        <AppRoutes />
      </MemoryRouter>
    </Provider>,
  );
}
beforeEach(() => {
  store.dispatch(sessionActions.forget({}));
  store.dispatch(deliveriesApi.util.resetApiState());
  authenticate();
  gets = [];
  writes = [];
  rows = [
    delivery({
      id: "verified-first",
      state: "VERIFIED",
      dispatchedQty: 50,
      actualReceivedQty: 46,
      missingQty: 4,
      discrepancyStatus: "PENDING_REVIEW",
      discrepancyReason: "Four items absent from handover",
    }),
    delivery(),
    delivery({ id: "transit", state: "IN_TRANSIT", dispatchedQty: 50 }),
    delivery({
      id: "awaiting",
      state: "AWAITING_VERIFICATION",
      dispatchedQty: 50,
    }),
    delivery({ id: "cancelled", state: "CANCELLED" }),
  ];
  rows.push(
    delivery({ id: "available", state: "AVAILABLE", volunteerId: undefined }),
  );
  receiptRead = () =>
    ok(
      [
        {
          id: "pledge",
          centreId: centre.id,
          origin: "PLEDGE",
          category: "JACKET",
          unit: "jacket",
          pledgedQty: 61,
          receivedQty: 0,
          condition: "GOOD",
          status: "PLEDGED",
          version: 1,
          createdAt: now,
          updatedAt: now,
        },
      ],
      true,
      "more-pledges",
    );
  organizationRead = () =>
    ok(
      [{ ...centre, type: "CENTRE", active: true, version: 1, updatedAt: now }],
      true,
    );
  read = (url) =>
    ok(
      rows.filter(
        (row) =>
          (!url.searchParams.has("state") ||
            row.state === url.searchParams.get("state")) &&
          (!url.searchParams.has("category") ||
            row.category === url.searchParams.get("category")),
      ),
      true,
      url.searchParams.has("cursor") ? null : "next-page",
    );
  vi.mocked(fetchAuthSession).mockResolvedValue({
    tokens: {
      accessToken: {
        payload: { sub: "test-user" },
        toString: () => "test-token",
      },
    },
  } as Awaited<ReturnType<typeof fetchAuthSession>>);
  vi.stubGlobal(
    "fetch",
    vi.fn<typeof fetch>().mockImplementation(async (input) => {
      const request =
          input instanceof Request
            ? input
            : new Request(new URL(String(input), "http://localhost")),
        url = new URL(request.url);
      if (request.method !== "GET") {
        writes.push(request.clone());
        throw Error("No mutations permitted in volunteer workspace");
      }
      gets.push(url);
      if (url.pathname === "/me") return ok(profile);
      if (url.pathname === "/deliveries") return read(url);
      if (url.pathname === "/donations") return receiptRead();
      if (url.pathname === "/organizations") return organizationRead();
      if (url.pathname === "/map-config.json")
        return new Response(
          JSON.stringify({
            tileUrl: "https://tile.openstreetmap.org/{z}/{x}/{y}.png",
            attributionText: "OpenStreetMap contributors",
            attributionUrl: "https://www.openstreetmap.org/copyright",
          }),
          { headers: { "content-type": "application/json" } },
        );
      if (url.pathname.startsWith("/deliveries/"))
        return ok(
          rows.find(
            (r) => r.id === decodeURIComponent(url.pathname.split("/").at(-1)!),
          ) ?? rows[0],
        );
      return ok([], true);
    }),
  );
});
afterEach(() => {
  cleanup();
  store.dispatch(deliveriesApi.util.resetApiState());
  vi.unstubAllGlobals();
});

describe("collection centre overview", () => {
  it("shows own organization, scoped counts and only assigned pickups", async () => {
    route();
    await screen.findAllByText(centre.name);
    expect(
      screen.getByRole("heading", { name: "Collection centre overview" }),
    ).toBeVisible();
    expect(screen.getByText("Active collection centre")).toBeVisible();
    const summary = screen.getByLabelText("Operational summary page counts");
    await waitFor(() => expect(summary).not.toHaveTextContent("Loading"));
    for (const label of [
      "Donations awaiting receipt",
      "Deliveries awaiting pickup",
      "Deliveries in transit",
      "Verified deliveries",
    ]) {
      expect(
        within(summary).getByText(label).closest("div")?.querySelector("dd"),
      ).toHaveTextContent("1");
    }
    const records = screen.getByRole("list", {
      name: "Pending pickup records",
    });
    expect(within(records).getAllByRole("article")).toHaveLength(1);
    expect(
      within(records).getByText(
        "Confirm the physical quantity before handing items to the assigned volunteer.",
      ),
    ).toBeVisible();
    expect(within(records).getByText(/Volunteer test-user/)).toBeVisible();
    expect(
      screen.queryByRole("heading", { name: /history/i }),
    ).not.toBeInTheDocument();
    expect(
      gets.some(
        (u) =>
          u.pathname === "/deliveries" &&
          u.searchParams.get("state") === "ASSIGNED" &&
          u.searchParams.get("limit") === "10",
      ),
    ).toBe(true);
    expect(
      gets.some(
        (u) =>
          u.pathname === "/donations" &&
          u.searchParams.get("status") === "PLEDGED" &&
          u.searchParams.get("limit") === "25",
      ),
    ).toBe(true);
    expect(
      gets.every(
        (u) =>
          !u.searchParams.has("centreId") && !u.searchParams.has("shelterId"),
      ),
    ).toBe(true);
    expect(writes).toHaveLength(0);
  });
  it("links the four existing workflows and delivery details without pickup mutations", async () => {
    route();
    const nav = await screen.findByRole("navigation", {
      name: "Quick actions",
    });
    for (const [label, path] of [
      ["Receive donations", "receive"],
      ["Walk-in donation", "walk-in"],
      ["Inventory", "inventory"],
      ["Outgoing deliveries", "deliveries"],
    ])
      expect(
        within(nav).getByRole("link", { name: new RegExp(label!) }),
      ).toHaveAttribute("href", `/centre/${path}`);
    const list = await screen.findByRole("list", {
      name: "Pending pickup records",
    });
    expect(
      within(list).getByRole("link", { name: "View delivery" }),
    ).toHaveAttribute("href", "/centre/deliveries/assigned");
    expect(
      screen.getByRole("link", { name: "View outgoing deliveries" }),
    ).toHaveAttribute("href", "/centre/deliveries");
    expect(
      screen.queryByRole("button", {
        name: /Confirm pickup|Resolve discrepancy|Write off/,
      }),
    ).not.toBeInTheDocument();
    expect(writes).toHaveLength(0);
  });
  it("shows an accurate empty pickup queue while other states remain counted", async () => {
    rows = rows.filter((r) => r.state !== "ASSIGNED");
    route();
    expect(
      await screen.findByText(
        /No assigned deliveries awaiting pickup on this page/,
      ),
    ).toBeVisible();
    expect(
      screen.queryByLabelText("Optional delivery map"),
    ).not.toBeInTheDocument();
    expect(
      screen.queryByRole("list", { name: "Pending pickup records" }),
    ).not.toBeInTheDocument();
  });
  it("does not use another organization's name or status", async () => {
    organizationRead = () =>
      ok(
        [
          {
            ...centre,
            id: "other-centre",
            name: "Other private centre",
            type: "CENTRE",
            active: false,
            version: 1,
            updatedAt: now,
          },
        ],
        true,
      );
    route();
    await screen.findByRole("list", { name: "Pending pickup records" });
    expect(screen.queryByText("Other private centre")).not.toBeInTheDocument();
    expect(
      screen.queryByText("Inactive collection centre"),
    ).not.toBeInTheDocument();
  });
  it("does not fabricate zero summary counts while loading", async () => {
    read = () => new Promise<Response>(() => {});
    receiptRead = read as () => Promise<Response>;
    route();
    const summary = screen.getByLabelText("Operational summary page counts");
    expect(within(summary).getAllByText("Loading")).toHaveLength(4);
    expect(within(summary).queryByText("0")).not.toBeInTheDocument();
    expect(screen.getByRole("status")).toHaveTextContent(
      "Loading deliveries awaiting pickup",
    );
  });
  it("retries independent summary and pickup errors", async () => {
    read = () => failure();
    receiptRead = () => failure();
    route();
    await screen.findByRole("button", { name: "Retry pickups" });
    expect(screen.getAllByText("Unavailable")).toHaveLength(4);
    read = () => ok([], true);
    receiptRead = () => ok([], true);
    await userEvent.click(
      screen.getByRole("button", { name: "Refresh overview" }),
    );
    expect(
      await screen.findByText(
        /No assigned deliveries awaiting pickup on this page/,
      ),
    ).toBeVisible();
    await waitFor(() =>
      expect(screen.queryByText("Unavailable")).not.toBeInTheDocument(),
    );
  });
});
describe("collection centre outgoing deliveries", () => {
  it("prioritizes assigned over available deliveries with distinct guidance", async () => {
    route("/centre/deliveries");
    const list = await screen.findByRole("list", { name: "Delivery records" });
    const cards = within(list).getAllByRole("article");
    expect(cards.map((c) => c.getAttribute("data-delivery-id"))).toEqual([
      "assigned",
      "available",
    ]);
    expect(within(cards[0]!).getByText(centreGuidance.ASSIGNED)).toBeVisible();
    expect(within(cards[1]!).getByText(centreGuidance.AVAILABLE)).toBeVisible();
    expect(within(cards[1]!).getByText("Unassigned")).toBeVisible();
    expect(screen.getByText(/Showing 2 of 6 returned records/)).toBeVisible();
    expect(
      screen.queryByRole("button", { name: "Confirm pickup" }),
    ).not.toBeInTheDocument();
  });
  it("groups actual lifecycle states on this page and keeps terminal records accessible", async () => {
    route("/centre/deliveries");
    await screen.findByRole("list", { name: "Delivery records" });
    for (const [tab, ids] of [
      ["In progress", ["transit", "awaiting"]],
      ["History", ["verified-first", "cancelled"]],
      [
        "All deliveries",
        [
          "assigned",
          "available",
          "transit",
          "awaiting",
          "verified-first",
          "cancelled",
        ],
      ],
    ] as const) {
      await userEvent.click(screen.getByRole("tab", { name: tab }));
      expect(
        within(screen.getByRole("list", { name: "Delivery records" }))
          .getAllByRole("article")
          .map((c) => c.getAttribute("data-delivery-id")),
      ).toEqual(ids);
    }
    expect(screen.getByText(/Tabs group the current page only/)).toBeVisible();
    expect(writes).toHaveLength(0);
  });
  it("supports arrow-key, Home and End tab navigation without fetching or writing", async () => {
    route("/centre/deliveries");
    await screen.findByRole("list", { name: "Delivery records" });
    const count = gets.length;
    screen.getByRole("tab", { name: "Pending pickup" }).focus();
    await userEvent.keyboard("{ArrowRight}");
    expect(screen.getByRole("tab", { name: "In progress" })).toHaveFocus();
    await userEvent.keyboard("{End}");
    expect(screen.getByRole("tab", { name: "All deliveries" })).toHaveAttribute(
      "aria-selected",
      "true",
    );
    await userEvent.keyboard("{Home}");
    expect(screen.getByRole("tab", { name: "Pending pickup" })).toHaveFocus();
    expect(gets).toHaveLength(count);
    expect(writes).toHaveLength(0);
  });
  it("preserves server filters, cursors and refresh through an empty page", async () => {
    read = (url) =>
      ok(
        url.searchParams.has("cursor") ? [delivery()] : [],
        true,
        url.searchParams.has("cursor") ? null : "opaque",
      );
    route("/centre/deliveries");
    await screen.findByText("No deliveries awaiting pickup on this page");
    await userEvent.selectOptions(
      screen.getByLabelText("Item category"),
      "JACKET",
    );
    await userEvent.selectOptions(
      screen.getByLabelText("Delivery state"),
      "ASSIGNED",
    );
    await userEvent.click(
      screen.getByRole("button", { name: "Next deliveries" }),
    );
    await screen.findByRole("list", { name: "Delivery records" });
    expect(
      gets.some(
        (u) =>
          u.searchParams.get("cursor") === "opaque" &&
          u.searchParams.get("category") === "JACKET" &&
          u.searchParams.get("state") === "ASSIGNED" &&
          u.searchParams.get("includeLocations") === "true",
      ),
    ).toBe(true);
    const count = gets.length;
    await userEvent.click(
      screen.getByRole("button", { name: "Refresh deliveries" }),
    );
    await waitFor(() => expect(gets.length).toBeGreaterThan(count));
    await userEvent.click(
      screen.getByRole("button", { name: "Previous deliveries" }),
    );
    await screen.findByText("No results matching filters on this page");
  });
  it("clears removed map selections before a record returns", async () => {
    rows = [delivery(), delivery({ id: "assigned-2" })];
    route("/centre/deliveries");
    await screen.findByRole("list", { name: "Delivery records" });
    await userEvent.click(
      screen.getByRole("button", {
        name: "Select delivery assigned-2 for map",
      }),
    );
    rows = [rows[0]!];
    await userEvent.click(
      screen.getByRole("button", { name: "Refresh deliveries" }),
    );
    await waitFor(() =>
      expect(
        screen.queryByRole("button", {
          name: "Select delivery assigned-2 for map",
        }),
      ).not.toBeInTheDocument(),
    );
    rows.push(delivery({ id: "assigned-2" }));
    await userEvent.click(
      screen.getByRole("button", { name: "Refresh deliveries" }),
    );
    await waitFor(() =>
      expect(
        screen.getByRole("button", {
          name: "Select delivery assigned-2 for map",
        }),
      ).toHaveAttribute("aria-pressed", "false"),
    );
  });
  it.each(["pending", "progress", "history", "all"])(
    "keeps truthful empty state for %s",
    async (view) => {
      rows = [];
      route("/centre/deliveries");
      await screen.findByText("No deliveries awaiting pickup on this page");
      const names = {
        pending: "Pending pickup",
        progress: "In progress",
        history: "History",
        all: "All deliveries",
      };
      await userEvent.click(
        screen.getByRole("tab", { name: names[view as keyof typeof names] }),
      );
      expect(
        screen.queryByRole("list", { name: "Delivery records" }),
      ).not.toBeInTheDocument();
      expect(
        screen.queryByLabelText("Optional delivery map"),
      ).not.toBeInTheDocument();
      expect(
        screen.getByRole("button", { name: "Next deliveries" }),
      ).toBeEnabled();
    },
  );
  it("has loading and retry states without stale records", async () => {
    let resolve!: (r: Response) => void;
    read = () =>
      new Promise<Response>((done) => {
        resolve = done;
      });
    route("/centre/deliveries");
    expect(screen.getByRole("status")).toHaveTextContent("Loading deliveries");
    await waitFor(() => expect(resolve).toBeTypeOf("function"));
    await act(async () => resolve(failure()));
    expect(await screen.findByRole("alert")).toHaveTextContent(
      "Deliveries could not be loaded",
    );
    read = () => ok([delivery()], true);
    await userEvent.click(
      screen.getByRole("button", { name: "Retry deliveries" }),
    );
    await screen.findByRole("list", { name: "Delivery records" });
  });
});
describe("centre quantities and connection privacy", () => {
  it.each([
    "AVAILABLE",
    "ASSIGNED",
    "IN_TRANSIT",
    "AWAITING_VERIFICATION",
    "VERIFIED",
    "CANCELLED",
  ] as const)("keeps state-specific guidance for %s", (state) => {
    render(
      <MemoryRouter>
        <CentreDeliveryCard row={delivery({ state })} />
      </MemoryRouter>,
    );
    expect(screen.getByText(centreGuidance[state])).toBeVisible();
  });
  it.each([0, 46, 50, undefined])(
    "uses recorded verified quantity %s without a fallback total",
    (qty) => {
      render(
        <MemoryRouter>
          <CentreDeliveryCard
            row={delivery({
              state: "VERIFIED",
              dispatchedQty: 50,
              actualReceivedQty: qty,
              missingQty: qty === undefined ? undefined : 50 - qty,
              discrepancyStatus: qty === 50 ? "NONE" : "PENDING_REVIEW",
            })}
          />
        </MemoryRouter>,
      );
      const received = screen.getByText("Verified received").closest("div")!;
      expect(received).toHaveTextContent(
        qty === undefined ? "Not recorded" : `${qty} jackets`,
      );
      if (qty === 0)
        expect(screen.getByText("Zero verified receipt")).toBeVisible();
      if (qty !== 50) expect(screen.getByText(/Pending review/)).toBeVisible();
    },
  );
  it("never fabricates unavailable dispatched or receipt quantities", () => {
    render(
      <MemoryRouter>
        <CentreDeliveryCard row={delivery({ state: "VERIFIED" })} />
      </MemoryRouter>,
    );
    expect(screen.getAllByText("Not recorded")).toHaveLength(3);
    expect(screen.queryByText("0 jackets")).not.toBeInTheDocument();
  });
  it("places pagination before the closed optional map and synchronizes selection", async () => {
    route("/centre/deliveries");
    await screen.findByRole("list", { name: "Delivery records" });
    const map = screen.getByLabelText("Optional delivery map");
    expect(
      screen
        .getByLabelText("Delivery pagination")
        .compareDocumentPosition(map) & Node.DOCUMENT_POSITION_FOLLOWING,
    ).toBeTruthy();
    expect(screen.queryByTestId("centre-map")).not.toBeInTheDocument();
    await userEvent.click(
      screen.getByRole("button", { name: "Show delivery connection map" }),
    );
    await screen.findByTestId("centre-map");
    await userEvent.click(
      screen.getByRole("button", { name: "Line available" }),
    );
    expect(
      screen.getByRole("button", { name: "Select delivery available for map" }),
    ).toHaveAttribute("aria-pressed", "true");
    await userEvent.click(screen.getByRole("button", { name: "Hide map" }));
    expect(screen.queryByTestId("centre-map")).not.toBeInTheDocument();
  });
  it("retains synthetic warnings, approved demo tiles and fallback after tile failure", async () => {
    route("/centre/deliveries");
    await screen.findByRole("list", { name: "Delivery records" });
    await userEvent.click(
      screen.getByRole("button", { name: "Show delivery connection map" }),
    );
    await waitFor(() =>
      expect(screen.getByTestId("centre-map")).toHaveAttribute(
        "data-tiles",
        "true",
      ),
    );
    expect(
      screen.getByText(/Demo locations are illustrative/),
    ).toBeInTheDocument();
    expect(
      screen.queryByRole("link", { name: /Directions/ }),
    ).not.toBeInTheDocument();
    await userEvent.click(
      screen.getByRole("button", { name: "Simulate tile failure" }),
    );
    expect(await screen.findByText(/Map tiles unavailable/)).toBeVisible();
  });
  it.each(["private", "duplicate"])(
    "blocks external basemaps for %s operational snapshots",
    async (mode) => {
      rows = [
        delivery(),
        delivery({ id: "second", centre: { ...centre, latitude: 27 } }),
      ];
      if (mode === "private") rows = [rows[1]!];
      route("/centre/deliveries");
      await screen.findByRole("list", { name: "Delivery records" });
      await userEvent.click(
        screen.getByRole("button", { name: "Show delivery connection map" }),
      );
      expect(await screen.findByTestId("centre-map")).toHaveAttribute(
        "data-tiles",
        "false",
      );
      expect(gets.some((u) => u.pathname === "/map-config.json")).toBe(false);
    },
  );
  it("keeps authorized missing-coordinate records and details usable", async () => {
    rows = [delivery({ centre: undefined, shelter: undefined })];
    route("/centre/deliveries");
    const list = await screen.findByRole("list", { name: "Delivery records" });
    expect(
      within(list).getByRole("link", { name: "View delivery" }),
    ).toHaveAttribute("href", "/centre/deliveries/assigned");
    expect(screen.getByText(/Coordinates unavailable/)).toBeVisible();
    expect(
      screen.queryByRole("button", { name: "Show delivery connection map" }),
    ).not.toBeInTheDocument();
  });
  it.each(["DONOR", "VOLUNTEER", "SHELTER_MANAGER", "ADMIN"] as const)(
    "blocks %s from centre routes",
    (role) => {
      authenticate(role);
      route("/centre/deliveries");
      expect(
        screen.queryByRole("heading", { name: "Outgoing deliveries" }),
      ).not.toBeInTheDocument();
      expect(gets).toHaveLength(0);
    },
  );
  it("retains the existing centre profile branch", async () => {
    route("/centre/profile");
    expect(screen.getByRole("heading", { name: "My profile" })).toBeVisible();
    expect(
      screen.queryByLabelText("Operational summary page counts"),
    ).not.toBeInTheDocument();
    expect(gets).toHaveLength(0);
  });
});
