import { useState } from "react";
import { Link, useParams } from "react-router-dom";
import { useForm, useWatch } from "react-hook-form";
import { zodResolver } from "@hookform/resolvers/zod";
import { z } from "zod";
import {
  useGetDonationQuery,
  useReceiveDonationMutation,
} from "../features/donations/api";
import { DonationSummary } from "../features/donations/DonationSummary";
import { ActionConfirmation } from "../features/donations/ActionConfirmation";
import {
  donationError,
  type DonationDto,
} from "../features/donations/contracts";
import { PageHeader } from "../components/shared/PageHeader";
import { PageEntrance } from "../components/shared/PageEntrance";
import { Card } from "../components/ui/Card";
import { Button } from "../components/ui/Button";
import { Input } from "../components/ui/Input";
import { Label } from "../components/ui/Label";
import { FieldError } from "../components/shared/FormFeedback";
import type { ReceivePledgeRequest } from "../../../Backend/src/types/donations";
export default function ReceiveDonationPage() {
  const { id = "" } = useParams();
  const query = useGetDonationQuery(id);
  const [receive] = useReceiveDonationMutation();
  const [review, setReview] = useState<ReceivePledgeRequest>();
  const [result, setResult] = useState<DonationDto>();
  const donation = result ?? query.currentData?.data;
  const schema = z.strictObject({
    actualQuantity: z
      .number("Enter a quantity.")
      .int("Use a whole number.")
      .min(1, "Enter at least 1.")
      .max(
        donation?.pledgedQty ?? 1000,
        "Count exceeds the pledge. Record additional items as a separate walk-in donation.",
      ),
  });
  const {
    register,
    control,
    handleSubmit,
    formState: { errors },
  } = useForm<{ actualQuantity: number }>({ resolver: zodResolver(schema) });
  const quantity = useWatch({ control, name: "actualQuantity" });
  const eligible =
    donation?.origin === "PLEDGE" && donation.status === "PLEDGED";
  return (
    <PageEntrance>
      <PageHeader
        title={
          result ? "Physical receipt confirmed" : "Verify physical receipt"
        }
        description="Only the usable items physically counted will be added to available stock."
      />
      <div className="mt-6 grid max-w-4xl gap-5">
        {query.isFetching && !donation ? (
          <p role="status">Loading donation…</p>
        ) : query.isError && !result ? (
          <Card>
            <p role="alert">{donationError(query.error)}</p>
            <Button onClick={() => void query.refetch()} className="mt-4">
              Retry
            </Button>
          </Card>
        ) : (
          donation && (
            <>
              <DonationSummary donation={donation} />
              {eligible ? (
                <Card className="max-w-[640px]">
                  <form
                    noValidate
                    className="space-y-5"
                    onSubmit={(event) =>
                      void handleSubmit((values) =>
                        setReview({
                          ...values,
                          expectedVersion: donation.version,
                        }),
                      )(event)
                    }
                  >
                    <div>
                      <Label htmlFor="actualQuantity">
                        Actual received quantity ({donation.unit}s)
                      </Label>
                      <Input
                        id="actualQuantity"
                        type="number"
                        inputMode="numeric"
                        min={1}
                        max={donation.pledgedQty}
                        step={1}
                        {...register("actualQuantity", { valueAsNumber: true })}
                        aria-invalid={!!errors.actualQuantity}
                        aria-describedby={
                          errors.actualQuantity ? "actual-error" : "actual-help"
                        }
                      />
                      <p
                        id="actual-help"
                        className="mt-2 text-xs/5 text-muted-foreground"
                      >
                        Count usable items only. Original pledge:{" "}
                        {donation.pledgedQty}.
                      </p>
                      {errors.actualQuantity && (
                        <FieldError id="actual-error">
                          {errors.actualQuantity.message}
                        </FieldError>
                      )}
                    </div>
                    {Number.isInteger(quantity) &&
                      quantity > 0 &&
                      quantity < donation.pledgedQty && (
                        <p
                          role="status"
                          className="rounded-md bg-warning-bg p-3 text-sm/6 text-warning"
                        >
                          Difference: {donation.pledgedQty - quantity} fewer
                          than pledged. Only {quantity} will enter stock.
                        </p>
                      )}
                    <Button type="submit">Review receipt</Button>
                    <p className="text-sm/6 text-muted-foreground">
                      Extra items?{" "}
                      <Link to="/centre/walk-in" className="underline">
                        Record a separate walk-in donation.
                      </Link>
                    </p>
                  </form>
                </Card>
              ) : (
                <Card>
                  <p>
                    {donation.status === "RECEIVED"
                      ? `Recorded receipt: ${donation.receivedQty} ${donation.unit}${donation.receivedQty === 1 ? "" : "s"}. Received quantities cannot be edited.`
                      : "This donation has been cancelled and cannot be received."}
                  </p>
                </Card>
              )}
            </>
          )
        )}
        <Link
          className="inline-flex min-h-11 items-center underline"
          to="/centre/receive"
        >
          Back to pending donations
        </Link>
        <Link
          className="inline-flex min-h-11 items-center underline"
          to="/centre/inventory"
        >
          View inventory
        </Link>
      </div>
      {review && (
        <ActionConfirmation
          title="Confirm receipt"
          body={review}
          physical
          perform={(body, key) => receive({ id, body, key }).unwrap()}
          onSuccess={(value) => {
            setResult(value);
            setReview(undefined);
          }}
          onClose={() => setReview(undefined)}
          onConflict={() => query.refetch()}
        >
          <p className="text-sm/6">
            Receive{" "}
            <strong>
              {review.actualQuantity} {donation?.unit}s
            </strong>{" "}
            against the original pledge of {donation?.pledgedQty}. This count is
            permanent.
          </p>
          {donation && review.actualQuantity < donation.pledgedQty && (
            <p className="text-sm/6 text-warning">
              Difference: {donation.pledgedQty - review.actualQuantity} fewer
              than pledged.
            </p>
          )}
        </ActionConfirmation>
      )}
    </PageEntrance>
  );
}
