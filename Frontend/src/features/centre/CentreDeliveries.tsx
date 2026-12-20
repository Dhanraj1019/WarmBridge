import { useState } from "react";
import { RefreshCw } from "lucide-react";
import { PageEntrance } from "../../components/shared/PageEntrance";
import { PageHeader } from "../../components/shared/PageHeader";
import { Button } from "../../components/ui/Button";
import { Label } from "../../components/ui/Label";
import { Select } from "../../components/ui/Select";
import { useGetDeliveriesQuery } from "../deliveries/api";
import { deliveryError } from "../deliveries/contracts";
import { deliveryStates, stateLabels } from "../allocations/contracts";
import type { AllocationsParams } from "../allocations/api";
import { categories, categoryLabel } from "../donations/contracts";
import { CentreDeliveryCard } from "./CentreDeliveryCard";
import { CentreDeliveryLocations } from "./CentreDeliveryLocations";
import {
  centreViews as tabs,
  centreViewMatches,
  prioritizeCentreDeliveries,
} from "./delivery-view";
import "./centre.css";

export function CentreDeliveries() {
  const [view, setView] = useState<(typeof tabs)[number][0]>("pending");
  const [filters, setFilters] = useState<AllocationsParams>({ limit: 25 });
  const [pages, setPages] = useState<string[]>([]);
  const [selected, setSelected] = useState<string>();
  const query = useGetDeliveriesQuery(
    { ...filters, includeLocations: true, cursor: pages.at(-1) },
    {
      refetchOnFocus: true,
      refetchOnReconnect: true,
      refetchOnMountOrArgChange: true,
    },
  );
  const rows = query.currentData?.data ?? [];
  const visible = prioritizeCentreDeliveries(
    rows.filter((row) => centreViewMatches(row, view)),
  );
  if (
    selected &&
    !query.isFetching &&
    !visible.some((row) => row.id === selected)
  )
    setSelected(undefined);
  const chosen =
    visible.find((row) => row.id === selected && row.state !== "CANCELLED") ??
    visible.find((row) => row.state !== "CANCELLED");
  const filtered = !!filters.category || !!filters.state;
  return (
    <PageEntrance className="centre-workspace">
      <PageHeader
        title="Outgoing deliveries"
        description="Manage reserved supplies, volunteer pickups and delivery progress."
      />
      <div
        className="centre-tabs"
        role="tablist"
        aria-label="Outgoing delivery views"
        onKeyDown={(event) => {
          const index = tabs.findIndex(([id]) => id === view);
          const next =
            event.key === "ArrowRight"
              ? (index + 1) % tabs.length
              : event.key === "ArrowLeft"
                ? (index + tabs.length - 1) % tabs.length
                : event.key === "Home"
                  ? 0
                  : event.key === "End"
                    ? tabs.length - 1
                    : -1;
          if (next < 0) return;
          event.preventDefault();
          setView(tabs[next][0]);
          setSelected(undefined);
          document.getElementById(`centre-tab-${tabs[next][0]}`)?.focus();
        }}
      >
        {tabs.map(([id, label]) => (
          <button
            type="button"
            key={id}
            id={`centre-tab-${id}`}
            role="tab"
            tabIndex={view === id ? 0 : -1}
            aria-selected={view === id}
            aria-controls="centre-deliveries-panel"
            onClick={() => {
              setView(id);
              setSelected(undefined);
            }}
          >
            {label}
          </button>
        ))}
      </div>
      <div className="centre-toolbar">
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
              setSelected(undefined);
            }}
          >
            <option value="">All categories</option>
            {categories.map((category) => (
              <option key={category} value={category}>
                {categoryLabel(category)}
              </option>
            ))}
          </Select>
        </div>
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
              setSelected(undefined);
            }}
          >
            <option value="">All states</option>
            {deliveryStates.map((state) => (
              <option key={state} value={state}>
                {stateLabels[state]}
              </option>
            ))}
          </Select>
        </div>
        {!query.isFetching && !query.isError && (
          <p role="status" className="centre-toolbar-count">
            Showing {visible.length} of {rows.length} returned records on this
            page
          </p>
        )}
        <Button
          variant="secondary"
          disabled={query.isFetching}
          onClick={() => void query.refetch()}
        >
          <RefreshCw size={16} aria-hidden="true" />
          Refresh deliveries
        </Button>
      </div>
      <section
        role="tabpanel"
        id="centre-deliveries-panel"
        aria-labelledby={`centre-tab-${view}`}
        tabIndex={0}
        aria-busy={query.isFetching}
      >
        <p className="centre-scope">
          Tabs group the current page only. Category and state filters apply on
          the server; other pages may contain additional deliveries.
        </p>
        {query.isFetching ? (
          <p role="status" className="centre-state">
            Loading deliveries…
          </p>
        ) : query.isError ? (
          <div className="centre-state">
            <p role="alert">{deliveryError(query.error, true)}</p>
            <Button
              variant="secondary"
              className="mt-3"
              onClick={() => void query.refetch()}
            >
              Retry deliveries
            </Button>
          </div>
        ) : (
          <>
            {visible.length ? (
              <ul
                className="centre-delivery-grid"
                aria-label="Delivery records"
              >
                {visible.map((row) => (
                  <li key={row.id}>
                    <CentreDeliveryCard
                      row={row}
                      selected={chosen?.id === row.id}
                      onSelect={
                        row.state !== "CANCELLED"
                          ? () => setSelected(row.id)
                          : undefined
                      }
                    />
                  </li>
                ))}
              </ul>
            ) : (
              <div className="centre-state">
                <h2 className="font-medium">
                  {!rows.length && filtered
                    ? "No results matching filters on this page"
                    : view === "pending"
                      ? "No deliveries awaiting pickup on this page"
                      : view === "progress"
                        ? "No deliveries in progress on this page"
                        : view === "history"
                          ? "No historical deliveries on this page"
                          : "No deliveries on this page"}
                </h2>
                <p className="mt-1 text-sm text-muted-foreground">
                  Check other views or filters, or continue to another page when
                  available.
                </p>
              </div>
            )}
            <nav className="centre-pagination" aria-label="Delivery pagination">
              <Button
                variant="secondary"
                disabled={!pages.length}
                onClick={() => {
                  setPages(pages.slice(0, -1));
                  setSelected(undefined);
                }}
              >
                Previous deliveries
              </Button>
              <Button
                variant="secondary"
                disabled={!query.currentData?.meta.nextCursor}
                onClick={() => {
                  setPages([...pages, query.currentData!.meta.nextCursor!]);
                  setSelected(undefined);
                }}
              >
                Next deliveries
              </Button>
            </nav>
            <CentreDeliveryLocations
              rows={visible}
              selected={chosen?.id}
              onSelect={setSelected}
            />
          </>
        )}
      </section>
    </PageEntrance>
  );
}
