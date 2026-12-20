import { Link } from "react-router-dom";
import { AlertTriangle, ArrowRight, House, Package } from "lucide-react";
import { Card } from "../../components/ui/Card";
import { buttonStyles } from "../../components/ui/buttonStyles";
import { RecordDetails } from "../../components/shared/RecordDetails";
import { shortReference } from "../../lib/format-reference";
import { StatusBadge } from "../../components/shared/StatusBadge";
import { categoryLabel } from "../donations/contracts";
import { useManagementOrganizationQuery } from "../management/api";
import {
  requirementDate,
  requirementStatusLabels,
  type RequirementDto,
} from "./contracts";

const format = new Intl.NumberFormat("en-IN");
const units = (value: number, unit: string) =>
  `${format.format(value)} ${unit}${value === 1 ? "" : "s"}`;
function ShelterName({ id }: { id: string }) {
  // At most one cached read per distinct shelter in the existing 25-record page.
  const query = useManagementOrganizationQuery(id);
  const shelter = !query.isError && query.currentData?.data;
  return (
    <p className="ar-shelter">
      <House size={14} aria-hidden="true" />
      <span>
        {shelter &&
        shelter.id === id &&
        shelter.type === "SHELTER" &&
        shelter.name.trim()
          ? shelter.name
          : `Shelter ${shortReference(id)}`}
      </span>
    </p>
  );
}

/** Administrator listing only; shelter summaries, details and edit flows stay unchanged. */
export function AdminRequirementCard({
  requirement: row,
}: {
  requirement: RequirementDto;
}) {
  const hasTarget = row.requestedQty > 0;
  // Format a truthful percentage without rounding an incomplete target up to 100%.
  const tenths = hasTarget
    ? (BigInt(row.deliveredQty) * 1000n) / BigInt(row.requestedQty)
    : null;
  const percentage =
    tenths === null
      ? "Unavailable"
      : `${format.format(tenths / 10n)}${tenths % 10n ? `.${tenths % 10n}` : ""}%`;
  const barValue = hasTarget
    ? Math.min(100, (row.deliveredQty / row.requestedQty) * 100)
    : undefined;
  const overdelivered = hasTarget && row.deliveredQty > row.requestedQty;
  const tone =
    !hasTarget || row.deliveredQty === 0
      ? "zero"
      : row.status === "FULFILLED"
        ? "fulfilled"
        : "partial";
  return (
    <Card className="admin-requirement-card">
      <header className="ar-header">
        <div className="ar-identity">
          <h2>
            <Package size={18} aria-hidden="true" />
            {categoryLabel(row.category)}
          </h2>
          <ShelterName id={row.shelterId} />
        </div>
        <div className="ar-badges">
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
          <StatusBadge
            tone={
              row.status === "FULFILLED"
                ? "success"
                : row.status === "CANCELLED"
                  ? "neutral"
                  : row.status === "PARTIALLY_FULFILLED"
                    ? "warning"
                    : "info"
            }
          >
            {requirementStatusLabels[row.status]}
          </StatusBadge>
        </div>
      </header>
      <dl className="ar-metrics">
        {[
          ["Target quantity", row.requestedQty, "target"],
          ["Active allocation", row.activeAllocatedQty, "allocated"],
          ["Verified delivery", row.deliveredQty, "verified"],
        ].map(([label, value, kind]) => (
          <div key={String(kind)} data-kind={kind}>
            <dt>{label}</dt>
            <dd>
              {format.format(Number(value))}
              <span>
                {row.unit}
                {value === 1 ? "" : "s"}
              </span>
            </dd>
          </div>
        ))}
      </dl>
      <div className="ar-progress" data-progress={tone}>
        <div className="ar-progress-label">
          <span>Verified fulfillment</span>
          <strong>{percentage}</strong>
        </div>
        <div
          className="ar-progress-track"
          role="progressbar"
          aria-label="Verified delivery progress"
          aria-valuemin={0}
          aria-valuemax={100}
          aria-valuenow={barValue}
          aria-valuetext={
            hasTarget
              ? `${percentage} verified; ${units(row.deliveredQty, row.unit)} delivered against ${units(row.requestedQty, row.unit)} targeted${overdelivered ? "; visual bar capped at 100%" : ""}`
              : "Unavailable: no current target; historical verified delivery retained"
          }
        >
          <span style={{ width: `${barValue ?? 0}%` }} />
        </div>
        <p>
          {!hasTarget
            ? "No current target; historical verified delivery is retained."
            : overdelivered
              ? "Above current target. Bar capped at 100%; verified quantity remains uncapped."
              : "Verified deliveries only; active allocations are commitments."}
        </p>
      </div>
      <dl className="ar-remaining">
        <div>
          <dt>Remaining to deliver</dt>
          <dd>{units(row.remainingToDeliver, row.unit)}</dd>
        </div>
        <div>
          <dt>Unallocated need</dt>
          <dd>{units(row.unallocatedNeed, row.unit)}</dd>
        </div>
      </dl>
      {row.overcommittedQty > 0 && (
        <p className="ar-overcommitted" role="status">
          <AlertTriangle size={16} aria-hidden="true" />
          <span>
            <strong>
              Overcommitted: {units(row.overcommittedQty, row.unit)}.
            </strong>{" "}
            Existing commitments and verified deliveries are unchanged.
          </span>
        </p>
      )}
      <footer className="ar-footer">
        <p className="ar-updated">
          <time dateTime={row.updatedAt}>
            Updated {requirementDate(row.updatedAt)} IST
          </time>
          <span>Version {format.format(row.version)}</span>
        </p>
        <div className="ar-footer-actions">
          <RecordDetails
            items={[
              { label: "Requirement reference", value: row.id },
              { label: "Shelter reference", value: row.shelterId },
              { label: "Record version", value: row.version },
            ]}
          />
          <Link
            className={buttonStyles("secondary")}
            to={`/admin/requirements/${encodeURIComponent(row.id)}`}
          >
            View requirement
            <ArrowRight size={16} aria-hidden="true" />
          </Link>
        </div>
      </footer>
    </Card>
  );
}
