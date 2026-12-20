import { useState } from "react";
import { Link } from "react-router-dom";
import {
  ClipboardCheck,
  PackagePlus,
  Warehouse,
  Truck,
  RefreshCw,
} from "lucide-react";
import { useAppSelector } from "../../app/hooks";
import { PageEntrance } from "../../components/shared/PageEntrance";
import { PageHeader } from "../../components/shared/PageHeader";
import { StatusBadge } from "../../components/shared/StatusBadge";
import { Button } from "../../components/ui/Button";
import { useGetDeliveriesQuery } from "../deliveries/api";
import { deliveryError } from "../deliveries/contracts";
import { useGetDonationsQuery } from "../donations/api";
import { useGetOwnOrganizationQuery } from "../locations/own-organization";
import { CentreDeliveryCard } from "./CentreDeliveryCard";
import { CentreDeliveryLocations } from "./CentreDeliveryLocations";
import "./centre.css";
const queryOptions = { refetchOnFocus: true, refetchOnReconnect: true };
const actions = [
  [
    "/centre/receive",
    "Receive donations",
    "Count and record pledged items.",
    ClipboardCheck,
  ],
  [
    "/centre/walk-in",
    "Walk-in donation",
    "Record items received without a pledge.",
    PackagePlus,
  ],
  [
    "/centre/inventory",
    "Inventory",
    "Review available and committed stock.",
    Warehouse,
  ],
  [
    "/centre/deliveries",
    "Outgoing deliveries",
    "Review pickups and delivery progress.",
    Truck,
  ],
] as const;
export function CentreOverview() {
  const profile = useAppSelector((state) => state.session.profile)!;
  const pickups = useGetDeliveriesQuery(
    { limit: 10, state: "ASSIGNED", includeLocations: true },
    queryOptions,
  );
  const progress = useGetDeliveriesQuery({ limit: 25 }, queryOptions);
  const donations = useGetDonationsQuery(
    { limit: 25, status: "PLEDGED" },
    queryOptions,
  );
  const organizations = useGetOwnOrganizationQuery(undefined, queryOptions);
  const candidate = organizations.currentData?.data;
  const organization =
    candidate &&
    candidate.id === profile.organizationId &&
    candidate.type === "CENTRE"
      ? candidate
      : undefined;
  const rows = (pickups.currentData?.data ?? []).filter(
    (row) => row.state === "ASSIGNED",
  );
  const [selected, setSelected] = useState<string>();
  if (
    selected &&
    !pickups.isFetching &&
    !rows.some((row) => row.id === selected)
  )
    setSelected(undefined);
  const name =
    organization?.name ??
    rows.find((row) => row.centre?.id === profile.organizationId)?.centre?.name;
  const metrics = [
    {
      label: "Donations awaiting receipt",
      scope: "Receipt page (max 25)",
      query: donations,
      value: donations.currentData?.data.filter(
        (row) => row.status === "PLEDGED",
      ).length,
    },
    {
      label: "Deliveries awaiting pickup",
      scope: "Pickup page (max 10)",
      query: pickups,
      value: pickups.currentData ? rows.length : undefined,
    },
    {
      label: "Deliveries in transit",
      scope: "Delivery page (max 25)",
      query: progress,
      value: progress.currentData?.data.filter(
        (row) => row.state === "IN_TRANSIT",
      ).length,
    },
    {
      label: "Verified deliveries",
      scope: "Delivery page (max 25)",
      query: progress,
      value: progress.currentData?.data.filter(
        (row) => row.state === "VERIFIED",
      ).length,
    },
  ];
  const refresh = () => {
    void pickups.refetch();
    void progress.refetch();
    void donations.refetch();
    void organizations.refetch();
  };
  return (
    <PageEntrance className="centre-workspace">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <PageHeader
          title="Collection centre overview"
          description={
            name ??
            (organizations.isFetching
              ? "Loading your collection centre..."
              : "Your assigned collection centre")
          }
        />
        <Button
          variant="secondary"
          onClick={refresh}
          disabled={
            pickups.isFetching ||
            progress.isFetching ||
            donations.isFetching ||
            organizations.isFetching
          }
        >
          <RefreshCw size={16} aria-hidden="true" />
          Refresh overview
        </Button>
      </div>
      {organization && (
        <p className="mt-2">
          <StatusBadge tone={organization.active ? "success" : "neutral"}>
            {organization.active
              ? "Active collection centre"
              : "Inactive collection centre"}
          </StatusBadge>
        </p>
      )}
      {organizations.isError && (
        <p className="mt-2 text-sm text-muted-foreground">
          Collection centre details unavailable.{" "}
          <button
            className="underline min-h-11"
            onClick={() => void organizations.refetch()}
          >
            Retry centre details
          </button>
        </p>
      )}
      <dl
        className="centre-metrics"
        aria-label="Operational summary page counts"
      >
        {metrics.map(({ label, scope, query, value }) => (
          <div key={label}>
            <dt>{label}</dt>
            <dd
              className={
                query.isFetching || query.isError || value === undefined
                  ? "centre-metric-placeholder"
                  : undefined
              }
            >
              {query.isFetching
                ? "Loading"
                : query.isError || value === undefined
                  ? "Unavailable"
                  : value}
            </dd>
            <small>{scope}</small>
          </div>
        ))}
      </dl>
      <p className="centre-scope">
        Page counts only, not lifetime totals. Receipt and pickup queues are
        filtered by state; progress counts use the first outgoing-delivery page.
      </p>
      {(donations.isError || progress.isError) && (
        <div className="centre-state">
          <p role="alert">Some summary counts could not be loaded.</p>
          <div className="flex flex-wrap gap-2 mt-2">
            {donations.isError && (
              <Button
                variant="secondary"
                onClick={() => void donations.refetch()}
              >
                Retry receipt summary
              </Button>
            )}
            {progress.isError && (
              <Button
                variant="secondary"
                onClick={() => void progress.refetch()}
              >
                Retry delivery summary
              </Button>
            )}
          </div>
        </div>
      )}
      <nav className="centre-quick-actions" aria-label="Quick actions">
        {actions.map(([to, title, description, Icon]) => (
          <Link key={to} to={to}>
            <Icon size={20} className="mt-1 shrink-0" aria-hidden="true" />
            <span>
              <strong>{title}</strong>
              <span>{description}</span>
            </span>
          </Link>
        ))}
      </nav>
      <section
        aria-label="Deliveries awaiting pickup"
        aria-busy={pickups.isFetching}
      >
        <div className="centre-section-heading">
          <h2>Deliveries awaiting pickup</h2>
          <Link className="centre-text-link" to="/centre/deliveries">
            View outgoing deliveries
          </Link>
        </div>
        <p className="centre-scope">
          Up to 10 assigned deliveries on this page.{" "}
          {pickups.currentData?.meta.nextCursor
            ? "More records may be available; open outgoing deliveries to continue."
            : "Open outgoing deliveries for other states and pages."}
        </p>
        {pickups.isFetching ? (
          <p className="centre-state" role="status">
            Loading deliveries awaiting pickup...
          </p>
        ) : pickups.isError ? (
          <div className="centre-state">
            <p role="alert">{deliveryError(pickups.error, true)}</p>
            <Button
              className="mt-3"
              variant="secondary"
              onClick={() => void pickups.refetch()}
            >
              Retry pickups
            </Button>
          </div>
        ) : rows.length ? (
          <ul
            className="centre-delivery-grid"
            aria-label="Pending pickup records"
          >
            {rows.map((row) => (
              <li key={row.id}>
                <CentreDeliveryCard
                  row={row}
                  pickup
                  selected={(selected ?? rows[0]?.id) === row.id}
                  onSelect={() => setSelected(row.id)}
                />
              </li>
            ))}
          </ul>
        ) : (
          <p className="centre-state">
            No assigned deliveries awaiting pickup on this page. Other pages or
            states may contain deliveries.
          </p>
        )}
      </section>
      {!pickups.isFetching && !pickups.isError && (
        <CentreDeliveryLocations
          rows={rows}
          selected={selected}
          onSelect={setSelected}
        />
      )}
    </PageEntrance>
  );
}
