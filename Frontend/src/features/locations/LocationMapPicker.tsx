import { useEffect, useRef, useState } from "react";
import type { Map as MapboxMap, Marker } from "mapbox-gl";
import { coordinates } from "./location";
import "mapbox-gl/dist/mapbox-gl.css";

export function LocationMapPicker({
  point,
  onPick,
  onMoving,
  disabled = false,
}: {
  point?: { latitude: number; longitude: number };
  onPick: (point: { latitude: number; longitude: number }) => void;
  onMoving?: () => void;
  disabled?: boolean;
}) {
  const container = useRef<HTMLDivElement>(null);
  const map = useRef<MapboxMap | undefined>(undefined);
  const marker = useRef<Marker | undefined>(undefined);
  const pick = useRef(onPick);
  const moving = useRef(onMoving);
  const dragging = useRef(false);
  const locked = useRef(disabled);
  const [error, setError] = useState(false);
  const [ready, setReady] = useState(0);
  useEffect(() => {
    pick.current = onPick;
    moving.current = onMoving;
    locked.current = disabled;
  }, [onPick, onMoving, disabled]);
  useEffect(() => {
    let disposed = false;
    void import("mapbox-gl")
      .then(({ default: gl }) => {
        if (disposed || !container.current) return;
        const token = import.meta.env.VITE_MAPBOX_ACCESS_TOKEN;
        if (!token) {
          setError(true);
          return;
        }
        const instance = new gl.Map({
          container: container.current,
          accessToken: token,
          style: "mapbox://styles/mapbox/streets-v12",
          center: [78.9629, 20.5937],
          zoom: 3,
          attributionControl: true,
        });
        map.current = instance;
        instance.addControl(new gl.NavigationControl(), "top-right");
        const pin = new gl.Marker({
          draggable: !locked.current,
          color: "#C58B39",
        });
        marker.current = pin;
        setReady((n) => n + 1);
        const select = (longitude: number, latitude: number) => {
          if (!locked.current && coordinates({ latitude, longitude })) {
            pin.setLngLat([longitude, latitude]).addTo(instance);
            pick.current({ latitude, longitude });
          }
        };
        instance.on("click", (event) =>
          select(event.lngLat.lng, event.lngLat.lat),
        );
        pin.on("dragstart", () => {
          if (!locked.current) {
            dragging.current = true;
            moving.current?.();
          }
        });
        pin.on("dragend", () => {
          dragging.current = false;
          const p = pin.getLngLat();
          select(p.lng, p.lat);
        });
        instance.on("error", () => {
          if (!disposed) setError(true);
        });
        instance.on("load", () => {
          if (!disposed) {
            instance.resize();
            const p = marker.current?.getLngLat();
            if (p) instance.jumpTo({ center: p });
          }
        });
      })
      .catch(() => {
        if (!disposed) setError(true);
      });
    return () => {
      disposed = true;
      marker.current?.remove();
      marker.current = undefined;
      map.current?.remove();
      map.current = undefined;
    };
  }, []);
  useEffect(() => {
    if (!map.current || !marker.current) return;
    marker.current.setDraggable(!disabled);
    const pair = point && coordinates(point);
    if (pair) {
      marker.current.setLngLat([pair[1], pair[0]]).addTo(map.current);
      map.current.setCenter([pair[1], pair[0]]);
    } else if (!dragging.current) marker.current.remove();
  }, [point, disabled, ready]);
  return (
    <div className="location-map-frame">
      <div
        ref={container}
        className="location-map"
        aria-label="Organization location map"
        role="region"
      />
      <button
        type="button"
        className="min-h-11 px-3 text-sm underline"
        disabled={disabled || !ready}
        onClick={() => {
          const centre = map.current?.getCenter();
          if (centre)
            pick.current({ latitude: centre.lat, longitude: centre.lng });
        }}
      >
        Use map centre
      </button>
      {error && (
        <p role="alert" className="p-3 text-sm">
          The map could not load. Your form is preserved. Check the approved
          browser token and connection, or use search.
        </p>
      )}
    </div>
  );
}
