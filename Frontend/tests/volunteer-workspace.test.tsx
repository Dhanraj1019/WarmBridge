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
import { nextSteps } from "../src/features/volunteer/delivery-view";
import { VolunteerDeliveryCard } from "../src/features/volunteer/VolunteerDeliveryCard";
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
    <div data-testid="volunteer-map" data-tiles={!!props.config}>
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
function authenticate(role: Role = "VOLUNTEER") {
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
function route(path = "/volunteer") {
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
describe("volunteer overview", () => {
  it("personalizes the overview and counts its bounded page while displaying only active delivery cards", async () => {
    route();
    const summary = await screen.findByRole("region", {
      name: "Delivery summary",
    });
    expect(
      screen.getByRole("heading", { name: "Welcome, Asha Sharma" }),
    ).toBeVisible();
    const metrics = within(summary).getAllByRole("definition");
    expect(metrics.map((e) => e.textContent)).toEqual([
      "3",
      "1",
      "1",
      "1",
      "1",
    ]);
    expect(summary).toHaveTextContent("Counts cover 5 returned records");
    const articles = screen.getAllByRole("article");
    expect(articles.map((e) => e.dataset.deliveryId)).toEqual([
      "assigned",
      "transit",
      "awaiting",
    ]);
    expect(
      gets.find((u) => u.pathname === "/deliveries")?.searchParams.get("limit"),
    ).toBe("10");
    expect(
      gets
        .find((u) => u.pathname === "/deliveries")
        ?.searchParams.get("includeLocations"),
    ).toBe("true");
    expect(writes).toHaveLength(0);
  });
  it("shows page-scoped empty guidance and existing task/history navigation", async () => {
    rows = rows.filter((r) => r.state === "VERIFIED");
    route();
    await screen.findByText("No active deliveries on this page");
    expect(
      screen
        .getAllByRole("link", { name: "View available tasks" })
        .every((e) => e.getAttribute("href") === "/volunteer/tasks"),
    ).toBe(true);
    expect(
      screen
        .getAllByRole("link", { name: "View all deliveries" })
        .every((e) => e.getAttribute("href") === "/volunteer/deliveries"),
    ).toBe(true);
    expect(
      screen.getByText(/Other pages may contain active work/),
    ).toBeVisible();
  });
  it("never substitutes zero metrics while loading or after an error, and retries", async () => {
    let resolve!: (r: Response) => void;
    read = () =>
      new Promise((r) => {
        resolve = r;
      });
    route();
    await screen.findByText("Loading deliveries…");
    expect(
      screen.queryByRole("region", { name: "Delivery summary" }),
    ).not.toBeInTheDocument();
    await act(async () => resolve(failure()));
    await screen.findByRole("alert");
    expect(screen.queryByRole("definition")).not.toBeInTheDocument();
    read = () => ok(rows, true);
    await userEvent.click(
      screen.getByRole("button", { name: "Retry deliveries" }),
    );
    await screen.findByRole("region", { name: "Delivery summary" });
  });
  it("removes the history section without leaving a container or losing history navigation and map data", async () => {
    rows.push(
      ...Array.from({ length: 4 }, (_, i) =>
        delivery({ id: `cancelled-${i}`, state: "CANCELLED" }),
      ),
    );
    route();
    await screen.findByRole("region", { name: "Delivery summary" });
    expect(screen.getAllByRole("article")).toHaveLength(3);
    expect(
      screen.queryByRole("heading", { name: "Delivery history on this page" }),
    ).not.toBeInTheDocument();
    expect(
      screen.queryByText(/Up to three historical records/),
    ).not.toBeInTheDocument();
    expect(
      screen.queryByText("No historical deliveries on this page."),
    ).not.toBeInTheDocument();
    expect(
      screen.getAllByRole("link", { name: "View all deliveries" }),
    ).toHaveLength(1);
    expect(
      screen.getByRole("link", { name: "View all deliveries" }),
    ).toHaveAttribute("href", "/volunteer/deliveries");
    const shortcut = screen.getByRole("region", {
      name: "Available tasks shortcut",
    });
    expect(shortcut.nextElementSibling).toBe(
      screen.getByRole("region", { name: "Optional delivery map" }),
    );
    expect(rows).toHaveLength(9);
    await userEvent.click(
      screen.getByRole("button", { name: "Show delivery connection map" }),
    );
    expect(
      await screen.findByRole("button", { name: "Line verified-first" }),
    ).toBeInTheDocument();
  });
});
describe("My deliveries views and existing server queries", () => {
  it("defaults to Active and keeps historical, cancelled and other supported records accessible", async () => {
    rows.push(delivery({ id: "available", state: "AVAILABLE" }));
    route("/volunteer/deliveries");
    await screen.findByText("Showing 3 of 6 returned records on this page");
    expect(screen.getByRole("tab", { name: "Active" })).toHaveAttribute(
      "aria-selected",
      "true",
    );
    expect(
      screen.getAllByRole("article").map((e) => e.dataset.deliveryId),
    ).toEqual(["assigned", "transit", "awaiting"]);
    const requests = gets.filter((u) => u.pathname === "/deliveries").length;
    await userEvent.click(screen.getByRole("tab", { name: "History" }));
    expect(
      screen.getAllByRole("article").map((e) => e.dataset.deliveryId),
    ).toEqual(["verified-first", "cancelled"]);
    expect(screen.getByText(/46 of 50 jackets/)).toBeVisible();
    expect(screen.getByText(/4 jackets missing/)).toBeVisible();
    expect(
      screen.getByText(/Pending review.*administrator review/),
    ).toBeVisible();
    await userEvent.click(screen.getByRole("tab", { name: "All deliveries" }));
    expect(screen.getAllByRole("article")).toHaveLength(6);
    expect(gets.filter((u) => u.pathname === "/deliveries")).toHaveLength(
      requests,
    );
    expect(writes).toHaveLength(0);
  });
  it("preserves filter-bound continuation tokens across views and resets them when a filter changes", async () => {
    route("/volunteer/deliveries");
    await screen.findByRole("list", { name: "Delivery records" });
    await userEvent.click(
      screen.getByRole("button", { name: "Next deliveries" }),
    );
    await waitFor(() =>
      expect(gets.at(-1)?.searchParams.get("cursor")).toBe("next-page"),
    );
    await screen.findByRole("list", { name: "Delivery records" });
    await userEvent.click(screen.getByRole("tab", { name: "History" }));
    expect(
      screen.getByRole("button", { name: "Previous deliveries" }),
    ).toBeEnabled();
    await userEvent.selectOptions(
      screen.getByLabelText("Delivery state"),
      "VERIFIED",
    );
    await waitFor(() =>
      expect(gets.at(-1)?.searchParams.get("state")).toBe("VERIFIED"),
    );
    expect(gets.at(-1)?.searchParams.has("cursor")).toBe(false);
    await screen.findByText("Showing 1 of 1 returned records on this page");
    await userEvent.selectOptions(
      screen.getByLabelText("Item category"),
      "JACKET",
    );
    await waitFor(() =>
      expect(gets.at(-1)?.searchParams.get("category")).toBe("JACKET"),
    );
    await screen.findByRole("article");
    const n = gets.length;
    await userEvent.click(
      screen.getByRole("button", { name: "Refresh deliveries" }),
    );
    await waitFor(() => expect(gets.length).toBeGreaterThan(n));
    expect(writes).toHaveLength(0);
  });
  it("keeps continuation enabled on a page with no local active matches", async () => {
    rows = rows.filter((r) => r.state === "VERIFIED");
    route("/volunteer/deliveries");
    await screen.findByText("No active deliveries on this page");
    expect(
      screen.getByRole("button", { name: "Next deliveries" }),
    ).toBeEnabled();
    expect(
      screen.getByRole("link", { name: "View available tasks" }),
    ).toHaveAttribute("href", "/volunteer/tasks");
    await userEvent.click(screen.getByRole("tab", { name: "History" }));
    expect(screen.getAllByRole("article")).toHaveLength(1);
  });
  it("supports keyboard tabs and navigates to the existing detail route", async () => {
    route("/volunteer/deliveries");
    await screen.findByRole("list", { name: "Delivery records" });
    screen.getByRole("tab", { name: "Active" }).focus();
    await userEvent.keyboard("{End}");
    expect(screen.getByRole("tab", { name: "All deliveries" })).toHaveFocus();
    await userEvent.keyboard("{Home}");
    const card = screen.getAllByRole("article")[0];
    expect(
      within(card).getByRole("link", { name: "View delivery" }),
    ).toHaveAttribute("href", "/volunteer/deliveries/assigned");
  });
});
describe("volunteer map and quantities", () => {
  it("opens only explicitly, prioritizes active work and synchronizes list, map and view selection", async () => {
    route("/volunteer/deliveries");
    await screen.findByRole("list", { name: "Delivery records" });
    expect(screen.queryByTestId("volunteer-map")).not.toBeInTheDocument();
    expect(gets.some((u) => u.pathname === "/map-config.json")).toBe(false);
    await userEvent.click(
      screen.getByRole("button", { name: "Show delivery connection map" }),
    );
    expect(
      await screen.findByRole("button", { name: "Line assigned" }),
    ).toHaveAttribute("aria-pressed", "true");
    await userEvent.click(screen.getByRole("button", { name: "Line transit" }));
    expect(screen.getByLabelText("Selected delivery")).toHaveValue("transit");
    await userEvent.click(screen.getByRole("tab", { name: "History" }));
    expect(screen.getByLabelText("Selected delivery")).toHaveValue(
      "verified-first",
    );
    await userEvent.click(screen.getByRole("button", { name: "Hide map" }));
    expect(screen.queryByTestId("volunteer-map")).not.toBeInTheDocument();
    expect(writes).toHaveLength(0);
  });
  it("keeps unapproved private coordinates off tile providers and preserves the address fallback", async () => {
    rows = rows.map((r) => ({ ...r, centre: { ...centre, latitude: 27 } }));
    route("/volunteer/deliveries");
    await screen.findByRole("list", { name: "Delivery records" });
    await userEvent.click(
      screen.getByRole("button", { name: "Show delivery connection map" }),
    );
    expect(await screen.findByTestId("volunteer-map")).toHaveAttribute(
      "data-tiles",
      "false",
    );
    expect(gets.some((u) => u.pathname === "/map-config.json")).toBe(false);
    expect(screen.getByText(centre.publicAddress)).toBeInTheDocument();
  });
  it("handles missing coordinates without mounting Leaflet or losing delivery links", async () => {
    rows = rows.map((r) => ({
      ...r,
      centre: { ...centre, latitude: undefined, longitude: undefined },
      shelter: { ...shelter, latitude: undefined, longitude: undefined },
    }));
    route("/volunteer/deliveries");
    await screen.findByText(/Coordinates unavailable. Authorized addresses/);
    expect(
      screen.queryByRole("button", { name: "Show delivery connection map" }),
    ).not.toBeInTheDocument();
    expect(
      screen.getAllByRole("link", { name: "View delivery" }).length,
    ).toBeGreaterThan(0);
  });
  it("retains recorded zero receipt and a resolved discrepancy without claiming full receipt", () => {
    const row = delivery({
      state: "VERIFIED",
      dispatchedQty: 50,
      actualReceivedQty: 0,
      missingQty: 50,
      discrepancyStatus: "RESOLVED",
      discrepancyReason: "Nothing counted at handover",
    });
    render(
      <MemoryRouter>
        <VolunteerDeliveryCard row={row} />
      </MemoryRouter>,
    );
    expect(
      screen.getByText(/Zero verified receipt: 0 of 50 jackets/),
    ).toBeVisible();
    expect(screen.getByText("Resolved discrepancy")).toBeVisible();
    expect(screen.queryByText(/Fully received/)).not.toBeInTheDocument();
  });
  it("does not invent unavailable receipt or missing quantities", () => {
    render(
      <MemoryRouter>
        <VolunteerDeliveryCard row={delivery({ state: "VERIFIED" })} />
      </MemoryRouter>,
    );
    expect(
      screen.getByText("Verified receipt quantity not recorded."),
    ).toBeVisible();
    expect(screen.queryByText(/Zero verified receipt/)).not.toBeInTheDocument();
  });
});
describe("volunteer refresh, fallback and navigation regressions", () => {
  it("selects active work before a verified first record on the overview map", async () => {
    route();
    await screen.findByRole("region", { name: "Delivery summary" });
    await userEvent.click(
      screen.getByRole("button", { name: "Show delivery connection map" }),
    );
    expect(
      await screen.findByRole("button", { name: "Line assigned" }),
    ).toHaveAttribute("aria-pressed", "true");
    expect(
      screen.getByRole("button", { name: "Line verified-first" }),
    ).toHaveAttribute("aria-pressed", "false");
  });
  it("keeps the list and authorized locations after a basemap failure", async () => {
    route("/volunteer/deliveries");
    await screen.findByRole("list", { name: "Delivery records" });
    await userEvent.click(
      screen.getByRole("button", { name: "Show delivery connection map" }),
    );
    await userEvent.click(
      await screen.findByRole("button", { name: "Simulate tile failure" }),
    );
    expect(
      screen.getByText(/Map tiles unavailable. Markers/),
    ).toBeInTheDocument();
    expect(
      screen.getByRole("list", { name: "Delivery records" }),
    ).toBeInTheDocument();
  });
  it("drops selection when refresh removes a record from authorized results", async () => {
    route("/volunteer/deliveries");
    await screen.findByRole("list", { name: "Delivery records" });
    await userEvent.click(
      screen.getByRole("button", { name: "Select delivery transit for map" }),
    );
    rows = [delivery({ id: "replacement" })];
    await userEvent.click(
      screen.getByRole("button", { name: "Refresh deliveries" }),
    );
    await screen.findByRole("article");
    expect(
      screen.getByRole("button", {
        name: "Select delivery replacement for map",
      }),
    ).toHaveAttribute("aria-pressed", "true");
    expect(
      screen.queryByRole("button", { name: "Select delivery transit for map" }),
    ).not.toBeInTheDocument();
  });
  it("retries failed My deliveries reads and keeps filter state", async () => {
    read = () => failure();
    route("/volunteer/deliveries");
    await screen.findByRole("alert");
    expect(screen.queryByText(/Showing 0/)).not.toBeInTheDocument();
    read = () => ok(rows, true);
    await userEvent.click(
      screen.getByRole("button", { name: "Retry deliveries" }),
    );
    await screen.findByRole("list", { name: "Delivery records" });
    expect(writes).toHaveLength(0);
  });
  it("uses the existing detail navigation without performing a transition", async () => {
    route("/volunteer/deliveries");
    await screen.findByRole("list", { name: "Delivery records" });
    await userEvent.click(
      within(screen.getAllByRole("article")[0]).getByRole("link", {
        name: "View delivery",
      }),
    );
    await waitFor(() =>
      expect(gets.some((url) => url.pathname === "/deliveries/assigned")).toBe(
        true,
      ),
    );
    expect(writes).toHaveLength(0);
  });
});
describe("lifecycle guidance and scope", () => {
  it.each(Object.keys(nextSteps) as DeliveryDto["state"][])(
    "has accurate guidance for %s",
    (state) => {
      expect(nextSteps[state]).toBeTruthy();
      render(
        <MemoryRouter>
          <VolunteerDeliveryCard row={delivery({ state })} />
        </MemoryRouter>,
      );
      if (state !== "VERIFIED")
        expect(screen.getByText(nextSteps[state])).toBeVisible();
    },
  );
  it.each<Role>(["ADMIN", "DONOR", "CENTRE_MANAGER", "SHELTER_MANAGER"])(
    "keeps %s out of the volunteer delivery route",
    async (role) => {
      authenticate(role);
      route("/volunteer/deliveries");
      await screen.findByRole("heading", { name: /access/i });
      expect(gets.some((u) => u.pathname === "/deliveries")).toBe(false);
      expect(writes).toHaveLength(0);
    },
  );
  it("leaves the volunteer profile view intact and does not fetch deliveries there", async () => {
    route("/volunteer/profile");
    await screen.findByRole("heading", { name: "My profile" });
    expect(
      screen.getByRole("heading", { name: "Account details" }),
    ).toBeVisible();
    expect(gets.some((u) => u.pathname === "/deliveries")).toBe(false);
  });
});
