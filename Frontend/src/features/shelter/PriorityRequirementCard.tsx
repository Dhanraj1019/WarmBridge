import { Link } from "react-router-dom";
import { Flag } from "lucide-react";
import { StatusBadge } from "../../components/shared/StatusBadge";
import { categoryLabel } from "../donations/contracts";
import { quantityLabel } from "../deliveries/contracts";
import type { RequirementDto } from "../requirements/contracts";
export function PriorityRequirementCard({ row }: { row: RequirementDto }) {
  return (
    <article className="shelter-requirement-card" data-requirement-id={row.id}>
      <header className="flex flex-wrap items-start justify-between gap-2">
        <h3 className="flex gap-2 font-semibold">
          <Flag size={18} className="mt-1 shrink-0" aria-hidden="true" />
          {categoryLabel(row.category)}
        </h3>
        <StatusBadge
          tone={
            row.urgency === "CRITICAL"
              ? "error"
              : row.urgency === "HIGH"
                ? "warning"
                : "neutral"
          }
        >
          {row.urgency[0] + row.urgency.slice(1).toLowerCase()}
        </StatusBadge>
      </header>
      <dl className="shelter-requirement-facts">
        {[
          ["Target quantity", row.requestedQty],
          ["Active allocation", row.activeAllocatedQty],
          ["Verified received", row.deliveredQty],
          ["Remaining to deliver", row.remainingToDeliver],
          ["Unallocated need", row.unallocatedNeed],
        ].map(([label, value]) => (
          <div key={label}>
            <dt>{label}</dt>
            <dd>{quantityLabel(Number(value), row.unit)}</dd>
          </div>
        ))}
      </dl>
      <div>
        <p className="mb-2 text-sm">
          {row.deliveredQty} of {quantityLabel(row.requestedQty, row.unit)}{" "}
          verified
        </p>
        <progress
          aria-label={`Verified receipt progress for ${categoryLabel(row.category).toLowerCase()}`}
          aria-valuetext={`${row.deliveredQty} of ${row.requestedQty} verified`}
          max={Math.max(1, row.requestedQty)}
          value={Math.min(row.deliveredQty, row.requestedQty)}
        />
        {row.requestedQty === 0 && (
          <p className="mt-1 text-xs text-muted-foreground">
            No active target.
          </p>
        )}
      </div>
      {row.overcommittedQty > 0 && (
        <p className="text-sm text-warning">
          Overcommitted: {quantityLabel(row.overcommittedQty, row.unit)}.
          Existing commitments remain unchanged.
        </p>
      )}
      <Link
        className="shelter-text-link"
        to={`/shelter/requirements/${encodeURIComponent(row.id)}`}
      >
        View requirement
      </Link>
    </article>
  );
}
