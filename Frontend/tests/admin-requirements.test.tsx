import { Provider } from "react-redux";
import { MemoryRouter } from "react-router-dom";
import {
  cleanup,
  render,
  screen,
  within,
  waitFor,
} from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { store } from "../src/app/store";
import { AppRoutes } from "../src/app/router";
import { api } from "../src/services/api";
import { sessionActions } from "../src/features/auth/sessionSlice";
import {
  adminRequirement,
  adminRequirements,
  adminShelter,
} from "./fixtures/admin-requirements";
import type { RequirementDto } from "../src/features/requirements/contracts";

vi.mock("aws-amplify/auth", () => ({
  fetchAuthSession: vi.fn(async () => ({
    tokens: {
      accessToken: {
        payload: { sub: "admin-sub" },
        toString: () => "synthetic-local-token",
      },
    },
  })),
  signOut: vi.fn(),
}));
vi.mock("aws-amplify/utils", () => ({
  Hub: { listen: vi.fn(() => () => {}) },
}));
const profile = {
  userId: "admin-sub",
  role: "ADMIN" as const,
  campaignId: "winter-demo-2026",
  displayName: "Administrator",
  active: true,
};
const ok = (data: unknown, list = false, cursor: string | null = null) =>
  new Response(
    JSON.stringify({
      success: true,
      data,
      requestId: "local-test",
      ...(list ? { meta: { nextCursor: cursor } } : {}),
    }),
    { headers: { "content-type": "application/json" } },
  );
let rows: RequirementDto[], calls: URL[], missingName: boolean;
const mount = () =>
  render(
    <Provider store={store}>
      <MemoryRouter initialEntries={["/admin/requirements"]}>
        <AppRoutes />
      </MemoryRouter>
    </Provider>,
  );
const card = () =>
  screen.getByRole("heading", { name: "Blankets" }).closest("section")!;
beforeEach(() => {
  store.dispatch(sessionActions.forget({}));
  store.dispatch(api.util.resetApiState());
  store.dispatch(
    sessionActions.complete({
      epoch: store.getState().session.epoch,
      status: "authenticated",
      profile,
    }),
  );
  rows = [adminRequirement()];
  calls = [];
  missingName = false;
  vi.stubGlobal(
    "fetch",
    vi.fn(async (input: Request) => {
      expect(input.method).toBe("GET");
      const url = new URL(input.url);
      calls.push(url);
      if (url.pathname === "/me") return ok(profile);
      if (url.pathname === "/organizations/shelter-a")
        return missingName
          ? new Response("{}", { status: 404 })
          : ok(adminShelter);
      if (url.pathname === "/requirements")
        return ok(
          url.searchParams.has("cursor") ? [] : rows,
          true,
          url.searchParams.has("cursor") ? null : "opaque-next",
        );
      if (url.pathname.startsWith("/requirements/")) return ok(rows[0]);
      throw Error(`Unexpected test request ${url.pathname}`);
    }),
  );
});
afterEach(() => {
  cleanup();
  store.dispatch(api.util.resetApiState());
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});
it("renders the administrator-only compact card with actual shelter name and three unit-aware metrics", async () => {
  mount();
  await screen.findByText(adminShelter.name);
  const row = card();
  expect(row).toHaveClass("admin-requirement-card");
  expect(within(row).getByText("Critical")).toBeVisible();
  expect(within(row).getByText("Partially fulfilled")).toBeVisible();
  for (const [label, value] of [
    ["Target quantity", "100blankets"],
    ["Active allocation", "30blankets"],
    ["Verified delivery", "20blankets"],
  ])
    expect(within(row).getByText(label).nextElementSibling).toHaveTextContent(
      value,
    );
  expect(
    within(row).getByText("Remaining to deliver").nextElementSibling,
  ).toHaveTextContent("80 blankets");
  expect(
    within(row).getByText("Unallocated need").nextElementSibling,
  ).toHaveTextContent("50 blankets");
  expect(
    screen.queryByText(adminShelter.publicAddress),
  ).not.toBeInTheDocument();
});
it("uses only verified delivery for partial progress, with accurate accessible values", async () => {
  mount();
  const progress = await screen.findByRole("progressbar");
  expect(progress).toHaveAttribute("aria-valuenow", "20");
  expect(progress).toHaveAttribute(
    "aria-valuetext",
    expect.stringContaining("20% verified"),
  );
  expect(progress.closest(".ar-progress")).toHaveAttribute(
    "data-progress",
    "partial",
  );
  expect(progress.firstElementChild).toHaveStyle({ width: "20%" });
});
it("keeps fully allocated but unverified requirements open with neutral zero progress", async () => {
  rows = [adminRequirement({ deliveredQty: 0, activeAllocatedQty: 100 })];
  mount();
  const progress = await screen.findByRole("progressbar");
  expect(
    screen.getByText("Open", { selector: ".ar-badges span" }),
  ).toBeVisible();
  expect(progress).toHaveAttribute("aria-valuenow", "0");
  expect(progress.closest(".ar-progress")).toHaveAttribute(
    "data-progress",
    "zero",
  );
  expect(card().querySelector(".ar-remaining")).toHaveTextContent(
    "100 blankets",
  );
  expect(card().querySelector(".ar-remaining")).toHaveTextContent("0 blankets");
});
it("marks actual full fulfillment green", async () => {
  rows = [adminRequirement({ deliveredQty: 100, activeAllocatedQty: 0 })];
  mount();
  const progress = await screen.findByRole("progressbar");
  expect(progress.closest(".ar-progress")).toHaveAttribute(
    "data-progress",
    "fulfilled",
  );
  expect(progress).toHaveAttribute("aria-valuenow", "100");
  expect(
    screen.getByText("Fulfilled", { selector: ".ar-badges span" }),
  ).toBeVisible();
});
it("caps the visual bar while retaining overdelivery, its actual percentage and overcommitment", async () => {
  rows = [adminRequirement({ deliveredQty: 125, activeAllocatedQty: 10 })];
  mount();
  const progress = await screen.findByRole("progressbar");
  expect(progress).toHaveAttribute("aria-valuenow", "100");
  expect(progress).toHaveAttribute(
    "aria-valuetext",
    expect.stringContaining("125% verified"),
  );
  expect(screen.getByText("125%")).toBeVisible();
  expect(
    screen.getByText("Verified delivery").nextElementSibling,
  ).toHaveTextContent("125blankets");
  expect(screen.getByRole("status")).toHaveTextContent(
    "Overcommitted: 35 blankets.",
  );
  expect(screen.getByText(/Above current target/)).toBeVisible();
});
it("does not round partial fulfillment up to 100 percent", async () => {
  rows = [
    adminRequirement({
      requestedQty: 999,
      deliveredQty: 998,
      activeAllocatedQty: 0,
    }),
  ];
  mount();
  await screen.findByRole("progressbar");
  expect(screen.getByText("99.8%")).toBeVisible();
  expect(screen.queryByText("100%")).not.toBeInTheDocument();
});
it("preserves withdrawn status and historical quantities without inventing a percentage for zero target", async () => {
  rows = [
    adminRequirement({
      requestedQty: 0,
      deliveredQty: 25,
      activeAllocatedQty: 10,
    }),
  ];
  mount();
  const progress = await screen.findByRole("progressbar");
  expect(
    screen.getByText("Withdrawn", { selector: ".ar-badges span" }),
  ).toBeVisible();
  expect(progress).not.toHaveAttribute("aria-valuenow");
  expect(progress.closest(".ar-progress")).toHaveAttribute(
    "data-progress",
    "zero",
  );
  expect(screen.getByText("Unavailable")).toBeVisible();
  expect(screen.getByText(/No current target; historical/)).toBeVisible();
});
it("distinguishes critical, high and normal badges and formats pairs and large actual quantities", async () => {
  rows = adminRequirements;
  mount();
  await screen.findAllByText(adminShelter.name);
  expect(screen.getByText("Critical")).toHaveClass("text-error");
  expect(screen.getByText("High")).toHaveClass("text-warning");
  expect(screen.getAllByText("Normal")[0]).toHaveClass("text-neutral");
  const socks = screen
    .getByRole("heading", { name: "Socks" })
    .closest("section")!;
  expect(socks).toHaveTextContent("100pairs");
  expect(
    calls.filter((url) => url.pathname === "/organizations/shelter-a"),
  ).toHaveLength(1);
});
it("formats larger actual quantities and preserves pair units without capping verified totals", async () => {
  rows = [
    adminRequirement({
      category: "SOCKS",
      unit: "pair",
      requestedQty: 1000,
      deliveredQty: 1250,
      activeAllocatedQty: 0,
    }),
  ];
  mount();
  await screen.findByRole("progressbar");
  expect(
    screen.getByText("Verified delivery").nextElementSibling,
  ).toHaveTextContent("1,250pairs");
  expect(screen.getByText("125%")).toBeVisible();
  expect(screen.getByRole("status")).toHaveTextContent(
    "Overcommitted: 250 pairs.",
  );
});
it("retains collapsible full references, version and the original view navigation", async () => {
  mount();
  await screen.findByRole("progressbar");
  const row = card(),
    details = row.querySelector("details")!;
  expect(details).not.toHaveAttribute("open");
  await userEvent.click(within(row).getByText("Reference details"));
  expect(details).toHaveAttribute("open");
  expect(within(details).getByText("requirement-a")).toBeVisible();
  expect(within(details).getByText("shelter-a")).toBeVisible();
  expect(within(row).getByText("Version 2")).toBeVisible();
  expect(row.querySelector("time")).toHaveAttribute(
    "dateTime",
    rows[0].updatedAt,
  );
  const link = within(row).getByRole("link", { name: "View requirement" });
  expect(link).toHaveAttribute("href", "/admin/requirements/requirement-a");
  await userEvent.click(link);
  await screen.findByRole("heading", { name: "Requirement details" });
  expect(
    screen.queryByRole("link", { name: "Edit requirement" }),
  ).not.toBeInTheDocument();
});
it("handles unavailable shelter names and absent optional reason without empty headers or invented data", async () => {
  missingName = true;
  mount();
  await screen.findByRole("progressbar");
  await waitFor(() =>
    expect(
      calls.some((url) => url.pathname === "/organizations/shelter-a"),
    ).toBe(true),
  );
  expect(screen.getByText("Shelter shelter-a")).toBeVisible();
  expect(screen.queryByText("undefined")).not.toBeInTheDocument();
});
it("preserves category/status parameters, independent cursor history, refresh and empty continuation", async () => {
  mount();
  await screen.findByRole("progressbar");
  await userEvent.click(
    screen.getByRole("button", { name: "Next requirements" }),
  );
  await screen.findByText("No requirements on this page");
  expect(
    calls.some(
      (url) =>
        url.pathname === "/requirements" &&
        url.searchParams.get("cursor") === "opaque-next" &&
        url.searchParams.get("limit") === "25",
    ),
  ).toBe(true);
  expect(
    screen.getByRole("button", { name: "Next requirements" }),
  ).toBeDisabled();
  await userEvent.selectOptions(screen.getByLabelText("Category"), "SOCKS");
  await screen.findByRole("progressbar");
  await userEvent.selectOptions(screen.getByLabelText("Status"), "OPEN");
  await waitFor(() =>
    expect(
      calls.some(
        (url) =>
          url.pathname === "/requirements" &&
          url.searchParams.get("category") === "SOCKS" &&
          url.searchParams.get("status") === "OPEN" &&
          !url.searchParams.has("cursor"),
      ),
    ).toBe(true),
  );
  expect(
    screen.getByRole("button", { name: "Previous requirements" }),
  ).toBeDisabled();
  const before = calls.filter((url) => url.pathname === "/requirements").length;
  await userEvent.click(
    screen.getByRole("button", { name: "Refresh requirements" }),
  );
  await waitFor(() =>
    expect(
      calls.filter((url) => url.pathname === "/requirements"),
    ).toHaveLength(before + 1),
  );
});
