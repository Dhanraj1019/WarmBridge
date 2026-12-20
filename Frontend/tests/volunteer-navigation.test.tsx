import { Provider } from "react-redux";
import { cleanup, render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { fetchAuthSession } from "aws-amplify/auth";
import { store } from "../src/app/store";
import { sessionActions } from "../src/features/auth/sessionSlice";
import { deliveriesApi } from "../src/features/deliveries/api";
import { VolunteerNavigation } from "../src/features/volunteer/VolunteerNavigation";
import {
  deliveryDirectionsUrl,
  locationSchema,
} from "../src/features/locations/location";
import type { DeliveryDto } from "../src/features/deliveries/contracts";
vi.mock("aws-amplify/auth", () => ({ fetchAuthSession: vi.fn() }));
const point = {
  id: "centre-a",
  name: "Synthetic fixture",
  publicAddress: "1 Road & Lane #2",
  latitude: 0,
  longitude: 0,
  externalNavigationEligible: true,
};
const row: DeliveryDto = {
  id: "delivery-a",
  centreId: point.id,
  shelterId: "shelter-a",
  requirementId: "req-a",
  category: "JACKET",
  unit: "jacket",
  quantity: 10,
  state: "ASSIGNED",
  volunteerId: "volunteer-a",
  version: 1,
  createdAt: "2026-12-18T00:00:00.000Z",
  updatedAt: "2026-12-18T00:00:00.000Z",
  centre: point,
  shelter: { ...point, id: "shelter-a", latitude: 28, longitude: 77 },
};
const renderButton = (delivery = row) =>
  render(
    <Provider store={store}>
      <VolunteerNavigation row={delivery} />
    </Provider>,
  );
let fresh: unknown;
let status: number;
const replace = vi.fn(),
  close = vi.fn();
beforeEach(() => {
  fresh = row;
  status = 200;
  vi.mocked(fetchAuthSession).mockResolvedValue({
    tokens: {
      accessToken: {
        payload: { sub: "volunteer-a" },
        toString: () => "fake-token",
      },
    },
  } as never);
  store.dispatch(
    sessionActions.complete({
      epoch: store.getState().session.epoch,
      status: "authenticated",
      profile: {
        userId: "volunteer-a",
        displayName: "Reviewer",
        role: "VOLUNTEER",
        campaignId: "winter-demo-2026",
        active: true,
      },
    }),
  );
  vi.stubGlobal(
    "fetch",
    vi.fn(
      async () =>
        new Response(
          JSON.stringify({ success: true, requestId: "r", data: fresh }),
          { status, headers: { "content-type": "application/json" } },
        ),
    ),
  );
  replace.mockReset();
  close.mockReset();
  vi.spyOn(window, "open").mockReturnValue({
    opener: window,
    document: document.implementation.createHTMLDocument("Checking navigation"),
    closed: false,
    location: { replace },
    close,
  } as unknown as Window);
});
afterEach(() => {
  cleanup();
  store.dispatch(deliveriesApi.util.resetApiState());
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
});
describe("authoritative two-location navigation", () => {
  it("constructs fixed-host encoded driving URLs without identifiers or credentials", () => {
    const url = new URL(deliveryDirectionsUrl(point, row.shelter!)!);
    expect(url.origin + url.pathname).toBe("https://www.google.com/maps/dir/");
    expect(Object.fromEntries(url.searchParams)).toEqual({
      api: "1",
      origin: "0,0",
      destination: "28,77",
      travelmode: "driving",
      dir_action: "navigate",
    });
    expect(url.href).not.toMatch(/token|volunteer|delivery|centre-a|shelter-a/);
  });
  it("uses encoded authorized address fallback only when coordinates are absent", () => {
    const address = { ...point, latitude: undefined, longitude: undefined };
    const url = new URL(deliveryDirectionsUrl(address, address)!);
    expect(url.searchParams.get("origin")).toBe(point.publicAddress);
    expect(url.searchParams.has("Lane #2")).toBe(false);
  });
  it.each([
    { latitude: NaN },
    { latitude: 91 },
    { longitude: Infinity },
    { longitude: -181 },
    { longitude: undefined },
  ])("rejects malformed coordinates %j", (change) => {
    expect(
      deliveryDirectionsUrl({ ...point, ...change }, point),
    ).toBeUndefined();
  });
  it.each([
    [true, false],
    [false, true],
    [false, false],
    [undefined, true],
    [true, undefined],
  ])(
    "requires explicit eligibility on BOTH endpoints %s/%s",
    (source, destination) => {
      expect(
        deliveryDirectionsUrl(
          { ...point, externalNavigationEligible: source },
          { ...point, externalNavigationEligible: destination },
        ),
      ).toBeUndefined();
    },
  );
  it("keeps legacy responses valid but navigation unavailable; rejects non-boolean flags", () => {
    expect(
      locationSchema.safeParse({
        ...point,
        externalNavigationEligible: undefined,
      }).success,
    ).toBe(true);
    expect(
      locationSchema.safeParse({ ...point, externalNavigationEligible: "true" })
        .success,
    ).toBe(false);
  });
  it.each(["ASSIGNED", "IN_TRANSIT", "AWAITING_VERIFICATION"] as const)(
    "shows navigation for owned %s deliveries",
    (state) => {
      renderButton({ ...row, state });
      expect(
        screen.getByRole("button", { name: "Navigate with Google Maps" }),
      ).toBeVisible();
    },
  );
  it.each([
    { state: "AVAILABLE" as const, volunteerId: undefined },
    { state: "VERIFIED" as const },
    { state: "CANCELLED" as const },
    { volunteerId: "another" },
    { centre: undefined },
    { shelter: { ...row.shelter!, externalNavigationEligible: false } },
  ])(
    "hides for unauthorized, unclaimed or ineligible deliveries %j",
    (change) => {
      renderButton({ ...row, ...change });
      expect(screen.queryByRole("button")).not.toBeInTheDocument();
    },
  );
  it("opens a new tab only with freshly reauthorized locations", async () => {
    fresh = { ...row, shelter: { ...row.shelter!, latitude: 29 } };
    renderButton();
    await userEvent.click(screen.getByRole("button"));
    await waitFor(() => expect(replace).toHaveBeenCalledTimes(1));
    expect(
      new URL(replace.mock.calls[0][0]).searchParams.get("destination"),
    ).toBe("29,77");
    expect(window.open).toHaveBeenCalledWith("about:blank", "_blank");
  });
  it.each(["release", "ownership", "privacy", "denied"])(
    "blocks a stale button after %s changes",
    async (change) => {
      fresh =
        change === "release"
          ? {
              ...row,
              state: "AVAILABLE",
              volunteerId: undefined,
              centre: undefined,
              shelter: undefined,
            }
          : change === "ownership"
            ? { ...row, volunteerId: "other" }
            : {
                ...row,
                shelter: { ...row.shelter!, externalNavigationEligible: false },
              };
      if (change === "denied") status = 403;
      renderButton();
      await userEvent.click(screen.getByRole("button"));
      await waitFor(() => expect(close).toHaveBeenCalled());
      expect(replace).not.toHaveBeenCalled();
    },
  );
  it("removes the button after confirmed release and restores it after confirmed claim", () => {
    const view = renderButton();
    view.rerender(
      <Provider store={store}>
        <VolunteerNavigation
          row={{ ...row, state: "AVAILABLE", volunteerId: undefined }}
        />
      </Provider>,
    );
    expect(screen.queryByRole("button")).not.toBeInTheDocument();
    view.rerender(
      <Provider store={store}>
        <VolunteerNavigation row={row} />
      </Provider>,
    );
    expect(screen.getByRole("button")).toBeVisible();
  });
});
