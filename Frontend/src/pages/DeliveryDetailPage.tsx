import { DiscrepancyReview } from "../features/deliveries/DiscrepancyReview";
import { quantityLabel } from "../features/deliveries/contracts";
import { useState } from "react";
import { Link, useParams } from "react-router-dom";
import { useForm, useWatch } from "react-hook-form";
import { zodResolver } from "@hookform/resolvers/zod";
import { useAppDispatch, useAppSelector } from "../app/hooks";
import {
  deliveriesApi,
  useGetDeliveryQuery,
  useTransitionDeliveryMutation,
} from "../features/deliveries/api";
import {
  actionTitles,
  deliveryError,
  physicalCountSchema,
  deliveryBase,
  type DeliveryAction,
  type DeliveryActionRequest,
  type DeliveryDto,
} from "../features/deliveries/contracts";
import { allocationRejection } from "../features/allocations/contracts";
import {
  DeliverySummary,
  DeliveryTimeline,
} from "../features/deliveries/DeliverySummary";
import { ActionConfirmation } from "../features/donations/ActionConfirmation";
import { RequirementSummary } from "../features/requirements/RequirementSummary";
import { useGetRequirementQuery } from "../features/requirements/api";
import { PageHeader } from "../components/shared/PageHeader";
import { PageEntrance } from "../components/shared/PageEntrance";
import { FieldError } from "../components/shared/FormFeedback";
import { Button } from "../components/ui/Button";
import { Card } from "../components/ui/Card";
import { Input } from "../components/ui/Input";
import { Label } from "../components/ui/Label";
const explanation = {
  claim:
    "This assigns the task to you. Stock stays reserved; the collection centre must confirm physical pickup.",
  release:
    "This removes your assignment before pickup. Stock stays reserved and another volunteer can claim the task.",
  pickup:
    "Confirm the exact physical handover to the assigned volunteer. This moves reserved stock into transit; it does not record shelter fulfillment.",
  arrive:
    "Report that the items reached the shelter. Stock stays in transit and fulfillment is unchanged until a shelter manager verifies physical receipt.",
  verify:
    "Record the items physically received, from zero through dispatched quantity. Only actual receipt increases fulfillment. Missing items await administrator review; the requirement target is preserved.",
};
export default function DeliveryDetailPage() {
  const { id = "" } = useParams(),
    profile = useAppSelector((state) => state.session.profile)!,
    dispatch = useAppDispatch();
  const query = useGetDeliveryQuery(id, {
      refetchOnFocus: true,
      refetchOnReconnect: true,
      refetchOnMountOrArgChange: true,
    }),
    [transition] = useTransitionDeliveryMutation();
  const row = query.currentData?.data;
  const own =
    !!row && "volunteerId" in row && row.volunteerId === profile.userId;
  const action: DeliveryAction | undefined = !row
    ? undefined
    : profile.role === "VOLUNTEER"
      ? row.state === "AVAILABLE"
        ? "claim"
        : own && row.state === "ASSIGNED"
          ? "release"
          : own && row.state === "IN_TRANSIT"
            ? "arrive"
            : undefined
      : profile.role === "CENTRE_MANAGER" &&
          row.centreId === profile.organizationId &&
          row.state === "ASSIGNED"
        ? "pickup"
        : profile.role === "SHELTER_MANAGER" &&
            row.shelterId === profile.organizationId &&
            row.state === "AWAITING_VERIFICATION"
          ? "verify"
          : undefined;
  const [review, setReview] = useState<{
      action: DeliveryAction;
      body: DeliveryActionRequest;
      row: NonNullable<typeof row>;
    }>(),
    [notice, setNotice] = useState("");
  const {
    register,
    handleSubmit,
    setError,
    formState: { errors },
    reset,
    control,
  } = useForm<{ actualQuantity: number; discrepancyReason?: string }>({
    resolver: zodResolver(physicalCountSchema),
  });
  const actualCount = useWatch({ control, name: "actualQuantity" });
  const requirementId = row && "requirementId" in row ? row.requirementId : "";
  const requirement = useGetRequirementQuery(requirementId, {
    skip:
      profile.role !== "SHELTER_MANAGER" ||
      !requirementId ||
      row?.shelterId !== profile.organizationId,
    refetchOnFocus: true,
    refetchOnReconnect: true,
  });
  async function refreshConflict() {
    dispatch(
      deliveriesApi.util.invalidateTags([
        "Deliveries",
        "Allocations",
        "Inventory",
        "Requirements",
      ]),
    );
    await query.refetch();
    setNotice(
      "Current records refreshed. Review the state before starting another action.",
    );
  }
  function reviewCount(values: {
    actualQuantity: number;
    discrepancyReason?: string;
  }) {
    if (!row || !action) return;
    if (
      action === "pickup"
        ? values.actualQuantity !== row.quantity
        : values.actualQuantity > row.quantity
    ) {
      setError("actualQuantity", {
        message:
          "Pickup must match exactly; contact the administrator if the count differs. Shelter receipt cannot exceed dispatched quantity.",
      });
      return;
    }
    if (
      action === "verify" &&
      values.actualQuantity < row.quantity &&
      (values.discrepancyReason?.trim().length ?? 0) < 5
    ) {
      setError("discrepancyReason", {
        message:
          "Describe the discrepancy or factual observation in at least 5 characters.",
      });
      return;
    }
    setReview({
      action,
      row,
      body: {
        expectedVersion: row.version,
        actualQuantity: values.actualQuantity,
        ...(action === "verify" && values.actualQuantity < row.quantity
          ? { discrepancyReason: values.discrepancyReason!.trim() }
          : {}),
      },
    });
  }
  return (
    <PageEntrance>
      <PageHeader
        title="Delivery details"
        description="Follow the recorded state. Volunteer arrival is a submission for shelter verification, not verified fulfillment."
      />
      <Link
        className="mt-4 inline-flex min-h-11 items-center underline"
        to={
          profile.role === "ADMIN"
            ? "/admin/allocations"
            : `${deliveryBase(profile.role)}/${profile.role === "VOLUNTEER" ? "tasks" : "deliveries"}`
        }
      >
        Back to deliveries
      </Link>
      {notice && (
        <p role="status" className="mt-4 rounded-md bg-secondary p-4 text-sm/6">
          {notice}
        </p>
      )}
      <div className="mt-5 grid gap-5 xl:grid-cols-2">
        {query.isFetching && !review && !row ? (
          <Card>
            <p role="status">Loading delivery…</p>
          </Card>
        ) : query.isError && !review && !row ? (
          <Card>
            <p role="alert">{deliveryError(query.error, true)}</p>
            <Button className="mt-3" onClick={() => void query.refetch()}>
              Retry delivery
            </Button>
          </Card>
        ) : (
          row && (
            <>
              <div className="space-y-5">
                <DeliverySummary
                  row={row}
                  base={deliveryBase(profile.role)}
                  details
                />
                {"centre" in row && "shelter" in row && (
                  <Card>
                    <h2 className="font-semibold">
                      Authorized pickup and destination
                    </h2>
                    <dl className="mt-4 space-y-4 text-sm/6">
                      <div>
                        <dt className="font-medium">
                          Collection centre · {row.centre.name}
                        </dt>
                        <dd className="mt-1 whitespace-pre-wrap break-words">
                          {row.centre.publicAddress}
                        </dd>
                      </div>
                      <div>
                        <dt className="font-medium">
                          Destination shelter · {row.shelter.name}
                        </dt>
                        <dd className="mt-1 whitespace-pre-wrap break-words">
                          {row.shelter.publicAddress}
                        </dd>
                      </div>
                    </dl>
                  </Card>
                )}
                {!("createdAt" in row) && (
                  <Card>
                    <p className="text-sm/6 text-muted-foreground">
                      Review the centre and shelter references before claiming.
                      Authorized operational addresses are shown after
                      assignment.
                    </p>
                  </Card>
                )}
                <DeliveryTimeline row={row} />
              </div>
              <div className="space-y-5">
                <Card>
                  <h2 className="font-semibold">Next authorized action</h2>
                  {action ? (
                    <>
                      <p className="mt-3 text-sm/6">{explanation[action]}</p>
                      {action === "pickup" || action === "verify" ? (
                        <form
                          className="mt-4 space-y-4"
                          onSubmit={handleSubmit(reviewCount)}
                          noValidate
                        >
                          <div>
                            <Label htmlFor="delivery-count">
                              Actual physical quantity
                            </Label>
                            <Input
                              id="delivery-count"
                              type="number"
                              inputMode="numeric"
                              min={action === "verify" ? 0 : 1}
                              max={row.quantity}
                              step={1}
                              {...register("actualQuantity", {
                                valueAsNumber: true,
                              })}
                              aria-invalid={!!errors.actualQuantity}
                              aria-describedby={
                                errors.actualQuantity
                                  ? "delivery-count-error"
                                  : "delivery-count-help"
                              }
                            />
                            <p
                              id="delivery-count-help"
                              className="mt-2 text-sm/6 text-muted-foreground"
                            >
                              Dispatched / reserved:{" "}
                              {quantityLabel(row.quantity, row.unit)}. Count
                              items physically before review.
                            </p>
                            {errors.actualQuantity && (
                              <FieldError id="delivery-count-error">
                                {errors.actualQuantity.message}
                              </FieldError>
                            )}
                          </div>
                          {action === "verify" &&
                            Number.isFinite(actualCount) &&
                            actualCount >= 0 &&
                            actualCount < row.quantity && (
                              <div className="space-y-2">
                                <p role="status">
                                  Missing:{" "}
                                  {quantityLabel(
                                    row.quantity - actualCount,
                                    row.unit,
                                  )}
                                  . Administrator review is required.
                                </p>
                                <Label htmlFor="discrepancy-reason">
                                  Discrepancy reason or factual observation
                                </Label>
                                <Input
                                  id="discrepancy-reason"
                                  maxLength={1000}
                                  {...register("discrepancyReason")}
                                  aria-invalid={!!errors.discrepancyReason}
                                />
                                {errors.discrepancyReason && (
                                  <FieldError>
                                    {errors.discrepancyReason.message}
                                  </FieldError>
                                )}
                              </div>
                            )}
                          <Button type="submit" disabled={!!review}>
                            Review{" "}
                            {action === "pickup" ? "pickup" : "verification"}
                          </Button>
                        </form>
                      ) : (
                        <Button
                          className="mt-4"
                          onClick={() =>
                            setReview({
                              action,
                              row,
                              body: { expectedVersion: row.version },
                            })
                          }
                        >
                          Review{" "}
                          {action === "claim"
                            ? "claim"
                            : action === "release"
                              ? "release"
                              : "arrival"}
                        </Button>
                      )}
                    </>
                  ) : (
                    <p className="mt-3 text-sm/6">
                      {row.state === "ASSIGNED"
                        ? "The collection centre must confirm exact physical pickup."
                        : row.state === "AWAITING_VERIFICATION"
                          ? "Arrival is submitted. The destination shelter must verify physical receipt; fulfillment has not increased yet."
                          : row.state === "VERIFIED"
                            ? "The shelter has recorded actual physical receipt. Review the received quantity and any discrepancy below."
                            : row.state === "CANCELLED"
                              ? "This reservation was cancelled. No further delivery action is available."
                              : "No delivery action is available for your role in this state."}
                    </p>
                  )}
                  <Button
                    variant="quiet"
                    className="mt-3"
                    onClick={() => void query.refetch()}
                  >
                    Refresh delivery state
                  </Button>
                </Card>
                {profile.role === "ADMIN" && "createdAt" in row && (
                  <DiscrepancyReview row={row} onConflict={refreshConflict} />
                )}
                {profile.role === "SHELTER_MANAGER" &&
                  requirementId &&
                  (requirement.isFetching ? (
                    <Card>
                      <p role="status">Loading requirement fulfillment…</p>
                    </Card>
                  ) : requirement.isError ? (
                    <Card>
                      <p role="alert">
                        Requirement fulfillment could not be loaded.
                      </p>
                      <Button
                        variant="quiet"
                        onClick={() => void requirement.refetch()}
                      >
                        Retry requirement
                      </Button>
                    </Card>
                  ) : (
                    requirement.currentData && (
                      <RequirementSummary
                        requirement={requirement.currentData.data}
                        details
                      />
                    )
                  ))}
              </div>
            </>
          )
        )}
      </div>
      {review && (
        <ActionConfirmation<DeliveryActionRequest, DeliveryDto>
          title={actionTitles[review.action]}
          body={review.body}
          physical={review.action === "pickup" || review.action === "verify"}
          perform={(body, key) =>
            transition({ id, action: review.action, body, key }).unwrap()
          }
          onClose={() => setReview(undefined)}
          onSuccess={() => {
            const completed = review.action;
            setReview(undefined);
            reset();
            setNotice(
              completed === "verify"
                ? "Physical receipt verified. Delivery and requirement fulfillment have been refreshed."
                : completed === "arrive"
                  ? "Arrival submitted. Shelter verification is still required before fulfillment is recorded."
                  : completed === "release"
                    ? "Assignment released. The reservation is preserved and the task can be claimed again."
                    : completed === "pickup"
                      ? "Pickup confirmed. Items are now in transit; shelter fulfillment is unchanged."
                      : "Delivery claimed. The collection centre must confirm physical pickup.",
            );
          }}
          onConflict={refreshConflict}
          errorMessage={deliveryError}
          reviewAfterError={allocationRejection}
        >
          <p className="text-sm/6 font-medium">
            {quantityLabel(review.row.quantity, review.row.unit)} · centre{" "}
            {review.row.centreId} → shelter {review.row.shelterId}
          </p>
          <p className="text-sm/6">{explanation[review.action]}</p>
          {review.action === "verify" &&
            review.body.actualQuantity !== undefined &&
            review.body.actualQuantity < review.row.quantity && (
              <div
                role="alert"
                className="space-y-2 rounded-md bg-warning-bg p-3 text-sm/6 text-warning"
              >
                {review.body.actualQuantity === 0 && (
                  <p className="font-semibold">
                    Zero receipt: you are confirming that no items were
                    received.
                  </p>
                )}
                <p>
                  {quantityLabel(review.row.quantity, review.row.unit)} were
                  dispatched. You are confirming actual receipt of{" "}
                  {quantityLabel(review.body.actualQuantity, review.row.unit)}.
                  The remaining{" "}
                  {quantityLabel(
                    review.row.quantity - review.body.actualQuantity,
                    review.row.unit,
                  )}{" "}
                  will be flagged for administrator review.
                </p>
                <p className="whitespace-pre-wrap break-words">
                  Observation: {review.body.discrepancyReason}
                </p>
              </div>
            )}
          {review.body.actualQuantity !== undefined && (
            <p className="text-sm/6">
              Reviewed physical count:{" "}
              {quantityLabel(review.body.actualQuantity, review.row.unit)}
            </p>
          )}
        </ActionConfirmation>
      )}
    </PageEntrance>
  );
}
