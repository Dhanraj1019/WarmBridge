import { ShelterDeliveries } from "../features/shelter/ShelterDeliveries";
import { CentreDeliveries } from "../features/centre/CentreDeliveries";
import { VolunteerDeliveries } from "../features/volunteer/VolunteerDeliveries";
import { DeliveryLocations } from "../features/deliveries/DeliveryLocations";
import { useState } from "react";
import { useAppSelector } from "../app/hooks";
import {
  useGetAvailableDeliveriesQuery,
  useGetDeliveriesQuery,
} from "../features/deliveries/api";
import { DeliverySummary } from "../features/deliveries/DeliverySummary";
import { deliveryError, deliveryBase } from "../features/deliveries/contracts";
import { deliveryStates, stateLabels } from "../features/allocations/contracts";
import type { AllocationsParams } from "../features/allocations/api";
import { categories, categoryLabel } from "../features/donations/contracts";
import { PageHeader } from "../components/shared/PageHeader";
import { PageEntrance } from "../components/shared/PageEntrance";
import { Card } from "../components/ui/Card";
import { Button } from "../components/ui/Button";
import { Label } from "../components/ui/Label";
import { Select } from "../components/ui/Select";
function RoleDeliveriesPage({ available = false }: { available?: boolean }) {
  const profile = useAppSelector((state) => state.session.profile)!;
  const [filters, setFilters] = useState<AllocationsParams>({ limit: 25 }),
    [pages, setPages] = useState<string[]>([]);
  const options = {
    refetchOnFocus: true,
    refetchOnReconnect: true,
    refetchOnMountOrArgChange: true,
  };
  const params = {
    ...filters,
    ...(!available ? { includeLocations: true as const } : {}),
    cursor: pages.at(-1),
  };
  const availableQuery = useGetAvailableDeliveriesQuery(params, {
    ...options,
    skip: !available,
  });
  const scopedQuery = useGetDeliveriesQuery(params, {
    ...options,
    skip: available,
  });
  const query = available ? availableQuery : scopedQuery;
  const title = available
    ? "Available delivery tasks"
    : profile.role === "VOLUNTEER"
      ? "My deliveries"
      : profile.role === "SHELTER_MANAGER"
        ? "Incoming deliveries"
        : "Outgoing deliveries";
  return (
    <PageEntrance>
      <PageHeader
        title={title}
        description={
          available
            ? "Choose a task to review and claim. Pickup and shelter receipt are confirmed separately."
            : "Review your deliveries. Choose a state or category to find a task; results are limited to this page."
        }
      />
      <div className="workspace-toolbar">
        <div>
          <Label htmlFor="delivery-category">Item category</Label>
          <Select
            id="delivery-category"
            value={filters.category ?? ""}
            onChange={(event) => {
              setFilters({
                ...filters,
                category:
                  (event.target.value as AllocationsParams["category"]) ||
                  undefined,
              });
              setPages([]);
            }}
          >
            <option value="">All categories</option>
            {categories.map((value) => (
              <option key={value} value={value}>
                {categoryLabel(value)}
              </option>
            ))}
          </Select>
        </div>
        {!available && (
          <div>
            <Label htmlFor="delivery-state">Delivery state</Label>
            <Select
              id="delivery-state"
              value={filters.state ?? ""}
              onChange={(event) => {
                setFilters({
                  ...filters,
                  state:
                    (event.target.value as AllocationsParams["state"]) ||
                    undefined,
                });
                setPages([]);
              }}
            >
              <option value="">All states</option>
              {deliveryStates.map((value) => (
                <option key={value} value={value}>
                  {stateLabels[value]}
                </option>
              ))}
            </Select>
          </div>
        )}
      </div>
      <div className="mt-6 space-y-4" aria-busy={query.isFetching}>
        {query.isFetching ? (
          <Card>
            <p role="status">Loading deliveries…</p>
          </Card>
        ) : query.isError ? (
          <Card>
            <p role="alert">{deliveryError(query.error, true)}</p>
            <Button className="mt-3" onClick={() => void query.refetch()}>
              Retry deliveries
            </Button>
          </Card>
        ) : (
          <>
            {available ? (
              <div className="record-grid">
                {availableQuery.currentData?.data.map((row) => (
                  <DeliverySummary
                    key={row.id}
                    row={row}
                    base={deliveryBase(profile.role)}
                  />
                ))}
              </div>
            ) : (
              <DeliveryLocations
                rows={scopedQuery.currentData?.data ?? []}
                base={deliveryBase(profile.role)}
                history={!!filters.state}
              />
            )}
            {!query.currentData?.data.length && (
              <Card>
                <h2 className="font-semibold">No deliveries on this page</h2>
                <p className="mt-2 text-sm/6">
                  {query.currentData?.meta.nextCursor
                    ? "More records may be available on the next page."
                    : "No tasks match these filters. Refresh later or choose another state or category."}
                </p>
              </Card>
            )}
            <div className="flex flex-wrap gap-3">
              <Button
                variant="secondary"
                disabled={!pages.length}
                onClick={() => setPages(pages.slice(0, -1))}
              >
                Previous deliveries
              </Button>
              <Button
                variant="secondary"
                disabled={!query.currentData?.meta.nextCursor}
                onClick={() =>
                  setPages([...pages, query.currentData!.meta.nextCursor!])
                }
              >
                Next deliveries
              </Button>
              <Button variant="quiet" onClick={() => void query.refetch()}>
                Refresh deliveries
              </Button>
            </div>
          </>
        )}
      </div>
    </PageEntrance>
  );
}

export default function DeliveriesPage({
  available = false,
}: {
  available?: boolean;
}) {
  const profile = useAppSelector((state) => state.session.profile)!;
  if (profile.role === "SHELTER_MANAGER" && !available)
    return <ShelterDeliveries />;
  if (profile.role === "CENTRE_MANAGER" && !available)
    return <CentreDeliveries />;
  return profile.role === "VOLUNTEER" && !available ? (
    <VolunteerDeliveries />
  ) : (
    <RoleDeliveriesPage available={available} />
  );
}
