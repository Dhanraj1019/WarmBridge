import { useState } from "react";
import { Link } from "react-router-dom";
import {
  useGetCollectionCentresQuery,
  useGetDonationsQuery,
  type DonationListParams,
} from "../features/donations/api";
import {
  categories,
  categoryLabel,
  donationStatuses,
} from "../features/donations/contracts";
import { DonationSummary } from "../features/donations/DonationSummary";
import { PageHeader } from "../components/shared/PageHeader";
import { PageEntrance } from "../components/shared/PageEntrance";
import { Card } from "../components/ui/Card";
import { Button } from "../components/ui/Button";
import { buttonStyles } from "../components/ui/buttonStyles";
import { Select } from "../components/ui/Select";
import { Label } from "../components/ui/Label";
export default function DonationsPage() {
  const [filters, setFilters] = useState<DonationListParams>({ limit: 25 });
  const [cursors, setCursors] = useState<string[]>([]);
  const query = useGetDonationsQuery({ ...filters, cursor: cursors.at(-1) });
  const centres = useGetCollectionCentresQuery({ limit: 50 });
  return (
    <PageEntrance>
      <div className="flex flex-wrap items-start justify-between gap-4">
        <PageHeader
          title="My donations"
          description="Your pledges and confirmed receipts, with quantities kept separate."
        />
        <Link className={buttonStyles()} to="/donor/donate">
          New pledge
        </Link>
      </div>
      <div className="mt-6 grid gap-4 sm:grid-cols-3">
        <div>
          <Label htmlFor="category-filter">Category</Label>
          <Select
            id="category-filter"
            value={filters.category ?? ""}
            onChange={(event) => {
              setFilters({
                ...filters,
                category:
                  (event.target.value as DonationListParams["category"]) ||
                  undefined,
              });
              setCursors([]);
            }}
          >
            <option value="">All categories</option>
            {categories.map((value) => (
              <option value={value} key={value}>
                {categoryLabel(value)}
              </option>
            ))}
          </Select>
        </div>
        <div>
          <Label htmlFor="status-filter">Status</Label>
          <Select
            id="status-filter"
            value={filters.status ?? ""}
            onChange={(event) => {
              setFilters({
                ...filters,
                status:
                  (event.target.value as DonationListParams["status"]) ||
                  undefined,
              });
              setCursors([]);
            }}
          >
            <option value="">All statuses</option>
            {donationStatuses.map((value) => (
              <option value={value} key={value}>
                {value[0] + value.slice(1).toLowerCase()}
              </option>
            ))}
          </Select>
        </div>
        <div>
          <Label htmlFor="page-size">Page size</Label>
          <Select
            id="page-size"
            value={filters.limit}
            onChange={(event) => {
              setFilters({ ...filters, limit: Number(event.target.value) });
              setCursors([]);
            }}
          >
            <option value={25}>25 per page</option>
            <option value={50}>50 per page</option>
          </Select>
        </div>
      </div>
      <div className="mt-6 space-y-4" aria-busy={query.isFetching}>
        {query.isFetching ? (
          <p role="status">Loading your donations…</p>
        ) : query.isError ? (
          <Card>
            <p role="alert">Your donations could not be loaded.</p>
            <Button className="mt-4" onClick={() => void query.refetch()}>
              Retry
            </Button>
          </Card>
        ) : (
          <>
            {query.currentData?.data.map((donation) => (
              <DonationSummary
                key={donation.id}
                donation={donation}
                centre={centres.currentData?.data.find(
                  (entry) => entry.id === donation.centreId,
                )}
                link
              />
            ))}
            {!query.currentData?.data.length && (
              <Card>
                <h2 className="font-semibold">
                  {query.currentData?.meta.nextCursor ||
                  cursors.length ||
                  filters.category ||
                  filters.status
                    ? "No matching donations on this page"
                    : "No donations yet"}
                </h2>
                <p className="mt-2 text-sm/6 text-muted-foreground">
                  {query.currentData?.meta.nextCursor
                    ? "More records may be available on the next page."
                    : "Create a pledge or try different filters."}
                </p>
              </Card>
            )}
            <div className="flex flex-wrap gap-3">
              <Button
                variant="secondary"
                disabled={!cursors.length}
                onClick={() => setCursors(cursors.slice(0, -1))}
              >
                Previous donations
              </Button>
              <Button
                variant="secondary"
                disabled={!query.currentData?.meta.nextCursor}
                onClick={() =>
                  setCursors([...cursors, query.currentData!.meta.nextCursor!])
                }
              >
                Next donations
              </Button>
              <Button variant="quiet" onClick={() => void query.refetch()}>
                Refresh
              </Button>
            </div>
          </>
        )}
      </div>
    </PageEntrance>
  );
}
