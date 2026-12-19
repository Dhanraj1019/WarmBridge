import { Provider } from "react-redux";
import { MemoryRouter, useLocation } from "react-router-dom";
import { act, cleanup, render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { fetchAuthSession } from "aws-amplify/auth";
import { within } from "@testing-library/react";
import type { CanvasProps } from "../src/features/maps/MapPanel";
import { store } from "../src/app/store";
import { AppRoutes } from "../src/app/router";
import { sessionActions } from "../src/features/auth/sessionSlice";
import { donationsApi } from "../src/features/donations/api";
import type { DonationDto } from "../src/features/donations/contracts";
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
    <div data-testid="donor-map">
      <button onClick={() => props.onLocationSelect?.("centre-a")}>
        Select marker
      </button>
      <button onClick={props.onProviderError}>Tile failure</button>
    </div>
  ),
}));
const centre = {
  id: "centre-a",
  name: "Demo collection centre",
  publicAddress: "DEMO ONLY: synthetic collection location",
  latitude: 26.9124,
  longitude: 75.7873,
};
const donation: DonationDto = {
  id: "00000000-0000-4000-8000-000000000001",
  centreId: centre.id,
  origin: "PLEDGE",
  category: "BLANKET",
  unit: "blanket",
  pledgedQty: 10,
  receivedQty: 0,
  condition: "GOOD",
  status: "PLEDGED",
  version: 1,
  createdAt: "2026-12-18T00:00:00.000Z",
  updatedAt: "2026-12-18T00:00:00.000Z",
};
const response = (
  data: unknown,
  list = false,
  status = 200,
  nextCursor: string | null = null,
) =>
  new Response(
    JSON.stringify({
      success: status < 400,
      data,
      ...(list ? { meta: { nextCursor } } : {}),
      requestId: "test-request",
    }),
    { status, headers: { "content-type": "application/json" } },
  );
const mockFetch = vi.fn<typeof fetch>();
let posts: Request[];
function authenticate(role: "DONOR" | "ADMIN" = "DONOR") {
  store.dispatch(
    sessionActions.complete({
      epoch: store.getState().session.epoch,
      status: "authenticated",
      profile: {
        userId: "sub-donor",
        displayName: "Demo donor",
        role,
        campaignId: "winter-demo-2026",
        active: true,
      },
    }),
  );
}
function NavigationState() {
  const location = useLocation();
  return (
    <output data-testid="navigation-state" hidden>
      {JSON.stringify(location.state)}
    </output>
  );
}
function routes(path = "/donor/donate") {
  return render(
    <Provider store={store}>
      <MemoryRouter initialEntries={[path]}>
        <AppRoutes />
        <NavigationState />
      </MemoryRouter>
    </Provider>,
  );
}
beforeEach(() => {
  store.dispatch(sessionActions.forget({}));
  store.dispatch(donationsApi.util.resetApiState());
  authenticate();
  posts = [];
  vi.mocked(fetchAuthSession).mockResolvedValue({
    tokens: {
      accessToken: {
        payload: { sub: "sub-donor" },
        toString: () => "mock-access",
      },
    },
  } as Awaited<ReturnType<typeof fetchAuthSession>>);
  mockFetch.mockReset().mockImplementation(async (input) => {
    const request = input as Request;
    const url = new URL(request.url);
    if (url.pathname === "/collection-centres") return response([centre], true);
    if (request.method === "POST") {
      posts.push(request);
      return response(donation, false, 201);
    }
    if (url.pathname === "/donations") return response([donation], true);
    return response(donation);
  });
  vi.stubGlobal("fetch", mockFetch);
});
afterEach(() => {
  cleanup();
  store.dispatch(sessionActions.forget({}));
  store.dispatch(donationsApi.util.resetApiState());
  vi.unstubAllGlobals();
});
describe("donor workspace refinement", () => {
  it("shows page-scoped counts, pending receipt and existing detail navigation", async () => {
    routes("/donor/donations");
    expect(
      await screen.findByRole("link", { name: "View donation" }),
    ).toHaveAttribute("href", `/donor/donations/${donation.id}`);
    expect(
      screen.getByText("Track your contributions and their receipt status."),
    ).toBeVisible();
    expect(
      screen.getByLabelText("Donation summary on this page"),
    ).toHaveTextContent("Donations1Awaiting receipt1Received0");
    expect(screen.queryByText("0 blankets")).not.toBeInTheDocument();
    expect(screen.getByText("10 blankets")).toBeVisible();
    expect(screen.getByRole("link", { name: /New donation/ })).toHaveAttribute(
      "href",
      "/donor/donate",
    );
    await userEvent.click(screen.getByRole("link", { name: "View donation" }));
    expect(
      await screen.findByRole("heading", { name: "Donation details" }),
    ).toBeVisible();
  });
  it.each([0, 60, 61])(
    "shows recorded receipt %s and an accurate difference",
    async (qty) => {
      const transport = mockFetch.getMockImplementation()!;
      mockFetch.mockImplementation(async (...args) =>
        new URL((args[0] as Request).url).pathname === "/donations"
          ? response(
              [
                {
                  ...donation,
                  category: "JACKET",
                  unit: "jacket",
                  pledgedQty: 61,
                  receivedQty: qty,
                  status: "RECEIVED",
                },
              ],
              true,
            )
          : transport(...args),
      );
      routes("/donor/donations");
      await screen.findByRole("link", { name: "View donation" });
      expect(screen.getAllByText("61 jackets").length).toBeGreaterThan(0);
      expect(
        screen.getAllByText(`${qty} jacket${qty === 1 ? "" : "s"}`).length,
      ).toBeGreaterThan(0);
      if (qty !== 61)
        expect(
          screen.getByText(
            `${61 - qty} jacket${61 - qty === 1 ? "" : "s"} fewer than pledged`,
          ),
        ).toBeVisible();
      else
        expect(
          screen.queryByText("Receipt difference"),
        ).not.toBeInTheDocument();
    },
  );
  it("does not treat walk-in receipts as pledge differences", async () => {
    mockFetch.mockImplementation(async (input) =>
      response(
        new URL((input as Request).url).pathname === "/collection-centres"
          ? [centre]
          : [
              {
                ...donation,
                origin: "WALK_IN",
                pledgedQty: 0,
                receivedQty: 10,
                status: "RECEIVED",
              },
            ],
        true,
      ),
    );
    routes("/donor/donations");
    await screen.findByText("Walk-in donation");
    expect(screen.queryByText("Receipt difference")).not.toBeInTheDocument();
  });
  it("refreshes and preserves server filters, page size and empty-page cursors", async () => {
    const urls: URL[] = [];
    mockFetch.mockImplementation(async (input) => {
      const u = new URL((input as Request).url);
      urls.push(u);
      return response(
        u.pathname === "/collection-centres"
          ? [centre]
          : u.searchParams.has("cursor")
            ? [donation]
            : [],
        true,
        200,
        u.searchParams.has("cursor") ? null : "opaque",
      );
    });
    routes("/donor/donations");
    await screen.findByText("No matching donations on this page");
    await userEvent.selectOptions(screen.getByLabelText("Category"), "BLANKET");
    await userEvent.selectOptions(screen.getByLabelText("Status"), "PLEDGED");
    await userEvent.selectOptions(screen.getByLabelText("Page size"), "50");
    await userEvent.click(
      screen.getByRole("button", { name: "Next donations" }),
    );
    await screen.findByRole("link", { name: "View donation" });
    expect(
      urls.some(
        (u) =>
          u.searchParams.get("cursor") === "opaque" &&
          u.searchParams.get("category") === "BLANKET" &&
          u.searchParams.get("status") === "PLEDGED" &&
          u.searchParams.get("limit") === "50",
      ),
    ).toBe(true);
    await userEvent.click(screen.getByRole("button", { name: "Refresh" }));
    await waitFor(() =>
      expect(
        urls.filter((u) => u.searchParams.get("cursor") === "opaque").length,
      ).toBe(2),
    );
    await userEvent.click(
      screen.getByRole("button", { name: "Previous donations" }),
    );
    await screen.findByText("No matching donations on this page");
  });
  it.each(["/donor/donations", "/donor/collection-centres"])(
    "has honest loading and retry states at %s",
    async (path) => {
      let resolve!: (r: Response) => void;
      mockFetch.mockImplementation(
        async () =>
          new Promise<Response>((done) => {
            resolve = done;
          }),
      );
      routes(path);
      expect(screen.getByRole("status")).toHaveTextContent("Loading");
      expect(screen.queryByText("No donations yet")).not.toBeInTheDocument();
      await waitFor(() => expect(resolve).toBeTypeOf("function"));
      await act(async () => resolve(response({}, false, 503)));
      expect(await screen.findByRole("alert")).toBeVisible();
      mockFetch.mockImplementation(async () => response([], true));
      await userEvent.click(screen.getByRole("button", { name: "Retry" }));
      expect(
        await screen.findByText(
          path.includes("collection")
            ? "No active collection centres are listed yet."
            : "No donations yet",
        ),
      ).toBeVisible();
    },
  );
  it("offers creation when history is empty", async () => {
    mockFetch.mockImplementation(async () => response([], true));
    routes("/donor/donations");
    await screen.findByText("No donations yet");
    expect(screen.getAllByRole("link", { name: "New donation" })).toHaveLength(
      2,
    );
  });
  it("puts centre cards and pagination before the optional map, without directions for synthetic locations", async () => {
    routes("/donor/collection-centres");
    const list = await screen.findByRole("list", {
      name: "Collection centres on this page",
    });
    expect(within(list).getByText(centre.publicAddress)).toBeVisible();
    expect(screen.getByText(/Demo locations are synthetic/)).toBeVisible();
    expect(
      screen.queryByRole("link", { name: /directions/i }),
    ).not.toBeInTheDocument();
    expect(screen.queryByTestId("donor-map")).not.toBeInTheDocument();
    const map = screen.getByRole("region", { name: "Collection centre map" });
    expect(
      screen
        .getByLabelText("Collection centre pagination")
        .compareDocumentPosition(map) & Node.DOCUMENT_POSITION_FOLLOWING,
    ).toBeTruthy();
    await userEvent.click(
      screen.getByRole("button", { name: "Show collection centre map" }),
    );
    expect(await screen.findByTestId("donor-map")).toBeVisible();
    await userEvent.click(
      screen.getByRole("button", { name: "Select marker" }),
    );
    expect(
      within(list).getByRole("button", { name: /Select centre/ }),
    ).toHaveAttribute("aria-pressed", "true");
    await userEvent.click(screen.getByRole("button", { name: "Hide map" }));
    expect(screen.queryByTestId("donor-map")).not.toBeInTheDocument();
  });
  it("passes the chosen centre to the existing donation form without a mutation", async () => {
    routes("/donor/collection-centres");
    await screen.findByRole("list", {
      name: "Collection centres on this page",
    });
    await userEvent.click(
      within(
        screen.getByRole("list", { name: "Collection centres on this page" }),
      ).getByRole("link", { name: /Donate here/ }),
    );
    await screen.findByRole("heading", { name: "Donate winter essentials" });
    expect(
      JSON.parse(screen.getByTestId("navigation-state").textContent!),
    ).toEqual({ centre });
    expect(posts).toHaveLength(0);
  });
  it("keeps missing-coordinate records usable and omits empty map containers", async () => {
    mockFetch.mockResolvedValue(
      response(
        [
          {
            id: centre.id,
            name: centre.name,
            publicAddress: centre.publicAddress,
          },
        ],
        true,
      ),
    );
    routes("/donor/collection-centres");
    expect(
      await screen.findByText(
        "Coordinates unavailable. Use the listed address.",
      ),
    ).toBeVisible();
    expect(
      screen.queryByLabelText("Collection centre map"),
    ).not.toBeInTheDocument();
    expect(
      within(
        screen.getByRole("list", { name: "Collection centres on this page" }),
      ).getByRole("link", { name: /Donate here/ }),
    ).toBeVisible();
  });
  it("preserves a continuation token on an empty centre page", async () => {
    mockFetch
      .mockResolvedValueOnce(response([], true, 200, "next-centres"))
      .mockResolvedValue(response([centre], true));
    routes("/donor/collection-centres");
    expect(
      await screen.findByText(/No active collection centres on this page/),
    ).toBeVisible();
    await userEvent.click(screen.getByRole("button", { name: "Next centres" }));
    expect(
      await screen.findByRole("heading", { name: centre.name, level: 2 }),
    ).toBeVisible();
    expect(
      mockFetch.mock.calls.some(
        ([r]) =>
          new URL((r as Request).url).searchParams.get("cursor") ===
          "next-centres",
      ),
    ).toBe(true);
  });
  it("preserves public directory presentation", async () => {
    routes("/collection-centres");
    expect(
      await screen.findByText(
        "Find a collection point for your winter essentials. Confirm the location before travelling.",
      ),
    ).toBeVisible();
    expect(
      screen.queryByLabelText("Collection centres on this page"),
    ).not.toBeInTheDocument();
  });
  it.each(["/donor/donations", "/donor/collection-centres"])(
    "keeps other roles blocked at %s",
    (path) => {
      authenticate("ADMIN");
      routes(path);
      expect(
        screen.queryByRole("heading", { name: "My donations" }),
      ).not.toBeInTheDocument();
      expect(mockFetch).not.toHaveBeenCalled();
    },
  );
});
