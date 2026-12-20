import { Link } from "react-router-dom";
import { useAppSelector } from "../../app/hooks";
import { useGetDeliveriesQuery } from "../deliveries/api";
import { deliveryBase } from "../deliveries/contracts";
import { DeliveryLocations } from "./DeliveryLocations";
import { Button } from "../../components/ui/Button";
import { SectionHeader } from "../../components/shared/SectionHeader";
export function RoleDeliveryOverview() {
  const profile = useAppSelector((state) => state.session.profile)!;
  const state =
    profile.role === "CENTRE_MANAGER"
      ? ("ASSIGNED" as const)
      : profile.role === "SHELTER_MANAGER"
        ? ("AWAITING_VERIFICATION" as const)
        : undefined;
  const query = useGetDeliveriesQuery(
    { limit: 10, includeLocations: true, ...(state ? { state } : {}) },
    { refetchOnFocus: true, refetchOnReconnect: true },
  );
  return (
    <section className="mt-8" aria-label="Delivery overview">
      <SectionHeader
        title={
          profile.role === "VOLUNTEER"
            ? "Your assigned deliveries"
            : profile.role === "CENTRE_MANAGER"
              ? "Awaiting pickup"
              : "Ready for verification"
        }
        description="Up to 10 deliveries on this page. Open the full list for other states and history."
        actions={
          <>
            <Button variant="quiet" onClick={() => void query.refetch()}>
              Refresh deliveries
            </Button>
            <Link
              className="inline-flex min-h-11 items-center underline"
              to={`${deliveryBase(profile.role)}/deliveries`}
            >
              View all deliveries
            </Link>
          </>
        }
      />
      {query.isFetching ? (
        <p role="status" className="mt-4">
          Loading deliveries...
        </p>
      ) : query.isError ? (
        <p role="alert" className="mt-4">
          Deliveries unavailable. Open the full list to try again.
        </p>
      ) : (
        <DeliveryLocations
          rows={query.currentData?.data ?? []}
          base={deliveryBase(profile.role)}
        />
      )}
    </section>
  );
}
