import { z } from "zod";
import { categories } from "../types/donations.js";
import { deliveryStates } from "../types/allocations.js";

const count = z.number().int().nonnegative().max(Number.MAX_SAFE_INTEGER);
const percent = z.number().finite().min(0).max(100).nullable();
export const reportingPeriodSchema = z.enum(["campaign", "7d", "30d"]);
export type ReportingPeriod = z.infer<typeof reportingPeriodSchema>;
export const inventoryTotalsSchema = z.strictObject({
  received: count,
  available: count,
  reserved: count,
  inTransit: count,
  delivered: count,
  unaccounted: count,
  writtenOff: count,
});
export const requirementTotalsSchema = z.strictObject({
  records: count,
  open: count,
  fulfilledRecords: count,
  withdrawn: count,
  requested: count,
  fulfilled: count,
  creditedFulfilled: count,
  outstanding: count,
  committed: count,
  overcommitted: count,
  critical: count,
  high: count,
  normal: count,
  fulfillmentPercent: percent,
});
const donationTotals = z.strictObject({
  records: count,
  pendingRecords: count,
  receivedRecords: count,
  cancelledRecords: count,
  walkInRecords: count,
  pledged: count,
  pendingPledged: count,
  received: count,
});
const duration = z.strictObject({
  minutes: z.number().finite().nonnegative().nullable(),
  samples: count,
  unavailable: count,
});
export const analyticsSchema = z.strictObject({
  campaignId: z.string().min(1),
  generatedAt: z.iso.datetime(),
  period: z.strictObject({
    key: reportingPeriodSchema,
    timezone: z.literal("UTC"),
    from: z.iso.datetime().nullable(),
    to: z.iso.datetime(),
    scope: z.literal(
      "Activity and trends only; other metrics are current or campaign-wide",
    ),
  }),
  organizations: z.strictObject({
    centres: count,
    activeCentres: count,
    shelters: count,
    activeShelters: count,
  }),
  donations: donationTotals,
  donationCategories: z.array(
    donationTotals.extend({ category: z.enum(categories) }),
  ),
  inventory: inventoryTotalsSchema,
  inventoryCategories: z.array(
    inventoryTotalsSchema.extend({ category: z.enum(categories) }),
  ),
  requirements: requirementTotalsSchema,
  requirementCategories: z.array(
    requirementTotalsSchema.extend({ category: z.enum(categories) }),
  ),
  priorities: z.array(
    z.strictObject({
      priority: z.enum(["NORMAL", "HIGH", "CRITICAL"]),
      records: count,
      outstanding: count,
      fulfilled: count,
    }),
  ),
  deliveries: z.strictObject({
    records: count,
    ongoing: count,
    awaitingAssignment: count,
    awaitingPickup: count,
    awaitingVerification: count,
    verified: count,
    cancelled: count,
    allocated: count,
    dispatched: count.nullable(),
    verifiedReceived: count,
    missing: count,
    unresolved: count,
    resolved: count,
    unresolvedMissing: count,
    writtenOff: count,
    completionPercent: percent,
    states: z.array(
      z.strictObject({ state: z.enum(deliveryStates), records: count }),
    ),
    duration: duration,
    pickupToArrival: duration,
    arrivalToVerification: duration,
  }),
  volunteers: z.strictObject({
    total: count,
    active: count,
    inactive: count,
    withAssignments: count,
    withCompletions: count,
    withoutCompletions: count,
    unattributedDeliveries: count,
  }),
  centres: z.array(
    inventoryTotalsSchema.extend({
      id: z.string(),
      name: z.string(),
      active: z.boolean().nullable(),
      donationReceived: count,
    }),
  ),
  shelters: z.array(
    requirementTotalsSchema.extend({
      id: z.string(),
      name: z.string(),
      active: z.boolean().nullable(),
    }),
  ),
  volunteerContributions: z.array(
    z.strictObject({
      id: z.string(),
      name: z.string(),
      active: z.boolean().nullable(),
      assigned: count,
      ongoing: count,
      completed: count,
      verifiedItems: count,
    }),
  ),
  activity: z.strictObject({
    received: count,
    verifiedDelivered: count.nullable(),
    verifiedDeliveries: count.nullable(),
  }),
  trends: z.strictObject({
    available: z.boolean(),
    missingVerificationTimestamps: count,
    days: z.array(
      z.strictObject({
        date: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
        received: count,
        pledged: count,
        delivered: count.nullable(),
      }),
    ),
  }),
  attention: z.array(
    z.strictObject({
      kind: z.enum([
        "critical",
        "verification",
        "discrepancy",
        "assignment",
        "inventory",
        "quality",
      ]),
      label: z.string(),
      count: count,
      href: z.string().startsWith("/admin/"),
    }),
  ),
  quality: z.strictObject({
    complete: z.literal(true),
    consistency: z.literal(
      "Near-current, strongly consistent partition reads; not an atomic campaign snapshot",
    ),
    sourceCounts: z.record(z.string(), count),
    warnings: z.array(z.string()),
    inventoryImbalances: count,
    unresolvedReferences: count,
  }),
});
export type Analytics = z.infer<typeof analyticsSchema>;
