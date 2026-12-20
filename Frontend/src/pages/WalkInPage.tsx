import { RecordDetails } from "../components/shared/RecordDetails";
import { shortReference } from "../lib/format-reference";
import { useState } from "react";
import { Link } from "react-router-dom";
import { useForm, useWatch } from "react-hook-form";
import { zodResolver } from "@hookform/resolvers/zod";
import { useAppSelector } from "../app/hooks";
import {
  useGetCollectionCentresQuery,
  useRecordWalkInMutation,
} from "../features/donations/api";
import {
  categories,
  categoryLabel,
  categoryUnits,
  conditions,
  pledgeFormSchema,
  type DonationDto,
} from "../features/donations/contracts";
import type { WalkInRequest } from "../../../Backend/src/types/donations";
import { ActionConfirmation } from "../features/donations/ActionConfirmation";
import { DonationSummary } from "../features/donations/DonationSummary";
import { PageHeader } from "../components/shared/PageHeader";
import { PageEntrance } from "../components/shared/PageEntrance";
import { FieldError } from "../components/shared/FormFeedback";
import { Card } from "../components/ui/Card";
import { Button } from "../components/ui/Button";
import { Input } from "../components/ui/Input";
import { Select } from "../components/ui/Select";
import { Label } from "../components/ui/Label";
const schema = pledgeFormSchema.omit({ centreId: true });
export default function WalkInPage() {
  const profile = useAppSelector((state) => state.session.profile)!;
  const centres = useGetCollectionCentresQuery({ limit: 50 });
  const centre = centres.currentData?.data.find(
    (row) => row.id === profile.organizationId,
  );
  const [record] = useRecordWalkInMutation();
  const [review, setReview] = useState<WalkInRequest>();
  const [result, setResult] = useState<DonationDto>();
  const {
    register,
    control,
    handleSubmit,
    formState: { errors },
  } = useForm<WalkInRequest>({
    resolver: zodResolver(schema),
    defaultValues: { quantity: 1 },
  });
  const category = useWatch({ control, name: "category" });
  return (
    <PageEntrance>
      <PageHeader
        title={result ? "Walk-in receipt recorded" : "Walk-in donation"}
        description="Record usable items received without a pledge. No donor account is required."
      />
      <div className="mt-6 grid max-w-4xl gap-5">
        <Card>
          <p className="text-xs/5 text-muted-foreground">
            Assigned collection centre
          </p>
          <p className="mt-1 font-medium break-words">
            {centre?.name ?? shortReference(profile.organizationId ?? "Unassigned")}
          </p>
          <RecordDetails title="Organization references" items={[{ label: "Organization reference", value: profile.organizationId }]} />
          <p className="mt-2 text-sm/6 text-muted-foreground">
            The centre is determined by your authorized account.
          </p>
        </Card>
        {result ? (
          <>
            <DonationSummary donation={result} />
            <p role="status">
              {result.receivedQty} {result.unit}s added to received total and
              available stock.
            </p>
            <Link
              className="inline-flex min-h-11 items-center underline"
              to="/centre/inventory"
            >
              View inventory
            </Link>
          </>
        ) : (
          <Card className="max-w-[640px]">
            <form
              noValidate
              className="space-y-5"
              onSubmit={(event) =>
                void handleSubmit((values) => setReview({ ...values }))(event)
              }
            >
              <div>
                <Label htmlFor="walk-category">Item category</Label>
                <Select
                  id="walk-category"
                  {...register("category")}
                  aria-invalid={!!errors.category}
                  aria-describedby={
                    errors.category ? "walk-category-error" : undefined
                  }
                >
                  <option value="">Choose an item</option>
                  {categories.map((value) => (
                    <option key={value} value={value}>
                      {categoryLabel(value)}
                    </option>
                  ))}
                </Select>
                {errors.category && (
                  <FieldError id="walk-category-error">
                    {errors.category.message}
                  </FieldError>
                )}
              </div>
              <div>
                <Label htmlFor="walk-quantity">
                  Quantity{category ? ` (${categoryUnits[category]}s)` : ""}
                </Label>
                <Input
                  id="walk-quantity"
                  type="number"
                  inputMode="numeric"
                  min={1}
                  max={1000}
                  step={1}
                  {...register("quantity", { valueAsNumber: true })}
                  aria-invalid={!!errors.quantity}
                  aria-describedby={
                    errors.quantity
                      ? "walk-quantity-error"
                      : "walk-quantity-help"
                  }
                />
                <p
                  id="walk-quantity-help"
                  className="mt-2 text-xs/5 text-muted-foreground"
                >
                  1–1000 whole units. Socks are counted in pairs.
                </p>
                {errors.quantity && (
                  <FieldError id="walk-quantity-error">
                    {errors.quantity.message}
                  </FieldError>
                )}
              </div>
              <div>
                <Label htmlFor="walk-condition">Condition</Label>
                <Select
                  id="walk-condition"
                  {...register("condition")}
                  aria-invalid={!!errors.condition}
                  aria-describedby={
                    errors.condition ? "walk-condition-error" : undefined
                  }
                >
                  <option value="">Choose a condition</option>
                  {conditions.map((value) => (
                    <option key={value} value={value}>
                      {value === "NEW" ? "New" : "Good"}
                    </option>
                  ))}
                </Select>
                {errors.condition && (
                  <FieldError id="walk-condition-error">
                    {errors.condition.message}
                  </FieldError>
                )}
              </div>
              <Button type="submit">Review walk-in receipt</Button>
            </form>
          </Card>
        )}
      </div>
      {review && (
        <ActionConfirmation
          title="Confirm walk-in receipt"
          body={review}
          physical
          perform={(body, key) => record({ body, key }).unwrap()}
          onSuccess={(value) => {
            setResult(value);
            setReview(undefined);
          }}
          onClose={() => setReview(undefined)}
        >
          <p className="text-sm/6">
            Record{" "}
            <strong>
              {review.quantity} {categoryUnits[review.category]}s
            </strong>{" "}
            · {review.condition === "NEW" ? "New" : "Good"} at{" "}
            {centre?.name ?? shortReference(profile.organizationId ?? "Unassigned")}. These items will
            immediately enter available stock.
          </p>
        </ActionConfirmation>
      )}
    </PageEntrance>
  );
}
