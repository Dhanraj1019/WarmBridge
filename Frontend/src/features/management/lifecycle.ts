import type { z } from "zod";
import type { lifecycleBlockerCode } from "./contracts";

// Build-time rollout switch, never an authorization decision. Invalid/missing is off.
export const lifecycleEnabled = () =>
  import.meta.env.VITE_ADMIN_LIFECYCLE_ENABLED === "true";
export const blockerMessages: Record<
  z.infer<typeof lifecycleBlockerCode>,
  string
> = {
  NONTERMINAL_DELIVERIES:
    "Deliveries are still active or awaiting shelter verification.",
  AVAILABLE_STOCK: "Available stock remains at this collection centre.",
  RESERVED_STOCK: "Stock is reserved for allocations.",
  IN_TRANSIT_STOCK: "Stock is still in transit.",
  UNACCOUNTED_STOCK: "Unaccounted stock needs administrator review.",
  PENDING_PLEDGES: "Donation pledges are still pending.",
  OPEN_REQUIREMENTS:
    "Shelter requirements or allocation obligations remain open.",
  PENDING_DISCREPANCIES: "Delivery discrepancies are unresolved.",
  ACTIVE_MANAGERS:
    "Active managers are still associated with this organization.",
  LAST_MANAGER_HANDOVER_REQUIRED:
    "Another ready, active manager is required. For an idle organization, explicitly review the combined deactivation action instead.",
  PENDING_PROVISIONING:
    "Account provisioning or another lifecycle operation is still pending or needs review.",
  DIRECTORY_UNVERIFIED:
    "The managed-user directory coverage has not been verified by the operator.",
  DATA_REVIEW_REQUIRED:
    "Stored records are inconsistent and require operator review.",
  ACCOUNT_NOT_READY:
    "An eligible account must be ready, including required first-login setup.",
  IDENTITY_REVIEW_REQUIRED:
    "Account ownership needs operator review. Do not create or adopt a replacement account.",
  STALE_VERSION:
    "A target changed since this action was reviewed. Refresh and review its current version before starting a new action.",
};
export function lifecycleError(failure: unknown): string {
  const status =
    failure && typeof failure === "object" && "status" in failure
      ? failure.status
      : undefined;
  return status === 404
    ? "Lifecycle actions are unavailable. The operator must complete rollout prerequisites before enabling them."
    : status === 409
      ? "The record or operation changed, or another action needs review. Refresh status and details before reviewing a new action. Your draft is preserved."
      : status === 400
        ? "Check the reason, confirmations and expected versions. Your draft is preserved."
        : status === 401 || status === 403
          ? "Your administrator access could not be confirmed. Sign in again before retrying."
          : "The result could not be confirmed. Retry this unchanged request with its original submission key; do not start an opposite action.";
}
