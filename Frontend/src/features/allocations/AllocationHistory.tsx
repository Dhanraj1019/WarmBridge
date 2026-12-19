import { useState, type ReactNode } from "react";
import { Link } from "react-router-dom";
import { Button } from "../../components/ui/Button";
import {
  InfoGrid,
  RecordDetails,
  shortReference,
} from "../../components/shared/RecordDetails";
import { StatusBadge } from "../../components/shared/StatusBadge";
import {
  DeliveryState,
  DeliveryTimeline,
  deliveryLocationNames,
} from "../deliveries/DeliverySummary";
import { discrepancyLabels, quantityLabel } from "../deliveries/contracts";
import { categoryLabel } from "../donations/contracts";
import { requirementDate } from "../requirements/contracts";
import { MapPanel } from "../maps/MapPanel";
import { Directions } from "../maps/Directions";
import { useMapCampaign } from "../maps/useMapCampaign";
import { directionsUrl, type MapLocation } from "../maps/location";
import type { DeliveryDto } from "./contracts";

function Discrepancy({ row }: { row: DeliveryDto }) {
  return row.discrepancyStatus ? (
    <StatusBadge
      tone={
        row.discrepancyStatus === "PENDING_REVIEW"
          ? "warning"
          : row.discrepancyStatus === "RESOLVED"
            ? "success"
            : "neutral"
      }
    >
      {discrepancyLabels[row.discrepancyStatus]}
    </StatusBadge>
  ) : (
    <span className="text-muted-foreground">Not recorded</span>
  );
}
export function AllocationHistory({
  rows,
  pagination,
  onReviewCancellation,
}: {
  rows: DeliveryDto[];
  pagination: ReactNode;
  onReviewCancellation: (row: DeliveryDto) => void;
}) {
  const [selected, setSelected] = useState<string>();
  const active = rows.find((row) => row.id === selected) ?? rows[0];
  const campaignId = useMapCampaign();
  // Check every authorized snapshot before deduplication, using the existing map policy.
  const locations: MapLocation[] = rows.flatMap((row) =>
    row.centre && row.shelter
      ? [
          { ...row.centre, type: "CENTRE" as const },
          { ...row.shelter, type: "SHELTER" as const },
        ]
      : [],
  );
  function actions(row: DeliveryDto) {
    return (
      <div className="allocation-row-actions">
        <button
          type="button"
          className="allocation-select"
          aria-pressed={row.id === active?.id}
          aria-controls="allocation-selected-delivery"
          aria-label={`Select delivery ${shortReference(row.id)}`}
          onClick={() => setSelected(row.id)}
        >
          Select<span className="sr-only"> {shortReference(row.id)}</span>
        </button>
        <Link
          className="allocation-link"
          to={`/admin/deliveries/${encodeURIComponent(row.id)}`}
        >
          {row.discrepancyStatus === "PENDING_REVIEW"
            ? "Review discrepancy"
            : "View delivery"}
        </Link>
      </div>
    );
  }
  return (
    <>
      {!!rows.length && (
        <>
          <div className="allocation-table-wrap">
            <table className="allocation-table" aria-label="Delivery records">
              <thead>
                <tr>
                  {[
                    "Item / allocated",
                    "Collection centre",
                    "Destination shelter",
                    "Delivery status",
                    "Discrepancy",
                    "Last updated",
                    "Actions",
                  ].map((label) => (
                    <th scope="col" key={label}>
                      {label}
                    </th>
                  ))}
                </tr>
              </thead>
              <tbody>
                {rows.map((row) => {
                  const names = deliveryLocationNames(row);
                  return (
                    <tr key={row.id} data-selected={active?.id === row.id}>
                      <th scope="row">
                        {categoryLabel(row.category)}
                        <span className="block font-normal">
                          {quantityLabel(row.quantity, row.unit)}
                        </span>
                      </th>
                      <td>{names.centre}</td>
                      <td>{names.shelter}</td>
                      <td>
                        <DeliveryState state={row.state} />
                      </td>
                      <td>
                        <Discrepancy row={row} />
                      </td>
                      <td>
                        <time dateTime={row.updatedAt}>
                          {requirementDate(row.updatedAt)} IST
                        </time>
                      </td>
                      <td>{actions(row)}</td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
          <ul className="allocation-delivery-cards" aria-label="Delivery cards">
            {rows.map((row) => {
              const names = deliveryLocationNames(row);
              return (
                <li key={row.id} data-selected={active?.id === row.id}>
                  <div className="flex flex-wrap justify-between gap-2">
                    <h3 className="font-semibold">
                      {categoryLabel(row.category)} ·{" "}
                      {quantityLabel(row.quantity, row.unit)}
                    </h3>
                    <DeliveryState state={row.state} />
                  </div>
                  <p className="my-2 text-sm">
                    {names.centre} → {names.shelter}
                  </p>
                  <Discrepancy row={row} />
                  <p className="my-2 text-xs text-muted-foreground">
                    Updated {requirementDate(row.updatedAt)} IST
                  </p>
                  {actions(row)}
                </li>
              );
            })}
          </ul>
        </>
      )}
      <nav aria-label="Delivery history pagination">{pagination}</nav>
      {active && (
        <section
          id="allocation-selected-delivery"
          className="allocation-selected"
          aria-label="Selected delivery"
        >
          <MapPanel
            title="Delivery connections"
            campaignId={campaignId}
            locations={locations}
            selectedConnection={active.id}
            onConnectionSelect={setSelected}
            connections={rows
              .filter((row) => row.state !== "CANCELLED")
              .map((row) => ({
                id: row.id,
                sourceId: row.centreId,
                destinationId: row.shelterId,
                state: row.state,
              }))}
            aside={
              <div className="allocation-detail">
                <section>
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <h3 className="font-semibold">
                      Selected delivery · {categoryLabel(active.category)}
                    </h3>
                    <DeliveryState state={active.state} />
                  </div>
                  <h4 className="allocation-detail-label">Overview</h4>
                  <InfoGrid
                    items={[
                      {
                        label: "Allocated",
                        value: quantityLabel(active.quantity, active.unit),
                      },
                      {
                        label: "Assigned volunteer",
                        value: active.volunteerId
                          ? `Volunteer ${shortReference(active.volunteerId)}`
                          : "Unassigned",
                      },
                      {
                        label: "Last updated",
                        value: `${requirementDate(active.updatedAt)} IST`,
                      },
                    ]}
                  />
                </section>
                <section>
                  <h4 className="allocation-detail-label">
                    Quantity accounting
                  </h4>
                  <InfoGrid
                    items={[
                      {
                        label: "Dispatched",
                        value:
                          active.dispatchedQty === undefined
                            ? "Not recorded"
                            : quantityLabel(active.dispatchedQty, active.unit),
                      },
                      {
                        label: "Verified received",
                        value:
                          active.actualReceivedQty === undefined
                            ? "Not recorded"
                            : quantityLabel(
                                active.actualReceivedQty,
                                active.unit,
                              ),
                      },
                      {
                        label: "Missing",
                        value:
                          active.missingQty === undefined
                            ? "Not recorded"
                            : quantityLabel(active.missingQty, active.unit),
                      },
                      {
                        label: "Discrepancy review",
                        value: <Discrepancy row={active} />,
                      },
                    ]}
                  />
                </section>
                <section className="allocation-detail-locations">
                  <h4 className="allocation-detail-label">Locations</h4>
                  <div className="grid gap-3 sm:grid-cols-2">
                    {(["centre", "shelter"] as const).map((key, index) => (
                      <div key={key}>
                        <p className="text-xs text-muted-foreground">
                          {index ? "Destination shelter" : "Collection centre"}
                        </p>
                        <p className="font-medium">
                          {deliveryLocationNames(active)[key]}
                        </p>
                        {active[key] && (
                          <>
                            <p className="text-sm text-muted-foreground">
                              {active[key].publicAddress}
                            </p>
                            <Directions
                              location={active[key]}
                              label={
                                index
                                  ? "Directions to shelter"
                                  : "Directions to collection centre"
                              }
                              quiet
                            />
                          </>
                        )}
                      </div>
                    ))}
                  </div>
                  {[active.centre, active.shelter].some(
                    (location) => location && directionsUrl(location),
                  ) && (
                    <p className="mt-2 text-xs text-muted-foreground">
                      Directions open Google Maps and share the selected
                      destination only when selected.
                    </p>
                  )}
                </section>
                <div className="allocation-detail-extra">
                  <details className="record-details">
                    <summary>Additional information</summary>
                    <DeliveryTimeline row={active} />
                    <RecordDetails
                      items={[
                        { label: "Delivery reference", value: active.id },
                        {
                          label: "Requirement reference",
                          value: active.requirementId,
                        },
                        { label: "Centre reference", value: active.centreId },
                        { label: "Shelter reference", value: active.shelterId },
                        {
                          label: "Volunteer reference",
                          value: active.volunteerId ?? "Unassigned",
                        },
                        { label: "Record version", value: active.version },
                        {
                          label: "Verified by",
                          value: active.verifiedBy ?? "Not recorded",
                        },
                        {
                          label: "Resolved by",
                          value: active.resolvedBy ?? "Not recorded",
                        },
                        {
                          label: "Resolved at",
                          value: active.resolvedAt
                            ? requirementDate(active.resolvedAt) + " IST"
                            : "Not recorded",
                        },
                      ]}
                    />
                    {active.discrepancyReason && (
                      <p className="my-2 text-sm">
                        Observation: {active.discrepancyReason}
                      </p>
                    )}
                    {active.resolutionNotes && (
                      <p className="my-2 text-sm">
                        Resolution: {active.resolutionNotes}
                      </p>
                    )}
                  </details>
                  <div className="allocation-row-actions mt-3">
                    <Link
                      className="allocation-link"
                      to={`/admin/deliveries/${encodeURIComponent(active.id)}`}
                    >
                      {active.discrepancyStatus === "PENDING_REVIEW"
                        ? "Review discrepancy"
                        : "View delivery details"}
                    </Link>
                    {active.state === "AVAILABLE" && !active.volunteerId && (
                      <Button
                        variant="secondary"
                        onClick={() => onReviewCancellation(active)}
                      >
                        Review cancellation
                      </Button>
                    )}
                  </div>
                </div>
              </div>
            }
          />
        </section>
      )}
    </>
  );
}
