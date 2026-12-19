import {
  RecordDetails,
  shortReference,
} from "../components/shared/RecordDetails";
import { deliveryLocationNames } from "../features/deliveries/DeliverySummary";
import { OrganizationOverview } from "../features/maps/OrganizationOverview";
import { AllocationHistory } from "../features/allocations/AllocationHistory";
import "../features/allocations/allocations.css";
import { ProposalMap } from "../features/maps/ProposalMap";
import { quantityLabel } from "../features/deliveries/contracts";
import { useState } from "react";
import { ArrowRight, Boxes, Route, RefreshCw } from "lucide-react";
import { useAppDispatch } from "../app/hooks";
import { PageEntrance } from "../components/shared/PageEntrance";
import { PageHeader } from "../components/shared/PageHeader";
import { Button } from "../components/ui/Button";
import { Card } from "../components/ui/Card";
import { Label } from "../components/ui/Label";
import { Select } from "../components/ui/Select";
import { Input } from "../components/ui/Input";
import { ActionConfirmation } from "../features/donations/ActionConfirmation";
import {
  categories,
  categoryLabel,
  type Category,
} from "../features/donations/contracts";
import { useGetInventoryQuery } from "../features/inventory/api";
import { useGetRequirementsQuery } from "../features/requirements/api";
import { requirementDate } from "../features/requirements/contracts";
import {
  allocationsApi,
  useCancelAllocationMutation,
  useConfirmAllocationMutation,
  useGenerateAllocationsMutation,
  useGetAllocationsQuery,
  type AllocationsParams,
} from "../features/allocations/api";
import {
  allocationError,
  allocationRejection,
  deliveryStates,
  stateLabels,
  type AllocationPreview,
  type AllocationProposal,
  type ConfirmAllocationRequest,
  type DeliveryDto,
} from "../features/allocations/contracts";
function Pages({
  name,
  previous,
  next,
  hasPrevious,
  hasNext,
}: {
  name: string;
  previous: () => void;
  next: () => void;
  hasPrevious: boolean;
  hasNext: boolean;
}) {
  return (
    <div className="mt-4 flex flex-wrap gap-2">
      <Button variant="secondary" disabled={!hasPrevious} onClick={previous}>
        Previous {name}
      </Button>
      <Button variant="secondary" disabled={!hasNext} onClick={next}>
        Next {name}
      </Button>
    </div>
  );
}
function SupplyDemand({ category }: { category?: Category }) {
  const [supplyPages, setSupplyPages] = useState<string[]>([]),
    [demandPages, setDemandPages] = useState<string[]>([]);
  const supply = useGetInventoryQuery({
      category,
      limit: 25,
      cursor: supplyPages.at(-1),
    }),
    demand = useGetRequirementsQuery({
      category,
      limit: 25,
      cursor: demandPages.at(-1),
    });
  return (
    <section
      aria-label="Supply and demand"
      className="mt-6 grid gap-4 xl:grid-cols-2"
    >
      <Card>
        <h2 className="flex items-center gap-2 font-semibold">
          <Boxes size={20} aria-hidden="true" />
          Collection centres & available supply
        </h2>
        <p className="mt-2 text-sm/6 text-muted-foreground">
          Current page only, up to 25 evaluated records. Quantities are
          available to reserve; this is not a campaign total.
        </p>
        {supply.isFetching ? (
          <p role="status" className="mt-4">
            Loading inventory…
          </p>
        ) : supply.isError ? (
          <div className="mt-4">
            <p role="alert">Inventory could not be loaded.</p>
            <Button variant="quiet" onClick={() => void supply.refetch()}>
              Retry inventory
            </Button>
          </div>
        ) : (
          <>
            <ul className="mt-4 divide-y divide-border">
              {supply.currentData?.data.map((row) => (
                <li
                  className="py-3 text-sm/6"
                  key={`${row.centreId}-${row.category}`}
                >
                  <p className="break-words font-medium">
                    Centre {shortReference(row.centreId)}
                  </p>
                  {categoryLabel(row.category)} · {row.available} {row.unit}{" "}
                  available
                </li>
              ))}
            </ul>
            {!supply.currentData?.data.length && (
              <p className="mt-4 text-sm/6">
                No inventory on this page. Check the next page if available.
              </p>
            )}
            <Pages
              name="inventory"
              hasPrevious={!!supplyPages.length}
              hasNext={!!supply.currentData?.meta.nextCursor}
              previous={() => setSupplyPages(supplyPages.slice(0, -1))}
              next={() =>
                setSupplyPages([
                  ...supplyPages,
                  supply.currentData!.meta.nextCursor!,
                ])
              }
            />
          </>
        )}
      </Card>
      <Card>
        <h2 className="font-semibold">Shelter requirements & unmet demand</h2>
        <p className="mt-2 text-sm/6 text-muted-foreground">
          Current page only, up to 25 evaluated records. Active commitments and
          verified deliveries are already deducted.
        </p>
        {demand.isFetching ? (
          <p role="status" className="mt-4">
            Loading demand…
          </p>
        ) : demand.isError ? (
          <div className="mt-4">
            <p role="alert">Demand could not be loaded.</p>
            <Button variant="quiet" onClick={() => void demand.refetch()}>
              Retry demand
            </Button>
          </div>
        ) : (
          <>
            <ul className="mt-4 divide-y divide-border">
              {demand.currentData?.data.map((row) => (
                <li key={row.id} className="py-3 text-sm/6">
                  <p className="break-words font-medium">
                    Shelter {shortReference(row.shelterId)} ·{" "}
                    {row.urgency[0] + row.urgency.slice(1).toLowerCase()}
                  </p>
                  {categoryLabel(row.category)} · {row.unallocatedNeed}{" "}
                  {row.unit} unallocated
                  <p className="break-words text-muted-foreground">
                    Requirement {shortReference(row.id)}
                  </p>
                </li>
              ))}
            </ul>
            {!demand.currentData?.data.length && (
              <p className="mt-4 text-sm/6">
                No requirements on this page. Check the next page if available.
              </p>
            )}
            <Pages
              name="demand"
              hasPrevious={!!demandPages.length}
              hasNext={!!demand.currentData?.meta.nextCursor}
              previous={() => setDemandPages(demandPages.slice(0, -1))}
              next={() =>
                setDemandPages([
                  ...demandPages,
                  demand.currentData!.meta.nextCursor!,
                ])
              }
            />
          </>
        )}
      </Card>
    </section>
  );
}
function Journey({ row }: { row: AllocationProposal | DeliveryDto }) {
  const names = deliveryLocationNames(row);
  return (
    <div className="space-y-2">
      <h3 className="text-base/6 font-semibold">
        {categoryLabel(row.category)} · {quantityLabel(row.quantity, row.unit)}
      </h3>
      <p className="flex flex-wrap items-center gap-2 text-sm/6">
        <span>{names.centre}</span>
        <ArrowRight size={16} aria-hidden="true" />
        <span>{names.shelter}</span>
      </p>
      <RecordDetails
        items={[
          { label: "Requirement reference", value: row.requirementId },
          { label: "Centre reference", value: row.centreId },
          { label: "Shelter reference", value: row.shelterId },
        ]}
      />
    </div>
  );
}
function PreviewSummary({ preview }: { preview: AllocationPreview }) {
  function breakdown(
    rows: { category: Category; quantity: number; unit: string }[],
  ) {
    const groups = new Map<Category, { quantity: number; unit: string }>();
    for (const row of rows)
      groups.set(row.category, {
        quantity: (groups.get(row.category)?.quantity ?? 0) + row.quantity,
        unit: row.unit,
      });
    return groups.size
      ? [...groups]
          .map(
            ([category, value]) =>
              `${categoryLabel(category)}: ${quantityLabel(value.quantity, value.unit)}`,
          )
          .join(" · ")
      : "None";
  }
  return (
    <div className="allocation-metrics" aria-label="Preview summary">
      <Card>
        <p className="text-sm text-muted-foreground">Proposed allocations</p>
        <p className="mt-2 text-2xl font-semibold">
          {preview.proposals.length}
        </p>
      </Card>
      <Card>
        <p className="text-sm text-muted-foreground">Proposed quantity</p>
        <p className="mt-2 font-semibold">{breakdown(preview.proposals)}</p>
      </Card>
      <Card>
        <p className="text-sm text-muted-foreground">Unmet demand</p>
        <p className="mt-2 font-semibold">
          {breakdown(preview.remainingUnallocated)}
        </p>
      </Card>
    </div>
  );
}
export default function AllocationsPage() {
  const dispatch = useAppDispatch();
  const [tab, setTab] = useState("planner");
  const tabs = [
    ["planner", "Allocation planner"],
    ["confirmed", "Confirmed allocations"],
    ["supply", "Supply & demand"],
  ];
  const [category, setCategory] = useState<Category>(),
    [preview, setPreview] = useState<AllocationPreview>(),
    [notice, setNotice] = useState(""),
    [previewError, setPreviewError] = useState("");
  const [selected, setSelected] = useState<AllocationProposal>(),
    [cancelling, setCancelling] = useState<DeliveryDto>();
  const [filters, setFilters] = useState<AllocationsParams>({ limit: 25 }),
    [pages, setPages] = useState<string[]>([]),
    [references, setReferences] = useState({ centreId: "", shelterId: "" });
  const [generate, { isLoading: generating }] =
      useGenerateAllocationsMutation(),
    [confirm] = useConfirmAllocationMutation(),
    [cancel] = useCancelAllocationMutation();
  const history = useGetAllocationsQuery(
    {
      ...filters,
      includeLocations: true,
      category,
      cursor: pages.at(-1),
    },
    { refetchOnFocus: true, refetchOnReconnect: true },
  );
  function clearPreview(message: string) {
    setPreview(undefined);
    setPreviewError("");
    setNotice(message);
  }
  async function refreshAfterConflict() {
    clearPreview(
      "The previous preview is cleared. Review current records, then generate a new preview.",
    );
    dispatch(
      allocationsApi.util.invalidateTags([
        "Inventory",
        "Requirements",
        "Allocations",
      ]),
    );
  }
  async function generatePreview() {
    clearPreview("");
    try {
      setPreview(
        (
          await generate(
            category
              ? { category, includeLocations: true }
              : { includeLocations: true },
          ).unwrap()
        ).data,
      );
    } catch (error) {
      setPreviewError(allocationError(error, true));
    }
  }
  const body: ConfirmAllocationRequest | undefined = selected
    ? {
        centreId: selected.centreId,
        requirementId: selected.requirementId,
        quantity: selected.quantity,
        expectedInventoryVersion: selected.expectedInventoryVersion,
        expectedRequirementVersion: selected.expectedRequirementVersion,
      }
    : undefined;
  return (
    <PageEntrance className="allocations-workspace">
      <PageHeader
        title="Allocations"
        description="Match supplies to shelter needs and manage confirmed deliveries."
      />
      <div
        role="tablist"
        aria-label="Allocation workspace"
        className="allocation-tabs"
        onKeyDown={(event) => {
          const index = tabs.findIndex(([id]) => id === tab);
          const next =
            event.key === "ArrowRight"
              ? (index + 1) % tabs.length
              : event.key === "ArrowLeft"
                ? (index + tabs.length - 1) % tabs.length
                : event.key === "Home"
                  ? 0
                  : event.key === "End"
                    ? tabs.length - 1
                    : -1;
          if (next < 0) return;
          event.preventDefault();
          setTab(tabs[next][0]);
          document.getElementById(`allocation-tab-${tabs[next][0]}`)?.focus();
        }}
      >
        {tabs.map(([id, label]) => (
          <button
            key={id}
            id={`allocation-tab-${id}`}
            role="tab"
            aria-selected={tab === id}
            aria-controls={`allocation-panel-${id}`}
            tabIndex={tab === id ? 0 : -1}
            onClick={() => setTab(id)}
          >
            {label}
          </button>
        ))}
      </div>
      {notice && (
        <p role="status" className="allocation-notice">
          {notice}
        </p>
      )}
      <section
        role="tabpanel"
        id="allocation-panel-planner"
        aria-labelledby="allocation-tab-planner"
        hidden={tab !== "planner"}
        tabIndex={0}
      >
        <div className="allocation-planner-toolbar">
          <div className="w-full sm:w-64">
            <Label htmlFor="allocation-category">Item category</Label>
            <Select
              id="allocation-category"
              disabled={generating}
              value={category ?? ""}
              onChange={(event) => {
                setCategory((event.target.value as Category) || undefined);
                setPages([]);
                clearPreview(
                  "Category changed. Generate a new preview when ready.",
                );
              }}
            >
              <option value="">All categories</option>
              {categories.map((value) => (
                <option value={value} key={value}>
                  {categoryLabel(value)}
                </option>
              ))}
            </Select>
          </div>
          <Button disabled={generating} onClick={() => void generatePreview()}>
            <Route size={18} aria-hidden="true" />
            {generating ? "Generating preview…" : "Generate allocation preview"}
          </Button>
        </div>
        {preview && (
          <div className="mt-4">
            <PreviewSummary preview={preview} />
          </div>
        )}
        <section
          aria-label="Allocation proposals"
          className="mt-5 space-y-4"
          aria-busy={generating}
        >
          <h2 className="text-xl font-semibold">Proposed allocations</h2>
          <p className="text-sm/6 text-muted-foreground">
            Urgency first, then oldest need and nearest centre. A preview does
            not reserve stock; confirmation checks current records.
          </p>
          {generating && (
            <Card>
              <p role="status">
                Reading campaign inventory, requirements and organizations…
              </p>
            </Card>
          )}
          {previewError && (
            <Card>
              <p role="alert">{previewError}</p>
            </Card>
          )}
          {!preview && !generating && !previewError && (
            <Card>
              <p>
                Generate a preview to see eligible matches and unmet demand.
              </p>
            </Card>
          )}
          {preview && (
            <>
              <p className="text-sm/6 text-muted-foreground">
                Generated {requirementDate(preview.generatedAt)} IST. Confirming
                any proposal clears this entire snapshot.
              </p>
              {!preview.proposals.length && (
                <Card>
                  <h3 className="font-semibold">No eligible matches</h3>
                  <p className="mt-2 text-sm/6">
                    There may be insufficient available stock or no eligible
                    unallocated requirements. Review supply and demand before
                    replanning.
                  </p>
                </Card>
              )}
              <div className="allocation-proposals">
                {preview.proposals.map((row, index) => (
                  <Card key={`${row.requirementId}-${row.centreId}`}>
                    <Journey row={row} />
                    <p className="mt-3 text-sm/6">
                      Urgency:{" "}
                      {row.urgency[0] + row.urgency.slice(1).toLowerCase()}
                    </p>
                    <p className="text-sm/6">
                      {row.distanceKm === null
                        ? "Straight-line distance unavailable"
                        : `${row.distanceKm.toFixed(1)} km straight-line distance`}
                    </p>

                    <Button
                      className="mt-4"
                      aria-label={`Review proposal ${index + 1}`}
                      onClick={() => setSelected(row)}
                    >
                      Review proposal
                    </Button>
                  </Card>
                ))}
              </div>
              <Card>
                <h3 className="font-semibold">
                  Remaining unmet demand after this preview
                </h3>
                {preview.remainingUnallocated.length ? (
                  <ul className="mt-3 space-y-3">
                    {preview.remainingUnallocated.map((row) => (
                      <li
                        className="break-words text-sm/6"
                        key={row.requirementId}
                      >
                        Shelter {shortReference(row.shelterId)} ·{" "}
                        {categoryLabel(row.category)} · {row.quantity}{" "}
                        {row.unit} still needed
                        <span className="block text-muted-foreground">
                          Requirement {shortReference(row.requirementId)}
                        </span>
                      </li>
                    ))}
                  </ul>
                ) : (
                  <p className="mt-2 text-sm/6">
                    All eligible demand can be covered by these proposals. Stock
                    remains unreserved until each proposal is confirmed.
                  </p>
                )}
              </Card>
            </>
          )}
        </section>
      </section>
      <section
        role="tabpanel"
        id="allocation-panel-confirmed"
        aria-labelledby="allocation-tab-confirmed"
        hidden={tab !== "confirmed"}
        tabIndex={0}
      >
        <section aria-label="Allocation history" className="mt-5 space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <h2 className="text-xl font-semibold">Delivery history</h2>
            <Button
              variant="secondary"
              disabled={history.isFetching}
              onClick={() => {
                clearPreview(
                  "Records refreshed. Generate a new preview to replan.",
                );
                dispatch(
                  allocationsApi.util.invalidateTags([
                    "Inventory",
                    "Requirements",
                    "Allocations",
                  ]),
                );
              }}
            >
              <RefreshCw size={16} aria-hidden="true" />
              Refresh current records
            </Button>
          </div>
          <p className="text-sm/6 text-muted-foreground">
            Select a delivery to review its status or discrepancy. Results cover
            this page only; more records may be available.
          </p>
          <form
            className="allocation-filters"
            onSubmit={(event) => {
              event.preventDefault();
              setFilters({
                ...filters,
                ...{
                  centreId: references.centreId.trim() || undefined,
                  shelterId: references.shelterId.trim() || undefined,
                },
              });
              setPages([]);
            }}
          >
            <div>
              <Label htmlFor="discrepancy-filter">
                Discrepancy review status
              </Label>
              <Select
                id="discrepancy-filter"
                value={filters.discrepancyStatus ?? ""}
                onChange={(event) => {
                  setFilters({
                    ...filters,
                    discrepancyStatus: (event.target.value ||
                      undefined) as AllocationsParams["discrepancyStatus"],
                  });
                  setPages([]);
                }}
              >
                <option value="">All review statuses</option>
                <option value="PENDING_REVIEW">Pending discrepancies</option>
                <option value="RESOLVED">Resolved discrepancies</option>
              </Select>
            </div>
            <div>
              <Label htmlFor="allocation-state">Delivery state</Label>
              <Select
                id="allocation-state"
                value={filters.state ?? ""}
                onChange={(event) => {
                  setFilters({
                    ...filters,
                    state:
                      (event.target.value as DeliveryDto["state"]) || undefined,
                  });
                  setPages([]);
                }}
              >
                <option value="">All states</option>
                {deliveryStates.map((state) => (
                  <option key={state} value={state}>
                    {stateLabels[state]}
                  </option>
                ))}
              </Select>
            </div>
            <div>
              <Label htmlFor="allocation-centre">Centre reference</Label>
              <Input
                id="allocation-centre"
                value={references.centreId}
                maxLength={128}
                pattern="[A-Za-z0-9][A-Za-z0-9_-]*"
                onChange={(event) =>
                  setReferences({ ...references, centreId: event.target.value })
                }
              />
            </div>
            <div>
              <Label htmlFor="allocation-shelter">Shelter reference</Label>
              <Input
                id="allocation-shelter"
                value={references.shelterId}
                maxLength={128}
                pattern="[A-Za-z0-9][A-Za-z0-9_-]*"
                onChange={(event) =>
                  setReferences({
                    ...references,
                    shelterId: event.target.value,
                  })
                }
              />
            </div>
            <Button type="submit">Apply references</Button>
          </form>
          {history.isFetching ? (
            <Card>
              <p role="status">Loading allocation history…</p>
            </Card>
          ) : history.isError ? (
            <Card>
              <p role="alert">Allocation history could not be loaded.</p>
              <Button className="mt-3" onClick={() => void history.refetch()}>
                Retry history
              </Button>
            </Card>
          ) : (
            <>
              <AllocationHistory
                rows={history.currentData?.data ?? []}
                onReviewCancellation={setCancelling}
                pagination={
                  <Pages
                    name="allocations"
                    hasPrevious={!!pages.length}
                    hasNext={!!history.currentData?.meta.nextCursor}
                    previous={() => setPages(pages.slice(0, -1))}
                    next={() =>
                      setPages([
                        ...pages,
                        history.currentData!.meta.nextCursor!,
                      ])
                    }
                  />
                }
              />
              {!history.currentData?.data.length && (
                <Card>
                  <p>
                    No confirmed allocations on this page. Check the next page
                    if available.
                  </p>
                </Card>
              )}
            </>
          )}
        </section>
      </section>
      <section
        role="tabpanel"
        id="allocation-panel-supply"
        aria-labelledby="allocation-tab-supply"
        hidden={tab !== "supply"}
        tabIndex={0}
      >
        <SupplyDemand key={category ?? "all"} category={category} />
        <OrganizationOverview />
      </section>
      {selected && body && (
        <ActionConfirmation<ConfirmAllocationRequest, DeliveryDto>
          title="Confirm allocation"
          body={body}
          perform={(snapshot, key) => confirm({ body: snapshot, key }).unwrap()}
          onClose={() => setSelected(undefined)}
          onSuccess={() => {
            setSelected(undefined);
            clearPreview(
              "Allocation confirmed. Stock is reserved and an available, unclaimed delivery task was created. Generate a new preview before confirming another proposal.",
            );
          }}
          onConflict={refreshAfterConflict}
          errorMessage={allocationError}
          reviewAfterError={allocationRejection}
        >
          <Journey row={selected} />
          <details className="record-details">
            <summary>Proposed allocation locations &amp; map</summary>
            <div className="allocation-review-content">
              <ProposalMap proposal={selected} />
            </div>
          </details>
          <p className="text-sm/6">
            This reserves {selected.quantity} {selected.unit}, increases the
            requirement’s active commitment and creates one available delivery
            task. It does not record a physical or verified delivery.
          </p>
        </ActionConfirmation>
      )}
      {cancelling && (
        <ActionConfirmation<{ expectedVersion: number }, DeliveryDto>
          title="Cancel allocation"
          body={{ expectedVersion: cancelling.version }}
          perform={(snapshot, key) =>
            cancel({ id: cancelling.id, body: snapshot, key }).unwrap()
          }
          onClose={() => setCancelling(undefined)}
          onSuccess={() => {
            setCancelling(undefined);
            clearPreview(
              "Allocation cancelled and reserved stock released. The requirement target and verified deliveries are preserved. Generate a new preview to explicitly replan.",
            );
          }}
          onConflict={refreshAfterConflict}
          errorMessage={allocationError}
          reviewAfterError={allocationRejection}
        >
          <Journey row={cancelling} />
          <p className="text-sm/6">
            Cancel this available, unclaimed task to release{" "}
            {cancelling.quantity} {cancelling.unit} back to available stock and
            reduce its active commitment. Withdrawn requirements remain
            withdrawn. Replanning requires a new preview.
          </p>
        </ActionConfirmation>
      )}
    </PageEntrance>
  );
}
