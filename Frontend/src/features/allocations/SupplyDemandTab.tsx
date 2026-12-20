import { useState } from "react";
import {
  AlertTriangle,
  Boxes,
  Building2,
  ChevronLeft,
  ChevronRight,
  House,
  MapPin,
  PackageCheck,
  ShieldCheck,
} from "lucide-react";
import { Button } from "../../components/ui/Button";
import { Card } from "../../components/ui/Card";
import { shortReference } from "../../components/shared/RecordDetails";
import { categoryLabel, type Category } from "../donations/contracts";
import { useGetInventoryQuery, type InventoryDto } from "../inventory/api";
import { useGetRequirementsQuery } from "../requirements/api";
import {
  useGetOrganizationsQuery,
  type OrganizationDto,
} from "../locations/api";
import { coordinates, isDemoLocation } from "../locations/location";
import { Directions } from "../locations/Directions";
import "./supply-demand.css";

const number = new Intl.NumberFormat("en-IN");
const quantity = (value: number | undefined) =>
  value === undefined ? "Unavailable" : number.format(value);

function Pagination({
  name,
  page,
  hasNext,
  busy,
  previous,
  next,
}: {
  name: string;
  page: number;
  hasNext: boolean;
  busy: boolean;
  previous: () => void;
  next: () => void;
}) {
  return (
    <nav className="sd-pagination" aria-label={`${name} pagination`}>
      <span>Page {page + 1}</span>
      <div>
        <Button variant="secondary" disabled={!page || busy} onClick={previous}>
          <ChevronLeft size={16} aria-hidden="true" />
          Previous {name}
        </Button>
        <Button variant="secondary" disabled={!hasNext || busy} onClick={next}>
          Next {name}
          <ChevronRight size={16} aria-hidden="true" />
        </Button>
      </div>
    </nav>
  );
}

function InventorySummary({ rows }: { rows?: InventoryDto[] }) {
  if (!rows) return <p>Unavailable</p>;
  if (!rows.length) return <p>No inventory on this page</p>;
  const groups = new Map<
    string,
    { category: Category; unit: string; value: bigint }
  >();
  for (const row of rows) {
    const key = `${row.category}:${row.unit}`;
    const group = groups.get(key) ?? {
      category: row.category,
      unit: row.unit,
      value: 0n,
    };
    group.value += BigInt(row.available);
    groups.set(key, group);
  }
  return (
    <ul className="sd-category-totals">
      {[...groups.entries()].map(([key, group]) => (
        <li key={key}>
          <span>{categoryLabel(group.category)}</span>
          <strong>
            {number.format(group.value)} <small>{group.unit}</small>
          </strong>
        </li>
      ))}
    </ul>
  );
}

function StockAndDemand({
  category,
  organizations,
}: {
  category?: Category;
  organizations: OrganizationDto[];
}) {
  const [supplyPages, setSupplyPages] = useState<string[]>([]);
  const [demandPages, setDemandPages] = useState<string[]>([]);
  const supply = useGetInventoryQuery({
    category,
    limit: 25,
    cursor: supplyPages.at(-1),
  });
  const demand = useGetRequirementsQuery({
    category,
    limit: 25,
    cursor: demandPages.at(-1),
  });
  // Never summarize stale results while a different page is loading or failed.
  const stock =
    !supply.isFetching && !supply.isError
      ? supply.currentData?.data
      : undefined;
  const needs =
    !demand.isFetching && !demand.isError
      ? demand.currentData?.data
      : undefined;
  // Group only the fetched page; each category/unit keeps its own stock card.
  const stockByCentre = new Map<string, InventoryDto[]>();
  for (const row of stock ?? []) {
    const rows = stockByCentre.get(row.centreId) ?? [];
    rows.push(row);
    stockByCentre.set(row.centreId, rows);
  }
  const name = (id: string, type: OrganizationDto["type"]) =>
    organizations.find((row) => row.id === id && row.type === type)?.name ??
    `${type === "CENTRE" ? "Centre" : "Shelter"} ${shortReference(id)}`;
  return (
    <>
      <header className="sd-intro">
        <h2>Supply & demand at a glance</h2>
        <p>
          Current pages only · up to 25 evaluated records per list. These are
          not campaign totals. Names are shown when available on the
          organization page below.
        </p>
      </header>
      <div className="sd-summaries" aria-label="Current page summaries">
        <Card>
          <Building2 aria-hidden="true" size={20} />
          <h3>Collection centres</h3>
          <p className="sd-summary-number">
            {stock
              ? new Set(stock.map((row) => row.centreId)).size
              : "Unavailable"}
          </p>
          <p>Represented on inventory page</p>
        </Card>
        <Card>
          <Boxes aria-hidden="true" size={20} />
          <h3>Available inventory</h3>
          <InventorySummary rows={stock} />
          <p>Inventory page · separate categories & units</p>
        </Card>
        <Card>
          <House aria-hidden="true" size={20} />
          <h3>Shelters</h3>
          <p className="sd-summary-number">
            {needs
              ? new Set(needs.map((row) => row.shelterId)).size
              : "Unavailable"}
          </p>
          <p>Represented on requirements page</p>
        </Card>
        <Card>
          <AlertTriangle aria-hidden="true" size={20} />
          <h3>Critical unmet requirements</h3>
          <p
            className={`sd-summary-number ${needs?.some((row) => row.urgency === "CRITICAL" && row.unallocatedNeed > 0) ? "sd-critical-text" : ""}`}
          >
            {needs
              ? needs.filter(
                  (row) =>
                    row.urgency === "CRITICAL" && row.unallocatedNeed > 0,
                ).length
              : "Unavailable"}
          </p>
          <p>Requirements page · positive unallocated need</p>
        </Card>
      </div>
      <section aria-label="Supply and demand" className="sd-panels">
        <Card className="sd-panel">
          <header className="sd-panel-heading">
            <span className="sd-icon sd-supply-icon">
              <Boxes size={21} aria-hidden="true" />
            </span>
            <div>
              <h2>Collection centres & available supply</h2>
              <p>Stock available to reserve · current inventory page</p>
            </div>
          </header>
          {supply.isFetching ? (
            <p role="status" className="sd-state">
              Loading inventory…
            </p>
          ) : supply.isError ? (
            <div className="sd-state">
              <p role="alert">Inventory could not be loaded.</p>
              <Button variant="quiet" onClick={() => void supply.refetch()}>
                Retry inventory
              </Button>
            </div>
          ) : (
            <>
              <ul className="sd-records">
                {[...stockByCentre.values()].flat().map((row) => (
                  <li
                    key={`${row.centreId}-${row.category}`}
                    className="sd-stock-card"
                  >
                    <div className="sd-record-top">
                      <span className="sd-category">
                        <PackageCheck size={16} aria-hidden="true" />
                        {categoryLabel(row.category)}
                      </span>
                      <span
                        className={`sd-badge ${row.available > 0 ? "sd-available" : "sd-neutral"}`}
                      >
                        {row.available > 0 ? "In stock" : "No available stock"}
                      </span>
                    </div>
                    <h3>{name(row.centreId, "CENTRE")}</h3>
                    <p
                      className={`sd-quantity ${row.available > 0 ? "sd-stock-positive" : ""}`}
                    >
                      {quantity(row.available)}{" "}
                      <span>{row.unit} available</span>
                    </p>
                    <div className="sd-track" aria-hidden="true">
                      <span
                        style={{
                          width: `${row.receivedTotal > 0 ? Math.min(100, (row.available / row.receivedTotal) * 100) : 0}%`,
                        }}
                      />
                    </div>
                    <p className="sd-caption">
                      {row.receivedTotal > 0
                        ? `${number.format(Math.round((row.available / row.receivedTotal) * 100))}% of recorded receipts available`
                        : "No recorded receipts"}
                    </p>
                  </li>
                ))}
              </ul>
              {!stock?.length && (
                <p className="sd-state">
                  No inventory on this page. Check the next page if available.
                </p>
              )}
            </>
          )}
          <Pagination
            name="inventory"
            page={supplyPages.length}
            hasNext={!!supply.currentData?.meta.nextCursor}
            busy={supply.isFetching}
            previous={() => setSupplyPages(supplyPages.slice(0, -1))}
            next={() =>
              setSupplyPages([
                ...supplyPages,
                supply.currentData!.meta.nextCursor!,
              ])
            }
          />
        </Card>
        <Card className="sd-panel">
          <header className="sd-panel-heading">
            <span className="sd-icon">
              <House size={21} aria-hidden="true" />
            </span>
            <div>
              <h2>Shelter requirements & unmet demand</h2>
              <p>Verified receipts & active commitments already deducted</p>
            </div>
          </header>
          {demand.isFetching ? (
            <p role="status" className="sd-state">
              Loading demand…
            </p>
          ) : demand.isError ? (
            <div className="sd-state">
              <p role="alert">Demand could not be loaded.</p>
              <Button variant="quiet" onClick={() => void demand.refetch()}>
                Retry demand
              </Button>
            </div>
          ) : (
            <>
              <ul className="sd-records">
                {needs?.map((row) => (
                  <li key={row.id} className="sd-demand-card">
                    <div className="sd-record-top">
                      <span className="sd-category">
                        {categoryLabel(row.category)}
                      </span>
                      <span
                        className={`sd-badge sd-priority-${row.urgency.toLowerCase()}`}
                      >
                        {row.urgency === "CRITICAL" && (
                          <AlertTriangle size={14} aria-hidden="true" />
                        )}
                        {row.urgency[0] + row.urgency.slice(1).toLowerCase()}{" "}
                        priority
                      </span>
                    </div>
                    <h3>{name(row.shelterId, "SHELTER")}</h3>
                    <p
                      className={`sd-quantity ${row.unallocatedNeed > 0 ? "sd-need-positive" : ""}`}
                    >
                      {quantity(row.unallocatedNeed)}{" "}
                      <span>{row.unit} unallocated</span>
                    </p>
                    {row.unallocatedNeed === 0 && (
                      <p className="sd-caption">
                        No unallocated need. This does not confirm fulfillment.
                      </p>
                    )}
                    <dl className="sd-accounting">
                      <div>
                        <dt>Requested</dt>
                        <dd>
                          {quantity(row.requestedQty)} <span>{row.unit}</span>
                        </dd>
                      </div>
                      <div>
                        <dt>Verified fulfillment</dt>
                        <dd>
                          {quantity(row.deliveredQty)} <span>{row.unit}</span>
                        </dd>
                      </div>
                      <div>
                        <dt>Active commitment</dt>
                        <dd>
                          {quantity(row.activeAllocatedQty)}{" "}
                          <span>{row.unit}</span>
                        </dd>
                      </div>
                    </dl>
                    <p className="sd-caption">
                      Requirement {shortReference(row.id)}
                    </p>
                  </li>
                ))}
              </ul>
              {!needs?.length && (
                <p className="sd-state">
                  No requirements on this page. Check the next page if
                  available.
                </p>
              )}
            </>
          )}
          <Pagination
            name="demand"
            page={demandPages.length}
            hasNext={!!demand.currentData?.meta.nextCursor}
            busy={demand.isFetching}
            previous={() => setDemandPages(demandPages.slice(0, -1))}
            next={() =>
              setDemandPages([
                ...demandPages,
                demand.currentData!.meta.nextCursor!,
              ])
            }
          />
        </Card>
      </section>
    </>
  );
}

/** Presentation for this allocation tab only; all three bounded queries paginate independently. */
export function SupplyDemandTab({ category }: { category?: Category }) {
  const [pages, setPages] = useState<string[]>([]);
  const query = useGetOrganizationsQuery(
    { limit: 25, cursor: pages.at(-1) },
    { refetchOnFocus: true, refetchOnReconnect: true },
  );
  const organizations =
    !query.isError && !query.isFetching ? (query.currentData?.data ?? []) : [];
  return (
    <div className="allocation-supply-demand">
      <StockAndDemand
        key={category ?? "all"}
        category={category}
        organizations={organizations}
      />
      <section className="sd-locations" aria-label="Organization locations">
        <header className="sd-intro">
          <h2>
            <MapPin size={21} aria-hidden="true" />
            Organization locations
          </h2>
          <p>
            Current organization page · only API-authorized details are shown.
            Missing locations are not inferred. Refresh to see location changes.
          </p>
        </header>
        {query.isFetching ? (
          <p role="status" className="sd-state">
            Loading organization locations...
          </p>
        ) : query.isError ? (
          <Card>
            <p role="alert">Organization locations could not be loaded.</p>
          </Card>
        ) : organizations.length ? (
          <ul className="sd-location-grid">
            {organizations.map((location) => {
              const Icon = location.type === "CENTRE" ? Building2 : House;
              return (
                <li key={location.id}>
                  <Card className="sd-location-card">
                    <header className="sd-panel-heading">
                      <span className="sd-icon">
                        <Icon aria-hidden="true" size={21} />
                      </span>
                      <div>
                        <p>
                          {location.type === "CENTRE"
                            ? "Collection centre"
                            : "Shelter"}
                        </p>
                        <h3>{location.name}</h3>
                      </div>
                    </header>
                    <p className="sd-address-label">Authorized address</p>
                    <p className="sd-address">{location.publicAddress}</p>
                    <div className="sd-location-status">
                      <span className="sd-badge sd-neutral">
                        {coordinates(location)
                          ? "Coordinates available"
                          : "Coordinates unavailable"}
                      </span>
                      {isDemoLocation(location) && (
                        <span className="sd-badge sd-priority-high">
                          Synthetic location
                        </span>
                      )}
                      <span className="sd-access-label">
                        <ShieldCheck aria-hidden="true" size={14} />
                        Authorized details only
                      </span>
                    </div>
                    <Directions
                      location={location}
                      label={`Directions to ${location.type === "CENTRE" ? "collection centre" : "shelter"}`}
                    />
                  </Card>
                </li>
              );
            })}
          </ul>
        ) : (
          <p className="sd-state">No organizations on this page.</p>
        )}
        <Pagination
          name="organizations"
          page={pages.length}
          hasNext={!!query.currentData?.meta.nextCursor}
          busy={query.isFetching}
          previous={() => setPages(pages.slice(0, -1))}
          next={() => setPages([...pages, query.currentData!.meta.nextCursor!])}
        />
        <Button variant="quiet" onClick={() => void query.refetch()}>
          Refresh locations
        </Button>
      </section>
    </div>
  );
}
