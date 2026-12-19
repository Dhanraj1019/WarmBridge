import { useEffect, useState } from "react";
import { divIcon, latLngBounds } from "leaflet";
import {
  MapContainer,
  Marker,
  Polyline,
  Popup,
  TileLayer,
  useMap,
} from "react-leaflet";
import "leaflet/dist/leaflet.css";
import "./map.css";
import { coordinates } from "./location";
import { connectionStyle } from "./styles";
import type { CanvasProps } from "./MapPanel";
const icon = (type: "CENTRE" | "SHELTER", selected: boolean) =>
  divIcon({
    className: `wb-marker wb-marker-${type.toLowerCase()}${selected ? " wb-marker-selected" : ""}`,
    html: type === "CENTRE" ? "C" : "S",
    iconSize: [44, 44],
    iconAnchor: [22, 22],
  });
const icons = {
  CENTRE: [icon("CENTRE", false), icon("CENTRE", true)],
  SHELTER: [icon("SHELTER", false), icon("SHELTER", true)],
};
function Viewport({
  locations,
  selectedLocation,
}: Pick<CanvasProps, "locations" | "selectedLocation">) {
  const map = useMap();
  const geometry = JSON.stringify(
    locations.map((location) => coordinates(location)),
  );
  useEffect(() => {
    const points = JSON.parse(geometry) as [number, number][];
    if (points.length)
      map.fitBounds(latLngBounds(points), {
        padding: [36, 36],
        maxZoom: 13,
        animate: false,
      });
  }, [map, geometry]);
  useEffect(() => {
    const selected = locations.find(
      (location) => location.id === selectedLocation,
    );
    const point = selected && coordinates(selected);
    if (point) map.panTo(point, { animate: false });
  }, [map, selectedLocation, locations]);
  useEffect(() => {
    const container = map.getContainer();
    let frame = 0;
    const resize = () => {
      cancelAnimationFrame(frame);
      frame = requestAnimationFrame(() => {
        map.invalidateSize({ pan: false });
        const points = JSON.parse(geometry) as [number, number][];
        if (points.length)
          map.fitBounds(latLngBounds(points), {
            padding: [40, 40],
            maxZoom: 13,
            animate: false,
          });
      });
    };
    const observer =
      typeof ResizeObserver !== "undefined"
        ? new ResizeObserver(resize)
        : undefined;
    observer?.observe(container);
    window.addEventListener("resize", resize);
    resize();
    return () => {
      observer?.disconnect();
      window.removeEventListener("resize", resize);
      cancelAnimationFrame(frame);
    };
  }, [map, geometry]);
  return null;
}
export default function MapCanvas(props: CanvasProps) {
  const [visible, setVisible] = useState(document.visibilityState !== "hidden");
  useEffect(() => {
    const change = () => setVisible(document.visibilityState !== "hidden");
    document.addEventListener("visibilitychange", change);
    return () => document.removeEventListener("visibilitychange", change);
  }, []);
  const attributionLink = document.createElement("a");
  if (props.config) {
    attributionLink.href = props.config.attributionUrl;
    attributionLink.textContent = props.config.attributionText;
    attributionLink.target = "_blank";
    attributionLink.rel = "noopener noreferrer";
  }
  return (
    <MapContainer
      className="wb-map"
      bounds={latLngBounds(
        props.locations.map((location) => coordinates(location)!),
      )}
      boundsOptions={{ padding: [40, 40], maxZoom: 13 }}
      scrollWheelZoom={false}
      attributionControl
      zoomControl
    >
      <Viewport
        locations={props.locations}
        selectedLocation={props.selectedLocation}
      />
      {props.config && visible && (
        <TileLayer
          url={props.config.tileUrl}
          attribution={`&copy; ${attributionLink.outerHTML}`}
          referrerPolicy="strict-origin-when-cross-origin"
          keepBuffer={0}
          updateWhenIdle
          updateWhenZooming={false}
          eventHandlers={{ tileerror: props.onTileError }}
        />
      )}
      {props.locations.map((location) => (
        <Marker
          key={location.id}
          position={coordinates(location)!}
          icon={
            icons[location.type][location.id === props.selectedLocation ? 1 : 0]
          }
          alt={`${location.type === "CENTRE" ? "Collection centre" : "Shelter"}: ${location.name}`}
          title={`${location.type === "CENTRE" ? "Collection centre" : "Shelter"}: ${location.name}`}
          eventHandlers={{ click: () => props.onLocationSelect?.(location.id) }}
        >
          <Popup>
            <strong>{location.name}</strong>
            <p>{location.publicAddress}</p>
          </Popup>
        </Marker>
      ))}
      {[...(props.connections ?? [])]
        .sort(
          (a, b) =>
            Number(a.id === props.selectedConnection) -
            Number(b.id === props.selectedConnection),
        )
        .map((connection) => {
          const source = props.locations.find(
              (location) => location.id === connection.sourceId,
            ),
            destination = props.locations.find(
              (location) => location.id === connection.destinationId,
            );
          return source && destination ? (
            <Polyline
              key={`${connection.id}:${connection.state}:${connection.id === props.selectedConnection}`}
              className={
                connectionStyle(
                  connection.state,
                  connection.id === props.selectedConnection,
                ).className
              }
              positions={[coordinates(source)!, coordinates(destination)!]}
              pathOptions={connectionStyle(
                connection.state,
                connection.id === props.selectedConnection,
              )}
              eventHandlers={{
                click: () => props.onConnectionSelect?.(connection.id),
              }}
            >
              <Popup>
                Delivery {connection.id}:{" "}
                {connection.state.replaceAll("_", " ")}
              </Popup>
            </Polyline>
          ) : null;
        })}
    </MapContainer>
  );
}
