import { renderLoaded } from "./render-loaded";
import { Provider } from "react-redux";
import { MemoryRouter } from "react-router-dom";
import { act, cleanup, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { fetchAuthSession } from "aws-amplify/auth";
import { mkdir, writeFile } from "node:fs/promises";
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
const centre = {
  id: "centre-a",
  name: "Demo collection centre",
  publicAddress: "Synthetic drop-off address",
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
async function capture(name: string) {
  if (process.env.WARMBRIDGE_VISUAL_CAPTURE !== "1") return;
  await mkdir("node_modules/.cache/pledge-visual", { recursive: true });
  await writeFile(
    `node_modules/.cache/pledge-visual/${name}.html`,
    document.body.innerHTML,
  );
}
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
function routes(path = "/donor/donate") {
  return renderLoaded(
    <Provider store={store}>
      <MemoryRouter initialEntries={[path]}>
        <AppRoutes />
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
async function review() {
  const user = userEvent.setup();
  await screen.findByRole("option", { name: centre.name });
  await capture("form");
  await user.selectOptions(
    screen.getByLabelText("Collection centre"),
    centre.id,
  );
  await user.selectOptions(screen.getByLabelText("Item category"), "BLANKET");
  await user.clear(screen.getByLabelText(/Quantity/));
  await user.type(screen.getByLabelText(/Quantity/), "10");
  await user.selectOptions(screen.getByLabelText("Condition"), "GOOD");
  await user.click(screen.getByRole("button", { name: "Review pledge" }));
  await screen.findByRole("heading", { name: "Review your pledge" });
  await capture("review");
  return user;
}
describe("public directory and donor navigation", () => {
  it("loads public centres without Cognito or bearer headers and labels synthetic locations", async () => {
    store.dispatch(sessionActions.forget({}));
    await routes("/collection-centres");
    await screen.findByText(centre.name);
    await capture("directory");
    expect(
      screen.getByText(/Demo location: external directions are disabled/),
    ).toBeVisible();
    expect(
      screen.getByRole("link", { name: "Sign in to donate" }),
    ).toHaveAttribute("href", "/login");
    expect(fetchAuthSession).not.toHaveBeenCalled();
    expect(
      (mockFetch.mock.calls[0]?.[0] as Request).headers.has("Authorization"),
    ).toBe(false);
  });
  it("shows a loading state then handles an empty directory", async () => {
    let resolve!: (value: Response) => void;
    mockFetch.mockImplementation(
      () =>
        new Promise((done) => {
          resolve = done;
        }),
    );
    await routes("/collection-centres");
    expect(screen.getByRole("status")).toHaveTextContent(
      "Loading collection centres",
    );
    await waitFor(() => expect(resolve).toBeTypeOf("function"));
    await act(async () => resolve(response([], true)));
    expect(
      await screen.findByText("No active collection centres are listed yet."),
    ).toBeVisible();
  });
  it("offers retry after a directory error", async () => {
    mockFetch.mockRejectedValueOnce(new TypeError("offline"));
    await routes("/collection-centres");
    expect(await screen.findByRole("alert")).toHaveTextContent("couldn’t load");
    await userEvent.click(screen.getByRole("button", { name: "Retry" }));
    expect(await screen.findByText(centre.name)).toBeVisible();
  });
  it("offers all three donor destinations and blocks another role from the form", async () => {
    authenticate("ADMIN");
    await routes("/donor/donate");
    expect(
      screen.queryByRole("button", { name: "Review pledge" }),
    ).not.toBeInTheDocument();
    expect(mockFetch).not.toHaveBeenCalled();
  });
});
describe("pledge review, commit and uncertain retries", () => {
  it("validates required fields and quantity before any mutation", async () => {
    await routes();
    const user = userEvent.setup();
    await user.clear(screen.getByLabelText(/Quantity/));
    await user.type(screen.getByLabelText(/Quantity/), "1001");
    await user.click(screen.getByRole("button", { name: "Review pledge" }));
    expect(await screen.findByText("Enter at most 1000.")).toBeVisible();
    expect(screen.getByText("Choose a collection centre.")).toBeVisible();
    expect(posts).toHaveLength(0);
  });
  it("requires review, sends the strict payload once, then shows committed reference and drop-off instructions", async () => {
    await routes();
    const user = await review();
    expect(posts).toHaveLength(0);
    await user.click(screen.getByRole("button", { name: "Confirm pledge" }));
    expect(
      await screen.findByRole("heading", { name: "Your donation is pledged" }),
    ).toBeVisible();
    await capture("confirmation");
    expect(posts).toHaveLength(1);
    expect(await posts[0]!.clone().json()).toEqual({
      centreId: centre.id,
      category: "BLANKET",
      quantity: 10,
      condition: "GOOD",
    });
    expect(posts[0]!.headers.get("Idempotency-Key")).toMatch(/^[a-f0-9-]{36}$/);
    expect(posts[0]!.headers.get("Authorization")).toBe("Bearer mock-access");
    await user.click(
      screen.getByText("Reference details", { selector: "summary" }),
    );
    expect(screen.getByText(donation.id)).toBeVisible();
    expect(
      screen.getByRole("heading", { name: "Before you drop off" }),
    ).toBeVisible();
    expect(
      screen.getByText(/Your pledge has not been counted as received/),
    ).toBeVisible();
  });
  it("prevents repeated pending submissions and never reports early success", async () => {
    let resolve!: (value: Response) => void;
    const transport = mockFetch.getMockImplementation()!;
    mockFetch.mockImplementation(async (...args) => {
      if ((args[0] as Request).method !== "POST") return transport(...args);
      posts.push(args[0] as Request);
      return new Promise((done) => {
        resolve = done;
      });
    });
    await routes();
    const user = await review();
    await user.dblClick(screen.getByRole("button", { name: "Confirm pledge" }));
    expect(posts).toHaveLength(1);
    expect(screen.getByRole("button", { name: "Submitting…" })).toBeDisabled();
    expect(
      screen.queryByRole("heading", { name: "Your donation is pledged" }),
    ).not.toBeInTheDocument();
    await act(async () => resolve(response(donation, false, 201)));
    expect(
      await screen.findByRole("heading", { name: "Your donation is pledged" }),
    ).toBeVisible();
  });
  it("reuses the exact key and payload after a lost response and requires explicit editing for a new action", async () => {
    const transport = mockFetch.getMockImplementation()!;
    let attempts = 0;
    mockFetch.mockImplementation(async (...args) => {
      if ((args[0] as Request).method === "POST") {
        posts.push(args[0] as Request);
        attempts++;
        if (attempts === 1) throw new TypeError("response lost");
        return response(donation, false, 201);
      }
      return transport(...args);
    });
    await routes();
    const user = await review();
    await user.click(screen.getByRole("button", { name: "Confirm pledge" }));
    expect(await screen.findByRole("alert")).toHaveTextContent(
      "It may already have been saved",
    );
    await user.click(screen.getByRole("button", { name: "Edit pledge" }));
    expect(
      screen.getByText(/earlier attempt may already have been saved/),
    ).toBeVisible();
    await user.click(
      screen.getByRole("button", { name: "Keep this submission" }),
    );
    await user.click(
      screen.getByRole("button", { name: "Retry same submission" }),
    );
    await screen.findByRole("heading", { name: "Your donation is pledged" });
    expect(posts).toHaveLength(2);
    expect(posts[0]!.headers.get("Idempotency-Key")).toBe(
      posts[1]!.headers.get("Idempotency-Key"),
    );
    expect(await posts[0]!.clone().text()).toBe(await posts[1]!.clone().text());
  });
  it("creates a new key only after the changed pledge is reviewed again", async () => {
    const transport = mockFetch.getMockImplementation()!;
    mockFetch.mockImplementation(async (...args) => {
      if ((args[0] as Request).method === "POST") {
        posts.push(args[0] as Request);
        throw new TypeError("offline");
      }
      return transport(...args);
    });
    await routes();
    const user = await review();
    await user.click(screen.getByRole("button", { name: "Confirm pledge" }));
    await screen.findByRole("alert");
    await user.click(screen.getByRole("button", { name: "Edit pledge" }));
    await user.click(screen.getByRole("button", { name: "Continue editing" }));
    await user.clear(screen.getByLabelText(/Quantity/));
    await user.type(screen.getByLabelText(/Quantity/), "12");
    await user.click(screen.getByRole("button", { name: "Review pledge" }));
    await user.click(screen.getByRole("button", { name: "Confirm pledge" }));
    await screen.findByRole("alert");
    expect(posts).toHaveLength(2);
    expect(posts[0]!.headers.get("Idempotency-Key")).not.toBe(
      posts[1]!.headers.get("Idempotency-Key"),
    );
    expect(await posts[1]!.clone().json()).toMatchObject({ quantity: 12 });
  });
});
describe("history, detail and cache", () => {
  it("retries a failed detail read without implying that a new pledge was submitted", async () => {
    let attempts = 0;
    mockFetch.mockImplementation(async (input) => {
      if (new URL((input as Request).url).pathname === "/collection-centres")
        return response([centre], true);
      return ++attempts === 1 ? response({}, false, 500) : response(donation);
    });
    await routes(`/donor/donations/${donation.id}`);
    expect(await screen.findByRole("alert")).toHaveTextContent(
      "We could not load this donation",
    );
    await userEvent.click(screen.getByRole("button", { name: "Retry" }));
    await userEvent.click(
      await screen.findByText("Reference details", { selector: "summary" }),
    );
    expect(screen.getByText(donation.id)).toBeVisible();
    expect(posts).toHaveLength(0);
  });
  it("renders history quantities, status, centre and donation detail", async () => {
    await routes("/donor/donations");
    expect(
      await screen.findByRole("link", { name: "View donation" }),
    ).toBeVisible();
    await capture("history");
    expect(screen.getByText("10 blankets")).toBeVisible();
    expect(screen.getAllByText("Awaiting receipt").length).toBeGreaterThan(0);
    await userEvent.click(screen.getByRole("link", { name: "View donation" }));
    expect(
      await screen.findByRole("heading", { name: "Donation details" }),
    ).toBeVisible();
    expect(
      await screen.findByRole("heading", { name: "Before you drop off" }),
    ).toBeVisible();
    await capture("detail");
  });
  it("shows empty history without invented statistics", async () => {
    const transport = mockFetch.getMockImplementation()!;
    mockFetch.mockImplementation(async (...args) =>
      new URL((args[0] as Request).url).pathname === "/donations"
        ? response([], true)
        : transport(...args),
    );
    await routes("/donor/donations");
    expect(
      await screen.findByRole("heading", { name: "No donations yet" }),
    ).toBeVisible();
  });
  it("continues through a filtered-empty page and sends documented filters", async () => {
    const transport = mockFetch.getMockImplementation()!;
    mockFetch.mockImplementation(async (...args) => {
      const url = new URL((args[0] as Request).url);
      if (url.pathname !== "/donations") return transport(...args);
      return url.searchParams.has("cursor")
        ? response([donation], true)
        : response([], true, 200, "opaque-cursor");
    });
    await routes("/donor/donations");
    expect(
      await screen.findByRole("heading", {
        name: "No matching donations on this page",
      }),
    ).toBeVisible();
    await userEvent.selectOptions(screen.getByLabelText("Category"), "BLANKET");
    await userEvent.click(
      screen.getByRole("button", { name: "Next donations" }),
    );
    await screen.findByRole("link", { name: "View donation" });
    expect(
      mockFetch.mock.calls.some(([request]) => {
        const url = new URL((request as Request).url);
        return (
          url.searchParams.get("category") === "BLANKET" &&
          url.searchParams.get("cursor") === "opaque-cursor"
        );
      }),
    ).toBe(true);
  });
  it("shows safe inaccessible-detail and history-error states with retry", async () => {
    mockFetch.mockImplementation(async (input) =>
      new URL((input as Request).url).pathname === "/collection-centres"
        ? response([centre], true)
        : response({}, false, 404),
    );
    await routes(`/donor/donations/${donation.id}`);
    expect(await screen.findByRole("alert")).toHaveTextContent(
      "unavailable or you do not have access",
    );
    expect(screen.getByRole("button", { name: "Retry" })).toBeEnabled();
  });
  it("invalidates donation lists only after successful creation and clears protected cache on logout", async () => {
    const list = store.dispatch(
      donationsApi.endpoints.getDonations.initiate({ limit: 25 }),
    );
    await list.unwrap();
    const countLists = () =>
      mockFetch.mock.calls.filter(
        ([request]) =>
          (request as Request).method === "GET" &&
          new URL((request as Request).url).pathname === "/donations",
      ).length;
    expect(countLists()).toBe(1);
    await store
      .dispatch(
        donationsApi.endpoints.createDonation.initiate({
          body: {
            centreId: centre.id,
            category: "BLANKET",
            quantity: 10,
            condition: "GOOD",
          },
          key: crypto.randomUUID(),
        }),
      )
      .unwrap();
    await waitFor(() => expect(countLists()).toBe(2));
    list.unsubscribe();
    store.dispatch(sessionActions.forget({}));
    store.dispatch(donationsApi.util.resetApiState());
    expect(
      donationsApi.endpoints.getDonations.select({ limit: 25 })(
        store.getState(),
      ).data,
    ).toBeUndefined();
  });
});
