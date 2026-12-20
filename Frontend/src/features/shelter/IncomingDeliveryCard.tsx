import { Link } from "react-router-dom";
import type { ComponentProps } from "react";
import { skipToken } from "@reduxjs/toolkit/query";
import { useAppSelector } from "../../app/hooks";
import { useGetRequirementQuery } from "../requirements/api";
import type { RequirementDto } from "../requirements/contracts";
import { AlertTriangle, MapPin, Package, Shirt } from "lucide-react";
import { deliveryLocationNames } from "../deliveries/DeliverySummary";
import {
  discrepancyLabels,
  quantityLabel,
  type DeliveryDto,
} from "../deliveries/contracts";
import { categoryLabel } from "../donations/contracts";
import { stateLabels } from "../allocations/contracts";
import { requirementDate } from "../requirements/contracts";
import { shortReference } from "../../components/shared/RecordDetails";
import { StatusBadge } from "../../components/shared/StatusBadge";
import { buttonStyles } from "../../components/ui/buttonStyles";

/** Compact incoming listing only; the overview and detail presentation stay intact. */
export function IncomingDeliveryCard({
  row,
  selected,
  onSelect,
  priority,
}: {
  row: DeliveryDto;
  selected?: boolean;
  onSelect?: () => void;
  priority?: RequirementDto["urgency"];
}) {
  const Icon =
    row.category === "JACKET" || row.category === "SWEATER" ? Shirt : Package;
  const statusTone =
    row.state === "VERIFIED"
      ? "success"
      : row.state === "AWAITING_VERIFICATION"
        ? "warning"
        : row.state === "CANCELLED" || row.state === "AVAILABLE"
          ? "neutral"
          : "info";
  return (
    <article
      className="incoming-delivery-card"
      data-delivery-id={row.id}
      data-selected={selected || undefined}
    >
      <header className="incoming-card-header">
        <div>
          <h3>
            <Icon size={18} aria-hidden="true" />
            {categoryLabel(row.category)}
          </h3>
          <p className="incoming-allocated">
            {quantityLabel(row.quantity, row.unit)} <span>allocated</span>
          </p>
        </div>
        <div className="incoming-header-badges">
          <span className="incoming-priority">
            <StatusBadge
              tone={
                priority === "CRITICAL"
                  ? "error"
                  : priority === "HIGH"
                    ? "warning"
                    : priority === "NORMAL"
                      ? "info"
                      : "neutral"
              }
            >
              {priority === "CRITICAL"
                ? "Critical priority"
                : priority === "HIGH"
                  ? "High priority"
                  : priority === "NORMAL"
                    ? "Normal priority"
                    : "Priority unavailable"}
            </StatusBadge>
          </span>
          <span className="incoming-state" data-state={row.state}>
            <StatusBadge tone={statusTone}>
              {stateLabels[row.state]}
            </StatusBadge>
          </span>
        </div>
      </header>
      <dl className="incoming-card-facts">
        <div>
          <dt>Collection centre</dt>
          <dd>{deliveryLocationNames(row).centre}</dd>
        </div>
        {row.volunteerId && (
          <div>
            <dt>Assigned volunteer</dt>
            <dd>Volunteer {shortReference(row.volunteerId)}</dd>
          </div>
        )}
        {row.dispatchedQty !== undefined && (
          <div>
            <dt>Dispatched</dt>
            <dd>{quantityLabel(row.dispatchedQty, row.unit)}</dd>
          </div>
        )}
        {row.actualReceivedQty !== undefined && (
          <div>
            <dt>Verified received</dt>
            <dd>{quantityLabel(row.actualReceivedQty, row.unit)}</dd>
          </div>
        )}
        {row.missingQty !== undefined && row.missingQty > 0 && (
          <div>
            <dt>Missing quantity</dt>
            <dd>
              {quantityLabel(row.missingQty, row.unit)}
              {row.discrepancyStatus && row.discrepancyStatus !== "NONE" && (
                <span
                  className="incoming-discrepancy"
                  data-discrepancy={row.discrepancyStatus}
                >
                  {row.discrepancyStatus === "PENDING_REVIEW" && (
                    <AlertTriangle size={13} aria-hidden="true" />
                  )}
                  {discrepancyLabels[row.discrepancyStatus]}
                </span>
              )}
            </dd>
          </div>
        )}
      </dl>
      <footer className="incoming-card-footer">
        <p>
          Updated{" "}
          <time dateTime={row.updatedAt}>
            {requirementDate(row.updatedAt)} IST
          </time>
        </p>
        <div className="incoming-card-actions">
          {onSelect && (
            <button
              type="button"
              className="incoming-location-select"
              aria-pressed={selected}
              aria-label={`Select delivery ${shortReference(row.id)} for locations`}
              onClick={onSelect}
            >
              <MapPin size={15} aria-hidden="true" />
              Select for locations
            </button>
          )}
          <Link
            className={buttonStyles("secondary", "incoming-view-link")}
            to={`/shelter/deliveries/${encodeURIComponent(row.id)}`}
          >
            View delivery
          </Link>
        </div>
      </footer>
    </article>
  );
}

/** Resolve by immutable association, never by shelter/category list matching. */
export function LinkedIncomingDeliveryCard(
  props: Omit<ComponentProps<typeof IncomingDeliveryCard>, "priority">,
) {
  const profile = useAppSelector((state) => state.session.profile);
  const { row } = props;
  const authorized =
    profile?.active &&
    profile.role === "SHELTER_MANAGER" &&
    profile.organizationId === row.shelterId;
  const query = useGetRequirementQuery(
    authorized && row.requirementId?.trim() ? row.requirementId : skipToken,
    {
      refetchOnMountOrArgChange: true,
      refetchOnFocus: true,
      refetchOnReconnect: true,
    },
  );
  const requirement = !query.isError ? query.currentData?.data : undefined;
  const priority =
    authorized &&
    requirement?.id === row.requirementId &&
    requirement.shelterId === row.shelterId &&
    requirement.category === row.category &&
    requirement.unit === row.unit
      ? requirement.urgency
      : undefined;
  return <IncomingDeliveryCard {...props} priority={priority} />;
}
