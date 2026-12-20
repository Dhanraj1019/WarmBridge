import { useState } from "react";
import { Link } from "react-router-dom";
import {
  Download,
  RefreshCw,
  PackageCheck,
  CheckCircle2,
  Target,
  Warehouse,
  Users,
  Truck,
  TriangleAlert,
  ClipboardList,
  Info,
  ShieldAlert,
  FileDown,
} from "lucide-react";
import { Card } from "../components/ui/Card";
import { Button } from "../components/ui/Button";
import { PageHeader } from "../components/shared/PageHeader";
import {
  useAnalyticsOverviewQuery,
  type ReportingPeriod,
} from "../features/analytics/api";
import {
  Bars,
  DataTable,
  InventoryDistribution,
  Trend,
} from "../features/analytics/Charts";
import { number, title } from "../features/analytics/presentation";
import {
  downloadReport,
  reportNames,
  type ReportKind,
} from "../features/analytics/export";
import {
  AttentionItem,
  DeliveryMetrics,
  FulfillmentIndicator,
  KpiCard,
  PriorityLabel,
  RequirementProgress,
  StatusLabel,
} from "../features/analytics/AnalyticsVisuals";
import {
  deliveryTones,
  type AnalyticsTone,
} from "../features/analytics/visuals";
import "../features/analytics/analytics.css";
const kpiIcons = [
  PackageCheck,
  CheckCircle2,
  Target,
  Warehouse,
  Users,
  Truck,
  TriangleAlert,
  ClipboardList,
];

const percent = (n: number | null) =>
  n === null ? "Unavailable" : `${number(n)}%`;
export default function AnalyticsPage() {
  const [period, setPeriod] = useState<ReportingPeriod>("campaign");
  const [category, setCategory] = useState(""),
    [centre, setCentre] = useState(""),
    [shelter, setShelter] = useState("");
  const [sort, setSort] = useState("name"),
    [kind, setKind] = useState<ReportKind>("summary");
  const query = useAnalyticsOverviewQuery(period),
    report = query.currentData?.data;
  const busy = query.isFetching;
  const controls = (
    <>
      <label className="analytics-field">
        Activity period
        <select
          aria-label="Activity period"
          value={period}
          onChange={(e) => setPeriod(e.target.value as ReportingPeriod)}
        >
          <option value="campaign">Entire campaign</option>
          <option value="7d">Last 7 days (UTC)</option>
          <option value="30d">Last 30 days (UTC)</option>
        </select>
      </label>
      <Button
        variant="secondary"
        disabled={busy}
        onClick={() => void query.refetch()}
      >
        <RefreshCw size={16} aria-hidden="true" />
        {busy ? "Refreshing…" : "Refresh"}
      </Button>
      <Button
        disabled={!report || busy || query.isError}
        onClick={() => report && downloadReport(report, kind)}
      >
        <Download size={16} aria-hidden="true" />
        Export CSV
      </Button>
    </>
  );
  if (!report)
    return (
      <div className="analytics-page grid gap-6">
        <PageHeader
          title="Analytics and Reports"
          description="Campaign impact and operational performance"
          actions={controls}
        />
        <Card>
          {query.isError ? (
            <div role="alert">
              <h2 className="font-semibold">Analytics could not be loaded</h2>
              <p className="mt-2">
                Complete, authorized data is required. Check your connection and
                backend availability, then retry.
              </p>
              <Button
                className="mt-4"
                disabled={busy}
                onClick={() => void query.refetch()}
              >
                Retry analytics
              </Button>
            </div>
          ) : (
            <div role="status" className="min-h-48">
              Loading campaign analytics…
            </div>
          )}
        </Card>
      </div>
    );
  const centreRows = report.centres
    .filter((r) => !centre || r.id === centre)
    .sort((a, b) =>
      sort === "quantity"
        ? b.received - a.received
        : a.name.localeCompare(b.name),
    );
  const shelterRows = report.shelters
    .filter((r) => !shelter || r.id === shelter)
    .sort((a, b) =>
      sort === "quantity"
        ? b.outstanding - a.outstanding
        : a.name.localeCompare(b.name),
    );
  const volunteerRows = [...report.volunteerContributions].sort((a, b) =>
    sort === "quantity"
      ? b.verifiedItems - a.verifiedItems
      : a.name.localeCompare(b.name),
  );
  const inventoryRows = report.inventoryCategories.filter(
      (r) => !category || r.category === category,
    ),
    needs = report.requirementCategories.filter(
      (r) => !category || r.category === category,
    );
  const kpis = [
    [
      "Actual items received",
      number(report.donations.received),
      "Campaign receipts",
    ],
    [
      "Verified items delivered",
      number(report.deliveries.verifiedReceived),
      "Shelter-confirmed units",
    ],
    [
      "Requirement fulfillment",
      percent(report.requirements.fulfillmentPercent),
      "Quantity-weighted current requests",
    ],
    [
      "Available inventory",
      number(report.inventory.available),
      "Current clothing units",
    ],
    [
      "Active volunteers",
      number(report.volunteers.active),
      `Of ${number(report.volunteers.total)} managed volunteers`,
    ],
    [
      "Ongoing deliveries",
      number(report.deliveries.ongoing),
      "Current delivery records",
    ],
    [
      "Critical unmet requirements",
      number(report.requirements.critical),
      "Current requirement records",
    ],
    [
      "Unresolved discrepancies",
      number(report.deliveries.unresolved),
      "Awaiting administrator review",
    ],
  ];
  const kpiTones: AnalyticsTone[] = [
    "amber",
    "success",
    "blue",
    "navy",
    "blue",
    "amber",
    report.requirements.critical > 0 ? "critical" : "muted",
    report.deliveries.unresolved > 0 ? "amber" : "muted",
  ];
  return (
    <div className="analytics-page grid gap-6">
      <PageHeader
        eyebrow="Administrator workspace"
        title="Analytics and Reports"
        description={`Campaign: ${report.campaignId}`}
        actions={controls}
      />
      <p className="text-sm text-muted-foreground">
        Last refreshed:{" "}
        <time dateTime={report.generatedAt}>
          {new Date(report.generatedAt).toLocaleString("en-IN", {
            timeZone: "UTC",
          })}{" "}
          UTC
        </time>
        . {report.period.scope}. Clothing units include pairs of socks;
        delivered items do not represent unique people helped.
      </p>
      {query.isError && (
        <p role="alert" className="rounded border border-border p-4">
          Refresh failed. The report below is the previous successful snapshot;
          exports are paused until a successful refresh.
        </p>
      )}
      <section aria-label="Campaign impact" className="analytics-kpis">
        {kpis.map(([label, value, hint], index) => (
          <KpiCard
            key={label}
            label={label}
            value={value}
            hint={hint}
            Icon={kpiIcons[index]!}
            tone={kpiTones[index]!}
          />
        ))}
      </section>
      <Card>
        <h2>Operational attention</h2>
        <div className="mt-4 grid gap-3 sm:grid-cols-2 xl:grid-cols-3">
          {report.attention.map((row) => (
            <AttentionItem key={row.kind} item={row} />
          ))}
        </div>
      </Card>
      <Card>
        <h2>Donation and distribution trends</h2>
        <p className="analytics-note">
          Selected activity period:{" "}
          {period === "campaign"
            ? "Entire campaign"
            : period === "7d"
              ? "Last 7 UTC calendar days, including today"
              : "Last 30 UTC calendar days, including today"}
          . Received: {number(report.activity.received)} units; verified
          delivered: {number(report.activity.verifiedDelivered)} units.
        </p>
        <Trend report={report} />
      </Card>
      <section aria-label="Breakdown filters" className="analytics-filters">
        <label className="analytics-field">
          Category
          <select
            value={category}
            onChange={(e) => setCategory(e.target.value)}
          >
            <option value="">All categories</option>
            {report.inventoryCategories.map((r) => (
              <option key={r.category} value={r.category}>
                {title(r.category)}
              </option>
            ))}
          </select>
        </label>
        <label className="analytics-field">
          Collection centre
          <select value={centre} onChange={(e) => setCentre(e.target.value)}>
            <option value="">All centres</option>
            {report.centres.map((r) => (
              <option key={r.id} value={r.id}>
                {r.name}
              </option>
            ))}
          </select>
        </label>
        <label className="analytics-field">
          Shelter
          <select value={shelter} onChange={(e) => setShelter(e.target.value)}>
            <option value="">All shelters</option>
            {report.shelters.map((r) => (
              <option key={r.id} value={r.id}>
                {r.name}
              </option>
            ))}
          </select>
        </label>
        <label className="analytics-field">
          Table sort
          <select value={sort} onChange={(e) => setSort(e.target.value)}>
            <option value="name">Name</option>
            <option value="quantity">Quantity (descending)</option>
          </select>
        </label>
        <Button
          variant="secondary"
          onClick={() => {
            setCategory("");
            setCentre("");
            setShelter("");
            setSort("name");
            setPeriod("campaign");
          }}
        >
          Reset filters
        </Button>
        <p className="text-sm text-muted-foreground sm:col-span-2">
          Filters affect their labeled category or organization breakdowns only.
          KPI cards and CSV reports retain campaign/current totals.
        </p>
      </section>
      <Card className="analytics-inventory-delivery">
        <section
          className="analytics-inventory-overview"
          aria-labelledby="analytics-inventory-heading"
        >
          <h2 id="analytics-inventory-heading">
            Current inventory distribution
          </h2>
          <p className="analytics-note">
            Campaign received total: {number(report.inventory.received)} units.
            Category filter applies to the table below.
          </p>
          <dl className="analytics-inventory-totals">
            <div>
              <dt>Received quantity</dt>
              <dd>
                {number(report.inventory.received)} <span>units</span>
              </dd>
            </div>
            <div data-tone="success">
              <dt>Available quantity</dt>
              <dd>
                {number(report.inventory.available)} <span>units</span>
              </dd>
            </div>
            <div className="analytics-inventory-delivered">
              <dt>Delivered quantity</dt>
              <dd>
                {number(report.inventory.delivered)} <span>units</span>
              </dd>
            </div>
          </dl>
          <InventoryDistribution inventory={report.inventory} />
          <details className="mt-4">
            <summary className="py-2">
              Inventory by category{category ? `: ${title(category)}` : ""}
            </summary>
            <DataTable
              label="Inventory categories"
              headings={[
                "Category",
                "Received",
                "Available",
                "Reserved",
                "In transit",
                "Delivered",
                "Unaccounted",
                "Written off",
              ]}
              rows={inventoryRows.map((r) => [
                title(r.category),
                ...[
                  r.received,
                  r.available,
                  r.reserved,
                  r.inTransit,
                  r.delivered,
                  r.unaccounted,
                  r.writtenOff,
                ].map(number),
              ])}
            />
          </details>
        </section>
        <section
          className="analytics-delivery-overview"
          aria-labelledby="analytics-delivery-heading"
        >
          <h2 id="analytics-delivery-heading">Delivery performance</h2>
          <p className="analytics-note">
            Current delivery states and verified outcomes. Completion excludes
            cancelled records; available and assigned deliveries await physical
            pickup.
          </p>
          <div className="analytics-performance-grid">
            <section
              className="analytics-performance-group analytics-delivery-states"
              aria-labelledby="analytics-delivery-states-heading"
            >
              <h3 id="analytics-delivery-states-heading">
                Delivery states & completion
              </h3>
              <div className="analytics-delivery-headline">
                <div
                  data-tone={
                    report.deliveries.completionPercent === null
                      ? "muted"
                      : "success"
                  }
                >
                  <span>Verified completion</span>
                  <strong>
                    {percent(report.deliveries.completionPercent)}
                  </strong>
                  <small>Of non-cancelled records</small>
                </div>
                <div
                  data-tone={
                    report.deliveries.awaitingPickup ? "amber" : "muted"
                  }
                >
                  <span>Awaiting pickup</span>
                  <strong>{number(report.deliveries.awaitingPickup)}</strong>
                  <small>Available + assigned records</small>
                </div>
              </div>
              {report.deliveries.records ? (
                <Bars
                  rows={report.deliveries.states.map((r) => ({
                    label: title(r.state),
                    value: r.records,
                    tone: deliveryTones[r.state],
                    state: r.state,
                  }))}
                  unit="records"
                />
              ) : (
                <p>No deliveries have been recorded.</p>
              )}
            </section>
            <DeliveryMetrics deliveries={report.deliveries} />
          </div>
        </section>
      </Card>
      <Card>
        <h2>
          Shelter requirement fulfillment
          {category ? `: ${title(category)}` : ""}
        </h2>
        <p className="analytics-note">
          Requested target (amber) / verified credited toward current requests
          (green). Fulfillment is quantity-weighted. Withdrawn history is
          retained in verified totals; active commitments remain visible.
        </p>
        {report.requirements.records ? (
          <div className="analytics-requirement-grid">
            {needs.map((row) => (
              <RequirementProgress key={row.category} row={row} />
            ))}
          </div>
        ) : (
          <p>No shelter requirements have been recorded.</p>
        )}
        <p className="analytics-note">
          {number(report.requirements.open)} open or committed records ·{" "}
          {number(report.requirements.fulfilledRecords)} fulfilled ·{" "}
          {number(report.requirements.withdrawn)} withdrawn ·{" "}
          {number(report.requirements.overcommitted)} overcommitted units.
        </p>
        <DataTable
          label="Requirement priorities"
          headings={[
            "Priority",
            "Records",
            "Outstanding units",
            "Verified fulfilled units",
          ]}
          rows={report.priorities.map((r) => [
            <PriorityLabel priority={r.priority} outstanding={r.outstanding} />,
            number(r.records),
            number(r.outstanding),
            number(r.fulfilled),
          ])}
        />
      </Card>
      <Card>
        <h2>Donation collection</h2>
        <p className="analytics-note">
          {number(report.donations.records)} records ·{" "}
          {number(report.donations.pendingRecords)} pending pledges ·{" "}
          {number(report.donations.receivedRecords)} received ·{" "}
          {number(report.donations.cancelledRecords)} cancelled ·{" "}
          {number(report.donations.walkInRecords)} walk-ins. Pledged quantities
          include original cancelled pledges; pending pledges are not received
          inventory.
        </p>
        <DataTable
          label="Donation categories"
          columnTones={[undefined, undefined, "amber", "success", "amber"]}
          headings={[
            "Category",
            "Records",
            "Pledged units",
            "Received units",
            "Pending pledged units",
          ]}
          rows={report.donationCategories
            .filter((r) => !category || r.category === category)
            .map((r) => [
              title(r.category),
              number(r.records),
              number(r.pledged),
              number(r.received),
              number(r.pendingPledged),
            ])}
        />
      </Card>
      <Card>
        <h2>Collection centre performance</h2>
        <p className="analytics-note">
          Current inventory counters, including inactive centres.{" "}
          {report.organizations.activeCentres} active of{" "}
          {report.organizations.centres} registered centres. Comparison:
          received (amber) / available (green).
        </p>
        <Bars
          primaryLabel="Received units"
          secondaryLabel="Available units"
          rows={centreRows.map((r) => ({
            label: r.name,
            value: r.received,
            secondary: r.available,
          }))}
        />
        <DataTable
          label="Collection centre performance"
          headings={[
            "Centre",
            "Status",
            "Received",
            "Available",
            "Reserved",
            "In transit",
            "Delivered",
            "Unaccounted",
            "Written off",
          ]}
          rows={centreRows.map((r) => [
            <Link to={`/admin/collection-centres/${encodeURIComponent(r.id)}`}>
              {r.name}
            </Link>,
            <StatusLabel active={r.active} />,
            ...[
              r.received,
              r.available,
              r.reserved,
              r.inTransit,
              r.delivered,
              r.unaccounted,
              r.writtenOff,
            ].map(number),
          ])}
        />
      </Card>
      <Card>
        <h2>Shelter performance</h2>
        <p className="analytics-note">
          {report.organizations.activeShelters} active of{" "}
          {report.organizations.shelters} registered shelters. Comparison:
          current requested (amber) / credited fulfilled (green). Exact
          outstanding quantities appear below. No location data is included.
        </p>
        <Bars
          primaryLabel="Requested target"
          secondaryLabel="Verified credited toward target"
          rows={shelterRows.map((r) => ({
            label: `${r.name} · ${number(r.outstanding)} outstanding`,
            value: r.requested,
            secondary: r.creditedFulfilled,
          }))}
        />
        <DataTable
          label="Shelter performance"
          headings={[
            "Shelter",
            "Status",
            "Requested",
            "Verified fulfilled",
            "Outstanding",
            "Fulfillment",
            "Open",
            "Critical",
          ]}
          rows={shelterRows.map((r) => [
            <Link to={`/admin/shelters/${encodeURIComponent(r.id)}`}>
              {r.name}
            </Link>,
            <StatusLabel active={r.active} />,
            number(r.requested),
            number(r.fulfilled),
            number(r.outstanding),
            <FulfillmentIndicator value={r.fulfillmentPercent} />,
            number(r.open),
            number(r.critical),
          ])}
        />
      </Card>
      <Card>
        <h2>Volunteer contributions</h2>
        <p className="analytics-note">
          {report.volunteers.active} active · {report.volunteers.inactive}{" "}
          inactive · {report.volunteers.withAssignments} with ongoing
          assignments · {report.volunteers.withCompletions} with verified
          completions · {report.volunteers.withoutCompletions} without
          completions. Contributions use the delivery record’s authoritative
          volunteer association.
        </p>
        <DataTable
          label="Volunteer contributions"
          headings={[
            "Volunteer",
            "Status",
            "Assigned",
            "Ongoing",
            "Verified completed",
            "Verified delivered units",
          ]}
          rows={volunteerRows.map((r) => [
            r.active === null ? (
              r.name
            ) : (
              <Link to={`/admin/volunteers/${encodeURIComponent(r.id)}`}>
                {r.name}
              </Link>
            ),
            <StatusLabel active={r.active} />,
            number(r.assigned),
            number(r.ongoing),
            number(r.completed),
            number(r.verifiedItems),
          ])}
        />
      </Card>
      <Card
        id="data-quality"
        className="analytics-quality"
        data-tone={report.quality.warnings.length ? "amber" : "blue"}
      >
        <h2>
          {report.quality.warnings.length ? (
            <ShieldAlert size={20} aria-hidden="true" />
          ) : (
            <Info size={20} aria-hidden="true" />
          )}
          Data quality and completeness
        </h2>
        <div className="analytics-quality-labels">
          <span className="analytics-status" data-tone="success">
            <CheckCircle2 size={14} aria-hidden="true" />
            Source pages complete
          </span>
          {!report.trends.available && (
            <span className="analytics-status" data-tone="muted">
              Historical verification dates unavailable
            </span>
          )}
          {report.quality.warnings.length > 0 && (
            <span className="analytics-status" data-tone="amber">
              {number(report.quality.warnings.length)} quality notices
            </span>
          )}
        </div>
        <p className="analytics-note">
          {report.quality.consistency}. All source pages retrieved. Totals may
          briefly differ during concurrent business updates.
        </p>
        {report.quality.warnings.length ? (
          <ul className="list-disc space-y-2 pl-5 text-sm">
            {report.quality.warnings.map((w) => (
              <li key={w}>{w}</li>
            ))}
          </ul>
        ) : (
          <p>No data quality notices in this report.</p>
        )}
      </Card>
      <Card className="analytics-export">
        <h2 className="flex items-center gap-2">
          <FileDown size={21} aria-hidden="true" />
          Report exports
        </h2>
        <p className="analytics-note">
          UTF-8 CSV with scope, units and quality notices. Exports include
          campaign/current tables for every organization, regardless of
          breakdown filters.
        </p>
        <div className="analytics-export-controls">
          <label className="analytics-field">
            Report type
            <select
              value={kind}
              onChange={(e) => setKind(e.target.value as ReportKind)}
            >
              {Object.entries(reportNames).map(([key, name]) => (
                <option key={key} value={key}>
                  {name}
                </option>
              ))}
            </select>
          </label>
          <Button
            disabled={busy || query.isError}
            onClick={() => downloadReport(report, kind)}
          >
            <Download size={16} aria-hidden="true" />
            Download report
          </Button>
        </div>
      </Card>
    </div>
  );
}
