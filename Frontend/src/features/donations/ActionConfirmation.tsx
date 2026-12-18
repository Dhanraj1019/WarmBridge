import { useRef, useState, type ReactNode } from "react";
import { ConfirmDialog } from "../../components/shared/ConfirmDialog";
import { FormAlert } from "../../components/shared/FormFeedback";
import { Button } from "../../components/ui/Button";
import { actionCode, actionError, isStateConflict } from "./actionErrors";
import type { ApiResponse, DonationDto } from "./contracts";
/** The body is a reviewed snapshot. An uncertain attempt cannot be edited or given a new key. */
export function ActionConfirmation<T, R = DonationDto>({
  title,
  body,
  children,
  physical = false,
  perform,
  onSuccess,
  onClose,
  onConflict,
  errorMessage = actionError,
  reviewAfterError,
}: {
  title: string;
  body: T;
  children: ReactNode;
  physical?: boolean;
  perform: (body: T, key: string) => Promise<ApiResponse<R>>;
  onSuccess: (donation: R) => void;
  onClose: () => void;
  onConflict?: () => Promise<unknown>;
  errorMessage?: (error: unknown) => string;
  reviewAfterError?: (error: unknown) => boolean;
}) {
  const [key, setKey] = useState<string>();
  const inFlight = useRef(false);
  const [busy, setBusy] = useState(false);
  const [confirmed, setConfirmed] = useState(false);
  const [error, setError] = useState("");
  const [conflict, setConflict] = useState(false);
  async function submit() {
    if (inFlight.current || (physical && !confirmed) || conflict) return;
    inFlight.current = true;
    setBusy(true);
    setError("");
    const submissionKey = key ?? crypto.randomUUID();
    setKey(submissionKey);
    try {
      onSuccess((await perform(body, submissionKey)).data);
    } catch (failure) {
      setError(errorMessage(failure));
      if (
        reviewAfterError?.(failure) ||
        isStateConflict(failure) ||
        ["QUANTITY_MISMATCH", "IDEMPOTENCY_KEY_REUSED"].includes(
          actionCode(failure) ?? "",
        )
      ) {
        setConflict(true);
        await onConflict?.();
      }
    } finally {
      inFlight.current = false;
      setBusy(false);
    }
  }
  return (
    <ConfirmDialog
      title={title}
      onClose={onClose}
      locked={busy || (!!key && !conflict)}
    >
      {children}
      {physical && (
        <label className="flex min-h-12 items-start gap-3 rounded-md bg-secondary p-3 text-sm/6">
          <input
            autoFocus
            type="checkbox"
            checked={confirmed}
            disabled={!!key}
            onChange={(event) => setConfirmed(event.target.checked)}
            className="mt-1 size-5 shrink-0 accent-primary"
          />
          I have physically counted these items and confirmed they are usable.
        </label>
      )}
      {error && <FormAlert>{error}</FormAlert>}
      <div className="flex flex-wrap gap-3">
        {!conflict && (
          <Button
            disabled={busy || (physical && !confirmed)}
            onClick={() => void submit()}
          >
            {busy ? "Saving…" : key ? "Retry same submission" : title}
          </Button>
        )}
        {(!key || conflict) && (
          <Button variant="secondary" disabled={busy} onClick={onClose}>
            {conflict ? "Review current record" : "Back to details"}
          </Button>
        )}
      </div>
    </ConfirmDialog>
  );
}
