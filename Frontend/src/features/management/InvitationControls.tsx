import { useRef, useState } from "react";
import { Link } from "react-router-dom";
import { Button } from "../../components/ui/Button";
import { ConfirmDialog } from "../../components/shared/ConfirmDialog";
import { FormAlert } from "../../components/shared/FormFeedback";
import { useInvitationStatusQuery, useResendInvitationMutation } from "./api";
import { useSubmission } from "./useSubmission";
import type { ManagedUser } from "./contracts";
import { useAppSelector } from "../../app/hooks";

export function InvitationControls({
  user,
  unavailable = false,
}: {
  user: ManagedUser;
  unavailable?: boolean;
}) {
  const query = useInvitationStatusQuery(user.userId);
  const actor = useAppSelector((state) => state.session.profile);
  const [resend] = useResendInvitationMutation();
  const submission = useSubmission();
  const [confirm, setConfirm] = useState(false);
  const [operationId, setOperationId] = useState<string>();
  const launcher = useRef<HTMLButtonElement>(null);
  const status = query.currentData?.data;
  const blocked =
    unavailable ||
    query.isFetching ||
    query.isError ||
    !status?.eligible ||
    submission.pending ||
    Boolean(operationId);
  const close = () => {
    setConfirm(false);
    requestAnimationFrame(() => launcher.current?.focus());
  };
  return (
    <div className="mt-4 min-w-0 space-y-3 break-words">
      <p className="text-sm text-muted-foreground">
        {query.isError
          ? "Invitation eligibility could not be verified. Refresh before trying again."
          : query.isFetching
            ? "Checking invitation eligibility..."
            : status?.reason}
      </p>
      {submission.error && <FormAlert>{submission.error}</FormAlert>}
      <div className="flex flex-wrap gap-3">
        <Button
          variant="secondary"
          disabled={blocked}
          onClick={(event) => {
            launcher.current = event.currentTarget;
            setConfirm(true);
          }}
        >
          Resend invitation
        </Button>
        <Button
          variant="secondary"
          disabled={query.isFetching || submission.pending}
          onClick={() => {
            setOperationId(undefined);
            void query.refetch();
          }}
        >
          Refresh invitation eligibility
        </Button>
      </div>
      {(operationId || status?.operationId) && (
        <p role="status">
          {operationId
            ? "Request accepted. Check the confirmed operation status before another send. "
            : "Latest invitation operation: "}
          <Link
            className="break-all underline"
            to={`/admin/management-operations/${operationId ?? status?.operationId}`}
          >
            {operationId ?? status?.operationId}
          </Link>
        </p>
      )}
      {confirm && (
        <ConfirmDialog
          title="Resend account invitation?"
          locked={submission.pending}
          onClose={close}
        >
          <p className="break-words">
            Send a new first-login invitation to {user.displayName}? Cognito
            will replace the temporary password. Email receipt cannot be
            confirmed here.
          </p>
          <div className="flex flex-wrap gap-3">
            <Button
              disabled={blocked}
              onClick={() => {
                void submission.submit(
                  { expectedVersion: user.version, confirm: true },
                  async (key) => {
                    if (!actor)
                      throw new Error("Administrator session is unavailable.");
                    const storageKey = `warmbridge:invitation:${actor.campaignId}:${actor.userId}:${user.userId}:${user.version}`;
                    const persisted = sessionStorage.getItem(storageKey);
                    if (persisted && !/^[a-f0-9-]{36}$/i.test(persisted))
                      throw new Error(
                        "Invitation request identity needs review.",
                      );
                    const requestKey = persisted ?? key;
                    sessionStorage.setItem(storageKey, requestKey);
                    const result = await resend({
                      id: user.userId,
                      body: { expectedVersion: user.version, confirm: true },
                      key: requestKey,
                    }).unwrap();
                    sessionStorage.removeItem(storageKey);
                    setOperationId(result.data.operationId);
                    close();
                  },
                  "Request accepted; completion is shown in operation status.",
                );
              }}
            >
              {submission.pending
                ? "Submitting..."
                : "Confirm resend invitation"}
            </Button>
            <Button
              variant="secondary"
              disabled={submission.pending}
              onClick={close}
            >
              Cancel
            </Button>
          </div>
        </ConfirmDialog>
      )}
    </div>
  );
}
