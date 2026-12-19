import { useState, type ReactNode } from "react";
import { Provider } from "react-redux";
import { MemoryRouter } from "react-router-dom";
import {
  cleanup,
  act,
  render as renderView,
  screen,
  waitFor,
  within,
} from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { beforeEach, afterEach, describe, expect, it, vi } from "vitest";
import { fetchAuthSession } from "aws-amplify/auth";
import { store } from "../src/app/store";
import { AppRoutes } from "../src/app/router";
import { sessionActions } from "../src/features/auth/sessionSlice";
import { deliveriesApi } from "../src/features/deliveries/api";
import { MapPanel, type CanvasProps } from "../src/features/maps/MapPanel";
import { DeliveryConnections } from "../src/features/maps/DeliveryConnections";
import { ProposalMap } from "../src/features/maps/ProposalMap";
import {
  coordinates,
  directionsUrl,
  locationSchema,
} from "../src/features/maps/location";
import { connectionStyle } from "../src/features/maps/styles";
import { mapConfigSchema } from "../src/features/maps/config";
import { publicCentreSchema } from "../src/features/donations/contracts";
import { deliveryDtoSchema } from "../src/features/deliveries/contracts";
import type { DeliveryDto } from "../src/features/deliveries/contracts";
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
vi.mock("../src/features/maps/MapCanvas", () => ({
  default: (props: CanvasProps) => (
    <div data-testid="mock-map" data-tiles={!!props.config}>
      {props.locations.map((location) => (
        <button
          key={location.id}
          aria-pressed={location.id === props.selectedLocation}
          onClick={() => props.onLocationSelect?.(location.id)}
        >
          Marker {location.name}
        </button>
      ))}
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
        <button onClick={props.onProviderError}>Simulate tile failure</button>
      )}
    </div>
  ),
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
const now = "2026-12-18T00:00:00.000Z";
function render(ui: ReactNode, entries = ["/"]) {
  return renderView(ui, {
    wrapper: ({ children }) => (
      <Provider store={store}>
        <MemoryRouter initialEntries={entries}>{children}</MemoryRouter>
      </Provider>
    ),
  });
}
const centre = {
  id: "centre-a",
  name: "Public collection centre",
  publicAddress: "10 Public Road",
  latitude: 28.6,
  longitude: 77.2,
};
const shelter = {
  id: "shelter-a",
  name: "Authorized shelter",
  publicAddress: "Restricted destination address",
  latitude: 28.7,
  longitude: 77.3,
};
const config = {
  attributionText: "Mapbox",
  attributionUrl: "https://www.mapbox.com/about/maps/",
};
const delivery = (changes: Partial<DeliveryDto> = {}): DeliveryDto => ({
  id: "delivery-a",
  centreId: centre.id,
  shelterId: shelter.id,
  requirementId: "req-a",
  category: "JACKET",
  unit: "jacket",
  quantity: 50,
  state: "ASSIGNED",
  volunteerId: "volunteer-a",
  version: 1,
  createdAt: now,
  updatedAt: now,
  centre,
  shelter,
  ...changes,
});
let row: DeliveryDto,
  profile: Profile,
  gets: string[],
  posts: string[],
  failOrganizations: boolean;
const ok = (data: unknown, list = false) =>
  new Response(
    JSON.stringify({
      success: true,
      data,
      requestId: "test",
      ...(list ? { meta: { nextCursor: null } } : {}),
    }),
    { headers: { "content-type": "application/json" } },
  );
function authenticate(role: Role = "DONOR") {
  const base = {
    userId: role === "VOLUNTEER" ? "volunteer-a" : "map-test-user",
    displayName: "Synthetic map reviewer",
    campaignId: "winter-demo-2026",
    active: true,
  };
  profile =
    role === "CENTRE_MANAGER" || role === "SHELTER_MANAGER"
      ? {
          ...base,
          role,
          organizationId: role === "CENTRE_MANAGER" ? centre.id : shelter.id,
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
function route(path: string) {
  return render(<AppRoutes />, [path]);
}
function available() {
  return {
    id: row.id,
    centreId: row.centreId,
    shelterId: row.shelterId,
    category: row.category,
    unit: row.unit,
    quantity: row.quantity,
    state: "AVAILABLE",
    urgency: "HIGH",
    version: row.version,
  };
}
beforeEach(() => {
  store.dispatch(sessionActions.forget({}));
  store.dispatch(deliveriesApi.util.resetApiState());
  authenticate();
  row = delivery();
  gets = [];
  posts = [];
  failOrganizations = false;
  vi.mocked(fetchAuthSession).mockResolvedValue({
    tokens: {
      accessToken: {
        payload: { sub: profile.userId },
        toString: () => "mock-token",
      },
    },
  } as Awaited<ReturnType<typeof fetchAuthSession>>);
  vi.stubGlobal(
    "fetch",
    vi.fn(async (input: RequestInfo | URL) => {
      const request = input as Request,
        url = new URL(request.url);
      gets.push(url.pathname + url.search);
      if (request.method === "POST") {
        posts.push(url.pathname);
        if (url.pathname.endsWith("/release")) {
          const { centre: _c, shelter: _s, volunteerId: _v, ...rest } = row;
          void _c;
          void _s;
          void _v;
          row = { ...rest, state: "AVAILABLE", version: 2 };
          return ok(row);
        }
        throw Error("Unexpected map mutation");
      }
      if (url.pathname === "/me") return ok(profile);
      if (url.pathname === "/collection-centres") return ok([centre], true);
      if (url.pathname === "/organizations")
        return failOrganizations
          ? new Response("{}", { status: 503 })
          : ok(
              [
                {
                  ...centre,
                  type: "CENTRE",
                  active: true,
                  version: 1,
                  updatedAt: now,
                },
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
      if (url.pathname === "/inventory" || url.pathname === "/requirements")
        return ok([], true);
      if (url.pathname === "/allocations") return ok([row], true);
      if (url.pathname === "/deliveries/available")
        return ok([available()], true);
      if (url.pathname === "/deliveries")
        return ok(
          row.volunteerId || profile.role !== "VOLUNTEER" ? [row] : [],
          true,
        );
      if (url.pathname === "/deliveries/delivery-a")
        return ok(
          profile.role === "VOLUNTEER" && row.state === "AVAILABLE"
            ? available()
            : row,
        );
      if (url.pathname === "/requirements/req-a")
        return ok({
          id: "req-a",
          shelterId: shelter.id,
          category: "JACKET",
          unit: "jacket",
          requestedQty: 60,
          activeAllocatedQty: 50,
          deliveredQty: 0,
          remainingToDeliver: 60,
          unallocatedNeed: 10,
          overcommittedQty: 0,
          status: "OPEN",
          urgency: "HIGH",
          version: 1,
          updatedAt: now,
        });
      return new Response("{}", { status: 404 });
    }),
  );
});
afterEach(() => {
  cleanup();
  store.dispatch(deliveriesApi.util.resetApiState());
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});
describe("coordinate, navigation and DTO contracts", () => {
  it("accepts zero and boundaries while rejecting incomplete/nonfinite coordinates", () => {
    for (const point of [
      [0, 0],
      [-90, -180],
      [90, 180],
    ])
      expect(coordinates({ latitude: point[0], longitude: point[1] })).toEqual(
        point,
      );
    for (const value of [
      {},
      { latitude: 0 },
      { longitude: 0 },
      { latitude: 91, longitude: 0 },
      { latitude: NaN, longitude: 0 },
    ])
      expect(coordinates(value)).toBeUndefined();
    expect(
      publicCentreSchema.safeParse({ ...centre, longitude: undefined }).success,
    ).toBe(false);
    expect(
      locationSchema.safeParse({ ...centre, latitude: Infinity }).success,
    ).toBe(false);
  });
  it("uses documented encoded Google Maps URLs without identity/auth fields and suppresses demos", () => {
    const url = new URL(directionsUrl(centre)!);
    expect(url.origin + url.pathname).toBe("https://www.google.com/maps/dir/");
    expect(url.searchParams.get("api")).toBe("1");
    expect(url.searchParams.get("destination")).toBe("28.6,77.2");
    expect(url.href).not.toMatch(/centre-a|token|user|organization/);
    expect(
      directionsUrl(
        {
          ...centre,
          latitude: undefined,
          longitude: undefined,
          publicAddress: "A".repeat(2100),
        },
        true,
      ),
    ).toBeUndefined();
    expect(
      directionsUrl({ ...centre, name: "Demo collection centre" }),
    ).toBeUndefined();
    expect(
      directionsUrl({ ...centre, latitude: undefined, longitude: undefined }),
    ).toBeUndefined();
    expect(
      new URL(
        directionsUrl(
          { ...centre, latitude: undefined, longitude: undefined },
          true,
        )!,
      ).searchParams.get("destination"),
    ).toBe("10 Public Road");
  });
  it("strictly validates paired authorized locations and existing discrepancy DTOs", () => {
    expect(deliveryDtoSchema.safeParse(delivery()).success).toBe(true);
    expect(
      deliveryDtoSchema.safeParse(delivery({ shelter: undefined })).success,
    ).toBe(false);
    expect(
      deliveryDtoSchema.safeParse(
        delivery({
          state: "VERIFIED",
          dispatchedQty: 50,
          actualReceivedQty: 46,
          missingQty: 4,
          discrepancyStatus: "PENDING_REVIEW",
          discrepancyReason: "Four jackets absent at handover",
        }),
      ).success,
    ).toBe(true);
    expect(
      deliveryDtoSchema.safeParse({ ...delivery(), secret: "private" }).success,
    ).toBe(false);
  });
  it("keeps all state styles explicit with selected emphasis and no invented progress", () => {
    expect(connectionStyle("AVAILABLE").dashArray).toBe("7 7");
    expect(connectionStyle("AWAITING_VERIFICATION").dashArray).toBe("3 7");
    expect(connectionStyle("IN_TRANSIT", true).weight).toBe(6);
    expect(connectionStyle("CANCELLED").className).toContain("cancelled");
  });
  it("rejects non-public or malformed Mapbox token configuration", () => {
    for (const accessToken of [
      "sk.secret.signature",
      "",
      "pk.incomplete",
      "https://provider.test/token",
    ]) {
      expect(mapConfigSchema.safeParse({ accessToken }).success).toBe(false);
    }
    expect(
      mapConfigSchema.safeParse({ accessToken: "pk.public-test.signature" })
        .success,
    ).toBe(true);
  });
});
describe("allocation history map composition", () => {
  it("opens explicitly, keeps selection across tabs, closes and keeps private coordinates off external tiles", async () => {
    authenticate("ADMIN");
    route("/admin/allocations");
    await userEvent.click(
      await screen.findByRole("tab", { name: "Confirmed allocations" }),
    );
    expect(screen.queryByTestId("mock-map")).not.toBeInTheDocument();
    await userEvent.click(
      await screen.findByRole("button", { name: "Show delivery connections" }),
    );
    expect(await screen.findByTestId("mock-map")).toHaveAttribute(
      "data-tiles",
      "false",
    );
    expect(gets).not.toContain("/map-config.json");
    await userEvent.click(
      screen.getByRole("tab", { name: "Allocation planner" }),
    );
    await userEvent.click(
      screen.getByRole("tab", { name: "Confirmed allocations" }),
    );
    expect(
      screen.getByRole("button", { name: "Line delivery-a" }),
    ).toHaveAttribute("aria-pressed", "true");
    await userEvent.click(screen.getByRole("button", { name: "Hide map" }));
    expect(screen.queryByTestId("mock-map")).not.toBeInTheDocument();
  });
  it("retains authorized addresses when every coordinate is missing", async () => {
    row = delivery({
      centre: { ...centre, latitude: undefined, longitude: undefined },
      shelter: { ...shelter, latitude: undefined, longitude: undefined },
    });
    authenticate("ADMIN");
    route("/admin/allocations");
    await userEvent.click(
      await screen.findByRole("tab", { name: "Confirmed allocations" }),
    );
    await screen.findByRole("table", { name: "Delivery records" });
    expect(
      screen.queryByRole("button", { name: "Show delivery connections" }),
    ).not.toBeInTheDocument();
    expect(screen.getByText("Restricted destination address")).toBeVisible();
    expect(screen.queryByTestId("mock-map")).not.toBeInTheDocument();
  });
});
describe("shared map interactions and fallbacks (mocked map canvas)", () => {
  it("synchronizes marker/list selection and makes no tile request while collapsed", async () => {
    function View() {
      const [selected, setSelected] = useState<string>();
      return (
        <MapPanel
          title="Test locations"
          publicTiles
          locations={[
            { ...centre, type: "CENTRE" },
            { ...shelter, type: "SHELTER" },
          ]}
          selectedLocation={selected}
          onLocationSelect={setSelected}
        />
      );
    }
    render(<View />);
    expect(gets).not.toContain("/map-config.json");
    await userEvent.click(
      screen.getByRole("button", { name: "Show test locations" }),
    );
    await screen.findByTestId("mock-map");
    await userEvent.click(
      screen.getByRole("button", { name: "Marker Public collection centre" }),
    );
    expect(
      screen.getByRole("button", {
        name: /C.*Collection centre: Public collection centre/,
      }),
    ).toHaveAttribute("aria-pressed", "true");
    await userEvent.click(
      screen.getByRole("button", { name: /S.*Shelter: Authorized shelter/ }),
    );
    expect(
      screen.getByRole("button", { name: "Marker Authorized shelter" }),
    ).toHaveAttribute("aria-pressed", "true");
  });
  it("retains the complete address fallback after tile errors", async () => {
    render(
      <MapPanel
        title="Centre discovery"
        publicTiles
        locations={[{ ...centre, type: "CENTRE" }]}
      />,
    );
    await userEvent.click(
      screen.getByRole("button", { name: "Show centre discovery" }),
    );
    await userEvent.click(
      await screen.findByRole("button", { name: "Simulate tile failure" }),
    );
    expect(await screen.findByText(/Mapbox unavailable/)).toBeInTheDocument();
    expect(screen.getByText("10 Public Road")).toBeInTheDocument();
    expect(
      screen.queryByRole("link", { name: "Mapbox" }),
    ).not.toBeInTheDocument();
  });
  it("supports missing coordinates without fake map points or mandatory map use", () => {
    render(
      <MapPanel
        title="Missing locations"
        locations={[
          {
            ...centre,
            latitude: undefined,
            longitude: undefined,
            type: "CENTRE",
          },
        ]}
      />,
    );
    expect(
      screen.getByText(/Coordinates unavailable. Use the authorized/),
    ).toBeInTheDocument();
    expect(
      screen.queryByRole("button", { name: /Show missing/ }),
    ).not.toBeInTheDocument();
    expect(screen.getByText("10 Public Road")).toBeInTheDocument();
  });
  it("never fetches external tile configuration for operational locations", async () => {
    render(<DeliveryConnections rows={[delivery()]} base="/volunteer" />);
    await userEvent.click(
      screen.getByRole("button", { name: "Show delivery connections" }),
    );
    await screen.findByTestId("mock-map");
    expect(gets).not.toContain("/map-config.json");
    expect(screen.getByText("Volunteer volunteer-a")).toBeInTheDocument();
    expect(
      screen.getByRole("link", { name: "Directions to shelter" }),
    ).toHaveAttribute("href", directionsUrl(shelter));
  });
  it("preserves separate overlapping delivery identities and synchronizes line/list selection", async () => {
    render(
      <DeliveryConnections
        rows={[
          delivery(),
          delivery({
            id: "delivery-b",
            volunteerId: "volunteer-b",
            state: "IN_TRANSIT",
            dispatchedQty: 50,
          }),
        ]}
        base="/admin"
      />,
    );
    await userEvent.click(
      screen.getByRole("button", { name: "Show delivery connections" }),
    );
    await userEvent.click(
      await screen.findByRole("button", { name: "Line delivery-b" }),
    );
    expect(
      screen.getByRole("button", { name: /Select delivery delivery-b/ }),
    ).toHaveAttribute("aria-pressed", "true");
    expect(screen.getByText("Volunteer volunteer-b")).toBeInTheDocument();
    await userEvent.click(
      screen.getByRole("button", { name: /Select delivery delivery-a/ }),
    );
    expect(
      screen.getByRole("button", { name: "Line delivery-a" }),
    ).toHaveAttribute("aria-pressed", "true");
  });
  it("excludes cancelled connections by default and permits explicit history", () => {
    const view = render(
      <DeliveryConnections
        rows={[delivery({ state: "CANCELLED" })]}
        base="/admin"
      />,
    );
    expect(
      screen.queryByRole("button", { name: /Select delivery delivery-a/ }),
    ).not.toBeInTheDocument();
    view.rerender(
      <DeliveryConnections
        rows={[delivery({ state: "CANCELLED" })]}
        base="/admin"
        history
      />,
    );
    expect(
      screen.getByRole("button", { name: /Select delivery delivery-a/ }),
    ).toBeInTheDocument();
  });
  it("renders a read-only proposal and straight-line distance without reserving stock", () => {
    render(
      <ProposalMap
        proposal={{
          centreId: centre.id,
          shelterId: shelter.id,
          requirementId: "req-a",
          quantity: 50,
          expectedInventoryVersion: 1,
          expectedRequirementVersion: 1,
          category: "JACKET",
          unit: "jacket",
          urgency: "HIGH",
          distanceKm: 12.3,
          reason: "Urgency first",
          centre,
          shelter,
        }}
      />,
    );
    expect(
      screen.getByText(/Read-only proposal. Inventory has not been reserved/),
    ).toHaveTextContent("12.3 km straight-line distance");
    expect(posts).toHaveLength(0);
  });
});
describe("role-based mapping integration", () => {
  it("lets donors select a centre from the synchronized list and use the unchanged pledge form", async () => {
    route("/donor/collection-centres");
    await screen.findByRole("button", {
      name: "Select centre: Public collection centre",
    });
    await userEvent.click(
      screen.getByRole("button", {
        name: "Select centre: Public collection centre",
      }),
    );
    await userEvent.click(
      screen.getByRole("button", { name: "Show collection centre map" }),
    );
    expect(
      await screen.findByRole("button", {
        name: "Marker Public collection centre",
      }),
    ).toHaveAttribute("aria-pressed", "true");
    await userEvent.click(
      within(
        screen.getByRole("list", { name: "Collection centres on this page" }),
      ).getByRole("link", { name: "Donate here: Public collection centre" }),
    );
    await screen.findByRole("heading", { name: /Donate winter essentials/ });
    expect(posts).toHaveLength(0);
  });
  it("shows ADMIN organizations with types and bounded refreshed location requests", async () => {
    authenticate("ADMIN");
    route("/admin/allocations");
    await userEvent.click(
      await screen.findByRole("tab", { name: "Supply & demand" }),
    );
    await screen.findByRole("heading", { name: "Organization map" });
    expect(
      screen.getAllByRole("button", { name: /S.*Shelter: Authorized shelter/ })
        .length,
    ).toBeGreaterThan(0);
    expect(gets.some((path) => path === "/organizations?limit=25")).toBe(true);
    await userEvent.click(
      screen.getByRole("button", { name: "Refresh locations" }),
    );
    await waitFor(() =>
      expect(
        gets.filter((path) => path === "/organizations?limit=25").length,
      ).toBeGreaterThan(1),
    );
  });
  it("preserves minimized unassigned volunteer details without shelter coordinates/address", async () => {
    authenticate("VOLUNTEER");
    row = delivery({ state: "AVAILABLE", volunteerId: undefined });
    route("/volunteer/deliveries/delivery-a");
    await screen.findByRole("button", { name: "Review claim" });
    expect(
      screen.queryByText("Restricted destination address"),
    ).not.toBeInTheDocument();
    expect(
      screen.queryByRole("button", { name: "Show delivery connections" }),
    ).not.toBeInTheDocument();
  });
  it("removes restricted location display and cached coordinates immediately after confirmed release", async () => {
    authenticate("VOLUNTEER");
    const subscription = store.dispatch(
      deliveriesApi.endpoints.getDeliveries.initiate({
        limit: 25,
        includeLocations: true,
      }),
    );
    await subscription;
    route("/volunteer/deliveries/delivery-a");
    await screen.findAllByText("Restricted destination address");
    await userEvent.click(
      screen.getByRole("button", { name: "Review release" }),
    );
    await userEvent.click(
      within(screen.getByRole("dialog")).getByRole("button", {
        name: "Release delivery",
      }),
    );
    await screen.findByText(/Assignment released/);
    await waitFor(() =>
      expect(
        screen.queryByText("Restricted destination address"),
      ).not.toBeInTheDocument(),
    );
    const cached = deliveriesApi.endpoints.getDelivery.select("delivery-a")(
      store.getState(),
    ).data?.data;
    expect(cached).not.toHaveProperty("shelter");
    await waitFor(() =>
      expect(
        deliveriesApi.endpoints.getDeliveries.select({
          limit: 25,
          includeLocations: true,
        })(store.getState()).data?.data,
      ).toEqual([]),
    );
    subscription.unsubscribe();
  });
  it.each(["CENTRE_MANAGER", "SHELTER_MANAGER"] as const)(
    "uses authorized delivery connections for %s",
    async (role) => {
      authenticate(role);
      route(
        `${role === "CENTRE_MANAGER" ? "/centre" : "/shelter"}/deliveries/delivery-a`,
      );
      await screen.findByRole("heading", { name: "Delivery connections" });
      expect(
        screen.queryByText(/live tracking active/i),
      ).not.toBeInTheDocument();
      await userEvent.click(
        screen.getByRole("button", { name: "Show delivery connections" }),
      );
      expect(
        screen.getByText(/external map tiles are disabled/),
      ).toBeInTheDocument();
    },
  );
  it("keeps actual partial receipt and discrepancy status visible alongside the connection", async () => {
    authenticate("SHELTER_MANAGER");
    row = delivery({
      state: "VERIFIED",
      dispatchedQty: 50,
      actualReceivedQty: 46,
      missingQty: 4,
      discrepancyStatus: "PENDING_REVIEW",
      discrepancyReason: "Four jackets absent from handover",
      verifiedAt: now,
    });
    route("/shelter/deliveries/delivery-a");
    await screen.findByText("46 of 50 jackets");
    expect(screen.getByText("Pending review")).toBeInTheDocument();
    expect(screen.getByText("Dispatched").parentElement).toHaveTextContent(
      "50 jackets",
    );
  });
});

const jaipurCentre = { ...centre, latitude: 26.9124, longitude: 75.7873 };
const jaipurShelter = { ...shelter, latitude: 26.9304, longitude: 75.8073 };
const jaipurLocations = [
  { ...jaipurCentre, type: "CENTRE" as const },
  { ...jaipurShelter, type: "SHELTER" as const },
];
const jaipurConnections = [
  {
    id: "demo",
    sourceId: centre.id,
    destinationId: shelter.id,
    state: "ASSIGNED" as const,
  },
];

describe("approved demo basemaps and scope transitions", () => {
  it.each(["ADMIN", "VOLUNTEER", "CENTRE_MANAGER", "SHELTER_MANAGER"] as const)(
    "enables reviewed Jaipur endpoints for authenticated %s while retaining assignment/state/lines",
    async (role) => {
      authenticate(role);
      render(
        <DeliveryConnections
          rows={[delivery({ centre: jaipurCentre, shelter: jaipurShelter })]}
          base="/volunteer"
        />,
      );
      expect(gets).not.toContain("/map-config.json");
      await userEvent.click(
        screen.getByRole("button", { name: "Show delivery connections" }),
      );
      await waitFor(() =>
        expect(screen.getByTestId("mock-map")).toHaveAttribute(
          "data-tiles",
          "true",
        ),
      );
      expect(
        screen.getByRole("link", { name: config.attributionText }),
      ).toHaveAttribute("href", config.attributionUrl);
      expect(
        screen.getByText(/Demo locations are illustrative/),
      ).toBeInTheDocument();
      expect(
        screen.getByRole("button", { name: "Line delivery-a" }),
      ).toBeInTheDocument();
      expect(screen.getByText("Volunteer volunteer-a")).toBeInTheDocument();
      expect(posts).toEqual([]);
    },
  );

  it("removes tiles and replaces the old canvas immediately when an approved coordinate changes", async () => {
    const view = render(
      <MapPanel
        title="Scope"
        campaignId="winter-demo-2026"
        locations={jaipurLocations}
        connections={jaipurConnections}
      />,
    );
    await userEvent.click(screen.getByRole("button", { name: "Show scope" }));
    await waitFor(() =>
      expect(screen.getByTestId("mock-map")).toHaveAttribute(
        "data-tiles",
        "true",
      ),
    );
    const previousCanvas = screen.getByTestId("mock-map");
    view.rerender(
      <MapPanel
        title="Scope"
        campaignId="winter-demo-2026"
        locations={[
          jaipurLocations[0],
          { ...jaipurLocations[1], latitude: 27 },
        ]}
        connections={jaipurConnections}
      />,
    );
    expect(screen.getByTestId("mock-map")).toHaveAttribute(
      "data-tiles",
      "false",
    );
    expect(screen.getByTestId("mock-map")).not.toBe(previousCanvas);
    expect(
      screen.getByText(/external map tiles are disabled/),
    ).toBeInTheDocument();
    expect(
      screen.queryByRole("link", { name: config.attributionText }),
    ).not.toBeInTheDocument();
    expect(gets.filter((path) => path === "/map-config.json")).toHaveLength(0);
    view.rerender(
      <MapPanel
        title="Scope"
        campaignId="winter-demo-2026"
        locations={jaipurLocations}
        connections={jaipurConnections}
      />,
    );
    await waitFor(() =>
      expect(screen.getByTestId("mock-map")).toHaveAttribute(
        "data-tiles",
        "true",
      ),
    );
  });

  it("never fetches runtime provider configuration when switching to private data", async () => {
    const view = render(
      <MapPanel
        title="Pending"
        campaignId="winter-demo-2026"
        locations={jaipurLocations}
      />,
    );
    await userEvent.click(screen.getByRole("button", { name: "Show pending" }));
    await screen.findByTestId("mock-map");
    expect(screen.getByTestId("mock-map")).toHaveAttribute(
      "data-tiles",
      "true",
    );
    view.rerender(
      <MapPanel
        title="Pending"
        campaignId="another-campaign"
        locations={jaipurLocations}
      />,
    );
    expect(screen.getByTestId("mock-map")).toHaveAttribute(
      "data-tiles",
      "false",
    );
    expect(
      screen.queryByRole("link", { name: "Mapbox" }),
    ).not.toBeInTheDocument();
    expect(gets).not.toContain("/map-config.json");
  });

  it("fails closed for a publicTiles override containing a shelter or unknown connection endpoint", async () => {
    const view = render(
      <MapPanel
        title="Restricted"
        publicTiles
        locations={[{ ...shelter, type: "SHELTER" }]}
      />,
    );
    await userEvent.click(
      screen.getByRole("button", { name: "Show restricted" }),
    );
    await screen.findByTestId("mock-map");
    expect(gets).not.toContain("/map-config.json");
    view.rerender(
      <MapPanel
        title="Restricted"
        publicTiles
        campaignId="winter-demo-2026"
        locations={jaipurLocations}
        connections={[
          { ...jaipurConnections[0], destinationId: "unknown-shelter" },
        ]}
      />,
    );
    expect(screen.getByTestId("mock-map")).toHaveAttribute(
      "data-tiles",
      "false",
    );
    expect(gets).not.toContain("/map-config.json");
  });

  it("does not hide an unapproved repeated delivery snapshot during marker deduplication", async () => {
    authenticate("VOLUNTEER");
    render(
      <DeliveryConnections
        base="/volunteer"
        rows={[
          delivery({
            centre: jaipurCentre,
            shelter: { ...jaipurShelter, latitude: 27 },
          }),
          delivery({
            id: "delivery-b",
            centre: jaipurCentre,
            shelter: jaipurShelter,
          }),
        ]}
      />,
    );
    await userEvent.click(
      screen.getByRole("button", { name: "Show delivery connections" }),
    );
    await screen.findByTestId("mock-map");
    expect(gets).not.toContain("/map-config.json");
    expect(screen.getAllByRole("button", { name: /^Marker / })).toHaveLength(2);
    expect(screen.getAllByRole("button", { name: /^Line / })).toHaveLength(2);
  });

  it("revokes tiles immediately when the authenticated campaign changes or the session ends", async () => {
    authenticate("VOLUNTEER");
    render(
      <DeliveryConnections
        rows={[delivery({ centre: jaipurCentre, shelter: jaipurShelter })]}
        base="/volunteer"
      />,
    );
    await userEvent.click(
      screen.getByRole("button", { name: "Show delivery connections" }),
    );
    await waitFor(() =>
      expect(screen.getByTestId("mock-map")).toHaveAttribute(
        "data-tiles",
        "true",
      ),
    );
    act(() =>
      store.dispatch(
        sessionActions.complete({
          epoch: store.getState().session.epoch,
          status: "authenticated",
          profile: { ...profile, campaignId: "another-campaign" },
        }),
      ),
    );
    expect(screen.getByTestId("mock-map")).toHaveAttribute(
      "data-tiles",
      "false",
    );
    act(() => authenticate("VOLUNTEER"));
    await waitFor(() =>
      expect(screen.getByTestId("mock-map")).toHaveAttribute(
        "data-tiles",
        "true",
      ),
    );
    act(() => store.dispatch(sessionActions.forget({})));
    expect(screen.getByTestId("mock-map")).toHaveAttribute(
      "data-tiles",
      "false",
    );
  });
});
