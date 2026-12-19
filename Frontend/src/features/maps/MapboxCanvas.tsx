import { useEffect, useLayoutEffect, useRef, useState } from "react";
import mapboxgl, { type GeoJSONSource, type Map as MapboxMap } from "mapbox-gl";
import "mapbox-gl/dist/mapbox-gl.css";
import { mapboxStyle, type MapConfig } from "./config";
import {
  connectionFeatures,
  mapboxCoordinates,
  nextOverlappingConnection,
} from "./geometry";
import { isDemoLocation, type MapLocation } from "./location";
import { connectionStyle } from "./styles";
import { deliveryStates } from "../allocations/contracts";
import type { CanvasProps } from "./MapPanel";

function popupContent(location: MapLocation) {
  const content = document.createElement("div");
  const name = document.createElement("strong");
  name.textContent = location.name;
  content.append(name);
  for (const text of [
    location.type === "CENTRE" ? "Collection centre" : "Shelter",
    location.publicAddress,
    ...(isDemoLocation(location)
      ? [
          "Demonstration location; confirm real locations with your coordinator.",
        ]
      : []),
  ]) {
    const paragraph = document.createElement("p");
    paragraph.textContent = text;
    content.append(paragraph);
  }
  return content;
}

export default function MapboxCanvas(
  props: CanvasProps & { config: MapConfig },
) {
  const host = useRef<HTMLDivElement>(null);
  const current = useRef(props);
  const repaint = useRef<() => void>(() => {});
  const [loading, setLoading] = useState(true);
  const token = props.config.accessToken;
  useLayoutEffect(() => {
    current.current = props;
  });
  useLayoutEffect(() => {
    const container = host.current;
    if (!container) return;
    let map: MapboxMap | undefined;
    let active = true,
      frame = 0,
      loaded = false,
      previousGeometry = "",
      previousSelection: string | undefined;
    const markers = new Map<
      string,
      {
        marker: mapboxgl.Marker;
        element: HTMLButtonElement;
        dispose: () => void;
      }
    >();
    const layerIds = deliveryStates.flatMap((state) => [
      "wb-line-" + state,
      "wb-selected-" + state,
    ]);
    const fail = () => {
      if (active) current.current.onProviderError();
    };
    const fit = () => {
      try {
        const points = current.current.locations.flatMap((location) => {
          const point = mapboxCoordinates(location);
          return point ? [point] : [];
        });
        if (!points.length || !map) return;
        const bounds = new mapboxgl.LngLatBounds(points[0], points[0]);
        points.forEach((point) => bounds.extend(point));
        map.fitBounds(bounds, {
          padding: { top: 64, bottom: 64, left: 88, right: 64 },
          maxZoom: 13,
          duration: 0,
        });
      } catch {
        fail();
      }
    };
    const draw = () => {
      try {
        if (!active || !loaded || !map) return;
        const next = current.current;
        (map.getSource("wb-deliveries") as GeoJSONSource).setData(
          connectionFeatures(
            next.locations,
            next.connections,
            next.selectedConnection,
          ),
        );
        for (const [id, record] of markers) {
          if (!next.locations.some((location) => location.id === id)) {
            record.dispose();
            markers.delete(id);
          }
        }
        for (const location of next.locations) {
          const point = mapboxCoordinates(location);
          if (!point) continue;
          let record = markers.get(location.id);
          if (!record) {
            const element = document.createElement("button");
            element.type = "button";
            const select = () =>
              current.current.onLocationSelect?.(location.id);
            element.addEventListener("click", select);
            const marker = new mapboxgl.Marker({ element })
              .setLngLat(point)
              .setPopup(
                new mapboxgl.Popup({
                  offset: 25,
                  maxWidth: "260px",
                }).setDOMContent(popupContent(location)),
              )
              .addTo(map);
            record = {
              marker,
              element,
              dispose: () => {
                element.removeEventListener("click", select);
                marker.remove();
              },
            };
            markers.set(location.id, record);
          }
          record.marker.setLngLat(point);
          record.marker.getPopup()?.setDOMContent(popupContent(location));
          const selected = location.id === next.selectedLocation;
          record.element.className =
            "mapboxgl-marker mapboxgl-marker-anchor-center wb-marker wb-marker-" +
            location.type.toLowerCase() +
            (selected ? " wb-marker-selected" : "");
          record.element.textContent = location.type === "CENTRE" ? "C" : "S";
          record.element.setAttribute(
            "aria-label",
            (location.type === "CENTRE" ? "Collection centre: " : "Shelter: ") +
              location.name,
          );
          record.element.setAttribute("aria-pressed", String(selected));
        }
        const geometry = JSON.stringify(next.locations.map(mapboxCoordinates));
        if (geometry !== previousGeometry) {
          fit();
          previousGeometry = geometry;
        } else if (next.selectedLocation !== previousSelection) {
          const location = next.locations.find(
            (row) => row.id === next.selectedLocation,
          );
          const point = location && mapboxCoordinates(location);
          if (point && !map.getBounds()?.contains(point))
            map.easeTo({ center: point, duration: 0 });
        }
        previousSelection = next.selectedLocation;
      } catch {
        fail();
      }
    };
    const resize = () => {
      cancelAnimationFrame(frame);
      frame = requestAnimationFrame(() => {
        if (!active || !map || container.closest("[hidden]")) return;
        map.resize();
        if (loaded) fit();
      });
    };
    const onClick = (event: mapboxgl.MapMouseEvent) => {
      if (!map || !loaded) return;
      const features = map.queryRenderedFeatures(
        [
          [event.point.x - 6, event.point.y - 6],
          [event.point.x + 6, event.point.y + 6],
        ],
        { layers: layerIds },
      );
      const ids = features.flatMap((feature) =>
        typeof feature.properties?.deliveryId === "string"
          ? [feature.properties.deliveryId]
          : [],
      );
      const id = nextOverlappingConnection(
        ids,
        current.current.selectedConnection,
      );
      if (id) current.current.onConnectionSelect?.(id);
    };
    const onLoad = () => {
      try {
        if (!active || !map) return;
        map.addSource("wb-deliveries", {
          type: "geojson",
          data: connectionFeatures([], []),
        });
        for (const selected of [false, true])
          for (const state of deliveryStates) {
            const style = connectionStyle(state, selected);
            map.addLayer({
              id: (selected ? "wb-selected-" : "wb-line-") + state,
              type: "line",
              source: "wb-deliveries",
              filter: [
                "all",
                ["==", ["get", "state"], state],
                ["==", ["get", "selected"], selected],
              ],
              layout: { "line-cap": "round", "line-join": "round" },
              paint: {
                "line-color": style.color,
                "line-width": style.weight,
                "line-opacity": style.opacity,
                "line-offset": ["get", "offset"],
                ...(style.dashArray
                  ? {
                      "line-dasharray": style.dashArray
                        .split(" ")
                        .map(Number)
                        .map((value) => value / style.weight),
                    }
                  : {}),
              },
            });
          }
        loaded = true;
        draw();
        resize();
        setLoading(false);
      } catch {
        fail();
      }
    };
    try {
      if (!mapboxgl.supported()) {
        fail();
        return;
      }
      map = new mapboxgl.Map({
        container,
        accessToken: token,
        style: mapboxStyle,
        center: mapboxCoordinates(current.current.locations[0])!,
        zoom: 10,
        scrollZoom: false,
        dragRotate: false,
        pitchWithRotate: false,
        attributionControl: true,
        performanceMetricsCollection: false,
        collectResourceTiming: false,
        fadeDuration: 0,
      });
      map.addControl(
        new mapboxgl.NavigationControl({ showCompass: false }),
        "top-left",
      );
      map.on("load", onLoad);
      map.on("error", fail);
      map.on("webglcontextlost", fail);
      map.on("click", onClick);
      repaint.current = draw;
    } catch {
      fail();
    }
    const observer =
      typeof ResizeObserver !== "undefined"
        ? new ResizeObserver(resize)
        : undefined;
    observer?.observe(container);
    window.addEventListener("resize", resize);
    return () => {
      active = false;
      repaint.current = () => {};
      cancelAnimationFrame(frame);
      observer?.disconnect();
      window.removeEventListener("resize", resize);
      markers.forEach((record) => record.dispose());
      markers.clear();
      if (map) {
        map.off("load", onLoad);
        map.off("error", fail);
        map.off("webglcontextlost", fail);
        map.off("click", onClick);
        map.remove();
      }
    };
  }, [token]);
  useEffect(() => {
    repaint.current();
  }, [props]);
  return (
    <div className="wb-map-frame">
      <div ref={host} className="wb-map" aria-label="Mapbox street map" />
      {loading && (
        <p role="status" className="wb-map-loading">
          Loading map...
        </p>
      )}
    </div>
  );
}
