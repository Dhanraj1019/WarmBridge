import { coordinates, type Location } from "./location";
import { Directions } from "./Directions";
export function CoordinateStatus({
  location,
}: {
  location: Pick<Location, "latitude" | "longitude">;
}) {
  return coordinates(location) ? null : (
    <p className="text-sm text-muted-foreground">
      Coordinates unavailable. Use the listed address.
    </p>
  );
}
/** Render only location snapshots already authorized by the existing API. */
export function LocationDetails({
  location,
  label,
  publicAddress = false,
  directions = true,
}: {
  location?: Location;
  label: string;
  publicAddress?: boolean;
  directions?: boolean;
}) {
  return (
    <div className="min-w-0 space-y-1 break-words text-sm/6">
      <h3 className="font-semibold">{label}</h3>
      {location ? (
        <>
          <p>{location.name}</p>
          <p>{location.publicAddress}</p>
          <CoordinateStatus location={location} />
          {directions && <Directions
            location={location}
            label={`Directions to ${label.toLowerCase()}`}
            publicAddress={publicAddress}
          />}
        </>
      ) : (
        <p className="text-muted-foreground">
          Authorized location details unavailable. Confirm with your
          coordinator.
        </p>
      )}
    </div>
  );
}
