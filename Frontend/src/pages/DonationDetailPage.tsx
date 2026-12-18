import { Link, useParams } from "react-router-dom";
import { useState } from "react";
import {
  useGetCollectionCentresQuery,
  useGetDonationQuery,
  useCancelDonationMutation,
} from "../features/donations/api";
import {
  DonationSummary,
  DropOffInstructions,
} from "../features/donations/DonationSummary";
import { donationError } from "../features/donations/contracts";
import { PageHeader } from "../components/shared/PageHeader";
import { PageEntrance } from "../components/shared/PageEntrance";
import { Card } from "../components/ui/Card";
import { Button } from "../components/ui/Button";
import { ActionConfirmation } from "../features/donations/ActionConfirmation";
import type { DonationDto } from "../features/donations/contracts";
export default function DonationDetailPage() {
  const { id = "" } = useParams();
  const query = useGetDonationQuery(id);
  const centres = useGetCollectionCentresQuery({ limit: 50 });
  const [cancel] = useCancelDonationMutation();
  const [review, setReview] = useState<{ expectedVersion: number }>();
  const [result, setResult] = useState<DonationDto>();
  const donation = result ?? query.currentData?.data;
  const centre = centres.currentData?.data.find(
    (entry) => entry.id === donation?.centreId,
  );
  return (
    <PageEntrance>
      <PageHeader
        title="Donation details"
        description="Your donation reference, recorded quantities and current status."
      />
      <div className="mt-6 grid max-w-4xl gap-5">
        {query.isFetching ? (
          <p role="status">Loading donation…</p>
        ) : query.isError ? (
          <Card>
            <p role="alert">{donationError(query.error)}</p>
            <Button className="mt-4" onClick={() => void query.refetch()}>
              Retry
            </Button>
          </Card>
        ) : (
          donation && (
            <>
              <DonationSummary donation={donation} centre={centre} />
              {donation.status === "PLEDGED" && (
                <DropOffInstructions centre={centre} />
              )}
              {donation.origin === "PLEDGE" &&
                donation.status === "PLEDGED" && (
                  <Card>
                    <h2 className="font-semibold">
                      Need to cancel this pledge?
                    </h2>
                    <p className="mt-2 text-sm/6 text-muted-foreground">
                      You can cancel before physical receipt. Cancellation does
                      not change stock.
                    </p>
                    <Button
                      className="mt-4"
                      variant="secondary"
                      onClick={() =>
                        setReview({ expectedVersion: donation.version })
                      }
                    >
                      Cancel pledge
                    </Button>
                  </Card>
                )}
            </>
          )
        )}
        <Link
          className="inline-flex min-h-11 items-center underline"
          to="/donor/donations"
        >
          Back to My donations
        </Link>
      </div>
      {review && (
        <ActionConfirmation
          title="Confirm cancellation"
          body={review}
          perform={(body, key) => cancel({ id, body, key }).unwrap()}
          onSuccess={(value) => {
            setResult(value);
            setReview(undefined);
          }}
          onClose={() => setReview(undefined)}
          onConflict={() => query.refetch()}
        >
          <p className="text-sm/6">
            Cancel pledge {id}? This is permanent and is only allowed before the
            centre receives it.
          </p>
        </ActionConfirmation>
      )}
    </PageEntrance>
  );
}
