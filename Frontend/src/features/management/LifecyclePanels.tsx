import { useEffect, useRef, useState } from "react";
import { Link } from "react-router-dom";
import { useDispatch } from "react-redux";
import { Card } from "../../components/ui/Card";
import { Button } from "../../components/ui/Button";
import { Label } from "../../components/ui/Label";
import { ConfirmDialog } from "../../components/shared/ConfirmDialog";
import { FormAlert } from "../../components/shared/FormFeedback";
import { api } from "../../services/api";
import {
  useLifecycleActionMutation,
  useManagementOperationQuery,
  useRetryManagementOperationMutation,
} from "./api";
import type {
  LifecycleAction,
  LifecycleOperation,
  ManagedOrganization,
  ManagedUser,
} from "./contracts";
import { blockerMessages, lifecycleEnabled, lifecycleError } from "./lifecycle";
import { useSubmission } from "./useSubmission";

const stateLabels = {
  PENDING: "Lifecycle request pending",
  RUNNING: "Lifecycle operation in progress",
  SUCCEEDED: "Lifecycle change confirmed",
  BLOCKED: "Lifecycle change blocked",
  RETRYABLE: "Lifecycle recovery available",
  REQUIRES_REVIEW: "Operator review required",
};
const errorMessages = {
  INSPECTION_INCOMPLETE:
    "The complete safety inspection could not be confirmed. No absence of blockers is assumed.",
  CONCURRENT_CHANGE:
    "A concurrent modification invalidated the safety inspection. A permitted retry must inspect again.",
  DEPENDENCY_UNAVAILABLE:
    "An account service response could not be confirmed. Application access remains closed where deactivation has been recorded.",
  PROVIDER_OUTCOME_UNKNOWN:
    "The account provider outcome is uncertain. Operator review is required before any conflicting action.",
  IDENTITY_REVIEW_REQUIRED: blockerMessages.IDENTITY_REVIEW_REQUIRED,
};

export function LifecycleOperationPanel({
  op,
  fetching = false,
  error = false,
  refresh,
}: {
  op: LifecycleOperation;
  fetching?: boolean;
  error?: boolean;
  refresh: () => unknown;
}) {
  const [retry] = useRetryManagementOperationMutation();
  const submission = useSubmission(lifecycleError);
  const dispatch = useDispatch();
  const confirmed = useRef("");
  useEffect(() => {
    const key = `${op.operationId}:${op.version}`;
    if (!error && op.state === "SUCCEEDED" && confirmed.current !== key) {
      confirmed.current = key;
      dispatch(api.util.invalidateTags(["Management", "Organizations"]));
    }
  }, [dispatch, error, op.operationId, op.version, op.state]);
  const requested = [
    "ENABLE_REQUESTED",
    "DISABLE_REQUESTED",
    "SIGNOUT_REQUESTED",
  ].includes(op.stage);
  const review =
    op.reviewRequired || requested || op.state === "REQUIRES_REVIEW";
  const terminal = ["SUCCEEDED", "BLOCKED"].includes(op.state);
  return (
    <Card>
      <h3 className="text-lg font-semibold" role="status">
        {review ? "Operator review required" : stateLabels[op.state]}
      </h3>
      {error && (
        <FormAlert>
          The latest status could not be loaded. The last confirmed status is
          shown; recovery is unavailable until a fresh read succeeds.
        </FormAlert>
      )}
      {fetching && (
        <p role="status" className="mt-3">
          Refreshing confirmed status...
        </p>
      )}
      <p className="mt-3 text-sm">
        {op.kind.startsWith("ACTIVATE") ? "Activation" : "Deactivation"}
        {op.managerId ? " of organization and manager" : ""}
      </p>
      <p className="mt-2 break-words text-sm">
        Stage: {op.stage.replaceAll("_", " ").toLowerCase()}
      </p>
      <p className="mt-2 break-all text-sm text-muted-foreground">
        Operation reference: {op.operationId}
      </p>
      <p className="mt-2 text-sm text-muted-foreground">
        Last confirmed update:{" "}
        <time dateTime={op.updatedAt}>
          {new Date(op.updatedAt).toLocaleString()}
        </time>
      </p>
      {op.state === "SUCCEEDED" && (
        <p className="mt-3">
          The backend confirmed this change. Reactivated users must authenticate
          again. Refresh details to view the current application status.
        </p>
      )}
      {!terminal && (
        <p className="mt-3">
          Acceptance does not confirm completion. Application status and
          account-provider recovery are separate. Refresh status before taking
          another action.
        </p>
      )}
      {review && (
        <p role="alert" className="mt-3">
          Do not repeat the provider command or start an opposite action.
          Contact the campaign operator with this operation reference. Automatic
          recovery is unavailable.
        </p>
      )}
      {op.errorCode && <p className="mt-3">{errorMessages[op.errorCode]}</p>}
      {!!op.blockers?.length && (
        <ul
          aria-label="Lifecycle blockers"
          className="mt-4 list-disc space-y-3 pl-5 text-sm"
        >
          {op.blockers.map((blocker) => (
            <li key={blocker.code} className="break-words">
              {blockerMessages[blocker.code]} <span>({blocker.count})</span>
            </li>
          ))}
        </ul>
      )}
      {op.state === "BLOCKED" && (
        <p className="mt-3 text-sm">
          No obligations were cancelled or inventory changed. Resolve the
          reported issues through their normal workflows, then refresh details
          and explicitly review a new action.
        </p>
      )}
      {submission.error && <FormAlert>{submission.error}</FormAlert>}
      {submission.success && (
        <p role="status" className="mt-3">
          {submission.success}
        </p>
      )}
      <div className="mt-5 flex flex-wrap gap-3">
        <Button
          variant="secondary"
          disabled={fetching || submission.pending}
          onClick={() => void refresh()}
        >
          Refresh status
        </Button>
        {lifecycleEnabled() &&
          op.retryAllowed &&
          !review &&
          !terminal &&
          !error && (
            <Button
              disabled={fetching || submission.pending}
              onClick={() => {
                void submission.submit(
                  { expectedVersion: op.version },
                  async (key) => {
                    await retry({
                      id: op.operationId,
                      body: { expectedVersion: op.version },
                      key,
                    }).unwrap();
                    await refresh();
                  },
                  "Recovery request accepted. Check the confirmed status; completion is not implied.",
                );
              }}
            >
              {submission.pending
                ? "Requesting recovery..."
                : "Resume lifecycle operation"}
            </Button>
          )}
      </div>
      {!lifecycleEnabled() && !terminal && (
        <p className="mt-3 text-sm">
          Lifecycle recovery is unavailable until the operator enables the
          approved rollout.
        </p>
      )}
    </Card>
  );
}

export function LifecycleStatus({ id }: { id: string }) {
  const query = useManagementOperationQuery(id);
  const op = query.currentData?.data;
  if (!op)
    return (
      <Card>
        <p role={query.isError ? "alert" : "status"}>
          {query.isError
            ? "Lifecycle status could not be loaded. The request may have been accepted; do not submit a different action."
            : "Loading lifecycle status..."}
        </p>
        {query.isError && (
          <Button onClick={() => void query.refetch()}>Refresh status</Button>
        )}
      </Card>
    );
  if (!("state" in op))
    return (
      <Card>
        <p role="alert">
          This reference belongs to account provisioning. Open its operation
          details.
        </p>
      </Card>
    );
  return (
    <LifecycleOperationPanel
      op={op}
      fetching={query.isFetching}
      error={query.isError}
      refresh={query.refetch}
    />
  );
}

type Target = ManagedOrganization | ManagedUser;
type Review = {
  action: LifecycleAction;
  target: Target;
  organization?: ManagedOrganization;
};
export function LifecycleControls({
  target,
  organization,
  unavailable = false,
}: {
  target: Target;
  organization?: ManagedOrganization;
  unavailable?: boolean;
}) {
  const [mutate] = useLifecycleActionMutation();
  const submission = useSubmission(lifecycleError);
  const [review, setReview] = useState<Review>();
  const launcher = useRef<HTMLButtonElement | null>(null);
  useEffect(() => {
    // The shared dialog unmounts on close; restore focus after that DOM removal.
    if (!review) launcher.current?.focus();
  }, [review]);
  const [reason, setReason] = useState("");
  const [operationId, setOperationId] = useState("");
  const [validation, setValidation] = useState("");
  const isOrg = "type" in target;
  const name = isOrg ? target.name : target.displayName;
  const enabled = lifecycleEnabled();
  const combined = review?.action === "deactivate-with-last-manager";
  const label = review?.action === "activate" ? "Activate" : "Deactivate";
  const changed =
    review &&
    (review.target.version !== target.version ||
      (review.organization &&
        review.organization.version !== organization?.version));
  return (
    <section
      aria-label={`Lifecycle for ${name}`}
      className="mt-5 min-w-0 space-y-3"
    >
      <p className="text-sm">
        {isOrg ? "Organization" : "Application account"} status:{" "}
        <strong>{target.active ? "Active" : "Inactive"}</strong>
      </p>
      {!isOrg && (
        <p className="text-sm text-muted-foreground">
          Application access is separate from invitation or account-provider
          recovery. Reactivated users must authenticate again.
        </p>
      )}
      {!enabled ? (
        <p className="rounded-md bg-muted p-3 text-sm">
          Activation and deactivation are unavailable until the operator
          completes and enables the approved lifecycle rollout.
        </p>
      ) : (
        <>
          <p className="text-sm text-muted-foreground">
            The backend verifies readiness and operational obligations. These
            controls do not establish eligibility.
          </p>
          <div className="flex flex-wrap gap-3">
            <Button
              variant="secondary"
              disabled={unavailable || submission.pending || !!operationId}
              onClick={(event) => {
                launcher.current = event.currentTarget;
                setValidation("");
                setReview({
                  action: target.active ? "deactivate" : "activate",
                  target,
                });
              }}
            >
              {target.active ? "Deactivate" : "Activate"}{" "}
              {isOrg ? "organization" : "account"}
            </Button>
            {!isOrg && organization?.active && target.active && (
              <Button
                variant="secondary"
                disabled={unavailable || submission.pending || !!operationId}
                onClick={(event) => {
                  launcher.current = event.currentTarget;
                  setValidation("");
                  setReview({
                    action: "deactivate-with-last-manager",
                    target,
                    organization,
                  });
                }}
              >
                Deactivate organization and this manager
              </Button>
            )}
          </div>
          {unavailable && (
            <p role="status" className="text-sm">
              Refresh current details before reviewing an action.
            </p>
          )}
        </>
      )}
      {operationId && (
        <>
          <p role="status" className="text-sm">
            Lifecycle request accepted. Completion is not confirmed.
          </p>
          <Link
            className="inline-flex min-h-11 items-center break-all underline"
            to={`/admin/management-operations/${operationId}`}
          >
            Open lifecycle operation
          </Link>
          <LifecycleStatus id={operationId} />
          <Button
            variant="secondary"
            onClick={() => {
              setOperationId("");
              setReason("");
            }}
          >
            Close tracking panel
          </Button>
        </>
      )}
      {review && (
        <ConfirmDialog
          title={
            combined
              ? "Deactivate organization and last manager"
              : `${label} ${isOrg ? "organization" : "account"}`
          }
          locked={submission.pending}
          onClose={() => setReview(undefined)}
        >
          <form
            className="min-w-0 space-y-5"
            aria-busy={submission.pending}
            onSubmit={(event) => {
              event.preventDefault();
              setValidation("");
              const form = new FormData(event.currentTarget);
              const clean = reason.trim();
              if (
                clean.length < 5 ||
                clean.length > 500 ||
                /\p{Cc}/u.test(clean) ||
                form.get("confirm") !== "on" ||
                (combined && form.get("confirmManager") !== "on")
              ) {
                setValidation(
                  "Enter a reason of 5-500 characters without control characters and confirm each record.",
                );
                return;
              }
              const targetId =
                "id" in review.target ? review.target.id : review.target.userId;
              const body =
                combined && review.organization
                  ? {
                      expectedVersion: review.organization.version,
                      managerId: targetId,
                      expectedManagerVersion: review.target.version,
                      reason: clean,
                      confirmOrganization: true,
                      confirmManager: true,
                    }
                  : {
                      expectedVersion: review.target.version,
                      reason: clean,
                      confirm: true,
                    };
              void submission.submit(
                { action: review.action, targetId, body },
                async (key) => {
                  const result = await mutate({
                    id: combined ? review.organization!.id : targetId,
                    resource: combined || isOrg ? "organizations" : "users",
                    action: review.action,
                    body,
                    key,
                  }).unwrap();
                  setOperationId(result.data.operationId);
                  setReview(undefined);
                },
              );
            }}
          >
            <p className="break-words">
              <strong>{combined ? review.organization?.name : name}</strong>
            </p>
            {combined && (
              <p className="break-words">
                Associated manager: <strong>{name}</strong>
              </p>
            )}
            <p className="text-sm">
              {label === "Activate"
                ? "The backend must confirm readiness before access is restored. Users must authenticate again."
                : "Operational access will be removed only when the backend confirms it is safe. Existing deliveries, inventory, requirements and history will be preserved."}
            </p>
            {combined && (
              <p className="text-sm">
                Both application records will become inactive together before
                account-provider disable completes. No additional manager is
                selected or deactivated. This requires an idle organization and
                its sole eligible active manager.
              </p>
            )}
            <p className="text-sm text-muted-foreground">
              Reviewed {combined ? "organization" : "record"} version:{" "}
              {combined ? review.organization?.version : review.target.version}
              {combined ? `; manager version: ${review.target.version}` : ""}
            </p>
            {changed && (
              <FormAlert>
                Details changed while this dialog was open. Cancel, refresh and
                review the current versions. Your reason is preserved.
              </FormAlert>
            )}
            <div>
              <Label htmlFor="lifecycle-reason">Reason (required)</Label>
              <textarea
                id="lifecycle-reason"
                name="reason"
                required
                minLength={5}
                maxLength={500}
                value={reason}
                onChange={(e) => setReason(e.target.value)}
                disabled={submission.pending}
                className="mt-2 min-h-28 w-full min-w-0 rounded-md border border-border bg-card p-3 text-sm"
              />
            </div>
            <label className="flex min-h-11 items-start gap-3 text-sm">
              <input
                className="mt-1 size-4 shrink-0"
                type="checkbox"
                name="confirm"
                required
                disabled={submission.pending}
              />{" "}
              <span className="min-w-0 flex-1 break-words">
                I confirm{" "}
                {review.action === "activate" ? "activation" : "deactivation"}{" "}
                of {combined ? review.organization?.name : name}.
              </span>
            </label>
            {combined && (
              <label className="flex min-h-11 items-start gap-3 text-sm">
                <input
                  className="mt-1 size-4 shrink-0"
                  type="checkbox"
                  name="confirmManager"
                  required
                  disabled={submission.pending}
                />
                <span className="min-w-0 flex-1 break-words">
                  I separately confirm deactivation of manager {name}.
                </span>
              </label>
            )}
            {(validation || submission.error) && (
              <FormAlert>{validation || submission.error}</FormAlert>
            )}
            <div className="flex flex-wrap gap-3">
              <Button
                variant="secondary"
                disabled={submission.pending}
                onClick={() => setReview(undefined)}
              >
                Cancel
              </Button>
              <Button
                type="submit"
                disabled={submission.pending || !!changed || unavailable}
              >
                {submission.pending
                  ? "Submitting request..."
                  : "Confirm lifecycle request"}
              </Button>
            </div>
          </form>
        </ConfirmDialog>
      )}
    </section>
  );
}
