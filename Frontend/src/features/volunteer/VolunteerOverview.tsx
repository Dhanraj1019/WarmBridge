import { useState } from "react";
import { Link } from "react-router-dom";
import {
  ClipboardList,
  PackageCheck,
  PackageOpen,
  Truck,
  Clock3,
  ArrowRight,
  RefreshCw,
} from "lucide-react";
import { useAppSelector } from "../../app/hooks";
import { PageEntrance } from "../../components/shared/PageEntrance";
import { PageHeader } from "../../components/shared/PageHeader";
import { Button } from "../../components/ui/Button";
import { buttonStyles } from "../../components/ui/buttonStyles";
import { useGetDeliveriesQuery } from "../deliveries/api";
import { deliveryError } from "../deliveries/contracts";
import { VolunteerDeliveryCard } from "./VolunteerDeliveryCard";
import { VolunteerDeliveryLocations } from "./VolunteerDeliveryLocations";
import { isActiveDelivery } from "./delivery-view";
import "./volunteer.css";

export function VolunteerOverview() {
  const profile = useAppSelector((state) => state.session.profile)!;
  const query = useGetDeliveriesQuery(
    { limit: 10, includeLocations: true },
    { refetchOnFocus: true, refetchOnReconnect: true },
  );
  const [selected, setSelected] = useState<string>();
  const rows = query.currentData?.data ?? [];
  const active = rows.filter(isActiveDelivery);
  const chosen = rows.find((row) => row.id === selected) ?? active[0];
  const metrics = [
    { label: "Active deliveries", count: active.length, icon: ClipboardList },
    {
      label: "Awaiting pickup",
      count: rows.filter((row) => row.state === "ASSIGNED").length,
      icon: PackageOpen,
    },
    {
      label: "In transit",
      count: rows.filter((row) => row.state === "IN_TRANSIT").length,
      icon: Truck,
    },
    {
      label: "Awaiting verification",
      count: rows.filter((row) => row.state === "AWAITING_VERIFICATION").length,
      icon: Clock3,
    },
    {
      label: "Verified deliveries",
      count: rows.filter((row) => row.state === "VERIFIED").length,
      icon: PackageCheck,
    },
  ];
  return (
    <PageEntrance className="volunteer-workspace">
      <PageHeader
        title={`Welcome, ${profile.displayName}`}
        description="Your current deliveries and the next steps to bring warmth to a shelter."
        actions={
          <Button
            variant="secondary"
            disabled={query.isFetching}
            onClick={() => void query.refetch()}
          >
            <RefreshCw size={16} aria-hidden="true" />
            Refresh deliveries
          </Button>
        }
      />
      <div className="volunteer-overview-content" aria-busy={query.isFetching}>
        {!query.isFetching && !query.isError && (
          <section aria-label="Delivery summary">
            <p className="volunteer-scope">
              Counts cover {rows.length} returned records on this page, up to 10
              evaluated records. These are not lifetime totals.
            </p>
            <dl className="volunteer-metrics">
              {metrics.map(({ label, count, icon: Icon }) => (
                <div key={label}>
                  <dt>
                    <Icon size={18} aria-hidden="true" />
                    {label}
                  </dt>
                  <dd>{count}</dd>
                </div>
              ))}
            </dl>
          </section>
        )}
        <section aria-labelledby="volunteer-current-heading">
          <div className="volunteer-section-heading">
            <h2 id="volunteer-current-heading">Current active deliveries</h2>
            <Link className="volunteer-text-link" to="/volunteer/deliveries">
              View all deliveries
              <ArrowRight size={16} aria-hidden="true" />
            </Link>
          </div>
          {query.isFetching ? (
            <p role="status" className="volunteer-state">
              Loading deliveries…
            </p>
          ) : query.isError ? (
            <div className="volunteer-state">
              <p role="alert">{deliveryError(query.error, true)}</p>
              <Button
                variant="secondary"
                className="mt-3"
                onClick={() => void query.refetch()}
              >
                Retry deliveries
              </Button>
            </div>
          ) : active.length ? (
            <ul className="volunteer-delivery-grid">
              {active.map((row) => (
                <li key={row.id}>
                  <VolunteerDeliveryCard
                    row={row}
                    selected={chosen?.id === row.id}
                    onSelect={() => setSelected(row.id)}
                  />
                </li>
              ))}
            </ul>
          ) : (
            <div className="volunteer-state">
              <h3 className="font-medium">No active deliveries on this page</h3>
              <p className="mt-1 text-sm text-muted-foreground">
                Other pages may contain active work. Open My deliveries to
                continue through your records.
              </p>
              <Link className="volunteer-text-link" to="/volunteer/tasks">
                View available tasks
              </Link>
            </div>
          )}
        </section>
        <section
          className="volunteer-task-shortcut"
          aria-label="Available tasks shortcut"
        >
          <div>
            <h2>Ready for another delivery?</h2>
            <p>
              Browse available tasks and review a delivery before claiming it.
            </p>
          </div>
          <Link className={buttonStyles("secondary")} to="/volunteer/tasks">
            View available tasks
            <ArrowRight size={16} aria-hidden="true" />
          </Link>
        </section>
        {!query.isFetching && !query.isError && (
          <VolunteerDeliveryLocations
            rows={rows}
            selected={selected}
            onSelect={setSelected}
          />
        )}
      </div>
    </PageEntrance>
  );
}
