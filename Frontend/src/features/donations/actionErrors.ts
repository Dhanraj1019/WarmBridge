export function actionCode(error: unknown): string | undefined {
  if (!error || typeof error !== "object" || !("data" in error)) return;
  const data = error.data;
  if (!data || typeof data !== "object") return;
  if (
    "error" in data &&
    data.error &&
    typeof data.error === "object" &&
    "code" in data.error &&
    typeof data.error.code === "string"
  )
    return data.error.code;
}
export function isStateConflict(error: unknown) {
  return ["STALE_VERSION", "INVALID_TRANSITION"].includes(
    actionCode(error) ?? "",
  );
}
export function actionError(error: unknown) {
  const code = actionCode(error);
  if (code === "QUANTITY_MISMATCH")
    return "The count does not match the allowed quantity. Record additional items as a separate walk-in donation.";
  if (code === "IDEMPOTENCY_KEY_REUSED")
    return "This submission key was already used with different details. Check the current record before reviewing a new action.";
  if (isStateConflict(error))
    return "This donation changed while you were reviewing it. We requested the current record. Check its latest status before reviewing again.";
  if (
    error &&
    typeof error === "object" &&
    "status" in error &&
    error.status === 400
  )
    return "Check the quantity, category and condition. No valid receipt was submitted.";
  return "We could not confirm the result. It may already be saved. Retry this same submission to avoid recording it twice. Keep this page open until the result is confirmed.";
}
