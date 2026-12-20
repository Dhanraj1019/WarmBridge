import { useState } from "react";
import { Link } from "react-router-dom";
import { FilePlus2, ListChecks, Truck, RefreshCw } from "lucide-react";
import { useAppSelector } from "../../app/hooks";
import { PageEntrance } from "../../components/shared/PageEntrance";
import { PageHeader } from "../../components/shared/PageHeader";
import { StatusBadge } from "../../components/shared/StatusBadge";
import { Button } from "../../components/ui/Button";
import { useGetDeliveriesQuery } from "../deliveries/api";
import { deliveryError } from "../deliveries/contracts";
import { useGetRequirementsQuery } from "../requirements/api";
import { requirementError } from "../requirements/contracts";
import { useGetOwnOrganizationQuery } from "../locations/own-organization";
import { ShelterDeliveryCard } from "./ShelterDeliveryCard";
import { ShelterDeliveryLocations } from "./ShelterDeliveryLocations";
import { PriorityRequirementCard } from "./PriorityRequirementCard";
import { isOpenRequirement, priorityRequirements } from "./delivery-view";
import "./shelter.css";
const queryOptions = { refetchOnFocus: true, refetchOnReconnect: true };
const actions = [
  [
    "/shelter/requirements/new",
    "New requirement",
    "Request the supplies your shelter needs.",
    FilePlus2,
  ],
  [
    "/shelter/requirements",
    "Requirements",
    "Review targets and verified fulfilment.",
    ListChecks,
  ],
  [
    "/shelter/deliveries",
    "Incoming deliveries",
    "Monitor supplies and review arrivals.",
    Truck,
  ],
] as const;
export function ShelterOverview() {
  const profile = useAppSelector((state) => state.session.profile)!;
  const verification = useGetDeliveriesQuery(
    { limit: 10, state: "AWAITING_VERIFICATION", includeLocations: true },
    queryOptions,
  );
  const incoming = useGetDeliveriesQuery({ limit: 25 }, queryOptions);
  const requirements = useGetRequirementsQuery({ limit: 25 }, queryOptions);
  const organizations = useGetOwnOrganizationQuery(undefined, queryOptions);
  const candidate = organizations.currentData?.data;
  const organization =
    candidate &&
    candidate.id === profile.organizationId &&
    candidate.type === "SHELTER"
      ? candidate
      : undefined;
  const rows = (verification.currentData?.data ?? []).filter(
    (row) => row.state === "AWAITING_VERIFICATION",
  );
  const open = (requirements.currentData?.data ?? []).filter(isOpenRequirement);
  const priority = priorityRequirements(requirements.currentData?.data ?? []);
  const [selected, setSelected] = useState<string>();
  if (
    selected &&
    !verification.isFetching &&
    !rows.some((row) => row.id === selected)
  )
    setSelected(undefined);
  const name =
    organization?.name ??
    rows.find((row) => row.shelter?.id === profile.organizationId)?.shelter
      ?.name;
  const metrics = [
    {
      label: "Open requirements",
      scope: "Requirement page (max 25)",
      query: requirements,
      value: requirements.currentData ? open.length : undefined,
    },
    {
      label: "Critical requirements",
      scope: "Open on requirement page",
      query: requirements,
      value: requirements.currentData
        ? open.filter((row) => row.urgency === "CRITICAL").length
        : undefined,
    },
    {
      label: "Incoming deliveries",
      scope: "Delivery page (max 25)",
      query: incoming,
      value: incoming.currentData?.data.filter((row) =>
        ["AVAILABLE", "ASSIGNED", "IN_TRANSIT"].includes(row.state),
      ).length,
    },
    {
      label: "Awaiting verification",
      scope: "Verification page (max 10)",
      query: verification,
      value: verification.currentData ? rows.length : undefined,
    },
  ];
  const refresh = () => {
    void verification.refetch();
    void incoming.refetch();
    void requirements.refetch();
    void organizations.refetch();
  };
  return (
    <PageEntrance className="shelter-workspace">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <PageHeader
          title="Shelter overview"
          description={
            name ??
            (organizations.isFetching
              ? "Loading your shelter..."
              : "Your assigned shelter")
          }
        />
        <Button
          variant="secondary"
          onClick={refresh}
          disabled={
            verification.isFetching ||
            incoming.isFetching ||
            requirements.isFetching ||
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
            {organization.active ? "Active shelter" : "Inactive shelter"}
          </StatusBadge>
        </p>
      )}
      {organizations.isError && (
        <p className="mt-2 text-sm text-muted-foreground">
          Shelter details unavailable.{" "}
          <button
            className="underline min-h-11"
            onClick={() => void organizations.refetch()}
          >
            Retry shelter details
          </button>
        </p>
      )}
      <dl
        className="shelter-metrics"
        aria-label="Operational summary page counts"
      >
        {metrics.map(({ label, scope, query, value }) => (
          <div key={label}>
            <dt>{label}</dt>
            <dd
              className={
                query.isFetching || query.isError || value === undefined
                  ? "shelter-metric-placeholder"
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
      <p className="shelter-scope">
        Page counts only. Open includes partially fulfilled requirements;
        incoming means available, assigned or in transit. Allocations are
        commitments, not verified receipt.
      </p>
      {incoming.isError && (
        <div className="shelter-state">
          <p role="alert">Incoming summary counts could not be loaded.</p>
          <Button
            className="mt-2"
            variant="secondary"
            onClick={() => void incoming.refetch()}
          >
            Retry incoming summary
          </Button>
        </div>
      )}
      <nav className="shelter-quick-actions" aria-label="Quick actions">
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
        aria-label="Deliveries awaiting verification"
        aria-busy={verification.isFetching}
      >
        <div className="shelter-section-heading">
          <h2>Deliveries awaiting verification</h2>
          <Link className="shelter-text-link" to="/shelter/deliveries">
            View incoming deliveries
          </Link>
        </div>
        <p className="shelter-scope">
          Up to 10 deliveries on this verification page.{" "}
          {verification.currentData?.meta.nextCursor
            ? "More records may be available; open incoming deliveries to continue."
            : "Open incoming deliveries for other states and pages."}
        </p>
        {verification.isFetching ? (
          <p className="shelter-state" role="status">
            Loading deliveries awaiting verification...
          </p>
        ) : verification.isError ? (
          <div className="shelter-state">
            <p role="alert">{deliveryError(verification.error, true)}</p>
            <Button
              className="mt-3"
              variant="secondary"
              onClick={() => void verification.refetch()}
            >
              Retry verification queue
            </Button>
          </div>
        ) : rows.length ? (
          <ul
            className="shelter-delivery-grid"
            aria-label="Awaiting verification records"
          >
            {rows.map((row) => (
              <li key={row.id}>
                <ShelterDeliveryCard
                  row={row}
                  review
                  selected={(selected ?? rows[0]?.id) === row.id}
                  onSelect={() => setSelected(row.id)}
                />
              </li>
            ))}
          </ul>
        ) : (
          <p className="shelter-state">
            No deliveries awaiting verification on this page. Other pages or
            states may contain deliveries.
          </p>
        )}
      </section>
      <section
        aria-label="Priority requirements"
        aria-busy={requirements.isFetching}
      >
        <div className="shelter-section-heading">
          <h2>Priority requirements</h2>
          <Link className="shelter-text-link" to="/shelter/requirements">
            View all requirements
          </Link>
        </div>
        <p className="shelter-scope">
          Up to 3 open requirements from the first 25 records, ordered by
          urgency. Other pages may contain additional priority needs.
        </p>
        {requirements.isFetching ? (
          <p className="shelter-state" role="status">
            Loading requirements...
          </p>
        ) : requirements.isError ? (
          <div className="shelter-state">
            <p role="alert">{requirementError(requirements.error, "read")}</p>
            <Button
              className="mt-3"
              variant="secondary"
              onClick={() => void requirements.refetch()}
            >
              Retry requirements
            </Button>
          </div>
        ) : priority.length ? (
          <ul
            className="shelter-requirement-grid"
            aria-label="Priority requirement records"
          >
            {priority.map((row) => (
              <li key={row.id}>
                <PriorityRequirementCard row={row} />
              </li>
            ))}
          </ul>
        ) : (
          <p className="shelter-state">
            No open requirements on this page. View all requirements to check
            other records and pages.
          </p>
        )}
      </section>
      {!verification.isFetching && !verification.isError && (
        <ShelterDeliveryLocations
          rows={rows}
          selected={selected}
          onSelect={setSelected}
        />
      )}
    </PageEntrance>
  );
}
