import { Provider } from "react-redux";
import { MemoryRouter } from "react-router-dom";
import {
  cleanup,
  fireEvent,
  render,
  screen,
  within,
  waitFor,
} from "@testing-library/react";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { store } from "../src/app/store";
import { AppRoutes } from "../src/app/router";
import { sessionActions } from "../src/features/auth/sessionSlice";
import { api } from "../src/services/api";
import { analyticsSchema, type Analytics } from "../src/features/analytics/api";
import {
  createReport,
  csvCell,
  reportNames,
} from "../src/features/analytics/export";
import fixture from "./fixtures/analytics.json";
import emptyFixture from "./fixtures/analytics-empty.json";
vi.mock("aws-amplify/auth", () => ({
  fetchAuthSession: vi.fn(async () => ({
    tokens: {
      accessToken: {
        payload: { sub: "admin-sub" },
        toString: () => "synthetic-token",
      },
    },
  })),
  signOut: vi.fn(),
}));
vi.mock("aws-amplify/utils", () => ({
  Hub: { listen: vi.fn(() => () => {}) },
}));
let report: Analytics, requests: Request[], status: number, hold: boolean;
beforeEach(() => {
  report = analyticsSchema.parse(structuredClone(fixture));
  requests = [];
  status = 200;
  hold = false;
  store.dispatch(api.util.resetApiState());
  store.dispatch(sessionActions.forget({}));
  store.dispatch(
    sessionActions.complete({
      epoch: store.getState().session.epoch,
      status: "authenticated",
      profile: {
        userId: "admin-sub",
        role: "ADMIN",
        campaignId: "winter-demo-2026",
        displayName: "Synthetic administrator",
        active: true,
      },
    }),
  );
  vi.stubGlobal(
    "fetch",
    vi.fn(async (input: RequestInfo | URL) => {
      const request = input instanceof Request ? input : new Request(input);
      requests.push(request.clone());
      if (hold) return new Promise<Response>(() => {});
      const period =
        new URL(request.url).searchParams.get("period") ?? "campaign";
      return new Response(
        JSON.stringify({
          success: status === 200,
          data: { ...report, period: { ...report.period, key: period } },
          requestId: "synthetic-analytics",
        }),
        { status, headers: { "Content-Type": "application/json" } },
      );
    }),
  );
});
afterEach(() => {
  cleanup();
  store.dispatch(api.util.resetApiState());
  vi.unstubAllGlobals();
});
const mount = () =>
  render(
    <Provider store={store}>
      <MemoryRouter initialEntries={["/admin/analytics"]}>
        <AppRoutes />
      </MemoryRouter>
    </Provider>,
  );
it("renders the ADMIN navigation, authorized endpoint and campaign KPI values", async () => {
  mount();
  await screen.findByText("Campaign receipts");
  expect(
    screen.getByRole("navigation").querySelector('a[href="/admin/analytics"]'),
  ).toHaveAttribute("aria-current", "page");
  expect(
    within(screen.getByRole("region", { name: "Campaign impact" })).getByText(
      "20",
    ),
  ).toBeInTheDocument();
  expect(requests[0]?.method).toBe("GET");
  expect(new URL(requests[0]!.url).pathname).toBe("/analytics/overview");
  expect(requests[0]?.headers.get("Authorization")).toBe(
    "Bearer synthetic-token",
  );
});
it("renders actual chart values and centre, shelter and volunteer reporting tables", async () => {
  mount();
  await screen.findByText("Campaign receipts");
  expect(screen.getByRole("img", { name: /Daily actual/ })).toBeInTheDocument();
  expect(
    within(
      screen.getByRole("table", { name: "Collection centre performance" }),
    ).getByText("20"),
  ).toBeInTheDocument();
  expect(
    within(
      screen.getByRole("table", { name: "Shelter performance" }),
    ).getByText("50%"),
  ).toBeInTheDocument();
  expect(
    within(
      screen.getByRole("table", { name: "Volunteer contributions" }),
    ).getByText("Inactive"),
  ).toBeInTheDocument();
});
it("changes period with an API request and preserves campaign snapshot scope", async () => {
  mount();
  await screen.findByText("Campaign receipts");
  fireEvent.change(screen.getByLabelText("Activity period"), {
    target: { value: "7d" },
  });
  await waitFor(() =>
    expect(requests.some((r) => r.url.includes("period=7d"))).toBe(true),
  );
  await screen.findByText(/Last 7 UTC calendar/);
  expect(
    screen.getByText(/other metrics are current or campaign-wide/),
  ).toBeInTheDocument();
});
it("refreshes on demand and disables repeated refresh during retrieval", async () => {
  mount();
  await screen.findByText("Campaign receipts");
  hold = true;
  fireEvent.click(screen.getByRole("button", { name: "Refresh" }));
  await waitFor(() => expect(requests.length).toBe(2));
  expect(screen.getByRole("button", { name: "Refreshing…" })).toBeDisabled();
});
it("renders the loading state without artificial values", async () => {
  hold = true;
  mount();
  expect(await screen.findByRole("status")).toHaveTextContent(
    "Loading campaign analytics",
  );
  expect(screen.queryByText("Campaign receipts")).not.toBeInTheDocument();
});
it("renders a retryable error without claiming zero totals", async () => {
  status = 503;
  mount();
  expect(await screen.findByRole("alert")).toHaveTextContent(
    "Analytics could not be loaded",
  );
  expect(screen.getByRole("button", { name: "Retry analytics" })).toBeEnabled();
  expect(screen.queryByText("Campaign receipts")).not.toBeInTheDocument();
});
it("rejects invalid response data", async () => {
  report.inventory.available = -1;
  mount();
  expect(await screen.findByRole("alert")).toHaveTextContent(
    "Analytics could not be loaded",
  );
});
it("shows honest empty and unavailable states", async () => {
  report.trends.days = [];
  report.centres = [];
  report.shelters = [];
  report.volunteerContributions = [];
  report.requirements.records = 0;
  report.deliveries.records = 0;
  report.inventory.received = 0;
  report.requirements.fulfillmentPercent = null;
  mount();
  await screen.findByText("Campaign receipts");
  expect(
    screen.getByText("No historical trend data for this period."),
  ).toBeInTheDocument();
  expect(
    screen.getByText("No deliveries have been recorded."),
  ).toBeInTheDocument();
  expect(screen.getAllByText(/Unavailable/).length).toBeGreaterThan(0);
});
it("keeps category breakdown filters separate from the campaign KPIs and resets them", async () => {
  mount();
  await screen.findByText("Campaign receipts");
  fireEvent.change(screen.getByLabelText("Category"), {
    target: { value: "SOCKS" },
  });
  expect(
    screen.getByRole("heading", {
      name: "Shelter requirement fulfillment: Socks",
    }),
  ).toBeInTheDocument();
  expect(screen.getByText("Campaign receipts")).toBeInTheDocument();
  fireEvent.click(screen.getByRole("button", { name: "Reset filters" }));
  expect(screen.getByLabelText("Category")).toHaveValue("");
});
it("does not expose analytics to other roles", async () => {
  store.dispatch(
    sessionActions.complete({
      epoch: store.getState().session.epoch,
      status: "authenticated",
      profile: {
        userId: "donor-a",
        role: "DONOR",
        campaignId: "winter-demo-2026",
        displayName: "Donor",
        active: true,
      },
    }),
  );
  mount();
  await waitFor(() =>
    expect(screen.queryByText("Campaign receipts")).not.toBeInTheDocument(),
  );
  expect(
    requests.filter((r) => r.url.includes("/analytics/overview")),
  ).toHaveLength(0);
});
it.each(Object.keys(reportNames) as (keyof typeof reportNames)[])(
  "exports %s with metadata, scope and no private account/location fields",
  (kind) => {
    const csv = createReport(report, kind);
    expect(csv.startsWith("\uFEFF")).toBe(true);
    expect(csv).toContain(reportNames[kind]);
    expect(csv).toContain("UTC");
    expect(csv).toContain("Reporting scope");
    expect(csv).not.toContain("userPoolId");
    expect(csv).not.toContain("latitude");
  },
);
it.each(["=SUM(A1)", "+cmd", "-cmd", "@SUM(A1)", "  =cmd", "\t=cmd", "\ncmd"])(
  "neutralizes spreadsheet formula input %j",
  (input) => {
    expect(csvCell(input)).toBe("\"'" + input + '"');
  },
);
it("escapes commas, quotes and line breaks correctly", () => {
  expect(csvCell('Centre, "North"\nBranch')).toBe(
    '"Centre, ""North""\nBranch"',
  );
  expect(csvCell(null)).toBe('"Unavailable"');
  expect(csvCell(1234)).toBe('"1234"');
});
it("downloads the selected CSV using the authorized report snapshot", async () => {
  const create = vi.fn((blob: Blob) => {
      expect(blob).toBeInstanceOf(Blob);
      return "blob:synthetic-export";
    }),
    revoke = vi.fn();
  Object.defineProperty(URL, "createObjectURL", {
    value: create,
    configurable: true,
  });
  Object.defineProperty(URL, "revokeObjectURL", {
    value: revoke,
    configurable: true,
  });
  const click = vi
    .spyOn(HTMLAnchorElement.prototype, "click")
    .mockImplementation(() => {});
  mount();
  await screen.findByText("Campaign receipts");
  fireEvent.change(screen.getByLabelText("Report type"), {
    target: { value: "volunteers" },
  });
  fireEvent.click(screen.getByRole("button", { name: "Download report" }));
  expect(create).toHaveBeenCalledOnce();
  expect(create.mock.calls[0]?.[0]).toBeInstanceOf(Blob);
  expect(click).toHaveBeenCalledOnce();
  expect(document.querySelector("a[download]")).toBeNull();
});

it("presents API-backed KPIs with semantic identities and icons", async () => {
  mount();
  await screen.findByText("Campaign receipts");
  const impact = screen.getByRole("region", { name: "Campaign impact" });
  for (const [label, tone] of [
    ["Actual items received", "amber"],
    ["Verified items delivered", "success"],
    ["Requirement fulfillment", "blue"],
    ["Available inventory", "navy"],
    ["Active volunteers", "blue"],
    ["Ongoing deliveries", "amber"],
    ["Critical unmet requirements", "critical"],
    ["Unresolved discrepancies", "amber"],
  ]) {
    const card = within(impact).getByText(label!).closest("section")!;
    expect(card).toHaveAttribute("data-tone", tone);
    expect(card.querySelector("svg")).not.toBeNull();
  }
});
it("keeps zero-issue KPIs neutral and distinguishes healthy attention links", async () => {
  report.requirements.critical = 0;
  report.deliveries.unresolved = 0;
  report.attention.forEach((row) => {
    if (["critical", "discrepancy", "verification"].includes(row.kind))
      row.count = 0;
  });
  mount();
  await screen.findByText("Campaign receipts");
  const impact = screen.getByRole("region", { name: "Campaign impact" });
  expect(
    within(impact).getByText("Critical unmet requirements").closest("section"),
  ).toHaveAttribute("data-tone", "muted");
  expect(
    within(impact).getByText("Unresolved discrepancies").closest("section"),
  ).toHaveAttribute("data-tone", "muted");
  expect(
    screen.getByRole("link", { name: /Critical unmet requirements/ }),
  ).toHaveAttribute("data-tone", "success");
});
it("uses critical, pending and informational attention colors without changing destinations", async () => {
  mount();
  await screen.findByText("Campaign receipts");
  expect(
    screen.getByRole("link", { name: /Critical unmet requirements/ }),
  ).toHaveAttribute("data-tone", "critical");
  const pending = screen.getByRole("link", {
    name: /Deliveries awaiting shelter verification/,
  });
  expect(pending).toHaveAttribute("data-tone", "amber");
  expect(pending).toHaveAttribute("href", "/admin/allocations");
  expect(
    screen.getByRole("link", { name: /Available items for distribution/ }),
  ).toHaveAttribute("data-tone", "blue");
});
it("shows a keyboard trend tooltip with both exact quantities and units", async () => {
  mount();
  await screen.findByText("Campaign receipts");
  const legend = document.querySelector(
    ".analytics-trend figcaption",
  ) as HTMLElement;
  expect(within(legend).getByText("Actual received")).toBeInTheDocument();
  expect(within(legend).getByText("Verified delivered")).toBeInTheDocument();
  const point = document.querySelector(".analytics-trend-point")!;
  fireEvent.focus(point);
  const tooltip = await screen.findByRole("tooltip"),
    day = report.trends.days[0]!;
  expect(tooltip).toHaveTextContent(day.date);
  expect(tooltip).toHaveTextContent("Actual received");
  expect(tooltip).toHaveTextContent("Verified delivered");
  expect(tooltip).toHaveTextContent("clothing units");
  expect(point).toHaveAttribute("aria-describedby", tooltip.id);
  fireEvent.keyDown(point, { key: "Escape" });
  expect(screen.queryByRole("tooltip")).not.toBeInTheDocument();
});
it("retains six inventory states and their exact accounting visualization", async () => {
  mount();
  await screen.findByText("Campaign receipts");
  expect(
    screen.getByRole("img", { name: /Inventory disposition/ }),
  ).toHaveAccessibleName(
    /Available 10, Reserved 1, In transit 2, Delivered 5, Unaccounted 1, Written off 1/,
  );
  expect(
    document.querySelectorAll(".analytics-inventory-stack > [data-state]"),
  ).toHaveLength(6);
  expect(
    document.querySelector(
      '.analytics-inventory-stack [data-state="Available"]',
    ),
  ).toHaveStyle({ width: "50%" });
});
it("distinguishes delivery states and groups accounting and duration metrics", async () => {
  mount();
  await screen.findByText("Campaign receipts");
  expect(document.querySelectorAll(".analytics-state-bar")).toHaveLength(6);
  expect(
    document.querySelector('.analytics-state-bar[data-state="VERIFIED"]'),
  ).toHaveAttribute("data-tone", "success");
  expect(
    document.querySelector('.analytics-state-bar[data-state="CANCELLED"]'),
  ).toHaveAttribute("data-tone", "muted");
  expect(
    document.querySelector('.analytics-state-bar[data-state="IN_TRANSIT"]'),
  ).toHaveAttribute("data-tone", "navy");
  expect(
    screen.getByRole("heading", { name: /Quantity accounting/ }),
  ).toBeInTheDocument();
  expect(
    screen.getByRole("heading", { name: /Verified delivery durations/ }),
  ).toBeInTheDocument();
});
it("places the two approved subsections in one full-width container with three delivery groups", async () => {
  mount();
  await screen.findByText("Campaign receipts");
  const inventory = screen.getByRole("region", {
    name: "Current inventory distribution",
  });
  const delivery = screen.getByRole("region", { name: "Delivery performance" });
  expect(inventory.parentElement).toBe(delivery.parentElement);
  expect(inventory.parentElement).toHaveClass("analytics-inventory-delivery");
  expect(
    delivery.querySelectorAll(".analytics-performance-grid > section"),
  ).toHaveLength(3);
  expect(
    within(delivery).getByRole("region", {
      name: "Delivery states & completion",
    }),
  ).toBeVisible();
  expect(
    within(delivery).getByRole("region", { name: /Quantity accounting/ }),
  ).toBeVisible();
  expect(
    within(delivery).getByRole("region", {
      name: /Verified delivery durations/,
    }),
  ).toBeVisible();
});
it("shows API received, available and delivered totals without treating dispatched stock as verified", async () => {
  mount();
  await screen.findByText("Campaign receipts");
  const totals = document.querySelector(".analytics-inventory-totals")!;
  expect([...totals.querySelectorAll("dd")].map((e) => e.textContent)).toEqual([
    "20 units",
    "10 units",
    "5 units",
  ]);
  const accounting = screen.getByRole("region", {
    name: /Quantity accounting/,
  });
  expect(
    within(accounting).getByText("Actual dispatched").nextElementSibling,
  ).toHaveTextContent("10");
  const details = screen.getByText("Inventory by category").closest("details")!;
  expect(details).not.toHaveAttribute("open");
  fireEvent.click(within(details).getByText("Inventory by category"));
  expect(details).toHaveAttribute("open");
  expect(within(details).getAllByRole("columnheader")).toHaveLength(8);
});
it("retains honest empty inventory, no deliveries and unavailable duration samples in the new layout", async () => {
  report = analyticsSchema.parse(structuredClone(emptyFixture));
  mount();
  await screen.findByText("Campaign receipts");
  expect(
    screen.getByText("No inventory quantities have been recorded."),
  ).toBeVisible();
  expect(
    [...document.querySelectorAll(".analytics-inventory-totals dd")].map(
      (e) => e.textContent,
    ),
  ).toEqual(["0 units", "0 units", "0 units"]);
  expect(screen.getByText("No deliveries have been recorded.")).toBeVisible();
  expect(
    document.querySelector(".analytics-delivery-headline strong"),
  ).toHaveTextContent("Unavailable");
  expect(
    [...document.querySelectorAll(".analytics-duration-list dd")].map(
      (e) => e.textContent,
    ),
  ).toEqual(["Unavailable", "Unavailable", "Unavailable"]);
  expect(document.querySelector(".analytics-inventory-stack")).toBeNull();
});
it.each([0, 3])(
  "retains %s discrepancies with zero-safe semantic status",
  async (count) => {
    report.deliveries.unresolved = count;
    report.deliveries.resolved = count;
    mount();
    await screen.findByText("Campaign receipts");
    const values = document.querySelectorAll(
      ".analytics-discrepancy-line strong",
    );
    expect(values[0]).toHaveTextContent(String(count));
    expect(values[1]).toHaveTextContent(String(count));
    expect(values[0]).toHaveAttribute(
      "data-tone",
      count ? "critical" : "muted",
    );
    expect(values[1]).toHaveAttribute("data-tone", count ? "success" : "muted");
  },
);
it("preserves unavailable duration counts separately from valid zero-minute samples", async () => {
  report.deliveries.duration = { minutes: null, samples: 0, unavailable: 7 };
  report.deliveries.pickupToArrival = {
    minutes: 0,
    samples: 2,
    unavailable: 1,
  };
  mount();
  await screen.findByText("Campaign receipts");
  const rows = document.querySelectorAll(".analytics-duration-list > div");
  expect(rows[0]).toHaveTextContent("0 samples · 7 unavailable");
  expect(rows[0].querySelector("dd")).toHaveTextContent("Unavailable");
  expect(rows[1]).toHaveTextContent("2 samples · 1 unavailable");
  expect(rows[1].querySelector("dd")).toHaveTextContent("0 min");
});
it("keeps large API quantities readable without compacting or changing values", async () => {
  report.inventory.available = 9000000000000;
  report.inventory.received = 9000000000010;
  report.deliveries.allocated = 9000000000000;
  mount();
  await screen.findByText("Campaign receipts");
  expect(
    document.querySelector(".analytics-inventory-totals"),
  ).toHaveTextContent("90,00,00,00,00,010");
  expect(document.querySelector(".analytics-metric-grid")).toHaveTextContent(
    "90,00,00,00,00,000",
  );
});
it("shows uncapped verified and overcommitted quantities beside target-based progress", async () => {
  Object.assign(report.requirementCategories[0]!, {
    requested: 10,
    fulfilled: 18,
    creditedFulfilled: 10,
    committed: 4,
    overcommitted: 12,
    fulfillmentPercent: 100,
  });
  mount();
  await screen.findByText("Campaign receipts");
  const progress = screen.getByRole("progressbar", {
    name: "Blankets current requirement fulfillment",
  });
  expect(progress).toHaveAttribute("aria-valuenow", "100");
  const category = progress.closest(".analytics-requirement")!;
  expect(within(category as HTMLElement).getByText("18")).toBeInTheDocument();
  expect(category).toHaveTextContent("Overcommitted: 12 units");
  expect(category).toHaveTextContent(
    "Verified total exceeds the current requested target",
  );
});
it("keeps organization links and status labels with readable mobile column labels", async () => {
  mount();
  await screen.findByText("Campaign receipts");
  const table = screen.getByRole("table", {
    name: "Collection centre performance",
  });
  expect(
    within(table).getByRole("link", { name: /Synthetic centre-a/ }),
  ).toHaveAttribute("href", "/admin/collection-centres/centre-a");
  expect(table.querySelector('td[data-label="Received"]')).toHaveTextContent(
    "20",
  );
  expect(within(table).getByText("Active")).toHaveAttribute(
    "data-tone",
    "success",
  );
  expect(
    within(
      screen.getByRole("table", { name: "Volunteer contributions" }),
    ).getByText("Inactive"),
  ).toHaveAttribute("data-tone", "muted");
});
it("retains warnings and distinguishes complete source retrieval from unavailable history", async () => {
  report.quality.warnings = [
    "Synthetic history timing warning retained for review.",
  ];
  report.trends.available = false;
  report.trends.missingVerificationTimestamps = 1;
  mount();
  await screen.findByText("Campaign receipts");
  expect(screen.getByText("Source pages complete")).toBeInTheDocument();
  expect(
    screen.getByText("Historical verification dates unavailable"),
  ).toBeInTheDocument();
  expect(screen.getByText(report.quality.warnings[0]!)).toBeInTheDocument();
  expect(document.getElementById("data-quality")).toHaveAttribute(
    "data-tone",
    "amber",
  );
  expect(
    within(screen.getByLabelText("Report type")).getAllByRole("option"),
  ).toHaveLength(6);
});
it("distinguishes unmet priorities and keeps zero-needs priority indicators neutral", async () => {
  report.priorities.find((row) => row.priority === "HIGH")!.outstanding = 2;
  mount();
  await screen.findByText("Campaign receipts");
  const priorities = screen.getByRole("table", {
    name: "Requirement priorities",
  });
  expect(within(priorities).getByText("Critical")).toHaveAttribute(
    "data-tone",
    "critical",
  );
  expect(within(priorities).getByText("High")).toHaveAttribute(
    "data-tone",
    "amber",
  );
  expect(within(priorities).getByText("Normal")).toHaveAttribute(
    "data-tone",
    "muted",
  );
});
