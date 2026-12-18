import { useState } from "react";
import { Card } from "../../components/ui/Card";
import { Button } from "../../components/ui/Button";
import { Input } from "../../components/ui/Input";
import { Label } from "../../components/ui/Label";
import { FieldError } from "../../components/shared/FormFeedback";
import { ActionConfirmation } from "../donations/ActionConfirmation";
import { allocationRejection } from "../allocations/contracts";
import { useResolveDiscrepancyMutation } from "./api";
import {
  deliveryError,
  quantityLabel,
  type DeliveryDto,
  type ResolveDiscrepancyRequest,
} from "./contracts";

export function DiscrepancyReview({
  row,
  onConflict,
}: {
  row: DeliveryDto;
  onConflict: () => Promise<void>;
}) {
  const [resolve] = useResolveDiscrepancyMutation();
  const [notes, setNotes] = useState("");
  const [error, setError] = useState("");
  const [body, setBody] = useState<ResolveDiscrepancyRequest>();
  if (!row.missingQty) return null;
  return (
    <Card className="space-y-4">
      <h2 className="font-semibold">Administrator discrepancy review</h2>
      <p className="text-sm/6">
        Review the recorded counts, observation and delivery timeline. Leave
        this case pending when information is insufficient. No conclusion about
        the volunteer is implied.
      </p>
      {row.discrepancyStatus === "RESOLVED" ? (
        <div className="space-y-2 text-sm/6">
          <p>
            Resolved as unrecoverable. Historical discrepancy:{" "}
            {quantityLabel(row.missingQty, row.unit)}.
          </p>
          <p className="whitespace-pre-wrap break-words">
            Resolution notes: {row.resolutionNotes}
          </p>
          <p className="break-all">Administrator: {row.resolvedBy}</p>
          <p>Resolved at: {row.resolvedAt}</p>
        </div>
      ) : (
        <form
          className="space-y-4"
          onSubmit={(event) => {
            event.preventDefault();
            if (notes.trim().length < 5 || notes.trim().length > 2000) {
              setError(
                "Enter meaningful resolution notes (5–2000 characters).",
              );
              return;
            }
            setError("");
            setBody({
              expectedVersion: row.version,
              confirmWriteOff: true,
              resolutionNotes: notes.trim(),
            });
          }}
        >
          <Label htmlFor="resolution-notes">
            Resolution notes for confirmed unrecoverable items
          </Label>
          <Input
            id="resolution-notes"
            value={notes}
            onChange={(event) => setNotes(event.target.value)}
            maxLength={2000}
            aria-invalid={!!error}
          />
          {error && <FieldError>{error}</FieldError>}
          <Button type="submit" disabled={!!body}>
            Review discrepancy
          </Button>
        </form>
      )}
      {body && (
        <ActionConfirmation<ResolveDiscrepancyRequest, DeliveryDto>
          title="Confirm unrecoverable stock write-off"
          body={body}
          perform={(snapshot, key) =>
            resolve({ id: row.id, body: snapshot, key }).unwrap()
          }
          onClose={() => setBody(undefined)}
          onSuccess={() => {
            setBody(undefined);
            setNotes("");
          }}
          onConflict={onConflict}
          errorMessage={deliveryError}
          reviewAfterError={allocationRejection}
        >
          <p className="text-sm/6">
            Explicitly confirm {quantityLabel(row.missingQty, row.unit)} are
            unrecoverable. Missing stock will move from unaccounted to written
            off. Available inventory will not increase. Shelter fulfillment will
            not change. The historical discrepancy remains recorded.
          </p>
          <p className="whitespace-pre-wrap break-words text-sm/6">
            Resolution notes: {body.resolutionNotes}
          </p>
        </ActionConfirmation>
      )}
    </Card>
  );
}
