import { RecordDetails } from "../components/shared/RecordDetails";
import { shortReference } from "../lib/format-reference";
import { useState } from "react";
import { useAppSelector } from "../app/hooks";
import {
  useGetInventoryQuery,
  type InventoryParams,
} from "../features/inventory/api";
import {
  categories,
  categoryLabel,
  donationDate,
} from "../features/donations/contracts";
import { PageHeader } from "../components/shared/PageHeader";
import { PageEntrance } from "../components/shared/PageEntrance";
import { Card } from "../components/ui/Card";
import { Button } from "../components/ui/Button";
import { Input } from "../components/ui/Input";
import { Select } from "../components/ui/Select";
import { Label } from "../components/ui/Label";
const counters = [
  ["receivedTotal", "Received total"],
  ["available", "Available"],
  ["reserved", "Reserved"],
  ["inTransit", "In transit"],
  ["deliveredTotal", "Delivered total"],
  ["unaccountedQty", "Unaccounted quantity"],
  ["writtenOffTotal", "Written-off total"],
] as const;
export default function InventoryPage() {
  const profile = useAppSelector((state) => state.session.profile)!;
  const admin = profile.role === "ADMIN";
  const [filters, setFilters] = useState<InventoryParams>({ limit: 25 });
  const [centreInput, setCentreInput] = useState("");
  const [cursors, setCursors] = useState<string[]>([]);
  const query = useGetInventoryQuery({ ...filters, cursor: cursors.at(-1) });
  return (
    <PageEntrance>
      <PageHeader
        title={admin ? "Campaign inventory" : "Centre inventory"}
        description={
          admin
            ? "Read-only stock across registered collection centres in your campaign."
            : "Physical stock at your assigned collection centre."
        }
      />
      <details className="record-details mt-6 rounded-lg border border-border bg-card p-4"><summary>How inventory is counted</summary>
        <p className="text-sm/6 text-muted-foreground">
          Available is stock ready for use. Received total is the cumulative
          count of physically received items, including stock reserved, in
          transit, delivered, unaccounted or written off. Only available stock
          can be allocated. Pledges do not enter inventory. Stock is pooled by
          centre and category.
        </p>
      </details>
      <div className="workspace-toolbar">
        {admin && (
          <form
            className="space-y-2"
            onSubmit={(event) => {
              event.preventDefault();
              setFilters({
                ...filters,
                centreId: centreInput.trim() || undefined,
              });
              setCursors([]);
            }}
          >
            <Label htmlFor="inventory-centre">Centre reference</Label>
            <div className="flex flex-wrap gap-2">
              <Input
                id="inventory-centre"
                className="min-w-0 flex-1"
                value={centreInput}
                maxLength={128}
                pattern="[A-Za-z0-9][A-Za-z0-9_-]{0,127}"
                onChange={(event) => setCentreInput(event.target.value)}
                placeholder="All registered centres"
              />
              <Button type="submit" variant="secondary">
                Apply centre
              </Button>
            </div>
          </form>
        )}
        <div>
          <Label htmlFor="inventory-category">Category</Label>
          <Select
            id="inventory-category"
            value={filters.category ?? ""}
            onChange={(event) => {
              setFilters({
                ...filters,
                category:
                  (event.target.value as InventoryParams["category"]) ||
                  undefined,
              });
              setCursors([]);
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
      </div>
      <div className="mt-6 space-y-4" aria-busy={query.isFetching}>
        {query.isFetching ? (
          <p role="status">Loading inventory…</p>
        ) : query.isError ? (
          <Card>
            <p role="alert">
              Inventory could not be loaded. Check the centre reference and your
              connection.
            </p>
            <Button className="mt-3" onClick={() => void query.refetch()}>
              Retry inventory
            </Button>
          </Card>
        ) : (
          <>
            {query.currentData?.data.map((row) => (
              <Card
                key={`${shortReference(row.centreId)}#${row.category}`}
                className="space-y-4"
              >
                <div className="flex flex-wrap items-start justify-between gap-3">
                  <div>
                    <h2 className="font-semibold">
                      {categoryLabel(row.category)}
                    </h2>
                    <p className="mt-1 text-xs/5 break-all text-muted-foreground">
                      {shortReference(row.centreId)} · {row.unit}s
                    </p>
                  </div>
                  <span className="text-xs/5 text-muted-foreground">
                    Updated {donationDate(row.updatedAt)} · IST
                  </span>
                </div>
                <dl className="grid grid-cols-2 gap-4 sm:grid-cols-4 xl:grid-cols-7">
                  {counters.map(([key, label]) => (
                    <div
                      key={key}
                      className={
                        key === "available"
                          ? "rounded-md bg-success-bg p-3 text-success"
                          : "p-3"
                      }
                    >
                      <dt className="text-xs/5">{label}</dt>
                      <dd className="mt-1 text-xl/7 font-semibold tabular-nums break-all">
                        {row[key].toLocaleString("en-IN")}
                      </dd>
                    </div>
                  ))}
                </dl>
                <RecordDetails items={[{ label: "Centre reference", value: row.centreId }, { label: "Record version", value: row.version }]} />
              </Card>
            ))}
            {!query.currentData?.data.length && (
              <Card>
                <h2 className="font-semibold">
                  No inventory records on this page
                </h2>
                <p className="mt-2 text-sm/6 text-muted-foreground">
                  {query.currentData?.meta.nextCursor
                    ? "More records may be available on the next page."
                    : "No recorded stock matches these filters. Unreceived pledges are not counted here."}
                </p>
              </Card>
            )}
            <div className="flex flex-wrap gap-3">
              <Button
                variant="secondary"
                disabled={!cursors.length}
                onClick={() => setCursors(cursors.slice(0, -1))}
              >
                Previous inventory
              </Button>
              <Button
                variant="secondary"
                disabled={!query.currentData?.meta.nextCursor}
                onClick={() =>
                  setCursors([...cursors, query.currentData!.meta.nextCursor!])
                }
              >
                Next inventory
              </Button>
              <Button variant="quiet" onClick={() => void query.refetch()}>
                Refresh inventory
              </Button>
            </div>
          </>
        )}
      </div>
    </PageEntrance>
  );
}
