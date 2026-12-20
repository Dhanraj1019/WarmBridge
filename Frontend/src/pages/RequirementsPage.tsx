import { useState } from "react";
import { Link } from "react-router-dom";
import { useAppSelector } from "../app/hooks";
import {
  useGetRequirementsQuery,
  type RequirementsParams,
} from "../features/requirements/api";
import {
  requirementStatuses,
  requirementStatusLabels,
} from "../features/requirements/contracts";
import {
  RequirementLoading,
  RequirementSummary,
} from "../features/requirements/RequirementSummary";
import { categories, categoryLabel } from "../features/donations/contracts";
import { PageHeader } from "../components/shared/PageHeader";
import { PageEntrance } from "../components/shared/PageEntrance";
import { Button } from "../components/ui/Button";
import { buttonStyles } from "../components/ui/buttonStyles";
import { Card } from "../components/ui/Card";
import { Label } from "../components/ui/Label";
import { Select } from "../components/ui/Select";
import { AdminRequirementCard } from "../features/requirements/AdminRequirementCard";
import "../features/requirements/admin-requirements.css";
export default function RequirementsPage() {
  const profile = useAppSelector((state) => state.session.profile)!;
  const admin = profile.role === "ADMIN";
  const [filters, setFilters] = useState<RequirementsParams>({ limit: 25 });
  const [cursors, setCursors] = useState<string[]>([]);
  const query = useGetRequirementsQuery({ ...filters, cursor: cursors.at(-1) });
  return (
    <PageEntrance className={admin ? "admin-requirements-page" : undefined}>
      <div className="flex flex-wrap items-start justify-between gap-4">
        <PageHeader
          title={admin ? "Campaign requirements" : "Shelter requirements"}
          description={
            admin
              ? "Read-only needs, commitments and verified delivery across your campaign."
              : "Manage your shelter targets and track verified deliveries separately from commitments."
          }
        />
        {!admin && (
          <Link className={buttonStyles()} to="/shelter/requirements/new">
            New requirement
          </Link>
        )}
      </div>
      <div className="workspace-toolbar">
        <div>
          <Label htmlFor="requirement-category">Category</Label>
          <Select
            id="requirement-category"
            value={filters.category ?? ""}
            onChange={(event) => {
              setFilters({
                ...filters,
                category:
                  (event.target.value as RequirementsParams["category"]) ||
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
        <div>
          <Label htmlFor="requirement-status">Status</Label>
          <Select
            id="requirement-status"
            value={filters.status ?? ""}
            onChange={(event) => {
              setFilters({
                ...filters,
                status:
                  (event.target.value as RequirementsParams["status"]) ||
                  undefined,
              });
              setCursors([]);
            }}
          >
            <option value="">All statuses</option>
            {requirementStatuses.map((value) => (
              <option key={value} value={value}>
                {requirementStatusLabels[value]}
              </option>
            ))}
          </Select>
        </div>
      </div>
      <div
        className={admin ? "ar-list" : "mt-6 space-y-4"}
        aria-busy={query.isFetching}
      >
        {query.isFetching ? (
          <RequirementLoading />
        ) : query.isError ? (
          <Card>
            <p role="alert">
              Requirements could not be loaded. Check your connection and
              assigned shelter access.
            </p>
            <Button className="mt-3" onClick={() => void query.refetch()}>
              Retry requirements
            </Button>
          </Card>
        ) : (
          <>
            {admin
              ? !!query.currentData?.data.length && (
                  <div className="ar-grid">
                    {query.currentData?.data.map((row) => (
                      <AdminRequirementCard key={row.id} requirement={row} />
                    ))}
                  </div>
                )
              : query.currentData?.data.map((row) => (
                  <RequirementSummary
                    key={row.id}
                    requirement={row}
                    admin={admin}
                  />
                ))}
            {!query.currentData?.data.length && (
              <Card>
                <h2 className="font-semibold">No requirements on this page</h2>
                <p className="mt-2 text-sm/6 text-muted-foreground">
                  {query.currentData?.meta.nextCursor
                    ? "More records may be available on the next page."
                    : "No needs match these filters. Try another category or status."}
                </p>
              </Card>
            )}
            <div
              className={`flex flex-wrap gap-3${admin ? " ar-pagination" : ""}`}
            >
              <Button
                variant="secondary"
                disabled={!cursors.length}
                onClick={() => setCursors(cursors.slice(0, -1))}
              >
                Previous requirements
              </Button>
              <Button
                variant="secondary"
                disabled={!query.currentData?.meta.nextCursor}
                onClick={() =>
                  setCursors([...cursors, query.currentData!.meta.nextCursor!])
                }
              >
                Next requirements
              </Button>
              <Button variant="quiet" onClick={() => void query.refetch()}>
                Refresh requirements
              </Button>
            </div>
          </>
        )}
      </div>
    </PageEntrance>
  );
}
