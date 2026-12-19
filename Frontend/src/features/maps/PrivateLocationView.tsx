import { schematicPositions } from "./geometry";
import { connectionStyle } from "./styles";
import type { CanvasProps } from "./MapPanel";

export function PrivateLocationView(props: CanvasProps) {
  const points = schematicPositions(props.locations);
  return (
    <div className="wb-private-map">
      <p className="wb-schematic-label">Local schematic - not a street map</p>
      <div
        className="wb-map wb-schematic"
        aria-label="Local schematic connection view"
      >
        <svg
          viewBox="0 0 100 100"
          preserveAspectRatio="none"
          aria-label="Authorized delivery relationships"
        >
          {[...(props.connections ?? [])]
            .sort(
              (a, b) =>
                Number(a.id === props.selectedConnection) -
                Number(b.id === props.selectedConnection),
            )
            .map((row) => {
              const source = points.find((point) => point.id === row.sourceId);
              const destination = points.find(
                (point) => point.id === row.destinationId,
              );
              if (!source || !destination) return null;
              const style = connectionStyle(
                row.state,
                row.id === props.selectedConnection,
              );
              return (
                <line
                  key={row.id}
                  x1={source.x}
                  y1={source.y}
                  x2={destination.x}
                  y2={destination.y}
                  className={style.className}
                  vectorEffect="non-scaling-stroke"
                  strokeWidth={style.weight}
                  strokeDasharray={style.dashArray}
                  opacity={style.opacity}
                  onClick={() => props.onConnectionSelect?.(row.id)}
                >
                  <title>
                    {"Delivery connection: " + row.state.replaceAll("_", " ")}
                  </title>
                </line>
              );
            })}
        </svg>
        {points.map((point) => {
          const location = props.locations.find((row) => row.id === point.id)!;
          const selected = point.id === props.selectedLocation;
          return (
            <button
              key={point.id}
              type="button"
              className={
                "wb-marker wb-marker-" +
                location.type.toLowerCase() +
                (selected ? " wb-marker-selected" : "")
              }
              style={{ left: point.x + "%", top: point.y + "%" }}
              aria-label={
                (location.type === "CENTRE"
                  ? "Collection centre: "
                  : "Shelter: ") + location.name
              }
              aria-pressed={selected}
              onClick={() => props.onLocationSelect?.(point.id)}
            >
              {location.type === "CENTRE" ? "C" : "S"}
            </button>
          );
        })}
      </div>
      {!!props.connections?.length && props.onConnectionSelect && (
        <div
          className="wb-schematic-picker"
          aria-label="Choose a schematic connection"
        >
          {props.connections.map((row, index) => (
            <button
              key={row.id}
              type="button"
              aria-label={
                "Select connection " +
                (index + 1) +
                ": " +
                row.state.replaceAll("_", " ")
              }
              aria-pressed={row.id === props.selectedConnection}
              onClick={() => props.onConnectionSelect?.(row.id)}
            >
              {index + 1}
            </button>
          ))}
        </div>
      )}
    </div>
  );
}
