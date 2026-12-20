import { directionsUrl, isDemoLocation, type Location } from "./location";
export function Directions({
  location,
  label,
  publicAddress = false,
  quiet = false,
}: {
  location: Location;
  label: string;
  publicAddress?: boolean;
  quiet?: boolean;
}) {
  const url = directionsUrl(location, publicAddress);
  return url ? (
    <div className="space-y-1">
      <a
        className="inline-flex min-h-11 items-center underline"
        href={url}
        target="_blank"
        rel="noopener noreferrer"
      >
        {label}
      </a>
      {!quiet && (
        <p className="text-sm/6 text-muted-foreground">
          Opens Google Maps and shares this destination only when selected.
        </p>
      )}
    </div>
  ) : quiet ? null : (
    <p className="text-sm/6 text-muted-foreground">
      {isDemoLocation(location)
        ? "Demo location: external directions are disabled. Confirm genuine pickup and destination details with your coordinator."
        : "External directions require an eligible reviewed public location. Confirm the address with your coordinator."}
    </p>
  );
}
