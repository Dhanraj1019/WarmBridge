import { Link } from "react-router-dom";
import { MapPin, Package } from "lucide-react";
import { DeliveryState } from "../deliveries/DeliverySummary";
import { deliveryLocationNames } from "../deliveries/presentation";
import {
  discrepancyLabels,
  quantityLabel,
  type DeliveryDto,
} from "../deliveries/contracts";
import { categoryLabel } from "../donations/contracts";
import { requirementDate } from "../requirements/contracts";
import { shortReference } from "../../lib/format-reference";
import { StatusBadge } from "../../components/shared/StatusBadge";
import { buttonStyles } from "../../components/ui/buttonStyles";
import { centreGuidance } from "./delivery-view";
export function CentreDeliveryCard({
  row,
  selected,
  onSelect,
  pickup = false,
}: {
  row: DeliveryDto;
  selected?: boolean;
  onSelect?: () => void;
  pickup?: boolean;
}) {
  const names = deliveryLocationNames(row);
  return (
    <article
      className="centre-delivery-card"
      data-delivery-id={row.id}
      data-selected={selected || undefined}
    >
      <header className="flex flex-wrap items-start justify-between gap-2">
        <h3 className="flex items-start gap-2 font-semibold">
          <Package size={18} className="mt-1 shrink-0" aria-hidden="true" />
          <span>
            {categoryLabel(row.category)} /{" "}
            <span className="font-normal">
              {quantityLabel(row.quantity, row.unit)} allocated
            </span>
          </span>
        </h3>
        <DeliveryState state={row.state} />
      </header>
      <dl className="centre-delivery-facts">
        <div>
          <dt>Destination shelter</dt>
          <dd>{names.shelter}</dd>
        </div>
        <div>
          <dt>Assigned volunteer</dt>
          <dd>
            {row.volunteerId
              ? `Volunteer ${shortReference(row.volunteerId)}`
              : row.state === "AVAILABLE"
                ? "Unassigned"
                : "Not recorded"}
          </dd>
        </div>
        {["IN_TRANSIT", "AWAITING_VERIFICATION", "VERIFIED"].includes(
          row.state,
        ) && (
          <div>
            <dt>Dispatched</dt>
            <dd>
              {row.dispatchedQty === undefined
                ? "Not recorded"
                : quantityLabel(row.dispatchedQty, row.unit)}
            </dd>
          </div>
        )}
        {row.state === "VERIFIED" && (
          <>
            <div>
              <dt>Verified received</dt>
              <dd>
                {row.actualReceivedQty === undefined
                  ? "Not recorded"
                  : quantityLabel(row.actualReceivedQty, row.unit)}
              </dd>
            </div>
            <div>
              <dt>Missing quantity</dt>
              <dd>
                {row.missingQty === undefined
                  ? "Not recorded"
                  : quantityLabel(row.missingQty, row.unit)}
              </dd>
            </div>
          </>
        )}
      </dl>
      <p
        className={
          row.state === "ASSIGNED"
            ? "centre-pickup-guidance"
            : "text-sm text-muted-foreground"
        }
      >
        {pickup
          ? "Confirm the physical quantity before handing items to the assigned volunteer."
          : centreGuidance[row.state]}
      </p>
      {row.state === "VERIFIED" && row.actualReceivedQty === 0 && (
        <p className="text-sm font-medium text-warning">
          Zero verified receipt
        </p>
      )}
      {row.discrepancyStatus && row.discrepancyStatus !== "NONE" && (
        <p>
          <StatusBadge
            tone={
              row.discrepancyStatus === "PENDING_REVIEW" ? "warning" : "neutral"
            }
          >
            {discrepancyLabels[row.discrepancyStatus]}
            {row.discrepancyStatus === "PENDING_REVIEW"
              ? " / administrator review"
              : ""}
          </StatusBadge>
        </p>
      )}
      <footer className="centre-card-footer">
        <p className="text-xs text-muted-foreground">
          Delivery {shortReference(row.id)}
          <span className="block">
            Updated{" "}
            <time dateTime={row.updatedAt}>
              {requirementDate(row.updatedAt)} IST
            </time>
          </span>
        </p>
        <div className="flex flex-wrap items-center gap-2">
          {onSelect && (
            <button
              type="button"
              className="centre-location-select"
              aria-pressed={selected}
              aria-label={`Select delivery ${shortReference(row.id)} for locations`}
              onClick={onSelect}
            >
              <MapPin size={16} aria-hidden="true" />
              Select for locations
            </button>
          )}
          <Link
            className={buttonStyles(
              row.state === "ASSIGNED" ? "primary" : "secondary",
            )}
            to={`/centre/deliveries/${encodeURIComponent(row.id)}`}
          >
            View delivery
          </Link>
        </div>
      </footer>
    </article>
  );
}
