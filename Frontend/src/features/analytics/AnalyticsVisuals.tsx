import {
  ArrowUpRight,
  CheckCircle2,
  ClipboardList,
  Info,
  Package,
  ShieldAlert,
  TriangleAlert,
  Truck,
  type LucideIcon,
} from "lucide-react";
import { Link } from "react-router-dom";
import { Card } from "../../components/ui/Card";
import type { Analytics } from "./api";
import { number, title } from "./presentation";
import type { AnalyticsTone } from "./visuals";

export function KpiCard({
  label,
  value,
  hint,
  tone,
  Icon,
}: {
  label: string;
  value: string;
  hint: string;
  tone: AnalyticsTone;
  Icon: LucideIcon;
}) {
  return (
    <Card className="analytics-kpi" data-tone={tone}>
      <div className="analytics-kpi-label">
        <p>{label}</p>
        <span className="analytics-icon">
          <Icon size={19} aria-hidden="true" />
        </span>
      </div>
      <p className="analytics-kpi-value">{value}</p>
      <p className="analytics-kpi-hint">{hint}</p>
    </Card>
  );
}
const attentionIcons = {
  critical: ShieldAlert,
  verification: ClipboardList,
  discrepancy: TriangleAlert,
  assignment: Truck,
  inventory: Package,
  quality: Info,
};
export function AttentionItem({
  item,
}: {
  item: Analytics["attention"][number];
}) {
  const healthy = item.count === 0 && item.kind !== "inventory";
  const tone: AnalyticsTone = healthy
    ? "success"
    : item.kind === "critical"
      ? "critical"
      : ["verification", "discrepancy", "quality"].includes(item.kind)
        ? "amber"
        : "blue";
  const Icon = healthy ? CheckCircle2 : attentionIcons[item.kind];
  return (
    <Link to={item.href} className="analytics-attention-item" data-tone={tone}>
      <span className="analytics-icon">
        <Icon size={18} aria-hidden="true" />
      </span>
      <span className="analytics-attention-copy">
        <span>{item.label}</span>
        <small>
          {healthy
            ? "No pending issues"
            : item.kind === "inventory"
              ? "Current inventory snapshot"
              : "View related records"}
        </small>
      </span>
      <strong>{number(item.count)}</strong>
      <ArrowUpRight size={15} aria-hidden="true" />
    </Link>
  );
}
export function StatusLabel({ active }: { active: boolean | null }) {
  return (
    <span className="analytics-status" data-tone={active ? "success" : "muted"}>
      <span aria-hidden="true" />
      {active === null ? "Unresolved" : active ? "Active" : "Inactive"}
    </span>
  );
}
export function PriorityLabel({
  priority,
  outstanding,
}: {
  priority: string;
  outstanding: number;
}) {
  return (
    <span
      className="analytics-status"
      data-tone={
        outstanding === 0
          ? "muted"
          : priority === "CRITICAL"
            ? "critical"
            : priority === "HIGH"
              ? "amber"
              : "blue"
      }
    >
      <span aria-hidden="true" />
      {title(priority)}
    </span>
  );
}
export function FulfillmentIndicator({ value }: { value: number | null }) {
  return (
    <span
      className="analytics-mini-progress"
      data-tone={value === null ? "muted" : "success"}
    >
      <span>{value === null ? "Unavailable" : `${number(value)}%`}</span>
      <span aria-hidden="true">
        <span style={{ width: `${value ?? 0}%` }} />
      </span>
    </span>
  );
}
export function RequirementProgress({
  row,
}: {
  row: Analytics["requirementCategories"][number];
}) {
  return (
    <div className="analytics-requirement">
      <div className="flex items-center justify-between gap-3">
        <h3>{title(row.category)}</h3>
        <strong
          data-tone={row.fulfillmentPercent === null ? "muted" : "success"}
        >
          {row.fulfillmentPercent === null
            ? "Unavailable"
            : `${number(row.fulfillmentPercent)}%`}
        </strong>
      </div>
      <div className="analytics-target-track" aria-hidden="true">
        <span style={{ width: row.requested ? "100%" : "0%" }} />
      </div>
      <div
        className="analytics-fulfillment-track"
        role="progressbar"
        aria-label={`${title(row.category)} current requirement fulfillment`}
        aria-valuemin={0}
        aria-valuemax={100}
        aria-valuenow={row.fulfillmentPercent ?? undefined}
        aria-valuetext={
          row.fulfillmentPercent === null
            ? "Unavailable: no current requested quantity"
            : `${number(row.fulfillmentPercent)}%; ${number(row.creditedFulfilled)} units credited toward ${number(row.requested)} requested units`
        }
      >
        <span style={{ width: `${row.fulfillmentPercent ?? 0}%` }} />
      </div>
      <dl>
        <div>
          <dt>Requested target</dt>
          <dd>{number(row.requested)}</dd>
        </div>
        <div>
          <dt>Verified fulfilled</dt>
          <dd>{number(row.fulfilled)}</dd>
        </div>
        <div>
          <dt>Outstanding</dt>
          <dd>{number(row.outstanding)}</dd>
        </div>
        <div>
          <dt>Active commitments</dt>
          <dd>{number(row.committed)}</dd>
        </div>
      </dl>
      <p className="analytics-requirement-note">
        {number(row.creditedFulfilled)} units credited toward current targets.
        {row.overcommitted > 0 && (
          <strong> Overcommitted: {number(row.overcommitted)} units.</strong>
        )}
        {row.fulfilled > row.requested &&
          " Verified total exceeds the current requested target."}
      </p>
    </div>
  );
}
export function DeliveryMetrics({
  deliveries: d,
}: {
  deliveries: Analytics["deliveries"];
}) {
  return (
    <>
      <section
        className="analytics-performance-group analytics-delivery-metrics"
        aria-labelledby="analytics-quantity-heading"
      >
        <h3 id="analytics-quantity-heading">
          Quantity accounting <span>Clothing units</span>
        </h3>
        <dl className="analytics-metric-grid">
          {[
            ["Confirmed allocated", d.allocated, "navy"],
            ["Actual dispatched", d.dispatched, "blue"],
            ["Missing", d.missing, d.missing ? "amber" : "muted"],
            [
              "Outstanding missing",
              d.unresolvedMissing,
              d.unresolvedMissing ? "critical" : "muted",
            ],
            ["Written off", d.writtenOff, "muted"],
          ].map(([label, value, tone]) => (
            <div
              key={String(label)}
              data-tone={value === null ? "muted" : tone}
            >
              <dt>{label}</dt>
              <dd>{number(value as number | null)}</dd>
            </div>
          ))}
        </dl>
        <div className="analytics-discrepancy-line">
          <span>Discrepancies</span>
          <span>
            <strong data-tone={d.unresolved ? "critical" : "muted"}>
              {number(d.unresolved)}
            </strong>{" "}
            unresolved ·{" "}
            <strong data-tone={d.resolved ? "success" : "muted"}>
              {number(d.resolved)}
            </strong>{" "}
            resolved
          </span>
        </div>
      </section>
      <section
        className="analytics-performance-group analytics-delivery-metrics"
        aria-labelledby="analytics-durations-heading"
      >
        <h3 id="analytics-durations-heading">
          Verified delivery durations <span>Minutes · valid samples only</span>
        </h3>
        <dl className="analytics-duration-list">
          {(
            [
              ["Creation to verification", d.duration],
              ["Pickup to arrival", d.pickupToArrival],
              ["Arrival to verification", d.arrivalToVerification],
            ] as const
          ).map(([label, value]) => (
            <div key={label}>
              <dt>
                {label}
                <small>
                  {number(value.samples)} samples · {number(value.unavailable)}{" "}
                  unavailable
                </small>
              </dt>
              <dd>
                {number(value.minutes)}
                {value.minutes !== null && <small> min</small>}
              </dd>
            </div>
          ))}
        </dl>
      </section>
    </>
  );
}
