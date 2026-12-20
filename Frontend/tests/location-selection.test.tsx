import { useState } from "react";
import { Provider } from "react-redux";
import { MemoryRouter } from "react-router-dom";
import {
  act,
  cleanup,
  fireEvent,
  render,
  screen,
  waitFor,
} from "@testing-library/react";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { store } from "../src/app/store";
import { api } from "../src/services/api";
import { sessionActions } from "../src/features/auth/sessionSlice";
import { OrganizationLocationPicker } from "../src/features/locations/OrganizationLocationPicker";
import type { LocationSelection } from "../src/features/locations/selection-api";
import { AppRoutes } from "../src/app/router";
const { maps, markers } = vi.hoisted(() => ({
  maps: [] as {
    events: Record<string, (event?: unknown) => void>;
    remove: ReturnType<typeof vi.fn>;
    setCenter: ReturnType<typeof vi.fn>;
  }[],
  markers: [] as {
    events: Record<string, () => void>;
    point: { lng: number; lat: number };
    remove: ReturnType<typeof vi.fn>;
  }[],
}));
vi.mock("mapbox-gl", () => ({
  default: {
    Map: class {
      events: Record<string, (event?: unknown) => void> = {};
      remove = vi.fn();
      setCenter = vi.fn();
      constructor() {
        maps.push(this);
      }
      on(event: string, fn: (event?: unknown) => void) {
        this.events[event] = fn;
        return this;
      }
      addControl() {}
      resize() {}
      jumpTo() {}
      getCenter() {
        return { lng: 75.8, lat: 26.9 };
      }
    },
    Marker: class {
      events: Record<string, () => void> = {};
      point = { lng: 0, lat: 0 };
      remove = vi.fn();
      constructor() {
        markers.push(this);
      }
      setLngLat(p: [number, number]) {
        this.point = { lng: p[0], lat: p[1] };
        return this;
      }
      addTo() {
        return this;
      }
      on(e: string, fn: () => void) {
        this.events[e] = fn;
        return this;
      }
      getLngLat() {
        return this.point;
      }
      setDraggable() {
        return this;
      }
    },
    NavigationControl: class {},
  },
}));
vi.mock("aws-amplify/auth", () => ({
  fetchAuthSession: vi.fn(async () => ({
    tokens: {
      accessToken: {
        payload: { sub: "admin-sub" },
        toString: () => "synthetic-token",
      },
    },
  })),
  signIn: vi.fn(),
  confirmSignIn: vi.fn(),
  signOut: vi.fn(),
}));
vi.mock("aws-amplify/utils", () => ({
  Hub: { listen: vi.fn(() => () => {}) },
}));
const profile = {
  userId: "admin-sub",
  campaignId: "winter-demo-2026",
  role: "ADMIN" as const,
  displayName: "Admin",
  active: true,
};
const context = {
  type: "CENTRE" as const,
  locationPrivacy: "PUBLIC" as const,
  confirmPublicDisclosure: true as const,
};
const choice = (
  changes: Partial<LocationSelection> = {},
): LocationSelection => ({
  address: "Reviewed public address, India",
  latitude: 26.9,
  longitude: 75.8,
  featureId: "id-a",
  method: "SEARCH",
  ticket: "synthetic-ticket",
  ...changes,
});
const ok = (data: unknown, status = 200) =>
  new Response(JSON.stringify({ success: true, requestId: "test", data }), {
    status,
    headers: { "content-type": "application/json" },
  });
let requests: Request[];
let read: (request: Request) => Promise<Response>;
beforeEach(() => {
  vi.stubEnv("VITE_MAPBOX_ACCESS_TOKEN", "synthetic-browser-token");
  maps.length = 0;
  markers.length = 0;
  requests = [];
  store.dispatch(api.util.resetApiState());
  store.dispatch(sessionActions.forget({}));
  store.dispatch(
    sessionActions.complete({
      epoch: store.getState().session.epoch,
      status: "authenticated",
      profile,
    }),
  );
  read = async (request) => {
    const path = new URL(request.url).pathname;
    if (path === "/me") return ok(profile);
    if (path === "/locations/config") return ok({ enabled: true });
    if (path === "/locations/suggestions") return ok([choice()]);
    if (path === "/locations/preview-reverse") {
      const body = await request.json();
      return ok([choice({ method: "MAP_MARKER", ...body.point })]);
    }
    if (path === "/organizations" && request.method === "POST")
      return ok({ id: "created-org", version: 1, active: false });
    if (path === "/organizations/created-org")
      return ok({
        id: "created-org",
        type: "CENTRE",
        name: "New centre",
        publicAddress: "Reviewed public address",
        active: false,
        version: 1,
        locationSource: "MAPBOX",
        locationPrivacy: "PUBLIC",
        latitude: 26.9,
        longitude: 75.8,
        createdAt: "2026-12-20T00:00:00.000Z",
        updatedAt: "2026-12-20T00:00:00.000Z",
      });
    if (path === "/users" && request.method === "POST")
      return ok({ operationId: "71399192-0368-4075-af60-cb200911a10d" }, 202);
    if (path === "/users")
      return new Response(
        JSON.stringify({
          success: true,
          requestId: "test",
          data: [],
          meta: { nextCursor: null },
        }),
        { headers: { "content-type": "application/json" } },
      );
    if (path.startsWith("/management-operations/"))
      return ok({
        operationId: "71399192-0368-4075-af60-cb200911a10d",
        stage: "REQUIRES_REVIEW",
        version: 1,
        updatedAt: "2026-12-20T00:00:00.000Z",
        retryAllowed: false,
        reviewRequired: true,
      });
    throw Error("Unexpected synthetic request " + path);
  };
  vi.stubGlobal(
    "fetch",
    vi.fn(async (input: RequestInfo | URL) => {
      const request = input instanceof Request ? input : new Request(input);
      requests.push(request.clone());
      return read(request);
    }),
  );
});
afterEach(async () => {
  cleanup();
  store.dispatch(api.util.resetApiState());
  // Flush RTK's queued batch notification before restoring the clock. Otherwise
  // a discarded fake RAF can suppress store notifications in subsequent tests.
  if (vi.isFakeTimers()) await vi.runOnlyPendingTimersAsync();
  vi.useRealTimers();
  vi.unstubAllGlobals();
  vi.unstubAllEnvs();
});
function Picker() {
  const [value, onChange] = useState<LocationSelection>();
  return (
    <>
      <OrganizationLocationPicker
        context={context}
        value={value}
        onChange={onChange}
      />
      <output aria-label="Confirmed ticket">{value?.ticket ?? "none"}</output>
    </>
  );
}
function mount(page = false, path = "/admin/collection-centres/new") {
  return render(
    <Provider store={store}>
      <MemoryRouter initialEntries={[path]}>
        {page ? <AppRoutes /> : <Picker />}
      </MemoryRouter>
    </Provider>,
  );
}
async function select() {
  fireEvent.change(
    screen.getByRole("combobox", { name: "Search public address in India" }),
    { target: { value: "Public street" } },
  );
  await screen.findByRole("option", { name: "Reviewed public address, India" });
  fireEvent.keyDown(
    screen.getByRole("combobox", { name: "Search public address in India" }),
    { key: "ArrowDown" },
  );
  fireEvent.keyDown(
    screen.getByRole("combobox", { name: "Search public address in India" }),
    { key: "Enter" },
  );
  fireEvent.click(screen.getByRole("button", { name: "Confirm location" }));
}
it("debounces at 450ms and makes no request below three characters", async () => {
  vi.useFakeTimers();
  mount();
  fireEvent.change(screen.getByRole("combobox"), { target: { value: "ab" } });
  await act(() => vi.advanceTimersByTimeAsync(500));
  expect(requests).toHaveLength(0);
  fireEvent.change(screen.getByRole("combobox"), { target: { value: "abc" } });
  await act(() => vi.advanceTimersByTimeAsync(449));
  expect(requests).toHaveLength(0);
  await act(() => vi.advanceTimersByTimeAsync(1));
  expect(requests).toHaveLength(1);
});
it("supports keyboard selection, explicit confirmation, map preview, method switching and clear", async () => {
  mount();
  await select();
  expect(screen.getByLabelText("Confirmed ticket")).toHaveTextContent(
    "synthetic-ticket",
  );
  await waitFor(() =>
    expect(markers[0]!.point).toEqual({ lng: 75.8, lat: 26.9 }),
  );
  fireEvent.click(screen.getByRole("button", { name: "Select on map" }));
  expect(screen.getByLabelText("Confirmed ticket")).toHaveTextContent(
    "synthetic-ticket",
  );
  fireEvent.click(screen.getByRole("button", { name: "Search location" }));
  expect(screen.getByLabelText("Confirmed ticket")).toHaveTextContent(
    "synthetic-ticket",
  );
  fireEvent.change(screen.getByRole("combobox"), {
    target: { value: "Changed address" },
  });
  expect(screen.getByLabelText("Confirmed ticket")).toHaveTextContent("none");
  fireEvent.click(screen.getByRole("button", { name: "Clear location" }));
  expect(screen.getByRole("combobox")).toHaveValue("");
  expect(screen.getByLabelText("Confirmed ticket")).toHaveTextContent("none");
});
it("keeps at most ten accessible suggestions and Escape dismisses them", async () => {
  const previous = read;
  read = async (r) =>
    new URL(r.url).pathname === "/locations/suggestions"
      ? ok(
          Array.from({ length: 10 }, (_, i) =>
            choice({ featureId: `id-${i}`, address: `Address ${i}` }),
          ),
        )
      : previous(r);
  mount();
  fireEvent.change(screen.getByRole("combobox"), {
    target: { value: "Public" },
  });
  await waitFor(() => expect(screen.getAllByRole("option")).toHaveLength(10));
  fireEvent.keyDown(screen.getByRole("combobox"), { key: "ArrowUp" });
  expect(screen.getByRole("option", { name: "Address 9" })).toHaveAttribute(
    "aria-selected",
    "true",
  );
  fireEvent.keyDown(screen.getByRole("combobox"), { key: "Escape" });
  expect(screen.queryByRole("listbox")).not.toBeInTheDocument();
});
it.each(["empty", "failure"])(
  "shows %s lookup state and safe retry",
  async (scene) => {
    const previous = read;
    read = async (r) =>
      new URL(r.url).pathname === "/locations/suggestions"
        ? scene === "empty"
          ? ok([])
          : new Response("{}", { status: 429 })
        : previous(r);
    mount();
    fireEvent.change(screen.getByRole("combobox"), {
      target: { value: "Public" },
    });
    if (scene === "empty")
      expect(await screen.findByText(/No matching address/)).toBeVisible();
    else {
      expect(await screen.findByRole("alert")).toHaveTextContent(
        "lookup failed",
      );
      read = previous;
      fireEvent.click(
        screen.getByRole("button", { name: "Retry location lookup" }),
      );
      expect(await screen.findByRole("option")).toBeVisible();
    }
  },
);
it("ignores stale search responses", async () => {
  let complete!: () => void;
  const previous = read;
  read = async (r) => {
    if (new URL(r.url).pathname === "/locations/suggestions") {
      const body = await r.json();
      if (body.query === "Older street")
        return new Promise((resolve) => {
          complete = () => resolve(ok([choice({ address: "Stale address" })]));
        });
      return ok([choice({ address: "Newer address" })]);
    }
    return previous(r);
  };
  mount();
  fireEvent.change(screen.getByRole("combobox"), {
    target: { value: "Older street" },
  });
  await waitFor(() => expect(complete).toBeTypeOf("function"));
  fireEvent.change(screen.getByRole("combobox"), {
    target: { value: "Newer street" },
  });
  expect(await screen.findByRole("option")).toHaveTextContent("Newer address");
  await act(async () => complete());
  expect(screen.queryByText("Stale address")).not.toBeInTheDocument();
});
it("handles map click, zero coordinates, drag invalidation and debounced reverse lookup", async () => {
  mount();
  await waitFor(() => expect(maps).toHaveLength(1));
  act(() => maps[0]!.events.click!({ lngLat: { lng: 0, lat: 0 } }));
  await screen.findByText("Preview — confirmation required");
  const reverse = requests.filter(
    (r) => new URL(r.url).pathname === "/locations/preview-reverse",
  );
  expect(await reverse[0]!.json()).toMatchObject({
    point: { latitude: 0, longitude: 0 },
  });
  fireEvent.click(screen.getByRole("button", { name: "Confirm location" }));
  expect(screen.getByLabelText("Confirmed ticket")).toHaveTextContent(
    "synthetic-ticket",
  );
  act(() => markers[0]!.events.dragstart!());
  expect(screen.getByLabelText("Confirmed ticket")).toHaveTextContent("none");
  act(() => {
    markers[0]!.point = { lng: 76, lat: 27 };
    markers[0]!.events.dragend!();
  });
  await waitFor(() =>
    expect(
      requests.filter(
        (r) => new URL(r.url).pathname === "/locations/preview-reverse",
      ),
    ).toHaveLength(2),
  );
  expect(
    requests.every((r) => new URL(r.url).pathname.startsWith("/locations/")),
  ).toBe(true);
});
it("cancels stale reverse previews after rapid movement and cleans up maps", async () => {
  const view = mount();
  await waitFor(() => expect(maps).toHaveLength(1));
  act(() => {
    maps[0]!.events.click!({ lngLat: { lng: 75, lat: 25 } });
    maps[0]!.events.click!({ lngLat: { lng: 76, lat: 26 } });
  });
  await screen.findByText("Preview — confirmation required");
  const reverse = requests.filter(
    (r) => new URL(r.url).pathname === "/locations/preview-reverse",
  );
  expect(reverse).toHaveLength(1);
  expect(await reverse[0]!.json()).toMatchObject({
    point: { latitude: 26, longitude: 76 },
  });
  view.unmount();
  expect(maps[0]!.remove).toHaveBeenCalledOnce();
});
it("does not resurrect an old marker when switching from a newly confirmed search selection", async () => {
  mount();
  await waitFor(() => expect(maps).toHaveLength(1));
  act(() => maps[0]!.events.click!({ lngLat: { lng: 0, lat: 0 } }));
  await screen.findByText("Preview — confirmation required");
  fireEvent.click(screen.getByRole("button", { name: "Confirm location" }));
  fireEvent.click(screen.getByRole("button", { name: "Search location" }));
  await select();
  fireEvent.click(screen.getByRole("button", { name: "Select on map" }));
  expect(markers[0]!.point).toEqual({ lng: 75.8, lat: 26.9 });
  expect(screen.getByLabelText("Confirmed ticket")).toHaveTextContent(
    "synthetic-ticket",
  );
  expect(
    screen.getByRole("button", { name: "Confirm location" }),
  ).toBeDisabled();
});
it.each(["/admin/shelters/new", "/admin/collection-centres/new"])(
  "protected organization form %s does not initialize Mapbox or call provider endpoints",
  (path) => {
    mount(true, path);
    expect(screen.getByLabelText("Address")).toBeVisible();
    expect(
      screen.queryByRole("region", { name: "Organization location map" }),
    ).not.toBeInTheDocument();
    expect(maps).toHaveLength(0);
    expect(
      requests.filter((r) => new URL(r.url).pathname.startsWith("/locations")),
    ).toHaveLength(0);
  },
);
it("requires disclosure and confirmed selection, submits only the ticket through the existing organization API", async () => {
  mount(true);
  fireEvent.change(screen.getByLabelText("Name"), {
    target: { value: "New centre" },
  });
  fireEvent.change(screen.getByLabelText("Location privacy"), {
    target: { value: "PUBLIC" },
  });
  fireEvent.change(screen.getByLabelText("Privacy review reason"), {
    target: { value: "Reviewed public address" },
  });
  await waitFor(() =>
    expect(
      store.getState().api.queries['locationConfiguration("admin")']?.status,
    ).toBe("fulfilled"),
  );
  await screen.findByText(/Approve public disclosure before opening/);
  expect(maps).toHaveLength(0);
  fireEvent.click(screen.getByRole("checkbox", { name: /I have reviewed/ }));
  await screen.findByRole("combobox", {
    name: "Search public address in India",
  });
  fireEvent.click(screen.getByRole("button", { name: "Save organization" }));
  expect(await screen.findByRole("alert")).toHaveTextContent(
    "Select and confirm",
  );
  expect(
    requests.filter((r) => new URL(r.url).pathname === "/organizations"),
  ).toHaveLength(0);
  await select();
  fireEvent.click(screen.getByRole("button", { name: "Save organization" }));
  await waitFor(() =>
    expect(
      requests.filter((r) => new URL(r.url).pathname === "/organizations"),
    ).toHaveLength(1),
  );
  const request = requests.find(
    (r) => new URL(r.url).pathname === "/organizations",
  )!;
  expect(await request.json()).toMatchObject({
    location: { mode: "MAPBOX", ticket: "synthetic-ticket", confirmed: true },
  });
  expect(
    requests.some((r) => new URL(r.url).pathname.includes("resolve-permanent")),
  ).toBe(false);
});
it("preserves manager drafts and the invitation key after organization creation and an uncertain provisioning response", async () => {
  let fail = true;
  const previous = read;
  read = async (r) => {
    if (new URL(r.url).pathname === "/users" && r.method === "POST" && fail)
      throw new TypeError("Synthetic timeout");
    return previous(r);
  };
  mount(true);
  fireEvent.change(screen.getByLabelText("Name"), {
    target: { value: "New centre" },
  });
  fireEvent.change(screen.getByLabelText("Address"), {
    target: { value: "Reviewed internal address" },
  });
  fireEvent.change(screen.getByLabelText("Privacy review reason"), {
    target: { value: "Reviewed internally" },
  });
  fireEvent.change(screen.getByLabelText("Manager full name"), {
    target: { value: "New manager" },
  });
  fireEvent.change(screen.getByLabelText("Manager email"), {
    target: { value: "manager@example.test" },
  });
  fireEvent.click(screen.getByRole("button", { name: "Save organization" }));
  await screen.findByText(
    /Organization saved. Manager provisioning has not been confirmed/,
  );
  await screen.findByRole("alert");
  expect(screen.getByLabelText("Manager email")).toHaveValue(
    "manager@example.test",
  );
  const first = requests.find(
    (r) => new URL(r.url).pathname === "/users" && r.method === "POST",
  )!;
  fail = false;
  fireEvent.click(
    screen.getByRole("button", { name: "Retry manager invitation" }),
  );
  await waitFor(() =>
    expect(
      requests.filter(
        (r) => new URL(r.url).pathname === "/users" && r.method === "POST",
      ),
    ).toHaveLength(2),
  );
  const second = requests.filter(
    (r) => new URL(r.url).pathname === "/users" && r.method === "POST",
  )[1]!;
  expect(second.headers.get("Idempotency-Key")).toBe(
    first.headers.get("Idempotency-Key"),
  );
  expect(
    requests.filter(
      (r) =>
        new URL(r.url).pathname === "/organizations" && r.method === "POST",
    ),
  ).toHaveLength(1);
});
