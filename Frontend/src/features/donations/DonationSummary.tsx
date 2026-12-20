import { RecordDetails } from "../../components/shared/RecordDetails";
import { shortReference } from "../../lib/format-reference";
import { StatusBadge } from "../../components/shared/StatusBadge";
import { Link } from "react-router-dom";
import { Card } from "../../components/ui/Card";
import {
  categoryLabel,
  donationDate,
  type DonationDto,
  type PublicCentre,
} from "./contracts";
const statusLabels = {
  PLEDGED: "Pledged — awaiting physical drop-off",
  RECEIVED: "Received",
  CANCELLED: "Cancelled",
};
export function DonationStatus({ status }: { status: DonationDto["status"] }) {
  return <StatusBadge tone={status === "PLEDGED" ? "warning" : status === "RECEIVED" ? "success" : "neutral"}>{statusLabels[status]}</StatusBadge>;
}

export function CentreAddress({ centre }: { centre: PublicCentre }) {
  return (
    <div className="space-y-2">
      <p className="font-medium break-words">{centre.name}</p>
      <p className="text-sm/6 break-words text-muted-foreground">
        {centre.publicAddress}
      </p>
      {centre.id === "centre-a" && (
        <p className="text-xs/5 text-warning">
          Demo location · synthetic address. Confirm a real drop-off location
          with the coordinator.
        </p>
      )}
      <RecordDetails title="Location references" items={[{ label: "Centre reference", value: centre.id }, { label: "Coordinates", value: centre.latitude !== undefined && centre.longitude !== undefined ? `${centre.latitude}, ${centre.longitude}` : "Coordinates unavailable" }]} />
    </div>
  );
}
export function DonationSummary({
  donation,
  centre,
  link = false,
  linkBase = "/donor/donations",
}: {
  donation: DonationDto;
  centre?: PublicCentre;
  link?: boolean;
  linkBase?: string;
}) {
  return (
    <Card className="min-w-0 space-y-5">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <h2 className="text-base/6 font-semibold">
          {donation.origin === "PLEDGE" ? donation.pledgedQty : donation.receivedQty} {categoryLabel(donation.category).toLowerCase()}
        </h2>
        <DonationStatus status={donation.status} />
      </div>
      <dl className="grid gap-4 text-sm/6 sm:grid-cols-2 [&_dt]:text-xs/5 [&_dt]:text-muted-foreground [&_dd]:mt-1 [&_dd]:break-words">
        <div>
          <dt>Donation reference</dt>
          <dd className="font-medium break-all">
            {link ? (
              <Link
                className="inline-flex min-h-11 items-center underline"
                to={`${linkBase}/${encodeURIComponent(donation.id)}`}
              >
                {shortReference(donation.id)}
              </Link>
            ) : (
              shortReference(donation.id)
            )}
          </dd>
        </div>
        <div>
          <dt>Collection centre</dt>
          <dd>{centre?.name ?? `Centre ${shortReference(donation.centreId)}`}</dd>
        </div>
        <div>
          <dt>
            {donation.origin === "WALK_IN" ? "Source" : "Pledged quantity"}
          </dt>
          <dd>
            {donation.origin === "WALK_IN"
              ? "Walk-in donation"
              : `${donation.pledgedQty} ${donation.unit}${donation.pledgedQty === 1 ? "" : "s"}`}
          </dd>
        </div>
        <div>
          <dt>Received quantity</dt>
          <dd>
            {donation.receivedQty} {donation.unit}
            {donation.receivedQty === 1 ? "" : "s"}
          </dd>
        </div>
        <div>
          <dt>Condition</dt>
          <dd>{donation.condition === "NEW" ? "New" : "Good"}</dd>
        </div>
        <div>
          <dt>
            {donation.origin === "WALK_IN" ? "Recorded on" : "Pledged on"} · IST
          </dt>
          <dd>{donationDate(donation.createdAt)}</dd>
        </div>
      </dl>
      {donation.origin === "PLEDGE" &&
        donation.status === "RECEIVED" &&
        donation.pledgedQty > donation.receivedQty && (
          <p className="rounded-md bg-warning-bg p-3 text-sm/6 text-warning">
            Quantity difference: {donation.pledgedQty - donation.receivedQty}{" "}
            fewer than pledged. The actual received quantity is{" "}
            {donation.receivedQty}.
          </p>
        )}
      <RecordDetails items={[{ label: "Donation reference", value: donation.id }, { label: "Centre reference", value: donation.centreId }, { label: "Record version", value: donation.version }]} />
      {donation.receivedAt && (
        <p className="text-xs/5 text-muted-foreground">
          Received on {donationDate(donation.receivedAt)} · IST
        </p>
      )}
      {donation.cancelledAt && (
        <p className="text-xs/5 text-muted-foreground">
          Cancelled on {donationDate(donation.cancelledAt)} · IST
        </p>
      )}
    </Card>
  );
}
export function DropOffInstructions({ centre }: { centre?: PublicCentre }) {
  return (
    <Card className="space-y-4">
      <h2 className="text-base/6 font-semibold">Before you drop off</h2>
      {centre && <CentreAddress centre={centre} />}
      <p className="text-sm/6 text-muted-foreground">
        Keep your donation reference. Bring clean, dry items in the condition
        and quantity pledged. Confirm opening hours and the drop-off location
        with your campaign coordinator before travelling.
      </p>
      <p className="text-sm/6 text-muted-foreground">
        Your pledge has not been counted as received or available stock.
        Physical receipt will be confirmed separately at the collection centre.
      </p>
    </Card>
  );
}
