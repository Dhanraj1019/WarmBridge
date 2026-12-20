import { Provider } from "react-redux";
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
import { api } from "../src/services/api";
import { sessionActions } from "../src/features/auth/sessionSlice";
import { SupplyDemandTab } from "../src/features/allocations/SupplyDemandTab";
import {
  inventory,
  requirements,
  organizations,
} from "./fixtures/supply-demand";
import type { Category } from "../src/features/donations/contracts";

vi.mock("aws-amplify/auth", () => ({
  fetchAuthSession: vi.fn(),
  signOut: vi.fn(),
}));
const profile = {
  userId: "test-sub",
  campaignId: "winter-demo-2026",
  displayName: "Administrator",
  active: true,
  role: "ADMIN",
};
const ok = (data: unknown, cursor: string | null = null) =>
  new Response(
    JSON.stringify({
      success: true,
      data,
      meta: { nextCursor: cursor },
      requestId: "synthetic",
    }),
    { headers: { "content-type": "application/json" } },
  );
let calls: URL[];
let respond: (url: URL) => Response | Promise<Response>;
let stockRows: unknown[], demandRows: unknown[];
function view(category?: Category) {
  return (
    <Provider store={store}>
      <SupplyDemandTab category={category} />
    </Provider>
  );
}
async function ready() {
  await screen.findByText("Critical priority");
  await screen.findAllByText("Northern community collection centre");
}
beforeEach(() => {
  store.dispatch(sessionActions.forget({}));
  store.dispatch(api.util.resetApiState());
  store.dispatch(
    sessionActions.complete({
      epoch: store.getState().session.epoch,
      status: "authenticated",
      profile: { ...profile, role: "ADMIN" },
    }),
  );
  vi.mocked(fetchAuthSession).mockResolvedValue({
    tokens: {
      accessToken: {
        payload: { sub: "test-sub" },
        toString: () => "synthetic-local-token",
      },
    },
  } as Awaited<ReturnType<typeof fetchAuthSession>>);
  stockRows = [...inventory];
  demandRows = [...requirements];
  calls = [];
  respond = (url) =>
    ok(
      url.searchParams.has("cursor")
        ? []
        : url.pathname === "/inventory"
          ? stockRows
          : url.pathname === "/requirements"
            ? demandRows
            : organizations,
      url.searchParams.has("cursor") ? null : `${url.pathname.slice(1)}-next`,
    );
  vi.stubGlobal(
    "fetch",
    vi.fn(async (input: Request) => {
      expect(input.method).toBe("GET");
      const url = new URL(input.url);
      if (url.pathname === "/me")
        return new Response(
          JSON.stringify({
            success: true,
            data: profile,
            requestId: "synthetic",
          }),
          { headers: { "content-type": "application/json" } },
        );
      calls.push(url);
      return respond(url);
    }),
  );
});
afterEach(() => {
  cleanup();
  store.dispatch(api.util.resetApiState());
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

describe("allocation supply and demand presentation", () => {
  it("renders named available stock, the correct units and proportional green indicators", async () => {
    const { container } = render(view());
    await ready();
    const cards = container.querySelectorAll<HTMLElement>(".sd-stock-card");
    expect(
      within(cards[0]).getByText("Northern community collection centre"),
    ).toBeVisible();
    expect(cards[0].querySelector(".sd-quantity")).toHaveTextContent(
      "80 blanket available",
    );
    expect(within(cards[0]).getByText("In stock")).toBeVisible();
    expect(cards[0].querySelector(".sd-track span")).toHaveStyle({
      width: "80%",
    });
    expect(cards[1].querySelector(".sd-quantity")).toHaveTextContent(
      "35 pair available",
    );
    expect(cards[2].querySelector(".sd-quantity")).toHaveTextContent(
      "0 jacket available",
    );
    expect(within(cards[2]).getByText("No available stock")).toBeVisible();
    expect(cards[2].querySelector(".sd-track span")).toHaveStyle({
      width: "0%",
    });
  });
  it("keeps compatible category totals separate and labels every summary as page scoped", async () => {
    const { container } = render(view());
    await ready();
    const totals = [
      ...container.querySelectorAll(".sd-category-totals li"),
    ].map((row) => row.textContent?.replace(/\s+/g, " "));
    expect(totals).toEqual([
      "Blankets100 blanket",
      "Socks35 pair",
      "Jackets0 jacket",
    ]);
    expect(
      [...container.querySelectorAll(".sd-summary-number")].map(
        (row) => row.textContent,
      ),
    ).toEqual(["3", "3", "1"]);
    expect(screen.getByText(/not campaign totals/)).toBeVisible();
    expect(screen.getByText(/positive unallocated need/)).toBeVisible();
    expect(screen.getByText("Centre centre-unlisted")).toBeVisible();
  });
  it("distinguishes critical, high and normal priority with semantic badges", async () => {
    render(view());
    await ready();
    expect(screen.getByText("Critical priority")).toHaveClass(
      "sd-priority-critical",
    );
    expect(screen.getByText("High priority")).toHaveClass("sd-priority-high");
    expect(screen.getByText("Normal priority")).toHaveClass(
      "sd-priority-normal",
    );
  });
  it("shows actual requested, verified and committed quantities independently of unallocated need", async () => {
    const { container } = render(view());
    await ready();
    const critical = container.querySelector<HTMLElement>(".sd-demand-card")!;
    expect(critical.querySelector(".sd-quantity")).toHaveTextContent(
      "50 blanket unallocated",
    );
    expect(
      [...critical.querySelectorAll("dd")].map((row) => row.textContent),
    ).toEqual(["100 blanket", "20 blanket", "30 blanket"]);
    expect(critical.querySelector(".sd-quantity")).toHaveClass(
      "sd-need-positive",
    );
  });
  it("shows zero unallocated need without claiming that an actively committed requirement is fulfilled", async () => {
    const { container } = render(view());
    await ready();
    const high = container.querySelectorAll(".sd-demand-card")[1];
    expect(high.querySelector(".sd-quantity")).toHaveTextContent(
      "0 blanket unallocated",
    );
    expect(high).toHaveTextContent(
      "No unallocated need. This does not confirm fulfillment.",
    );
    expect(high.querySelector(".sd-quantity")).not.toHaveClass(
      "sd-need-positive",
    );
    expect(screen.queryByText(/^fulfilled$/i)).not.toBeInTheDocument();
  });
  it("handles zero receipts without inventing stock or a percentage", async () => {
    stockRows = [
      { ...inventory[0], available: 0, reserved: 0, receivedTotal: 0 },
    ];
    const { container } = render(view());
    await ready();
    expect(screen.getByText("No recorded receipts")).toBeVisible();
    expect(container.querySelector(".sd-track span")).toHaveStyle({
      width: "0%",
    });
    expect(container.textContent).not.toMatch(/NaN|Infinity/);
  });
  it("renders empty pages as observed zeros and retains independently available next cursors", async () => {
    respond = () => ok([], "next-empty");
    render(view());
    await screen.findByText(/No inventory on this page. Check/);
    expect(
      screen.getByText(/No requirements on this page. Check/),
    ).toBeVisible();
    expect(screen.getByText("No organizations on this page.")).toBeVisible();
    for (const name of ["Next inventory", "Next demand", "Next organizations"])
      expect(screen.getByRole("button", { name })).toBeEnabled();
    expect(screen.queryByText("Unavailable")).not.toBeInTheDocument();
  });
  it("isolates a failed inventory request and recovers using its existing retry action", async () => {
    const normal = respond;
    respond = (url) =>
      url.pathname === "/inventory"
        ? new Response("{}", { status: 503 })
        : normal(url);
    render(view());
    await ready();
    expect(screen.getByRole("alert")).toHaveTextContent(
      "Inventory could not be loaded.",
    );
    expect(screen.getAllByText("Unavailable")).toHaveLength(2);
    respond = normal;
    await userEvent.click(
      screen.getByRole("button", { name: "Retry inventory" }),
    );
    await screen.findByText("80", { selector: ".sd-quantity" });
    expect(screen.queryByRole("alert")).not.toBeInTheDocument();
  });
  it("keeps all navigation disabled and summaries unavailable during initial loading", async () => {
    respond = () => new Promise<Response>(() => {});
    render(view());
    expect(await screen.findByText("Loading inventory…")).toBeVisible();
    expect(screen.getByText("Loading demand…")).toBeVisible();
    expect(screen.getByText("Loading organization locations...")).toBeVisible();
    for (const name of ["inventory", "demand", "organizations"]) {
      expect(
        screen.getByRole("button", { name: `Next ${name}` }),
      ).toBeDisabled();
      expect(
        screen.getByRole("button", { name: `Previous ${name}` }),
      ).toBeDisabled();
    }
    expect(screen.getAllByText("Unavailable")).toHaveLength(4);
  });
  it("rejects missing requirement quantities instead of displaying a fabricated zero", async () => {
    vi.spyOn(console, "error").mockImplementation(() => {});
    demandRows = [{ ...requirements[0], unallocatedNeed: undefined }];
    render(view());
    expect(await screen.findByRole("alert")).toHaveTextContent(
      "Demand could not be loaded.",
    );
    expect(
      screen.queryByText(
        "No unallocated need. This does not confirm fulfillment.",
      ),
    ).not.toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Retry demand" })).toBeVisible();
  });
  it("preserves strict rejection of an incompatible category and unit", async () => {
    vi.spyOn(console, "error").mockImplementation(() => {});
    stockRows = [{ ...inventory[0], unit: "pair" }];
    render(view());
    expect(await screen.findByRole("alert")).toHaveTextContent(
      "Inventory could not be loaded.",
    );
    expect(screen.queryByText("80 pair available")).not.toBeInTheDocument();
  });
  it("preserves all three independent cursor stacks and the original 25-record limits", async () => {
    render(view());
    await ready();
    expect(calls.map((url) => url.pathname).sort()).toEqual([
      "/inventory",
      "/organizations",
      "/requirements",
    ]);
    for (const [name, path] of [
      ["inventory", "/inventory"],
      ["demand", "/requirements"],
      ["organizations", "/organizations"],
    ]) {
      const prior = calls.length;
      await userEvent.click(
        screen.getByRole("button", { name: `Next ${name}` }),
      );
      await waitFor(() =>
        expect(
          screen.getByRole("button", { name: `Next ${name}` }),
        ).toBeDisabled(),
      );
      expect(calls.slice(prior).map((url) => url.pathname)).toEqual([path]);
      expect(calls.at(-1)?.searchParams.get("cursor")).toBe(
        `${path.slice(1)}-next`,
      );
      expect(
        screen.getByRole("button", { name: `Previous ${name}` }),
      ).toBeEnabled();
    }
    for (const name of ["inventory", "demand", "organizations"])
      await userEvent.click(
        screen.getByRole("button", { name: `Previous ${name}` }),
      );
    await ready();
    expect(calls.every((url) => url.searchParams.get("limit") === "25")).toBe(
      true,
    );
    expect(
      calls.every((url) =>
        ["/inventory", "/requirements", "/organizations"].includes(
          url.pathname,
        ),
      ),
    ).toBe(true);
  });
  it("resets stock and demand cursors on category changes while preserving the organization page", async () => {
    const result = render(view());
    await ready();
    for (const name of ["inventory", "demand", "organizations"])
      await userEvent.click(
        screen.getByRole("button", { name: `Next ${name}` }),
      );
    await screen.findByText("No organizations on this page.");
    const prior = calls.length;
    result.rerender(view("SOCKS"));
    await waitFor(() => expect(calls.slice(prior)).toHaveLength(2));
    expect(
      calls
        .slice(prior)
        .every(
          (url) =>
            url.searchParams.get("category") === "SOCKS" &&
            !url.searchParams.has("cursor"),
        ),
    ).toBe(true);
    expect(
      screen.getByRole("button", { name: "Previous organizations" }),
    ).toBeEnabled();
    expect(
      screen.getByRole("button", { name: "Previous inventory" }),
    ).toBeDisabled();
    expect(
      screen.getByRole("button", { name: "Previous demand" }),
    ).toBeDisabled();
  });
  it("uses only returned locations, permits zero coordinates, and blocks synthetic or absent-coordinate directions", async () => {
    const { container } = render(view());
    await ready();
    const links = screen.getAllByRole("link");
    expect(links).toHaveLength(2);
    expect(
      new URL(links[0].getAttribute("href")!).searchParams.get("destination"),
    ).toBe("0,0");
    for (const link of links)
      expect(link).toHaveAttribute("rel", "noopener noreferrer");
    expect(screen.getByText("Synthetic location")).toBeVisible();
    expect(screen.getByText("Coordinates unavailable")).toBeVisible();
    const unavailable = screen
      .getByText("Authorized address unavailable")
      .closest("li")!;
    expect(within(unavailable).queryByRole("link")).not.toBeInTheDocument();
    expect(
      container.querySelector("canvas,.mapboxgl-map,.leaflet-container"),
    ).toBeNull();
    expect(container.textContent).not.toContain("26.9");
  });
  it.each([false, undefined])("denies external directions without authoritative review eligibility %s", async (externalNavigationEligible) => {
    const normal = respond;
    respond = (url) => url.pathname === "/organizations"
      ? ok(organizations.map(org => ({ ...org, externalNavigationEligible })))
      : normal(url);
    render(view());
    await ready();
    expect(screen.getAllByText("Coordinates available")).toHaveLength(3);
    expect(screen.queryByRole("link")).not.toBeInTheDocument();
  });
  it("does not show a previous page total while a cursor request is pending", async () => {
    const normal = respond;
    let finish!: (response: Response) => void;
    respond = (url) =>
      url.pathname === "/inventory" && url.searchParams.has("cursor")
        ? new Promise<Response>((resolve) => {
            finish = resolve;
          })
        : normal(url);
    const { container } = render(view());
    await ready();
    await userEvent.click(
      screen.getByRole("button", { name: "Next inventory" }),
    );
    await screen.findByText("Loading inventory…");
    expect(container.querySelector(".sd-summary-number")).toHaveTextContent(
      "Unavailable",
    );
    expect(container.querySelector(".sd-stock-card")).toBeNull();
    await act(async () => finish(ok([])));
    await screen.findByText(/No inventory on this page. Check/);
    expect(container.querySelector(".sd-summary-number")).toHaveTextContent(
      "0",
    );
  });
});
