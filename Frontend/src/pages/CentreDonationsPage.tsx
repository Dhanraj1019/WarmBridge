import { useState } from "react";
import { Link, useNavigate } from "react-router-dom";
import { useGetDonationsQuery } from "../features/donations/api";
import { DonationSummary } from "../features/donations/DonationSummary";
import { PageHeader } from "../components/shared/PageHeader";
import { PageEntrance } from "../components/shared/PageEntrance";
import { Card } from "../components/ui/Card";
import { Button } from "../components/ui/Button";
import { Input } from "../components/ui/Input";
import { Label } from "../components/ui/Label";
export default function CentreDonationsPage() {
  const [cursors, setCursors] = useState<string[]>([]);
  const [reference, setReference] = useState("");
  const navigate = useNavigate();
  const query = useGetDonationsQuery({
    status: "PLEDGED",
    limit: 25,
    cursor: cursors.at(-1),
  });
  return (
    <PageEntrance>
      <PageHeader
        title="Receive donations"
        description="Pending pledges for your assigned centre. Count usable items before confirming receipt."
      />
      <Card className="mt-6 max-w-2xl">
        <form
          className="space-y-3"
          onSubmit={(event) => {
            event.preventDefault();
            const value = reference.trim();
            if (value) navigate(`/centre/receive/${encodeURIComponent(value)}`);
          }}
        >
          <Label htmlFor="donation-reference">Donation reference</Label>
          <Input
            id="donation-reference"
            required
            maxLength={128}
            value={reference}
            onChange={(event) => setReference(event.target.value)}
            placeholder="Enter the full donation reference"
          />
          <Button type="submit">Find donation</Button>
          <p className="text-xs/5 text-muted-foreground">
            Looks up one reference. Other centres’ donations are inaccessible.
          </p>
        </form>
      </Card>
      <div className="mt-6 space-y-4" aria-busy={query.isFetching}>
        {query.isFetching ? (
          <p role="status">Loading pending donations…</p>
        ) : query.isError ? (
          <Card>
            <p role="alert">Pending donations could not be loaded.</p>
            <Button className="mt-3" onClick={() => void query.refetch()}>
              Retry
            </Button>
          </Card>
        ) : (
          <>
            {query.currentData?.data.map((donation) => (
              <DonationSummary
                key={donation.id}
                donation={donation}
                link
                linkBase="/centre/receive"
              />
            ))}
            {!query.currentData?.data.length && (
              <Card>
                <h2 className="font-semibold">
                  No pending donations on this page
                </h2>
                <p className="mt-2 text-sm/6 text-muted-foreground">
                  {query.currentData?.meta.nextCursor
                    ? "Continue to the next page for more records."
                    : "Pledges are awaiting physical drop-off; they are not available stock."}
                </p>
                <Link
                  className="mt-3 inline-flex min-h-11 items-center underline"
                  to="/centre/walk-in"
                >
                  Record a walk-in donation
                </Link>
              </Card>
            )}
            <div className="flex flex-wrap gap-3">
              <Button
                variant="secondary"
                disabled={!cursors.length}
                onClick={() => setCursors(cursors.slice(0, -1))}
              >
                Previous donations
              </Button>
              <Button
                variant="secondary"
                disabled={!query.currentData?.meta.nextCursor}
                onClick={() =>
                  setCursors([...cursors, query.currentData!.meta.nextCursor!])
                }
              >
                Next donations
              </Button>
              <Button variant="quiet" onClick={() => void query.refetch()}>
                Refresh
              </Button>
            </div>
          </>
        )}
      </div>
    </PageEntrance>
  );
}
