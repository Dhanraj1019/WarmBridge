import { Provider } from "react-redux";
import { MemoryRouter } from "react-router-dom";
import {
  cleanup,
  render,
  screen,
  waitFor,
  within,
} from "@testing-library/react";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { fetchAuthSession } from "aws-amplify/auth";
import { store } from "../src/app/store";
import { sessionActions } from "../src/features/auth/sessionSlice";
import { requirementsApi } from "../src/features/requirements/api";
import { requirementQuantities } from "../src/features/requirements/contracts";
import {
  IncomingDeliveryCard,
  LinkedIncomingDeliveryCard,
} from "../src/features/shelter/IncomingDeliveryCard";
import {
  incomingDelivery,
  incomingRows,
  incomingTime,
} from "./fixtures/shelter-incoming";
import { stateLabels } from "../src/features/allocations/contracts";
import type { DeliveryDto } from "../src/features/deliveries/contracts";

vi.mock("aws-amplify/auth", () => ({ fetchAuthSession: vi.fn() }));
const profile = {
  userId: "priority-user",
  role: "SHELTER_MANAGER" as const,
  organizationId: "shelter-a",
  campaignId: "winter-demo-2026",
  displayName: "Shelter manager",
  active: true,
};
const requirement = (id = "requirement-a", urgency = "HIGH") => {
  const r = {
    id,
    shelterId: "shelter-a",
    category: "JACKET",
    unit: "jacket",
    requestedQty: 100,
    activeAllocatedQty: 50,
    deliveredQty: 0,
    urgency,
    version: 1,
    updatedAt: incomingTime,
  };
  return { ...r, ...requirementQuantities(r) };
};
const ok = (data: unknown) =>
  new Response(
    JSON.stringify({ success: true, requestId: "synthetic", data }),
    { headers: { "content-type": "application/json" } },
  );
let paths: string[];
let read: (id: string) => Response | Promise<Response>;
beforeEach(() => {
  store.dispatch(sessionActions.forget({}));
  store.dispatch(requirementsApi.util.resetApiState());
  store.dispatch(
    sessionActions.complete({
      epoch: store.getState().session.epoch,
      status: "authenticated",
      profile,
    }),
  );
  paths = [];
  read = (id) => ok(requirement(id));
  vi.mocked(fetchAuthSession).mockResolvedValue({
    tokens: {
      accessToken: {
        payload: { sub: profile.userId },
        toString: () => "synthetic-token",
      },
    },
  } as Awaited<ReturnType<typeof fetchAuthSession>>);
  vi.stubGlobal(
    "fetch",
    vi.fn<typeof fetch>().mockImplementation(async (input) => {
      const request =
        input instanceof Request ? input : new Request(String(input));
      expect(request.method).toBe("GET");
      const path = new URL(request.url).pathname;
      paths.push(path);
      if (path === "/me") return ok(profile);
      if (path.startsWith("/requirements/"))
        return read(decodeURIComponent(path.slice("/requirements/".length)));
      throw Error(`Unexpected request ${path}`);
    }),
  );
});
afterEach(() => {
  cleanup();
  store.dispatch(requirementsApi.util.resetApiState());
  vi.unstubAllGlobals();
});
function mount(rows: DeliveryDto[] = [incomingDelivery()]) {
  return render(
    <Provider store={store}>
      <MemoryRouter>
        {rows.map((row) => (
          <LinkedIncomingDeliveryCard key={row.id} row={row} />
        ))}
      </MemoryRouter>
    </Provider>,
  );
}
it.each(["CRITICAL", "HIGH", "NORMAL"] as const)(
  "loads authoritative %s priority by exact requirement ID",
  async (urgency) => {
    read = (id) => ok(requirement(id, urgency));
    mount();
    expect(
      await screen.findByText(
        `${urgency[0]}${urgency.slice(1).toLowerCase()} priority`,
      ),
    ).toBeVisible();
    expect(paths).toEqual(["/requirements/requirement-a"]);
  },
);
it("associates multiple requirements for the same shelter and category by ID and deduplicates shared IDs", async () => {
  read = (id) =>
    ok(requirement(id, id === "requirement-a" ? "CRITICAL" : "NORMAL"));
  mount([
    incomingDelivery(),
    incomingDelivery({ id: "second", requirementId: "requirement-b" }),
    incomingDelivery({ id: "shared" }),
  ]);
  await waitFor(() =>
    expect(screen.getAllByText("Critical priority")).toHaveLength(2),
  );
  const cards = screen.getAllByRole("article");
  expect(within(cards[1]).getByText("Normal priority")).toBeVisible();
  expect(paths.sort()).toEqual([
    "/requirements/requirement-a",
    "/requirements/requirement-b",
  ]);
});
it.each([
  ["missing priority", { urgency: undefined }],
  ["invalid priority", { urgency: "URGENT" }],
  ["different shelter", { shelterId: "private-other-shelter" }],
  ["different requirement ID", { id: "requirement-b" }],
  ["incompatible category", { category: "SOCKS", unit: "pair" }],
] as const)(
  "shows neutral fallback for %s without exposing requirement data",
  async (_label, changes) => {
    read = (id) => ok({ ...requirement(id, "CRITICAL"), ...changes });
    mount();
    await waitFor(() =>
      expect(
        store.getState().api.queries['getRequirement("requirement-a")']?.status,
      ).toMatch(/fulfilled|rejected/),
    );
    expect(screen.getByText("Priority unavailable")).toHaveClass(
      "bg-neutral-bg",
    );
    expect(screen.queryByText("Critical priority")).not.toBeInTheDocument();
    expect(screen.queryByText("private-other-shelter")).not.toBeInTheDocument();
  },
);
it.each([403, 404, 503])(
  "preserves the card and neutral priority after HTTP %s",
  async (status) => {
    read = () =>
      new Response(
        JSON.stringify({
          success: false,
          requestId: "synthetic",
          error: {
            code: status === 403 ? "FORBIDDEN" : "NOT_FOUND",
            message: "Unavailable",
          },
        }),
        { status, headers: { "content-type": "application/json" } },
      );
    mount();
    await waitFor(() =>
      expect(
        store.getState().api.queries['getRequirement("requirement-a")']?.status,
      ).toBe("rejected"),
    );
    expect(screen.getByText("Priority unavailable")).toBeVisible();
    expect(screen.getByRole("link", { name: "View delivery" })).toBeVisible();
    expect(store.getState().session.status).toBe("authenticated");
  },
);
it.each(["", "   "])(
  "skips missing requirement association %j",
  async (requirementId) => {
    mount([incomingDelivery({ requirementId })]);
    expect(screen.getByText("Priority unavailable")).toBeVisible();
    expect(paths).toEqual([]);
  },
);
it("does not request another shelter's requirement", () => {
  mount([incomingDelivery({ shelterId: "other-shelter" })]);
  expect(screen.getByText("Priority unavailable")).toBeVisible();
  expect(paths).toEqual([]);
});
it("shows unavailable while loading, then uses the confirmed priority", async () => {
  let complete!: (r: Response) => void;
  read = () =>
    new Promise((resolve) => {
      complete = resolve;
    });
  mount();
  expect(screen.getByText("Priority unavailable")).toBeVisible();
  await waitFor(() => expect(complete).toBeTypeOf("function"));
  complete(ok(requirement()));
  expect(await screen.findByText("High priority")).toBeVisible();
});
it("does not retain the previous priority when the delivery association changes", async () => {
  const view = mount();
  expect(await screen.findByText("High priority")).toBeVisible();
  read = () => new Response("{}", { status: 404 });
  view.rerender(
    <Provider store={store}>
      <MemoryRouter>
        <LinkedIncomingDeliveryCard
          row={incomingDelivery({ requirementId: "missing" })}
        />
      </MemoryRouter>
    </Provider>,
  );
  await waitFor(() => expect(paths).toContain("/requirements/missing"));
  expect(screen.getByText("Priority unavailable")).toBeVisible();
  expect(screen.queryByText("High priority")).not.toBeInTheDocument();
});
it.each(
  incomingRows
    .filter(
      (r, i, all) => all.findIndex((other) => other.state === r.state) === i,
    )
    .flatMap((row) =>
      (["CRITICAL", "HIGH", "NORMAL"] as const).map((priority) => ({
        row,
        priority,
      })),
    ),
)(
  "keeps independent priority and $row.state badges for $priority",
  ({ row, priority }) => {
    render(
      <MemoryRouter>
        <IncomingDeliveryCard row={row} priority={priority} />
      </MemoryRouter>,
    );
    const header = screen.getByRole("article").querySelector("header")!;
    expect(within(header).getByText(stateLabels[row.state])).toBeVisible();
    const badge = within(header).getByText(
      `${priority[0]}${priority.slice(1).toLowerCase()} priority`,
    );
    expect(badge).toHaveClass(
      priority === "CRITICAL"
        ? "bg-error-bg"
        : priority === "HIGH"
          ? "bg-warning-bg"
          : "bg-info-bg",
    );
  },
);
