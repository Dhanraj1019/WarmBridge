export type AnalyticsTone =
  "amber" | "success" | "blue" | "navy" | "critical" | "muted";
export const deliveryTones: Record<string, AnalyticsTone> = {
  AVAILABLE: "blue",
  ASSIGNED: "amber",
  IN_TRANSIT: "navy",
  AWAITING_VERIFICATION: "amber",
  VERIFIED: "success",
  CANCELLED: "muted",
};
