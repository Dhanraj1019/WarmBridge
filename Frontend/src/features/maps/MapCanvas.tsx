import { lazy, Suspense, useSyncExternalStore } from "react";
import { PrivateLocationView } from "./PrivateLocationView";
import type { CanvasProps } from "./MapPanel";
import "./map.css";

// Protected scopes never import the SDK, create a worker or initialize a map.
const MapboxCanvas = lazy(() => import("./MapboxCanvas"));
const subscribe = (listener: () => void) => {
  document.addEventListener("visibilitychange", listener);
  return () => document.removeEventListener("visibilitychange", listener);
};
export default function MapCanvas(props: CanvasProps) {
  const visible = useSyncExternalStore(
    subscribe,
    () => document.visibilityState !== "hidden",
    () => false,
  );
  if (!visible)
    return <p className="wb-map p-4">Map paused while this tab is hidden.</p>;
  const projectable = props.locations.every(
    (location) => Math.abs(location.latitude ?? Infinity) <= 85.051129,
  );
  return props.config && projectable ? (
    <Suspense
      fallback={
        <p className="wb-map p-4" role="status">
          Loading map...
        </p>
      }
    >
      <MapboxCanvas {...props} config={props.config} />
    </Suspense>
  ) : (
    <>
      {props.config && !projectable && (
        <p role="status" className="text-sm">
          Street projection unavailable for these coordinates. Local schematic
          shown.
        </p>
      )}
      <PrivateLocationView {...props} />
    </>
  );
}
