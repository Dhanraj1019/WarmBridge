import { StrictMode } from "react";
import { act, cleanup, render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { MapPanel, type Connection } from "../src/features/maps/MapPanel";
import { getMapConfig } from "../src/features/maps/config";
import {
  connectionFeatures,
  mapboxCoordinates,
  nextOverlappingConnection,
  schematicPositions,
} from "../src/features/maps/geometry";
import type { MapLocation } from "../src/features/maps/location";
import { deliveryStates } from "../src/features/allocations/contracts";

type Listener = (event: unknown) => void;
interface FakeMap {
  handlers: Map<string, Set<Listener>>;
  options: Record<string, unknown>;
  data: ReturnType<typeof connectionFeatures>;
  layers: { id: string; paint: Record<string, unknown> }[];
  removed: boolean;
  resize: ReturnType<typeof vi.fn>;
  fitBounds: ReturnType<typeof vi.fn>;
  easeTo: ReturnType<typeof vi.fn>;
  remove: ReturnType<typeof vi.fn>;
  hits: { properties: { deliveryId: string } }[];
  emit: (name: string, event?: unknown) => void;
}
const sdk = vi.hoisted(() => ({
  maps: [] as FakeMap[],
  points: [] as [number, number][],
  popups: [] as HTMLElement[],
  supported: vi.fn(() => true),
  throwOnCreate: false,
  resize: [] as (() => void)[],
}));
vi.mock("mapbox-gl", () => {
  class MapMock {
    handlers = new Map<string, Set<Listener>>();
    data = connectionFeatures([], []);
    layers: FakeMap["layers"] = [];
    removed = false;
    hits: FakeMap["hits"] = [];
    resize = vi.fn();
    fitBounds = vi.fn();
    easeTo = vi.fn();
    options: Record<string, unknown>;
    remove = vi.fn(() => {
      this.removed = true;
      (this.options.container as HTMLElement).replaceChildren();
    });
    constructor(options: Record<string, unknown>) {
      if (sdk.throwOnCreate) throw Error("WebGL context unavailable");
      this.options = options;
      sdk.maps.push(this);
    }
    on(name: string, callback: Listener) {
      this.handlers.set(
        name,
        new Set([...(this.handlers.get(name) ?? []), callback]),
      );
    }
    off(name: string, callback: Listener) {
      this.handlers.get(name)?.delete(callback);
    }
    emit(name: string, event: unknown = {}) {
      this.handlers.get(name)?.forEach((callback) => callback(event));
    }
    getBounds() {
      return { contains: () => true };
    }
    addControl() {}
    addSource(_id: string, source: { data: FakeMap["data"] }) {
      this.data = source.data;
    }
    getSource() {
      return {
        setData: (data: FakeMap["data"]) => {
          this.data = data;
        },
      };
    }
    addLayer(layer: FakeMap["layers"][number]) {
      this.layers.push(layer);
    }
    queryRenderedFeatures() {
      return this.hits;
    }
  }
  class Popup {
    element: HTMLElement = document.createElement("div");
    setDOMContent(element: HTMLElement) {
      this.element = element;
      sdk.popups.push(element);
      return this;
    }
  }
  class Marker {
    element: HTMLButtonElement;
    popup?: Popup;
    constructor({ element }: { element: HTMLButtonElement }) {
      this.element = element;
    }
    setLngLat(point: [number, number]) {
      sdk.points.push(point);
      return this;
    }
    setPopup(popup: Popup) {
      this.popup = popup;
      return this;
    }
    getPopup() {
      return this.popup;
    }
    addTo(map: MapMock) {
      (map.options.container as HTMLElement).append(this.element);
      return this;
    }
    remove() {
      this.element.remove();
    }
  }
  class LngLatBounds {
    points: [number, number][];
    constructor(start: [number, number], end: [number, number]) {
      this.points = [start, end];
    }
    extend(point: [number, number]) {
      this.points.push(point);
      return this;
    }
  }
  return {
    default: {
      Map: MapMock,
      Marker,
      Popup,
      LngLatBounds,
      NavigationControl: class {},
      supported: sdk.supported,
    },
  };
});
const centre: MapLocation = {
  id: "centre-a",
  type: "CENTRE",
  name: "Demo centre",
  publicAddress: "Synthetic collection location",
  latitude: 26.9124,
  longitude: 75.7873,
};
const shelter: MapLocation = {
  id: "shelter-a",
  type: "SHELTER",
  name: "Demo shelter",
  publicAddress: "Synthetic shelter location",
  latitude: 26.9304,
  longitude: 75.8073,
};
const locations = [centre, shelter];
const connections: Connection[] = [
  {
    id: "delivery-a",
    sourceId: centre.id,
    destinationId: shelter.id,
    state: "ASSIGNED",
  },
  {
    id: "delivery-b",
    sourceId: centre.id,
    destinationId: shelter.id,
    state: "IN_TRANSIT",
  },
];
function panel(extra: Partial<React.ComponentProps<typeof MapPanel>> = {}) {
  return (
    <MapPanel
      title="Test map"
      campaignId="winter-demo-2026"
      locations={locations}
      connections={connections}
      {...extra}
    />
  );
}
async function open() {
  await userEvent.click(screen.getByRole("button", { name: "Show test map" }));
}
async function loaded() {
  await waitFor(() => expect(sdk.maps.length).toBeGreaterThan(0));
  const map = sdk.maps.at(-1)!;
  act(() => map.emit("load"));
  return map;
}
beforeEach(() => {
  sdk.maps = [];
  sdk.points = [];
  sdk.popups = [];
  sdk.resize = [];
  sdk.throwOnCreate = false;
  sdk.supported.mockReturnValue(true);
  vi.stubEnv("VITE_MAPBOX_ACCESS_TOKEN", "pk.unit-test.signature");
  vi.stubGlobal(
    "fetch",
    vi.fn(() => {
      throw Error("Unit tests must not contact providers");
    }),
  );
  vi.stubGlobal(
    "ResizeObserver",
    class {
      constructor(callback: () => void) {
        sdk.resize.push(callback);
      }
      observe() {}
      disconnect() {}
    },
  );
});
afterEach(() => {
  cleanup();
  vi.unstubAllEnvs();
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

describe("Mapbox configuration", () => {
  it("accepts a public browser token without accepting arbitrary provider URLs", () => {
    expect(getMapConfig("pk.public-test.signature")).toEqual({
      accessToken: "pk.public-test.signature",
    });
  });
  it.each([
    undefined,
    null,
    "",
    "sk.secret.signature",
    "pk.incomplete",
    "pk.with space.signature",
    "https://token.test",
    "pk.a.b.c",
    42,
  ])("rejects inappropriate configuration %s", (token) => {
    expect(getMapConfig(token === undefined ? null : token)).toBeUndefined();
  });
  it.each(["", "sk.private.signature", "invalid"])(
    "uses a local fallback for configuration %s",
    async (token) => {
      vi.stubEnv("VITE_MAPBOX_ACCESS_TOKEN", token);
      render(panel());
      await open();
      expect(
        await screen.findByLabelText("Local schematic connection view"),
      ).toBeVisible();
      expect(sdk.maps).toHaveLength(0);
      expect(fetch).not.toHaveBeenCalled();
      expect(screen.getByText(/Mapbox unavailable/)).toBeVisible();
    },
  );
});
describe("coordinate conversion and stable connection identity", () => {
  it.each([
    [0, 0],
    [90, 180],
    [-90, -180],
    [26.9124, 75.7873],
  ])(
    "converts latitude %s longitude %s in the correct order",
    (latitude, longitude) => {
      expect(mapboxCoordinates({ ...centre, latitude, longitude })).toEqual([
        longitude,
        latitude,
      ]);
    },
  );
  it.each([
    { latitude: undefined },
    { longitude: undefined },
    { latitude: 91 },
    { longitude: 181 },
    { latitude: NaN },
    { longitude: Infinity },
    { latitude: null as unknown as number },
  ])("rejects invalid coordinates %j", (changes) => {
    expect(mapboxCoordinates({ ...centre, ...changes })).toBeUndefined();
  });
  it("retains separate overlapping GeoJSON features and selected emphasis", () => {
    const data = connectionFeatures(locations, connections, "delivery-b");
    expect(data.features.map((row) => row.id)).toEqual([
      "delivery-a",
      "delivery-b",
    ]);
    expect(data.features[0].geometry.coordinates).toEqual([
      [75.7873, 26.9124],
      [75.8073, 26.9304],
    ]);
    expect(data.features.map((row) => row.properties?.offset)).toEqual([-3, 3]);
    expect(data.features.map((row) => row.properties?.selected)).toEqual([
      false,
      true,
    ]);
  });
  it("omits lines with missing endpoints or invalid coordinate pairs", () => {
    expect(connectionFeatures([centre], connections).features).toEqual([]);
    expect(
      connectionFeatures(
        [centre, { ...shelter, longitude: undefined }],
        connections,
      ).features,
    ).toEqual([]);
  });
  it("handles empty inputs and cycles through overlapping delivery identities", () => {
    expect(connectionFeatures([]).features).toEqual([]);
    expect(nextOverlappingConnection([])).toBeUndefined();
    expect(nextOverlappingConnection(["b", "a", "b"], "a")).toBe("b");
    expect(nextOverlappingConnection(["a", "b"], "b")).toBe("a");
  });
  it("fits single and identical-coordinate schematic locations without fake geographic values", () => {
    expect(schematicPositions([centre])).toEqual([
      { id: centre.id, x: 50, y: 50 },
    ]);
    const identical = schematicPositions([
      centre,
      { ...shelter, latitude: centre.latitude, longitude: centre.longitude },
    ]);
    expect(identical).toEqual([
      { id: centre.id, x: 20, y: 50 },
      { id: shelter.id, x: 80, y: 50 },
    ]);
    expect(centre.latitude).toBe(26.9124);
  });
});
describe("Mapbox lifecycle and interactions", () => {
  it("does not initialize, import provider resources or reserve a canvas while closed", () => {
    render(panel());
    expect(sdk.maps).toHaveLength(0);
    expect(sdk.supported).not.toHaveBeenCalled();
    expect(fetch).not.toHaveBeenCalled();
    expect(
      screen.queryByLabelText("Mapbox street map"),
    ).not.toBeInTheDocument();
    expect(
      document.querySelector(".map-workspace-grid"),
    ).not.toBeInTheDocument();
  });
  it("uses a light Mapbox style, correct coordinates, controls and no performance telemetry", async () => {
    render(panel());
    await open();
    const map = await loaded();
    expect(map.options).toMatchObject({
      style: "mapbox://styles/mapbox/light-v11",
      center: [75.7873, 26.9124],
      performanceMetricsCollection: false,
      scrollZoom: false,
    });
    expect(sdk.points).toContainEqual([75.8073, 26.9304]);
    expect(map.fitBounds).toHaveBeenCalled();
    expect(map.data.features).toHaveLength(2);
    expect(map.layers).toHaveLength(12);
    expect(fetch).not.toHaveBeenCalled();
  });
  it.each(deliveryStates)(
    "keeps %s line layers and selected state styling",
    async (state) => {
      render(
        panel({
          connections: [{ ...connections[0], state }],
          selectedConnection: "delivery-a",
        }),
      );
      await open();
      const map = await loaded();
      expect(
        map.layers.find((layer) => layer.id === "wb-selected-" + state)?.paint,
      ).toMatchObject({ "line-color": "#172B3A", "line-width": 6 });
      expect(map.data.features[0].properties).toMatchObject({
        state,
        selected: true,
      });
    },
  );
  it("updates selection without recreating a map or markers", async () => {
    const view = render(panel());
    await open();
    const map = await loaded();
    const marker = screen.getByRole("button", {
      name: "Collection centre: Demo centre",
    });
    view.rerender(
      panel({ selectedConnection: "delivery-b", selectedLocation: shelter.id }),
    );
    expect(sdk.maps).toHaveLength(1);
    expect(
      screen.getByRole("button", { name: "Collection centre: Demo centre" }),
    ).toBe(marker);
    expect(marker).toHaveAttribute("aria-pressed", "false");
    expect(
      screen.getByRole("button", { name: "Shelter: Demo shelter" }),
    ).toHaveAttribute("aria-pressed", "true");
    expect(map.easeTo).not.toHaveBeenCalled();
    expect(map.data.features[1].properties?.selected).toBe(true);
  });
  it("reuses the provider for new deliveries at existing endpoints after checking every snapshot", async () => {
    const view = render(panel());
    await open();
    const map = await loaded();
    view.rerender(
      panel({
        locations: [...locations, ...locations],
        connections: [
          ...connections,
          {
            ...connections[0],
            id: "delivery-c",
            state: "AWAITING_VERIFICATION",
          },
        ],
      }),
    );
    expect(sdk.maps).toHaveLength(1);
    expect(map.data.features).toHaveLength(3);
    expect(map.data.features[2].properties?.state).toBe(
      "AWAITING_VERIFICATION",
    );
    view.rerender(
      panel({
        locations: [...locations, { ...shelter, latitude: 27 }],
        connections,
      }),
    );
    expect(map.removed).toBe(true);
    expect(
      await screen.findByLabelText("Local schematic connection view"),
    ).toBeVisible();
  });
  it("selects an organization marker and safely builds popup text", async () => {
    const select = vi.fn();
    render(
      panel({
        locations: [
          { ...centre, name: "<img src=x onerror=alert(1)>" },
          shelter,
        ],
        onLocationSelect: select,
      }),
    );
    await open();
    await loaded();
    await userEvent.click(
      screen.getByRole("button", {
        name: "Collection centre: <img src=x onerror=alert(1)>",
      }),
    );
    expect(select).toHaveBeenCalledWith(centre.id);
    expect(
      sdk.popups.some((element) => element.textContent?.includes("<img src=x")),
    ).toBe(true);
    expect(
      sdk.popups.some((element) => element.querySelector("img,script")),
    ).toBe(false);
  });
  it("cycles hit-tested overlapping GeoJSON connections", async () => {
    const select = vi.fn();
    render(
      panel({ onConnectionSelect: select, selectedConnection: "delivery-a" }),
    );
    await open();
    const map = await loaded();
    map.hits = [
      { properties: { deliveryId: "delivery-a" } },
      { properties: { deliveryId: "delivery-b" } },
    ];
    act(() => map.emit("click", { point: { x: 1, y: 1 } }));
    expect(select).toHaveBeenCalledWith("delivery-b");
  });
  it("resizes and refits after container changes", async () => {
    render(panel());
    await open();
    const map = await loaded();
    act(() => sdk.resize.forEach((resize) => resize()));
    await waitFor(() => expect(map.resize).toHaveBeenCalled());
    expect(map.fitBounds).toHaveBeenCalled();
  });
  it("cleans up listeners, markers and map on close, reopen and unmount", async () => {
    const view = render(panel());
    await open();
    const first = await loaded();
    await userEvent.click(screen.getByRole("button", { name: "Hide map" }));
    expect(first.remove).toHaveBeenCalledTimes(1);
    expect(
      [...first.handlers.values()].every((value) => value.size === 0),
    ).toBe(true);
    await open();
    const second = await loaded();
    expect(second).not.toBe(first);
    view.unmount();
    expect(second.remove).toHaveBeenCalledTimes(1);
  });
  it("cancels a rapidly closed map before its style finishes loading", async () => {
    render(panel());
    await open();
    await waitFor(() => expect(sdk.maps).toHaveLength(1));
    const first = sdk.maps[0];
    await userEvent.click(screen.getByRole("button", { name: "Hide map" }));
    act(() => first.emit("load"));
    expect(first.removed).toBe(true);
    expect(first.layers).toHaveLength(0);
    expect(
      screen.queryByLabelText("Mapbox street map"),
    ).not.toBeInTheDocument();
    await open();
    await loaded();
    expect(sdk.maps).toHaveLength(2);
  });
  it("disposes every StrictMode mount", async () => {
    const view = render(<StrictMode>{panel()}</StrictMode>);
    await open();
    await loaded();
    view.unmount();
    expect(sdk.maps.length).toBeGreaterThan(0);
    expect(sdk.maps.every((map) => map.removed)).toBe(true);
  });
  it("pauses and tears down provider maps in hidden application tabs", async () => {
    render(panel());
    await open();
    const first = await loaded();
    const visibility = vi
      .spyOn(document, "visibilityState", "get")
      .mockReturnValue("hidden");
    act(() => document.dispatchEvent(new Event("visibilitychange")));
    expect(first.removed).toBe(true);
    visibility.mockReturnValue("visible");
    act(() => document.dispatchEvent(new Event("visibilitychange")));
    await waitFor(() => expect(sdk.maps).toHaveLength(2));
  });
  it.each(["style", "network", "invalid-token"])(
    "falls back without exposing provider error details: %s",
    async () => {
      render(panel());
      await open();
      const map = await loaded();
      act(() =>
        map.emit("error", {
          error: new Error("Sensitive provider URL must not be rendered"),
        }),
      );
      expect(
        await screen.findByLabelText("Local schematic connection view"),
      ).toBeVisible();
      expect(map.removed).toBe(true);
      expect(screen.queryByText(/Sensitive provider/)).not.toBeInTheDocument();
      expect(screen.getByText(/Mapbox unavailable/)).toBeVisible();
    },
  );
  it.each([false, true])(
    "handles unsupported or failed WebGL constructor %s",
    async (throws) => {
      sdk.supported.mockReturnValue(throws);
      sdk.throwOnCreate = throws;
      render(panel());
      await open();
      expect(
        await screen.findByLabelText("Local schematic connection view"),
      ).toBeVisible();
      expect(screen.getByText(/Mapbox unavailable/)).toBeVisible();
    },
  );
});
describe("fail-closed provider privacy", () => {
  it.each([-90, 90])(
    "keeps valid polar latitude %s local when outside street projection",
    async (latitude) => {
      render(
        panel({
          publicTiles: true,
          campaignId: undefined,
          locations: [{ ...centre, latitude }],
          connections: [],
        }),
      );
      await open();
      expect(
        await screen.findByLabelText("Local schematic connection view"),
      ).toBeVisible();
      expect(sdk.maps).toHaveLength(0);
      expect(fetch).not.toHaveBeenCalled();
    },
  );

  it.each([
    { campaignId: "another-campaign" },
    { campaignId: undefined },
    { locations: [centre, { ...shelter, latitude: 27 }] },
    { locations: [centre, { ...shelter, id: "unknown" }] },
    { locations: [centre, { ...shelter, latitude: 27 }, shelter] },
    { publicTiles: true, locations: [shelter] },
    { connections: [{ ...connections[0], destinationId: "unknown" }] },
  ])(
    "never initializes Mapbox for protected, unknown, mixed or repeated scopes %j",
    async (extra) => {
      render(panel(extra));
      await open();
      expect(
        await screen.findByLabelText("Local schematic connection view"),
      ).toBeVisible();
      expect(sdk.maps).toHaveLength(0);
      expect(sdk.supported).not.toHaveBeenCalled();
      expect(fetch).not.toHaveBeenCalled();
    },
  );
  it("allows the existing public centre directory opt-in without allowing shelters", async () => {
    render(
      panel({
        publicTiles: true,
        campaignId: undefined,
        locations: [centre],
        connections: [],
      }),
    );
    await open();
    await loaded();
    expect(sdk.maps).toHaveLength(1);
  });
  it("tears down approved maps before rendering protected coordinates, including while loading", async () => {
    const view = render(panel());
    await open();
    await waitFor(() => expect(sdk.maps).toHaveLength(1));
    const map = sdk.maps[0];
    const privateLocations = [centre, { ...shelter, latitude: 27 }];
    view.rerender(panel({ locations: privateLocations }));
    expect(map.removed).toBe(true);
    act(() => map.emit("load"));
    expect(map.layers).toHaveLength(0);
    expect(
      await screen.findByLabelText("Local schematic connection view"),
    ).toBeVisible();
    expect(sdk.points.some((point) => point[1] === 27)).toBe(false);
    view.rerender(panel());
    await waitFor(() => expect(sdk.maps).toHaveLength(2));
  });
  it("retains independently selectable overlapping schematic deliveries", async () => {
    const select = vi.fn();
    render(panel({ campaignId: undefined, onConnectionSelect: select }));
    await open();
    await userEvent.click(
      await screen.findByRole("button", {
        name: "Select connection 2: IN TRANSIT",
      }),
    );
    expect(select).toHaveBeenCalledWith("delivery-b");
  });
  it("retains authorized addresses when every coordinate is absent", () => {
    render(
      panel({
        locations: [{ ...centre, latitude: undefined, longitude: undefined }],
        connections: [],
      }),
    );
    expect(
      screen.queryByRole("button", { name: "Show test map" }),
    ).not.toBeInTheDocument();
    expect(screen.getByText(centre.publicAddress)).toBeVisible();
    expect(sdk.maps).toHaveLength(0);
  });
});
