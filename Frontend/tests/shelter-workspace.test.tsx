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
import { shelterGuidance } from "../src/features/shelter/delivery-view";
import { ShelterDeliveryCard } from "../src/features/shelter/ShelterDeliveryCard";
import type { DeliveryDto } from "../src/features/deliveries/contracts";
import type { Profile, Role } from "../src/features/auth/profile";
import { PriorityRequirementCard } from "../src/features/shelter/PriorityRequirementCard";
import {
  requirementQuantities,
  type RequirementDto,
} from "../src/features/requirements/contracts";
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
    <div data-testid="shelter-map" data-tiles={!!props.config}>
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
let reqRows: RequirementDto[];
let requirementsRead: () => Response | Promise<Response>,
  organizationRead: () => Response | Promise<Response>;
const req = (changes: Partial<RequirementDto> = {}): RequirementDto => {
  const row = {
    id: "normal",
    shelterId: shelter.id,
    category: "JACKET" as const,
    unit: "jacket" as const,
    requestedQty: 60,
    activeAllocatedQty: 10,
    deliveredQty: 40,
    urgency: "NORMAL" as const,
    version: 1,
    updatedAt: now,
    ...changes,
  };
  return { ...row, ...requirementQuantities(row) };
};
function authenticate(role: Role = "SHELTER_MANAGER") {
  const common = {
    userId: "test-user",
    displayName: "Asha Sharma",
    campaignId: "winter-demo-2026",
    active: true,
  };
  profile =
    role === "CENTRE_MANAGER" || role === "SHELTER_MANAGER"
      ? {
          ...common,
          role,
          organizationId: role === "SHELTER_MANAGER" ? shelter.id : centre.id,
        }
      : { ...common, role };
  store.dispatch(
    sessionActions.complete({
      epoch: store.getState().session.epoch,
      status: "authenticated",
      profile,
    }),
  );
}
function route(path = "/shelter") {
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
      arrivedAt: now,
    }),
    delivery({ id: "cancelled", state: "CANCELLED" }),
  ];
  rows.push(
    delivery({ id: "available", state: "AVAILABLE", volunteerId: undefined }),
  );
  reqRows = [
    req(),
    req({ id: "critical", urgency: "CRITICAL" }),
    req({ id: "high", urgency: "HIGH" }),
    req({ id: "another-normal" }),
    req({
      id: "fulfilled",
      requestedQty: 40,
      activeAllocatedQty: 0,
      urgency: "CRITICAL",
    }),
  ];
  requirementsRead = () => ok(reqRows, true, "more-requirements");
  organizationRead = () =>
    ok(
      [
        {
          ...shelter,
          type: "SHELTER",
          active: true,
          version: 1,
          updatedAt: now,
        },
      ],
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
        throw Error("No mutations permitted in shelter workspace");
      }
      gets.push(url);
      if (url.pathname === "/me") return ok(profile);
      if (url.pathname === "/deliveries") return read(url);
      if (url.pathname === "/requirements") return requirementsRead();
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

describe("shelter overview", () => {
  it("shows its own shelter, bounded page counts and verification-only queue", async () => {
    route();
    await screen.findAllByText(shelter.name);
    expect(
      screen.getByRole("heading", { name: "Shelter overview" }),
    ).toBeVisible();
    expect(screen.getByText("Active shelter")).toBeVisible();
    const summary = screen.getByLabelText("Operational summary page counts");
    await waitFor(() => expect(summary).not.toHaveTextContent("Loading"));
    for (const [label, count] of [
      ["Open requirements", "4"],
      ["Critical requirements", "1"],
      ["Incoming deliveries", "3"],
      ["Awaiting verification", "1"],
    ])
      expect(
        within(summary).getByText(label!).closest("div")?.querySelector("dd"),
      ).toHaveTextContent(count!);
    const list = screen.getByRole("list", {
      name: "Awaiting verification records",
    });
    expect(within(list).getAllByRole("article")).toHaveLength(1);
    expect(
      within(list).getByText(
        "Count the items physically received before verifying the delivery.",
      ),
    ).toBeVisible();
    expect(
      within(list).getByText("Dispatched").closest("div"),
    ).toHaveTextContent("50 jackets");
    expect(within(list).getByText(centre.name)).toBeVisible();
    expect(
      gets.some(
        (u) =>
          u.pathname === "/deliveries" &&
          u.searchParams.get("state") === "AWAITING_VERIFICATION" &&
          u.searchParams.get("limit") === "10" &&
          u.searchParams.get("includeLocations") === "true",
      ),
    ).toBe(true);
    expect(
      gets.some(
        (u) =>
          u.pathname === "/requirements" &&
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
  it("offers only existing navigation and review links without inline verification", async () => {
    route();
    const nav = await screen.findByRole("navigation", {
      name: "Quick actions",
    });
    for (const [label, to] of [
      ["New requirement", "/shelter/requirements/new"],
      ["Requirements", "/shelter/requirements"],
      ["Incoming deliveries", "/shelter/deliveries"],
    ])
      expect(
        within(nav).getByRole("link", { name: new RegExp("^" + label!) }),
      ).toHaveAttribute("href", to!);
    const list = await screen.findByRole("list", {
      name: "Awaiting verification records",
    });
    expect(
      within(list).getByRole("link", { name: "Review delivery" }),
    ).toHaveAttribute("href", "/shelter/deliveries/awaiting");
    expect(
      screen.queryByRole("button", {
        name: /Verify|Confirm pickup|Claim delivery|Resolve|Write.off/i,
      }),
    ).not.toBeInTheDocument();
    expect(
      screen.getByRole("link", { name: "View all requirements" }),
    ).toHaveAttribute("href", "/shelter/requirements");
    expect(writes).toHaveLength(0);
  });
  it("shows at most three open requirements ordered critical, high, normal", async () => {
    route();
    const list = await screen.findByRole("list", {
      name: "Priority requirement records",
    });
    const cards = within(list).getAllByRole("article");
    expect(cards.map((c) => c.getAttribute("data-requirement-id"))).toEqual([
      "critical",
      "high",
      "normal",
    ]);
    expect(within(cards[0]!).getByText("Critical")).toBeVisible();
    expect(within(cards[2]!).getByText("Normal")).toBeVisible();
    expect(
      screen.queryByRole("heading", { name: /history/i }),
    ).not.toBeInTheDocument();
    expect(
      within(cards[0]!).getByRole("link", { name: "View requirement" }),
    ).toHaveAttribute("href", "/shelter/requirements/critical");
  });
  it("bases requirement progress on verified receipt and keeps accounting distinct", () => {
    render(
      <MemoryRouter>
        <PriorityRequirementCard row={req()} />
      </MemoryRouter>,
    );
    for (const [label, count] of [
      ["Target quantity", 60],
      ["Active allocation", 10],
      ["Verified received", 40],
      ["Remaining to deliver", 20],
      ["Unallocated need", 10],
    ] as const)
      expect(screen.getByText(label).closest("div")).toHaveTextContent(
        `${count} jackets`,
      );
    expect(screen.getByRole("progressbar")).toHaveAttribute("value", "40");
    expect(screen.getByRole("progressbar")).toHaveAttribute("max", "60");
    expect(screen.getByText("40 of 60 jackets verified")).toBeVisible();
  });
  it.each([0, 60])(
    "handles a target of %s and overcommitment without invalid progress",
    (target) => {
      render(
        <MemoryRouter>
          <PriorityRequirementCard
            row={req({ requestedQty: target, deliveredQty: 80 })}
          />
        </MemoryRouter>,
      );
      const progress = screen.getByRole("progressbar");
      expect(progress).toHaveAttribute("max", String(Math.max(1, target)));
      expect(progress).toHaveAttribute("value", String(Math.min(80, target)));
      expect(screen.getByText(/Overcommitted:/)).toBeVisible();
      expect(screen.queryByText(/NaN|Infinity/)).not.toBeInTheDocument();
      if (target === 0)
        expect(screen.getByText("No active target.")).toBeVisible();
    },
  );
  it("does not confuse a sparse verification page with an empty delivery history", async () => {
    rows = rows.filter((r) => r.state !== "AWAITING_VERIFICATION");
    route();
    expect(
      await screen.findByText(
        /No deliveries awaiting verification on this page/,
      ),
    ).toBeVisible();
    expect(
      screen.queryByLabelText("Optional delivery map"),
    ).not.toBeInTheDocument();
    expect(
      screen.getByRole("link", { name: "View incoming deliveries" }),
    ).toBeVisible();
  });
  it("keeps withdrawn and fulfilled requirements out of the priority preview", async () => {
    reqRows = [
      req({ requestedQty: 0 }),
      req({ requestedQty: 40, activeAllocatedQty: 0 }),
    ];
    route();
    expect(
      await screen.findByText(/No open requirements on this page/),
    ).toBeVisible();
    expect(
      screen.queryByRole("list", { name: "Priority requirement records" }),
    ).not.toBeInTheDocument();
  });
  it("does not substitute another organization's name or status", async () => {
    organizationRead = () =>
      ok(
        [
          {
            ...shelter,
            id: "other-shelter",
            name: "Private other shelter",
            type: "SHELTER",
            active: false,
            version: 1,
            updatedAt: now,
          },
        ],
        true,
      );
    route();
    await screen.findByRole("list", { name: "Awaiting verification records" });
    expect(screen.queryByText("Private other shelter")).not.toBeInTheDocument();
    expect(screen.queryByText("Inactive shelter")).not.toBeInTheDocument();
  });
  it("keeps loading metrics unavailable rather than zero", () => {
    read = () => new Promise<Response>(() => {});
    requirementsRead = () => new Promise<Response>(() => {});
    route();
    const summary = screen.getByLabelText("Operational summary page counts");
    expect(within(summary).getAllByText("Loading")).toHaveLength(4);
    expect(within(summary).queryByText("0")).not.toBeInTheDocument();
    expect(screen.getByText("Loading requirements...")).toBeVisible();
  });
  it("retries requirements, delivery summaries and verification queue failures", async () => {
    read = () => failure();
    requirementsRead = () => failure();
    route();
    await screen.findByRole("button", { name: "Retry verification queue" });
    expect(screen.getAllByText("Unavailable")).toHaveLength(4);
    expect(
      screen.getByRole("button", { name: "Retry requirements" }),
    ).toBeVisible();
    read = () => ok([], true);
    requirementsRead = () => ok([], true);
    await userEvent.click(
      screen.getByRole("button", { name: "Refresh overview" }),
    );
    expect(
      await screen.findByText(
        /No deliveries awaiting verification on this page/,
      ),
    ).toBeVisible();
    await waitFor(() =>
      expect(screen.queryByText("Unavailable")).not.toBeInTheDocument(),
    );
  });
});
describe("shelter incoming delivery workspace", () => {
  it("defaults to awaiting verification and groups other lifecycle states on the current page", async () => {
    route("/shelter/deliveries");
    const list = await screen.findByRole("list", { name: "Delivery records" });
    expect(
      within(list)
        .getAllByRole("article")
        .map((c) => c.getAttribute("data-delivery-id")),
    ).toEqual(["awaiting"]);
    expect(
      screen.getByRole("tab", { name: "Awaiting verification" }),
    ).toHaveAttribute("aria-selected", "true");
    expect(screen.getByText(/Showing 1 of 6 returned records/)).toBeVisible();
    for (const [tab, ids] of [
      ["Incoming", ["transit", "assigned", "available"]],
      ["History", ["verified-first", "cancelled"]],
      [
        "All deliveries",
        [
          "awaiting",
          "transit",
          "assigned",
          "available",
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
  });
  it("supports keyboard tab navigation without fetching or writing", async () => {
    route("/shelter/deliveries");
    await screen.findByRole("list", { name: "Delivery records" });
    const count = gets.length;
    screen.getByRole("tab", { name: "Awaiting verification" }).focus();
    await userEvent.keyboard("{ArrowRight}");
    expect(screen.getByRole("tab", { name: "Incoming" })).toHaveFocus();
    await userEvent.keyboard("{End}");
    expect(screen.getByRole("tab", { name: "All deliveries" })).toHaveAttribute(
      "aria-selected",
      "true",
    );
    await userEvent.keyboard("{Home}");
    expect(
      screen.getByRole("tab", { name: "Awaiting verification" }),
    ).toHaveFocus();
    expect(gets).toHaveLength(count);
    expect(writes).toHaveLength(0);
  });
  it("preserves category/state filters and pagination through empty responses", async () => {
    read = (url) =>
      ok(
        url.searchParams.has("cursor")
          ? [
              delivery({
                state: "AWAITING_VERIFICATION",
                id: "later",
                arrivedAt: now,
                dispatchedQty: 50,
              }),
            ]
          : [],
        true,
        url.searchParams.has("cursor") ? null : "opaque",
      );
    route("/shelter/deliveries");
    await screen.findByText("No deliveries awaiting verification on this page");
    await userEvent.selectOptions(
      screen.getByLabelText("Item category"),
      "JACKET",
    );
    await userEvent.selectOptions(
      screen.getByLabelText("Delivery state"),
      "AWAITING_VERIFICATION",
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
          u.searchParams.get("state") === "AWAITING_VERIFICATION" &&
          u.searchParams.get("includeLocations") === "true",
      ),
    ).toBe(true);
    await userEvent.click(
      screen.getByRole("button", { name: "Previous deliveries" }),
    );
    await screen.findByText("No results matching filters on this page");
  });
  it("refreshes and clears a selected delivery that leaves the current scope", async () => {
    rows = [
      delivery({ id: "first", state: "AWAITING_VERIFICATION" }),
      delivery({ id: "second", state: "AWAITING_VERIFICATION" }),
    ];
    route("/shelter/deliveries");
    await screen.findByRole("list", { name: "Delivery records" });
    await userEvent.click(
      screen.getByRole("button", { name: "Select delivery second for map" }),
    );
    rows = [rows[0]!];
    await userEvent.click(
      screen.getByRole("button", { name: "Refresh deliveries" }),
    );
    await waitFor(() =>
      expect(
        screen.queryByRole("button", {
          name: "Select delivery second for map",
        }),
      ).not.toBeInTheDocument(),
    );
    rows.push(delivery({ id: "second", state: "AWAITING_VERIFICATION" }));
    await userEvent.click(
      screen.getByRole("button", { name: "Refresh deliveries" }),
    );
    await waitFor(() =>
      expect(
        screen.getByRole("button", { name: "Select delivery second for map" }),
      ).toHaveAttribute("aria-pressed", "false"),
    );
  });
  it.each(["Awaiting verification", "Incoming", "History", "All deliveries"])(
    "has accurate empty states for %s",
    async (tab) => {
      rows = [];
      route("/shelter/deliveries");
      await screen.findByText(
        "No deliveries awaiting verification on this page",
      );
      await userEvent.click(screen.getByRole("tab", { name: tab }));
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
  it("has loading/error/retry states", async () => {
    let resolve!: (r: Response) => void;
    read = () =>
      new Promise<Response>((done) => {
        resolve = done;
      });
    route("/shelter/deliveries");
    expect(screen.getByRole("status")).toHaveTextContent("Loading deliveries");
    await waitFor(() => expect(resolve).toBeTypeOf("function"));
    await act(async () => resolve(failure()));
    expect(await screen.findByRole("alert")).toHaveTextContent(
      "Deliveries could not be loaded",
    );
    read = () => ok([delivery({ state: "AWAITING_VERIFICATION" })], true);
    await userEvent.click(
      screen.getByRole("button", { name: "Retry deliveries" }),
    );
    await screen.findByRole("list", { name: "Delivery records" });
  });
});
describe("shelter receipt accuracy and authorization", () => {
  it.each([
    "AVAILABLE",
    "ASSIGNED",
    "IN_TRANSIT",
    "AWAITING_VERIFICATION",
    "VERIFIED",
    "CANCELLED",
  ] as const)(
    "shows state-specific guidance and authorized navigation for %s",
    (state) => {
      render(
        <MemoryRouter>
          <ShelterDeliveryCard row={delivery({ state })} />
        </MemoryRouter>,
      );
      expect(screen.getByText(shelterGuidance[state])).toBeVisible();
      if (state === "AWAITING_VERIFICATION")
        expect(
          screen.getByRole("link", { name: "Review delivery" }),
        ).toHaveAttribute("href", "/shelter/deliveries/assigned");
      else {
        expect(
          screen.queryByRole("link", { name: "Review delivery" }),
        ).not.toBeInTheDocument();
        expect(
          screen.getByRole("link", { name: "View delivery" }),
        ).toBeVisible();
      }
      expect(
        screen.queryByRole("button", {
          name: /Verify|Claim|Confirm|Resolve|Write.off/i,
        }),
      ).not.toBeInTheDocument();
    },
  );
  it.each([0, 46, 50, undefined])(
    "shows actual verified receipt %s without inventing a fallback",
    (qty) => {
      render(
        <MemoryRouter>
          <ShelterDeliveryCard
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
      expect(
        screen.getByText("Verified received").closest("div"),
      ).toHaveTextContent(
        qty === undefined ? "Not recorded" : `${qty} jackets`,
      );
      if (qty === 0)
        expect(screen.getByText("Zero verified receipt")).toBeVisible();
      if (qty !== 50) expect(screen.getByText(/Pending review/)).toBeVisible();
    },
  );
  it("retains resolved discrepancy status and unknown quantities", () => {
    render(
      <MemoryRouter>
        <ShelterDeliveryCard
          row={delivery({ state: "VERIFIED", discrepancyStatus: "RESOLVED" })}
        />
      </MemoryRouter>,
    );
    expect(screen.getByText("Resolved discrepancy")).toBeVisible();
    expect(screen.getAllByText("Not recorded")).toHaveLength(3);
    expect(screen.queryByText("0 jackets")).not.toBeInTheDocument();
  });
  it("places records/pagination before the optional map and synchronizes selection", async () => {
    rows.push(
      delivery({ id: "another-awaiting", state: "AWAITING_VERIFICATION" }),
    );
    route("/shelter/deliveries");
    await screen.findByRole("list", { name: "Delivery records" });
    expect(
      screen
        .getByLabelText("Delivery pagination")
        .compareDocumentPosition(
          screen.getByLabelText("Optional delivery map"),
        ) & Node.DOCUMENT_POSITION_FOLLOWING,
    ).toBeTruthy();
    expect(screen.queryByTestId("shelter-map")).not.toBeInTheDocument();
    await userEvent.click(
      screen.getByRole("button", { name: "Show delivery connection map" }),
    );
    await screen.findByTestId("shelter-map");
    await userEvent.click(
      screen.getByRole("button", { name: "Line another-awaiting" }),
    );
    expect(
      screen.getByRole("button", {
        name: "Select delivery another-awaiting for map",
      }),
    ).toHaveAttribute("aria-pressed", "true");
    await userEvent.click(screen.getByRole("button", { name: "Hide map" }));
    expect(screen.queryByTestId("shelter-map")).not.toBeInTheDocument();
  });
  it("preserves approved demo tiles, warnings and tile-error fallback", async () => {
    route("/shelter/deliveries");
    await screen.findByRole("list", { name: "Delivery records" });
    await userEvent.click(
      screen.getByRole("button", { name: "Show delivery connection map" }),
    );
    await waitFor(() =>
      expect(screen.getByTestId("shelter-map")).toHaveAttribute(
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
  it.each(["private", "mixed"])(
    "blocks external basemaps for %s operational locations",
    async (mode) => {
      const privateRow = delivery({
        id: "private",
        state: "AWAITING_VERIFICATION",
        centre: { ...centre, latitude: 27 },
      });
      rows =
        mode === "private"
          ? [privateRow]
          : [delivery({ state: "AWAITING_VERIFICATION" }), privateRow];
      route("/shelter/deliveries");
      await screen.findByRole("list", { name: "Delivery records" });
      await userEvent.click(
        screen.getByRole("button", { name: "Show delivery connection map" }),
      );
      expect(await screen.findByTestId("shelter-map")).toHaveAttribute(
        "data-tiles",
        "false",
      );
      expect(gets.some((u) => u.pathname === "/map-config.json")).toBe(false);
    },
  );
  it("keeps missing-coordinate records usable", async () => {
    rows = [
      delivery({
        state: "AWAITING_VERIFICATION",
        centre: undefined,
        shelter: undefined,
      }),
    ];
    route("/shelter/deliveries");
    const list = await screen.findByRole("list", { name: "Delivery records" });
    expect(
      within(list).getByRole("link", { name: "Review delivery" }),
    ).toHaveAttribute("href", "/shelter/deliveries/assigned");
    expect(screen.getByText(/Coordinates unavailable/)).toBeVisible();
    expect(
      screen.queryByRole("button", { name: "Show delivery connection map" }),
    ).not.toBeInTheDocument();
  });
  it.each(["DONOR", "VOLUNTEER", "CENTRE_MANAGER", "ADMIN"] as const)(
    "blocks %s from the shelter delivery route",
    (role) => {
      authenticate(role);
      route("/shelter/deliveries");
      expect(
        screen.queryByRole("heading", { name: "Incoming deliveries" }),
      ).not.toBeInTheDocument();
      expect(gets).toHaveLength(0);
    },
  );
  it("keeps the existing shelter profile branch", () => {
    route("/shelter/profile");
    expect(screen.getByRole("heading", { name: "My profile" })).toBeVisible();
    expect(
      screen.queryByLabelText("Operational summary page counts"),
    ).not.toBeInTheDocument();
    expect(gets).toHaveLength(0);
  });
});
