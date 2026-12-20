import { useEffect, useRef, useState } from "react";
import { Navigation } from "lucide-react";
import { useAppSelector } from "../../app/hooks";
import { Button } from "../../components/ui/Button";
import { deliveriesApi } from "../deliveries/api";
import type { DeliveryDto } from "../deliveries/contracts";
import { deliveryDirectionsUrl } from "../locations/location";

export function VolunteerNavigation({ row }: { row: DeliveryDto }) {
  const profile = useAppSelector((state) => state.session.profile);
  const currentProfile = useRef(profile);
  useEffect(() => {
    currentProfile.current = profile;
  }, [profile]);
  const [load] = deliveriesApi.useLazyGetDeliveryQuery();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const popup = useRef<Window | null>(null);
  useEffect(
    () => () => {
      popup.current?.close();
    },
    [],
  );
  const eligible = (delivery: DeliveryDto, user = profile) =>
    user?.active &&
    user.role === "VOLUNTEER" &&
    delivery.volunteerId === user.userId &&
    ["ASSIGNED", "IN_TRANSIT", "AWAITING_VERIFICATION"].includes(
      delivery.state,
    ) &&
    delivery.centre?.id === delivery.centreId &&
    delivery.shelter?.id === delivery.shelterId &&
    deliveryDirectionsUrl(delivery.centre, delivery.shelter);
  if (!eligible(row)) return null;
  async function navigate() {
    // Open synchronously for mobile popup policies; disclose no location until revalidation.
    const tab = window.open("about:blank", "_blank");
    if (!tab) {
      setError("Allow a new tab to open Google Maps, then try again.");
      return;
    }
    tab.opener = null;
    const referrerPolicy = tab.document.createElement("meta");
    referrerPolicy.name = "referrer";
    referrerPolicy.content = "no-referrer";
    tab.document.head.append(referrerPolicy);
    popup.current = tab;
    setBusy(true);
    setError("");
    try {
      const fresh = (await load(row.id, false).unwrap()).data;
      const url =
        "createdAt" in fresh &&
        fresh.id === row.id &&
        currentProfile.current?.userId === profile?.userId &&
        currentProfile.current?.campaignId === profile?.campaignId &&
        eligible(fresh, currentProfile.current);
      if (!url || tab.closed) throw new Error("Navigation unavailable");
      tab.location.replace(url);
      popup.current = null;
    } catch {
      tab.close();
      setError(
        "Navigation is unavailable. Refresh the delivery and check its assignment and locations.",
      );
    } finally {
      setBusy(false);
    }
  }
  return (
    <div className="space-y-1">
      <Button
        className="max-w-full whitespace-normal"
        disabled={busy}
        onClick={() => void navigate()}
      >
        <Navigation size={16} className="shrink-0" aria-hidden="true" />
        {busy ? "Checking navigation…" : "Navigate with Google Maps"}
      </Button>
      <p className="text-xs text-muted-foreground">
        Opens Google Maps and shares the collection centre and shelter
        locations. Google Maps handles navigation.
      </p>
      {error && (
        <p role="alert" className="text-sm">
          {error}
        </p>
      )}
    </div>
  );
}
