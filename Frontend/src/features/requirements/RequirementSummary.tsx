import { Link } from "react-router-dom";
import { AlertTriangle } from "lucide-react";
import { Card } from "../../components/ui/Card";
import { categoryLabel } from "../donations/contracts";
import {
  requirementDate,
  requirementStatusLabels,
  type RequirementDto,
} from "./contracts";
export function RequirementLoading() {
  return (
    <Card role="status" aria-busy="true">
      <p className="text-sm/6">Loading requirements…</p>
      <div
        aria-hidden="true"
        className="mt-4 grid animate-pulse gap-3 motion-reduce:animate-none"
      >
        <div className="h-5 w-2/3 rounded bg-secondary" />
        <div className="h-12 rounded bg-secondary" />
        <div className="h-5 w-1/2 rounded bg-secondary" />
      </div>
    </Card>
  );
}
export function RequirementSummary({
  requirement: row,
  admin = false,
  details = false,
  preview = false,
}: {
  requirement: RequirementDto;
  admin?: boolean;
  details?: boolean;
  preview?: boolean;
}) {
  const base = admin ? "/admin/requirements" : "/shelter/requirements";
  const colors = {
    OPEN: "bg-info-bg text-info",
    PARTIALLY_FULFILLED: "bg-warning-bg text-warning",
    FULFILLED: "bg-success-bg text-success",
    CANCELLED: "bg-neutral-bg text-neutral",
  };
  return (
    <Card className="min-w-0 space-y-5">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <h2 className="text-base/6 font-semibold">
            {categoryLabel(row.category)}
          </h2>
          <p className="mt-1 text-xs/5 break-all text-muted-foreground">
            Shelter: {row.shelterId}
          </p>
        </div>
        <div className="flex flex-wrap gap-2">
          <span
            className={`rounded-full px-3 py-1 text-xs/5 font-medium ${row.urgency === "CRITICAL" ? "bg-error-bg text-error" : row.urgency === "HIGH" ? "bg-warning-bg text-warning" : "bg-neutral-bg text-neutral"}`}
          >
            {row.urgency[0] + row.urgency.slice(1).toLowerCase()}
          </span>
          <span
            className={`rounded-full px-3 py-1 text-xs/5 font-medium ${colors[row.status]}`}
          >
            {requirementStatusLabels[row.status]}
          </span>
        </div>
      </div>
      <dl className="grid grid-cols-2 gap-4 text-sm/6 sm:grid-cols-3 [&_dt]:text-xs/5 [&_dt]:text-muted-foreground [&_dd]:mt-1 [&_dd]:font-medium [&_dd]:break-words">
        {[
          ["Target quantity", row.requestedQty],
          ["Active allocation", row.activeAllocatedQty],
          ["Verified delivery", row.deliveredQty],
          ["Remaining to deliver", row.remainingToDeliver],
          ["Unallocated need", row.unallocatedNeed],
        ].map(([label, value]) => (
          <div key={label}>
            <dt>{label}</dt>
            <dd>
              {Number(value).toLocaleString("en-IN")} {row.unit}
              {value === 1 ? "" : "s"}
            </dd>
          </div>
        ))}
        <div>
          <dt>Last updated · IST</dt>
          <dd>{requirementDate(row.updatedAt)}</dd>
        </div>
      </dl>
      {row.overcommittedQty > 0 && (
        <div
          role="status"
          className="flex items-start gap-3 rounded-md bg-warning-bg p-3 text-sm/6 text-warning"
        >
          <AlertTriangle className="mt-1 size-5 shrink-0" aria-hidden="true" />
          <p>
            <strong>
              Overcommitted: {row.overcommittedQty} {row.unit}s.
            </strong>{" "}
            Existing allocations and verified deliveries remain unchanged.
            Coordinate existing commitments before accepting more.
          </p>
        </div>
      )}
      {details && (
        <>
          <div>
            <LabelledProgress row={row} />
          </div>
          <div>
            <h3 className="text-sm/6 font-medium">Reason</h3>
            <p className="mt-1 text-sm/6 whitespace-pre-wrap break-words text-muted-foreground">
              {row.reason || "No reason provided."}
            </p>
          </div>
          <p className="text-xs/5 break-all text-muted-foreground">
            Reference: {row.id} · Version {row.version}
          </p>
        </>
      )}
      {!preview && (
        <div className="flex flex-wrap gap-4">
          {!details && (
            <Link
              className="inline-flex min-h-11 items-center underline"
              to={`${base}/${encodeURIComponent(row.id)}`}
            >
              View requirement
            </Link>
          )}
          {!admin && (
            <Link
              className="inline-flex min-h-11 items-center underline"
              to={`/shelter/requirements/${encodeURIComponent(row.id)}/edit`}
            >
              Edit requirement
            </Link>
          )}
        </div>
      )}
    </Card>
  );
}
function LabelledProgress({ row }: { row: RequirementDto }) {
  return (
    <>
      <p className="text-sm/6">
        Verified delivery: {row.deliveredQty} of the current target of{" "}
        {row.requestedQty} {row.unit}
        {row.requestedQty === 1 ? "" : "s"}.
      </p>
      <progress
        aria-label="Verified delivery progress"
        max={Math.max(1, row.requestedQty)}
        value={Math.min(row.deliveredQty, row.requestedQty)}
        className="mt-2 h-3 w-full accent-primary"
      />
      <p className="mt-2 text-xs/5 text-muted-foreground">
        {row.requestedQty > 0 &&
          `${Math.min(100, (100 * row.deliveredQty) / row.requestedQty).toFixed(2)}% verified fulfillment. `}
        Active allocations are commitments, not verified deliveries. Remaining
        to deliver includes items already allocated.
      </p>
    </>
  );
}
