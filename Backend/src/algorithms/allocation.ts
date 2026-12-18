import type { Inventory } from "../schemas/inventory.js";
import type { Requirement } from "../schemas/requirement.js";
import type { Organization } from "../schemas/organization.js";
import type { Category } from "../types/donations.js";
import { categoryUnits } from "../types/donations.js";
import type { AllocationPlan } from "../types/allocations.js";
import { requirementQuantities } from "../lib/requirement-quantities.js";
import { haversineKm } from "./distance.js";
export const PLANNER_PARTITION_LIMIT = 2000;
export class PlannerLimitError extends Error {}
const compare = (a: string, b: string) => (a < b ? -1 : a > b ? 1 : 0);
const priority = { CRITICAL: 0, HIGH: 1, NORMAL: 2 };
export interface PlannerInput {
  campaignId: string;
  inventory: readonly Inventory[];
  requirements: readonly Requirement[];
  organizations: readonly Organization[];
  category?: Category;
}
/** Pure preview. Versions describe the input snapshot, not predicted future writes. */
export function planAllocations(input: PlannerInput): AllocationPlan {
  if (
    [input.inventory, input.requirements, input.organizations].some(
      (rows) => rows.length > PLANNER_PARTITION_LIMIT,
    )
  )
    throw new PlannerLimitError();
  const orgs = new Map(
    input.organizations
      .filter((o) => o.active && o.campaignId === input.campaignId)
      .map((o) => [o.id, o]),
  );
  const stock = input.inventory
    .filter(
      (i) =>
        i.campaignId === input.campaignId &&
        i.available > 0 &&
        (!input.category || i.category === input.category) &&
        orgs.get(i.centreId)?.type === "CENTRE",
    )
    .map((i) => ({ record: i, available: i.available }));
  const requirements = input.requirements
    .filter(
      (r) =>
        r.campaignId === input.campaignId &&
        r.status !== "CANCELLED" &&
        (!input.category || r.category === input.category) &&
        orgs.get(r.shelterId)?.type === "SHELTER" &&
        requirementQuantities(r).unallocatedNeed > 0,
    )
    .slice()
    .sort(
      (a, b) =>
        priority[a.urgency] - priority[b.urgency] ||
        Date.parse(a.createdAt) - Date.parse(b.createdAt) ||
        compare(a.id, b.id),
    );
  const result: AllocationPlan = { proposals: [], remainingUnallocated: [] };
  for (const requirement of requirements) {
    let need = requirementQuantities(requirement).unallocatedNeed;
    const candidates = stock
      .filter(
        (s) => s.available > 0 && s.record.category === requirement.category,
      )
      .map((s) => ({
        stock: s,
        distance: haversineKm(
          orgs.get(s.record.centreId)!,
          orgs.get(requirement.shelterId)!,
        ),
      }))
      .sort(
        (a, b) =>
          (a.distance === null
            ? b.distance === null
              ? 0
              : 1
            : b.distance === null
              ? -1
              : a.distance - b.distance) ||
          compare(a.stock.record.centreId, b.stock.record.centreId),
      );
    for (const candidate of candidates) {
      if (!need) break;
      const quantity = Math.min(need, candidate.stock.available);
      const inventory = candidate.stock.record;
      result.proposals.push({
        centreId: inventory.centreId,
        shelterId: requirement.shelterId,
        requirementId: requirement.id,
        category: requirement.category,
        unit: categoryUnits[requirement.category],
        quantity,
        urgency: requirement.urgency,
        distanceKm: candidate.distance,
        reason: `${requirement.urgency} urgency; oldest need first; ${candidate.distance === null ? "distance unavailable, stable centre order" : "nearest available straight-line distance"}.`,
        expectedInventoryVersion: inventory.version,
        expectedRequirementVersion: requirement.version,
      });
      candidate.stock.available -= quantity;
      need -= quantity;
    }
    if (need)
      result.remainingUnallocated.push({
        requirementId: requirement.id,
        shelterId: requirement.shelterId,
        category: requirement.category,
        unit: categoryUnits[requirement.category],
        quantity: need,
      });
  }
  return result;
}
