import { Link } from "react-router-dom";
import { Package, MapPin, ArrowUpRight } from "lucide-react";
import { Card } from "../../components/ui/Card";
import { RecordDetails } from "../../components/shared/RecordDetails";
import { DonationStatus } from "./DonationSummary";
import {
  categoryLabel,
  donationDate,
  type DonationDto,
  type PublicCentre,
} from "./contracts";
export function DonorDonationCard({
  donation: d,
  centre,
}: {
  donation: DonationDto;
  centre?: PublicCentre;
}) {
  const quantity = (n: number) => `${n} ${d.unit}${n === 1 ? "" : "s"}`;
  const received = d.status === "RECEIVED";
  return (
    <Card className="donor-donation-card">
      <header className="flex flex-wrap items-start justify-between gap-2">
        <h3 className="flex items-center gap-2 font-semibold">
          <Package size={18} aria-hidden="true" />
          {categoryLabel(d.category)}
        </h3>
        <DonationStatus status={d.status} />
      </header>
      <dl className="donor-quantities">
        <div>
          <dt>Pledged</dt>
          <dd>
            {d.origin === "WALK_IN"
              ? "Walk-in donation"
              : quantity(d.pledgedQty)}
          </dd>
        </div>
        <div>
          <dt>Received</dt>
          <dd>
            {received
              ? quantity(d.receivedQty)
              : d.status === "PLEDGED"
                ? "Awaiting receipt"
                : "Not recorded"}
          </dd>
        </div>
        {received &&
          d.origin === "PLEDGE" &&
          d.pledgedQty !== d.receivedQty && (
            <div>
              <dt>Receipt difference</dt>
              <dd>
                {quantity(Math.abs(d.pledgedQty - d.receivedQty))}{" "}
                {d.pledgedQty > d.receivedQty ? "fewer" : "more"} than pledged
              </dd>
            </div>
          )}
      </dl>
      <footer className="donor-record-footer">
        <div>
          <p className="flex items-start gap-1 text-sm">
            <MapPin size={16} className="mt-1 shrink-0" aria-hidden="true" />
            {centre?.name ?? "Collection centre name unavailable"}
          </p>
          <p className="mt-1 text-xs text-muted-foreground">
            {d.receivedAt
              ? "Received"
              : d.cancelledAt
                ? "Cancelled"
                : "Recorded"}{" "}
            {donationDate(d.receivedAt ?? d.cancelledAt ?? d.createdAt)} / IST
          </p>
        </div>
        <Link
          className="donor-text-link"
          to={`/donor/donations/${encodeURIComponent(d.id)}`}
        >
          View donation
          <ArrowUpRight size={16} aria-hidden="true" />
        </Link>
      </footer>
      <RecordDetails
        items={[
          { label: "Donation reference", value: d.id },
          { label: "Centre reference", value: d.centreId },
        ]}
      />
    </Card>
  );
}
