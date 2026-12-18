import type { RequirementStatus } from "../types/requirements.js";
export interface RequirementCounters {
  requestedQty: number;
  activeAllocatedQty: number;
  deliveredQty: number;
}
/** Pure shared arithmetic. BigInt prevents silent overflow of commitment sums. */
export function requirementQuantities({
  requestedQty,
  activeAllocatedQty,
  deliveredQty,
}: RequirementCounters) {
  if (
    ![requestedQty, activeAllocatedQty, deliveredQty].every(
      (value) => Number.isSafeInteger(value) && value >= 0,
    )
  )
    throw new RangeError("Invalid requirement counters.");
  const target = BigInt(requestedQty),
    allocated = BigInt(activeAllocatedQty),
    delivered = BigInt(deliveredQty);
  const count = (value: bigint) => {
    const positive = value > 0n ? value : 0n;
    if (positive > BigInt(Number.MAX_SAFE_INTEGER))
      throw new RangeError("Requirement quantity overflow.");
    return Number(positive);
  };
  const status: RequirementStatus =
    requestedQty === 0
      ? "CANCELLED"
      : deliveredQty === 0
        ? "OPEN"
        : deliveredQty < requestedQty
          ? "PARTIALLY_FULFILLED"
          : "FULFILLED";
  return {
    remainingToDeliver: count(target - delivered),
    unallocatedNeed: count(target - delivered - allocated),
    overcommittedQty: count(delivered + allocated - target),
    status,
  };
}
