import { RecordDetails } from "../components/shared/RecordDetails";
import { shortReference } from "../lib/format-reference";
import { useState } from "react";
import { Link } from "react-router-dom";
import { useForm, useWatch } from "react-hook-form";
import { zodResolver } from "@hookform/resolvers/zod";
import { z } from "zod";
import { useAppSelector } from "../app/hooks";
import {
  useCreateRequirementMutation,
  useUpdateRequirementMutation,
} from "../features/requirements/api";
import {
  createRequirementFormSchema,
  editRequirementFormSchema,
  urgencies,
  requirementQuantities,
  requirementError,
  isRequirementRejection,
  type RequirementDto,
  type CreateRequirementRequest,
  type UpdateRequirementRequest,
} from "../features/requirements/contracts";
import { RequirementSummary } from "../features/requirements/RequirementSummary";
import { ActionConfirmation } from "../features/donations/ActionConfirmation";
import {
  categories,
  categoryLabel,
  categoryUnits,
} from "../features/donations/contracts";
import { PageHeader } from "../components/shared/PageHeader";
import { PageEntrance } from "../components/shared/PageEntrance";
import { FieldError } from "../components/shared/FormFeedback";
import { Card } from "../components/ui/Card";
import { Button } from "../components/ui/Button";
import { Input } from "../components/ui/Input";
import { Select } from "../components/ui/Select";
import { Label } from "../components/ui/Label";
import { cn } from "../lib/cn";
type Values = z.infer<typeof createRequirementFormSchema>;
const editSchema = createRequirementFormSchema.extend({
  requestedQty: editRequirementFormSchema.shape.requestedQty,
});
export default function RequirementFormPage({
  current,
  onConflict,
  onSaved,
}: {
  current?: RequirementDto;
  onConflict?: () => Promise<unknown>;
  onSaved?: (row: RequirementDto) => void;
}) {
  const profile = useAppSelector((state) => state.session.profile)!;
  const [create] = useCreateRequirementMutation(),
    [update] = useUpdateRequirementMutation();
  const [review, setReview] = useState<
    CreateRequirementRequest | UpdateRequirementRequest
  >();
  const [result, setResult] = useState<RequirementDto>();
  const {
    register,
    handleSubmit,
    control,
    setError,
    formState: { errors },
  } = useForm<Values>({
    resolver: zodResolver(current ? editSchema : createRequirementFormSchema),
    defaultValues: {
      category: current?.category,
      requestedQty: current?.requestedQty ?? 1,
      urgency: current?.urgency,
      reason: current?.reason ?? "",
    },
  });
  const quantity = useWatch({ control, name: "requestedQty" });
  const category = useWatch({ control, name: "category" });
  const urgency = useWatch({ control, name: "urgency" });
  const reason = useWatch({ control, name: "reason" });
  let preview: RequirementDto | undefined;
  let previewError = false;
  try {
    preview =
      current && Number.isInteger(quantity) && quantity >= 0 && quantity <= 1000
        ? {
            ...current,
            urgency: urgency ?? current.urgency,
            reason: reason || undefined,
            requestedQty: quantity,
            ...requirementQuantities({ ...current, requestedQty: quantity }),
          }
        : undefined;
  } catch {
    previewError = true;
  }
  if (result)
    return (
      <PageEntrance>
        <PageHeader
          title={current ? "Requirement updated" : "Requirement created"}
          description="The confirmed server values are shown below."
        />
        <div className="mt-6 grid max-w-4xl gap-5">
          <RequirementSummary requirement={result} details />
          <Link
            className="inline-flex min-h-11 items-center underline"
            to="/shelter/requirements"
          >
            Back to requirements
          </Link>
        </div>
      </PageEntrance>
    );
  return (
    <PageEntrance>
      <PageHeader
        title={current ? "Edit requirement" : "New requirement"}
        description="Set the target need for one category. Existing commitments and verified deliveries remain unchanged."
      />
      <div className="mt-6 grid max-w-4xl gap-5">
        <Card className="max-w-[640px]">
          <p className="text-xs/5 text-muted-foreground">Assigned shelter</p>
          <p className="mt-1 font-medium break-words">
            {shortReference(profile.organizationId ?? "Unassigned")}
          </p>
          <RecordDetails title="Organization references" items={[{ label: "Organization reference", value: profile.organizationId }]} />
          {current && (
            <p className="mt-2 text-sm/6">
              {categoryLabel(current.category)} · Original target:{" "}
              {current.requestedQty} {current.unit}s · Version {current.version}
            </p>
          )}
        </Card>
        <Card className="max-w-[640px]">
          <form
            noValidate
            className="space-y-5"
            onSubmit={(event) =>
              void handleSubmit((values) => {
                if (previewError) {
                  setError("root", {
                    message:
                      "This target exceeds the supported commitment quantity. Contact your coordinator.",
                  });
                  return;
                }
                if (!current)
                  setReview({
                    category: values.category,
                    requestedQty: values.requestedQty,
                    urgency: values.urgency,
                    ...(values.reason ? { reason: values.reason } : {}),
                  });
                else {
                  const body: UpdateRequirementRequest = {
                    expectedVersion: current.version,
                    ...(values.requestedQty === current.requestedQty
                      ? {}
                      : { requestedQty: values.requestedQty }),
                    ...(values.urgency === current.urgency
                      ? {}
                      : { urgency: values.urgency }),
                    ...(values.reason === (current.reason ?? "")
                      ? {}
                      : { reason: values.reason }),
                  };
                  if (Object.keys(body).length === 1) {
                    setError("root", {
                      message:
                        "Change the target, urgency or reason before reviewing.",
                    });
                    return;
                  }
                  setReview(body);
                }
              })(event)
            }
          >
            {!current && (
              <div>
                <Label htmlFor="new-category">Item category</Label>
                <Select
                  id="new-category"
                  {...register("category")}
                  aria-invalid={!!errors.category}
                  aria-describedby={
                    errors.category ? "new-category-error" : undefined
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
                  <FieldError id="new-category-error">
                    {errors.category.message}
                  </FieldError>
                )}
              </div>
            )}
            <div>
              <Label htmlFor="requestedQty">
                Target quantity
                {category ? ` (${categoryUnits[category]}s)` : ""}
              </Label>
              <Input
                id="requestedQty"
                type="number"
                inputMode="numeric"
                min={current ? 0 : 1}
                max={1000}
                step={1}
                {...register("requestedQty", { valueAsNumber: true })}
                aria-invalid={!!errors.requestedQty}
                aria-describedby={
                  errors.requestedQty ? "requested-error" : "requested-help"
                }
              />
              <p
                id="requested-help"
                className="mt-2 text-xs/5 text-muted-foreground"
              >
                {current
                  ? "0 withdraws this need; 1–1000 sets the current target."
                  : "1–1000 whole units. Socks are counted in pairs."}
              </p>
              {errors.requestedQty && (
                <FieldError id="requested-error">
                  {errors.requestedQty.message}
                </FieldError>
              )}
            </div>
            <div>
              <Label htmlFor="urgency">Urgency</Label>
              <Select
                id="urgency"
                {...register("urgency")}
                aria-invalid={!!errors.urgency}
                aria-describedby={errors.urgency ? "urgency-error" : undefined}
              >
                <option value="">Choose an urgency</option>
                {urgencies.map((value) => (
                  <option key={value} value={value}>
                    {value[0] + value.slice(1).toLowerCase()}
                  </option>
                ))}
              </Select>
              {errors.urgency && (
                <FieldError id="urgency-error">
                  {errors.urgency.message}
                </FieldError>
              )}
            </div>
            <div>
              <Label htmlFor="reason">Reason (optional)</Label>
              <textarea
                id="reason"
                rows={4}
                maxLength={500}
                {...register("reason")}
                aria-invalid={!!errors.reason}
                aria-describedby={
                  errors.reason ? "reason-error" : "reason-help"
                }
                className={cn(
                  "mt-2 min-h-28 w-full rounded-md border border-control-border bg-card px-3 py-3 text-sm/6 text-foreground",
                )}
              />
              <p
                id="reason-help"
                className="mt-2 text-xs/5 text-muted-foreground"
              >
                Up to 500 characters. Avoid personal or sensitive beneficiary
                information. Clear this field to remove an existing reason.
              </p>
              {errors.reason && (
                <FieldError id="reason-error">
                  {errors.reason.message}
                </FieldError>
              )}
            </div>
            {errors.root && <FieldError>{errors.root.message}</FieldError>}
            {previewError && (
              <FieldError>
                This target exceeds the supported commitment quantity. Contact
                your coordinator.
              </FieldError>
            )}
            <Button type="submit" disabled={previewError}>
              {current ? "Review changes" : "Review requirement"}
            </Button>
          </form>
        </Card>
        {preview && (
          <div>
            <h2 className="mb-3 text-base/6 font-semibold">
              Proposed target: {preview.requestedQty} {preview.unit}s
            </h2>
            <RequirementSummary requirement={preview} details preview />
          </div>
        )}
        <Link
          className="inline-flex min-h-11 items-center underline"
          to="/shelter/requirements"
        >
          Back to requirements
        </Link>
      </div>
      {review && (
        <ActionConfirmation
          title={
            "expectedVersion" in review && review.requestedQty === 0
              ? "Confirm withdrawal"
              : current
                ? "Confirm requirement changes"
                : "Confirm requirement"
          }
          body={review}
          errorMessage={requirementError}
          reviewAfterError={isRequirementRejection}
          perform={(body, key) =>
            "expectedVersion" in body
              ? update({ id: current!.id, body, key }).unwrap()
              : create({ body, key }).unwrap()
          }
          onSuccess={(value) => {
            setResult(value);
            setReview(undefined);
            onSaved?.(value);
          }}
          onClose={() => setReview(undefined)}
          onConflict={onConflict}
        >
          <p className="text-sm/6">
            {current
              ? `Original target: ${current.requestedQty}. Proposed target: ${review.requestedQty ?? current.requestedQty}.`
              : `${review.requestedQty} ${category ? categoryUnits[category] : "item"}s for shelter ${shortReference(profile.organizationId ?? "Unassigned")}.`}{" "}
            Priority: {review.urgency ?? current?.urgency}.
          </p>
          {"reason" in review && (
            <p className="text-sm/6 whitespace-pre-wrap break-words">
              Reason: {review.reason || "Clear the current reason."}
            </p>
          )}
          {"expectedVersion" in review && review.requestedQty === 0 && (
            <p className="rounded-md bg-warning-bg p-3 text-sm/6 text-warning">
              Withdrawing sets the target to zero. Existing allocations and
              verified deliveries are preserved; deliveries will not be
              cancelled.
            </p>
          )}
          {preview && preview.overcommittedQty > 0 && (
            <p className="text-sm/6 text-warning">
              Overcommitted after this change: {preview.overcommittedQty}{" "}
              {preview.unit}s. Existing commitments remain unchanged.
            </p>
          )}
        </ActionConfirmation>
      )}
    </PageEntrance>
  );
}
