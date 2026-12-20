import { Link } from "react-router-dom";
import { ArrowRight, MapPin } from "lucide-react";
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
import { isActiveDelivery, nextSteps } from "./delivery-view";

export function VolunteerReceipt({ row }: { row: DeliveryDto }) {
  if (row.state !== "VERIFIED") return null;
  return (
    <div className="volunteer-receipt">
      <p>
        {row.actualReceivedQty === undefined ? (
          "Verified receipt quantity not recorded."
        ) : (
          <>
            {row.actualReceivedQty === 0
              ? "Zero verified receipt: "
              : "Verified receipt: "}
            {row.actualReceivedQty}
            {row.dispatchedQty === undefined
              ? ` ${row.unit}`
              : ` of ${quantityLabel(row.dispatchedQty, row.unit)}`}
            {row.missingQty !== undefined &&
              row.missingQty > 0 &&
              ` · ${quantityLabel(row.missingQty, row.unit)} missing`}
          </>
        )}
      </p>
      {row.discrepancyStatus && row.discrepancyStatus !== "NONE" && (
        <StatusBadge
          tone={
            row.discrepancyStatus === "PENDING_REVIEW" ? "warning" : "neutral"
          }
        >
          {discrepancyLabels[row.discrepancyStatus]}
          {row.discrepancyStatus === "PENDING_REVIEW"
            ? " · administrator review"
            : ""}
        </StatusBadge>
      )}
    </div>
  );
}
export function VolunteerDeliveryCard({
  row,
  selected,
  onSelect,
  compact = false,
}: {
  row: DeliveryDto;
  selected?: boolean;
  onSelect?: () => void;
  compact?: boolean;
}) {
  const names = deliveryLocationNames(row);
  return (
    <article
      className={`volunteer-delivery-card${compact ? " volunteer-delivery-compact" : ""}`}
      data-delivery-id={row.id}
      data-selected={selected || undefined}
    >
      <header className="flex flex-wrap items-start justify-between gap-2">
        <h3 className="font-semibold">
          {categoryLabel(row.category)}{" "}
          <span className="font-normal">
            · {quantityLabel(row.quantity, row.unit)} allocated
          </span>
        </h3>
        <DeliveryState state={row.state} />
      </header>
      {!compact && (
        <dl className="volunteer-journey">
          <div>
            <dt>Collection centre</dt>
            <dd>{names.centre}</dd>
          </div>
          <ArrowRight size={16} aria-hidden="true" />
          <div>
            <dt>Destination shelter</dt>
            <dd>{names.shelter}</dd>
          </div>
        </dl>
      )}
      {compact && (
        <p className="text-sm text-muted-foreground">
          Destination: {names.shelter}
        </p>
      )}
      {!compact && isActiveDelivery(row) && (
        <p className="volunteer-next-step">{nextSteps[row.state]}</p>
      )}
      <VolunteerReceipt row={row} />
      {!isActiveDelivery(row) && !compact && row.state !== "VERIFIED" && (
        <p className="text-sm text-muted-foreground">{nextSteps[row.state]}</p>
      )}
      <footer className="volunteer-card-footer">
        <p className="text-xs text-muted-foreground">
          {!compact && <>Delivery {shortReference(row.id)}</>}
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
              className="volunteer-location-select"
              aria-pressed={selected}
              aria-label={`Select delivery ${shortReference(row.id)} for locations`}
              onClick={onSelect}
            >
              <MapPin size={16} aria-hidden="true" />
              Select for locations
            </button>
          )}
          <Link
            className={
              compact
                ? "volunteer-text-link"
                : buttonStyles(isActiveDelivery(row) ? "primary" : "secondary")
            }
            to={`/volunteer/deliveries/${encodeURIComponent(row.id)}`}
          >
            View delivery
          </Link>
        </div>
      </footer>
    </article>
  );
}
