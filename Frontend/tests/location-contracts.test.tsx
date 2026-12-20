import { type ReactNode } from "react";
import { Provider } from "react-redux";
import { MemoryRouter } from "react-router-dom";
import {
  cleanup,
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

import {
  coordinates,
  directionsUrl,
  locationSchema,
} from "../src/features/locations/location";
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
    const publicCentre = { ...centre, externalNavigationEligible: true };
    const url = new URL(directionsUrl(publicCentre)!);
    expect(url.origin + url.pathname).toBe("https://www.google.com/maps/dir/");
    expect(url.searchParams.get("api")).toBe("1");
    expect(url.searchParams.get("destination")).toBe("28.6,77.2");
    expect(url.href).not.toMatch(/centre-a|token|user|organization/);
    expect(
      directionsUrl(
        {
          ...publicCentre,
          latitude: undefined,
          longitude: undefined,
          publicAddress: "A".repeat(2100),
        },
        true,
      ),
    ).toBeUndefined();
    expect(
      directionsUrl({ ...publicCentre, name: "Demo collection centre", externalNavigationEligible: false }),
    ).toBeUndefined();
    expect(
      directionsUrl({ ...publicCentre, latitude: undefined, longitude: undefined }),
    ).toBeUndefined();
    expect(
      new URL(
        directionsUrl(
          { ...publicCentre, latitude: undefined, longitude: undefined },
          true,
        )!,
      ).searchParams.get("destination"),
    ).toBe("10 Public Road");
    for (const externalNavigationEligible of [false, undefined]) {
      expect(directionsUrl({ ...centre, externalNavigationEligible }, true)).toBeUndefined();
    }
    expect(directionsUrl({ ...publicCentre, longitude: undefined }, true)).toBeUndefined();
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
});
describe("authorized delivery location disclosure", () => {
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
