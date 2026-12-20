import { useRef, useState } from "react";
import { Link, useLocation } from "react-router-dom";
import { useForm, useWatch } from "react-hook-form";
import { zodResolver } from "@hookform/resolvers/zod";
import {
  useCreateDonationMutation,
  useGetCollectionCentresQuery,
} from "../features/donations/api";
import {
  categories,
  categoryLabel,
  categoryUnits,
  conditions,
  donationError,
  pledgeFormSchema,
  publicCentreSchema,
  type DonationDto,
  type PledgeRequest,
  type PublicCentre,
} from "../features/donations/contracts";
import {
  CentreAddress,
  DonationSummary,
  DropOffInstructions,
} from "../features/donations/DonationSummary";
import { Button } from "../components/ui/Button";
import { buttonStyles } from "../components/ui/buttonStyles";
import { Card } from "../components/ui/Card";
import { Input } from "../components/ui/Input";
import { Select } from "../components/ui/Select";
import { Label } from "../components/ui/Label";
import { FieldError, FormAlert } from "../components/shared/FormFeedback";
import { LoadingIndicator } from "../components/shared/LoadingIndicator";
import { PageHeader } from "../components/shared/PageHeader";
import { PageEntrance } from "../components/shared/PageEntrance";
interface Submission {
  body: PledgeRequest;
  key: string;
  centre: PublicCentre;
}
export default function DonationFormPage() {
  const { state } = useLocation();
  const initialCentre = publicCentreSchema.safeParse(state?.centre).data;
  const [selectedCentre, setSelectedCentre] = useState(initialCentre);
  const [cursor, setCursor] = useState<string>();
  const centres = useGetCollectionCentresQuery({ limit: 50, cursor });
  const [createDonation, mutation] = useCreateDonationMutation();
  const [submission, setSubmission] = useState<Submission>();
  const [success, setSuccess] = useState<DonationDto>();
  const [error, setError] = useState("");
  const [editWarning, setEditWarning] = useState(false);
  const inFlight = useRef(false);
  const {
    register,
    control,
    handleSubmit,
    setError: setFormError,
    formState: { errors },
  } = useForm<PledgeRequest>({
    resolver: zodResolver(pledgeFormSchema),
    defaultValues: { centreId: initialCentre?.id ?? "", quantity: 1 },
  });
  const category = useWatch({ control, name: "category" });
  const centreId = useWatch({ control, name: "centreId" });
  const centre =
    centres.currentData?.data.find((entry) => entry.id === centreId) ??
    (selectedCentre?.id === centreId ? selectedCentre : undefined);
  const submit = async () => {
    if (!submission || inFlight.current) return;
    inFlight.current = true;
    setError("");
    try {
      const result = await createDonation({
        body: submission.body,
        key: submission.key,
      }).unwrap();
      setSuccess(result.data);
    } catch (failure) {
      setError(donationError(failure, "create"));
    } finally {
      inFlight.current = false;
    }
  };
  if (success)
    return (
      <PageEntrance>
        <PageHeader
          title="Your donation is pledged"
          description="Pledged — awaiting physical drop-off."
        />
        <div className="mt-6 grid max-w-4xl gap-5">
          <DonationSummary donation={success} centre={submission?.centre} />
          <DropOffInstructions centre={submission?.centre} />
          <Link
            className={buttonStyles("secondary", "justify-self-start")}
            to={`/donor/donations/${success.id}`}
          >
            View donation details
          </Link>
          <Link
            className="inline-flex min-h-11 items-center underline"
            to="/donor/donations"
          >
            My donations
          </Link>
        </div>
      </PageEntrance>
    );
  return (
    <PageEntrance>
      <PageHeader
        title={submission ? "Review your pledge" : "Donate winter essentials"}
        description="Choose a collection centre and pledge clean, usable items. A pledge becomes stock only after physical receipt."
      />
      <Card className="mt-6 max-w-[640px]">
        {submission ? (
          <div className="space-y-5">
            <CentreAddress centre={submission.centre} />
            <dl className="grid grid-cols-2 gap-4 text-sm/6">
              <div>
                <dt className="text-muted-foreground">Items</dt>
                <dd>{categoryLabel(submission.body.category)}</dd>
              </div>
              <div>
                <dt className="text-muted-foreground">Quantity</dt>
                <dd>
                  {submission.body.quantity}{" "}
                  {categoryUnits[submission.body.category]}
                  {submission.body.quantity === 1 ? "" : "s"}
                </dd>
              </div>
              <div>
                <dt className="text-muted-foreground">Condition</dt>
                <dd>{submission.body.condition === "NEW" ? "New" : "Good"}</dd>
              </div>
            </dl>
            <p className="text-sm/6 text-muted-foreground">
              Confirm this pledge before submitting. It does not confirm
              physical receipt.
            </p>
            {error && (
              <FormAlert>
                {error}{" "}
                <Link className="underline" to="/donor/donations">
                  My donations
                </Link>
              </FormAlert>
            )}
            {editWarning ? (
              <div className="space-y-3 rounded-md border border-control-border p-4">
                <p className="text-sm/6">
                  The earlier attempt may already have been saved. Check My
                  donations first. Continuing starts a new pledge after you
                  review it.
                </p>
                <Button
                  variant="secondary"
                  onClick={() => {
                    setSubmission(undefined);
                    setEditWarning(false);
                    setError("");
                  }}
                >
                  Continue editing
                </Button>
                <Button variant="quiet" onClick={() => setEditWarning(false)}>
                  Keep this submission
                </Button>
              </div>
            ) : (
              <div className="flex flex-wrap gap-3">
                <Button
                  disabled={mutation.isLoading}
                  onClick={() => void submit()}
                >
                  {mutation.isLoading ? (
                    <>
                      <LoadingIndicator className="size-4" />
                      Submitting…
                    </>
                  ) : error ? (
                    "Retry same submission"
                  ) : (
                    "Confirm pledge"
                  )}
                </Button>
                <Button
                  variant="secondary"
                  disabled={mutation.isLoading}
                  onClick={() =>
                    error ? setEditWarning(true) : setSubmission(undefined)
                  }
                >
                  Edit pledge
                </Button>
              </div>
            )}
          </div>
        ) : (
          <form
            noValidate
            className="space-y-5"
            onSubmit={(event) =>
              void handleSubmit((values) => {
                if (!centre) {
                  setFormError("centreId", {
                    message: "Choose a listed collection centre.",
                  });
                  return;
                }
                setSubmission({
                  body: { ...values },
                  key: crypto.randomUUID(),
                  centre,
                });
              })(event)
            }
          >
            <div>
              <Label htmlFor="centreId">Collection centre</Label>
              <Select
                {...register("centreId", {
                  onChange: (event) =>
                    setSelectedCentre(
                      centres.currentData?.data.find(
                        (entry) => entry.id === event.target.value,
                      ),
                    ),
                })}
                id="centreId"
                value={centreId ?? ""}
                aria-invalid={Boolean(errors.centreId)}
                aria-describedby={errors.centreId ? "centre-error" : undefined}
              >
                <option value="">Choose a collection centre</option>
                {selectedCentre &&
                  !centres.currentData?.data.some(
                    (entry) => entry.id === selectedCentre.id,
                  ) && (
                    <option value={selectedCentre.id}>
                      {selectedCentre.name}
                    </option>
                  )}
                {centres.currentData?.data.map((entry) => (
                  <option key={entry.id} value={entry.id}>
                    {entry.name}
                  </option>
                ))}
              </Select>
              {errors.centreId && (
                <FieldError id="centre-error">
                  {errors.centreId.message}
                </FieldError>
              )}
              {centres.isFetching && (
                <p role="status" className="mt-2 text-sm/6">
                  Loading centres…
                </p>
              )}
              {centres.isError && (
                <div className="mt-2">
                  <p role="alert">Collection centres could not be loaded.</p>
                  <Button
                    variant="secondary"
                    onClick={() => void centres.refetch()}
                  >
                    Retry centres
                  </Button>
                </div>
              )}
              {centres.currentData && !centres.currentData.data.length && (
                <p className="mt-2 text-sm/6">
                  No active centres on this page.
                </p>
              )}
              {centres.currentData?.meta.nextCursor && (
                <Button
                  className="mt-2"
                  variant="quiet"
                  onClick={() =>
                    setCursor(centres.currentData!.meta.nextCursor!)
                  }
                >
                  Load more centres
                </Button>
              )}
              {centre && (
                <div className="mt-3 rounded-md bg-secondary p-3">
                  <CentreAddress centre={centre} />
                </div>
              )}
            </div>
            <div>
              <Label htmlFor="category">Item category</Label>
              <Select
                {...register("category")}
                id="category"
                aria-invalid={Boolean(errors.category)}
                aria-describedby={
                  errors.category ? "category-error" : undefined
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
                <FieldError id="category-error">
                  {errors.category.message}
                </FieldError>
              )}
            </div>
            <div>
              <Label htmlFor="quantity">
                Quantity{category ? ` (${categoryUnits[category]}s)` : ""}
              </Label>
              <Input
                {...register("quantity", { valueAsNumber: true })}
                id="quantity"
                type="number"
                min={1}
                max={1000}
                step={1}
                inputMode="numeric"
                aria-invalid={Boolean(errors.quantity)}
                aria-describedby={
                  errors.quantity ? "quantity-error" : "quantity-help"
                }
              />
              <p
                id="quantity-help"
                className="mt-2 text-xs/5 text-muted-foreground"
              >
                1–1000 whole units. Socks are counted in pairs.
              </p>
              {errors.quantity && (
                <FieldError id="quantity-error">
                  {errors.quantity.message}
                </FieldError>
              )}
            </div>
            <div>
              <Label htmlFor="condition">Condition</Label>
              <Select
                {...register("condition")}
                id="condition"
                aria-invalid={Boolean(errors.condition)}
                aria-describedby={
                  errors.condition ? "condition-error" : undefined
                }
              >
                <option value="">Choose a condition</option>
                {conditions.map((value) => (
                  <option value={value} key={value}>
                    {value === "NEW" ? "New" : "Good"}
                  </option>
                ))}
              </Select>
              {errors.condition && (
                <FieldError id="condition-error">
                  {errors.condition.message}
                </FieldError>
              )}
            </div>
            <Button type="submit" className="w-full">
              Review pledge
            </Button>
          </form>
        )}
      </Card>
    </PageEntrance>
  );
}
