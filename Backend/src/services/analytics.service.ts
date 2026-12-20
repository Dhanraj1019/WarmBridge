import {
  analyticsSchema,
  type Analytics,
  type ReportingPeriod,
} from "../schemas/analytics.js";
import {
  loadAnalyticsSources,
  type AnalyticsSources,
} from "../repositories/analytics.repository.js";
import { managementActor } from "../repositories/management.repository.js";
import { getEnvironment } from "../config/env.js";
import { categories } from "../types/donations.js";
import { deliveryStates } from "../types/allocations.js";
import { requirementQuantities } from "../lib/requirement-quantities.js";
import { deliveryReceiptFields } from "../schemas/delivery.js";
import { HttpError } from "../utils/errors.js";
import type { Actor } from "../types/profile.js";

const sum = (values: number[]) =>
  values.reduce((a, b) => {
    const value = a + b;
    if (!Number.isSafeInteger(value) || value < 0)
      throw new HttpError(
        503,
        "ANALYTICS_OVERFLOW",
        "Analytics quantities exceed the supported range.",
      );
    return value;
  }, 0);
const percentage = (n: number, d: number) =>
  d === 0 ? null : Math.min(100, (n / d) * 100);
type Stock = AnalyticsSources["inventory"];
type Needs = AnalyticsSources["requirements"];
type Gifts = AnalyticsSources["donations"];
type Trips = AnalyticsSources["deliveries"];
const stockTotals = (rows: Stock) => ({
  received: sum(rows.map((r) => r.receivedTotal)),
  available: sum(rows.map((r) => r.available)),
  reserved: sum(rows.map((r) => r.reserved)),
  inTransit: sum(rows.map((r) => r.inTransit)),
  delivered: sum(rows.map((r) => r.deliveredTotal)),
  unaccounted: sum(rows.map((r) => r.unaccountedQty)),
  writtenOff: sum(rows.map((r) => r.writtenOffTotal)),
});
const donationTotals = (rows: Gifts) => ({
  records: rows.length,
  pendingRecords: rows.filter((r) => r.status === "PLEDGED").length,
  receivedRecords: rows.filter((r) => r.status === "RECEIVED").length,
  cancelledRecords: rows.filter((r) => r.status === "CANCELLED").length,
  walkInRecords: rows.filter((r) => r.origin === "WALK_IN").length,
  pledged: sum(rows.map((r) => r.pledgedQty)),
  pendingPledged: sum(
    rows.filter((r) => r.status === "PLEDGED").map((r) => r.pledgedQty),
  ),
  received: sum(rows.map((r) => r.receivedQty)),
});
function needTotals(rows: Needs) {
  const requested = sum(rows.map((r) => r.requestedQty));
  const creditedFulfilled = sum(
    rows.map((r) => Math.min(r.requestedQty, r.deliveredQty)),
  );
  const unmet = rows.filter(
    (r) => requirementQuantities(r).remainingToDeliver > 0,
  );
  return {
    records: rows.length,
    open: rows.filter(
      (r) =>
        requirementQuantities(r).remainingToDeliver > 0 ||
        r.activeAllocatedQty > 0,
    ).length,
    fulfilledRecords: rows.filter((r) => r.status === "FULFILLED").length,
    withdrawn: rows.filter((r) => r.status === "CANCELLED").length,
    requested,
    fulfilled: sum(rows.map((r) => r.deliveredQty)),
    creditedFulfilled,
    outstanding: sum(
      rows.map((r) => requirementQuantities(r).remainingToDeliver),
    ),
    committed: sum(rows.map((r) => r.activeAllocatedQty)),
    overcommitted: sum(
      rows.map((r) => requirementQuantities(r).overcommittedQty),
    ),
    critical: unmet.filter((r) => r.urgency === "CRITICAL").length,
    high: unmet.filter((r) => r.urgency === "HIGH").length,
    normal: unmet.filter((r) => r.urgency === "NORMAL").length,
    fulfillmentPercent: percentage(creditedFulfilled, requested),
  };
}
const ongoing = (r: Trips[number]) =>
  r.state !== "VERIFIED" && r.state !== "CANCELLED";
const receipt = (r: Trips[number]) =>
  Number(deliveryReceiptFields(r).actualReceivedQty);
function durations(
  rows: Trips,
  start: keyof Trips[number],
  end: keyof Trips[number],
  now: number,
) {
  const values: number[] = [];
  for (const row of rows) {
    const a =
      typeof row[start] === "string" ? Date.parse(String(row[start])) : NaN;
    const b = typeof row[end] === "string" ? Date.parse(String(row[end])) : NaN;
    if (Number.isFinite(a) && Number.isFinite(b) && b >= a && b <= now)
      values.push((b - a) / 60000);
  }
  return {
    minutes: values.length
      ? values.reduce((a, b) => a + b, 0) / values.length
      : null,
    samples: values.length,
    unavailable: rows.length - values.length,
  };
}

/** Pure projection: no business writes, Cognito reads, location fields or credential fields. */
export function calculateAnalytics(
  source: AnalyticsSources,
  campaignId: string,
  period: ReportingPeriod = "campaign",
  clock = new Date(),
): Analytics {
  const {
    organizations,
    donations,
    inventory,
    requirements,
    deliveries,
    members,
  } = source;
  const warnings: string[] = [];
  const now = clock.getTime(),
    from =
      period === "campaign"
        ? null
        : new Date(
            Date.UTC(
              clock.getUTCFullYear(),
              clock.getUTCMonth(),
              clock.getUTCDate(),
            ) -
              ((period === "7d" ? 7 : 30) - 1) * 86400000,
          ).toISOString();
  const inPeriod = (date: string) =>
    Date.parse(date) <= now && (from === null || date >= from);
  const centres = organizations.filter((r) => r.type === "CENTRE"),
    shelters = organizations.filter((r) => r.type === "SHELTER");
  const verified = deliveries.filter((r) => r.state === "VERIFIED");
  const inventoryTotals = stockTotals(inventory),
    reqTotals = needTotals(requirements);
  const gifts = donationTotals(donations),
    verifiedReceived = sum(verified.map(receipt));
  const inventoryImbalances = inventory.filter(
    (r) =>
      BigInt(r.receivedTotal) !==
      BigInt(r.available) +
        BigInt(r.reserved) +
        BigInt(r.inTransit) +
        BigInt(r.deliveredTotal) +
        BigInt(r.unaccountedQty) +
        BigInt(r.writtenOffTotal),
  ).length;
  if (inventoryImbalances)
    warnings.push(
      `${inventoryImbalances} inventory rows have a conservation imbalance; counters are displayed without correction.`,
    );
  if (
    inventoryTotals.received !== gifts.received ||
    inventoryTotals.delivered !== verifiedReceived ||
    reqTotals.fulfilled !== verifiedReceived
  )
    warnings.push(
      "Receipt, inventory or requirement totals differ across sources. Reads are near-current; refresh and investigate persistent differences.",
    );
  if (reqTotals.withdrawn)
    warnings.push(
      "Withdrawn requirements retain verified contributions and commitments; their former requested quantities cannot be reconstructed.",
    );
  const missingVerificationTimestamps = verified.filter(
    (r) => !r.verifiedAt || Date.parse(r.verifiedAt) > now,
  ).length;
  if (missingVerificationTimestamps)
    warnings.push(
      `${missingVerificationTimestamps} verified deliveries lack usable verification dates; dated delivery totals and trend comparison are unavailable.`,
    );
  const missingDispatch = deliveries.filter(
    (r) =>
      ["IN_TRANSIT", "AWAITING_VERIFICATION", "VERIFIED"].includes(r.state) &&
      r.state !== "VERIFIED" &&
      r.dispatchedQty === undefined &&
      !r.pickedUpAt,
  ).length;
  if (missingDispatch)
    warnings.push(
      "Some dispatched delivery quantities cannot be established from receipt fields or pickup history.",
    );
  const centerIds = new Set([
    ...centres.map((r) => r.id),
    ...inventory.map((r) => r.centreId),
    ...donations.map((r) => r.centreId),
    ...deliveries.map((r) => r.centreId),
  ]);
  const shelterIds = new Set([
    ...shelters.map((r) => r.id),
    ...requirements.map((r) => r.shelterId),
    ...deliveries.map((r) => r.shelterId),
  ]);
  let unresolvedReferences =
    [...centerIds].filter((id) => !centres.some((r) => r.id === id)).length +
    [...shelterIds].filter((id) => !shelters.some((r) => r.id === id)).length;
  const reqIds = new Set(requirements.map((r) => r.id));
  unresolvedReferences += deliveries.filter(
    (r) => !reqIds.has(r.requirementId),
  ).length;
  const volunteers = members
    .map((r) => r.profile)
    .filter((r) => r.role === "VOLUNTEER");
  const volunteerIds = new Set([
    ...volunteers.map((r) => r.userId),
    ...deliveries.flatMap((r) => (r.volunteerId ? [r.volunteerId] : [])),
  ]);
  const contributions = [...volunteerIds].map((id) => {
    const user = volunteers.find((r) => r.userId === id),
      trips = deliveries.filter((r) => r.volunteerId === id),
      completed = trips.filter((r) => r.state === "VERIFIED");
    return {
      id,
      name: user?.displayName ?? "Unresolved historical volunteer",
      active: user?.active ?? null,
      assigned: trips.filter((r) => r.state === "ASSIGNED").length,
      ongoing: trips.filter(ongoing).length,
      completed: completed.length,
      verifiedItems: sum(completed.map(receipt)),
    };
  });
  const unattributedDeliveries = verified.filter(
    (r) =>
      !r.volunteerId || !volunteers.some((v) => v.userId === r.volunteerId),
  ).length;
  if (unattributedDeliveries)
    warnings.push(
      `${unattributedDeliveries} verified deliveries cannot be attributed to a current managed volunteer record. Campaign contributions remain included.`,
    );
  if (unresolvedReferences)
    warnings.push(
      `${unresolvedReferences} organization or requirement references could not be resolved. Historical totals are retained.`,
    );
  const dayMap = new Map<
    string,
    {
      date: string;
      received: number;
      pledged: number;
      delivered: number | null;
    }
  >();
  const day = (date: string) => {
    const key = date.slice(0, 10);
    if (!dayMap.has(key))
      dayMap.set(key, {
        date: key,
        received: 0,
        pledged: 0,
        delivered: missingVerificationTimestamps ? null : 0,
      });
    return dayMap.get(key)!;
  };
  for (const donation of donations) {
    if (donation.origin === "PLEDGE" && inPeriod(donation.createdAt)) {
      const row = day(donation.createdAt);
      row.pledged = sum([row.pledged, donation.pledgedQty]);
    }
    if (
      donation.status === "RECEIVED" &&
      donation.receivedAt &&
      inPeriod(donation.receivedAt)
    ) {
      const row = day(donation.receivedAt);
      row.received = sum([row.received, donation.receivedQty]);
    }
  }
  for (const trip of verified)
    if (trip.verifiedAt && inPeriod(trip.verifiedAt)) {
      const row = day(trip.verifiedAt);
      if (row.delivered !== null)
        row.delivered = sum([row.delivered, receipt(trip)]);
    }
  const states = deliveryStates.map((state) => ({
    state,
    records: deliveries.filter((r) => r.state === state).length,
  }));
  const unresolved = verified.filter(
      (r) => r.discrepancyStatus === "PENDING_REVIEW",
    ),
    resolved = verified.filter((r) => r.discrepancyStatus === "RESOLVED");
  const duration = durations(verified, "createdAt", "verifiedAt", now),
    pickupToArrival = durations(verified, "pickedUpAt", "arrivedAt", now),
    arrivalToVerification = durations(verified, "arrivedAt", "verifiedAt", now);
  if (
    duration.unavailable ||
    pickupToArrival.unavailable ||
    arrivalToVerification.unavailable
  )
    warnings.push(
      "Duration averages use only records with valid, ordered timestamps; sample counts are provided.",
    );
  const result: Analytics = {
    campaignId,
    generatedAt: clock.toISOString(),
    period: {
      key: period,
      timezone: "UTC",
      from,
      to: clock.toISOString(),
      scope:
        "Activity and trends only; other metrics are current or campaign-wide",
    },
    organizations: {
      centres: centres.length,
      activeCentres: centres.filter((r) => r.active).length,
      shelters: shelters.length,
      activeShelters: shelters.filter((r) => r.active).length,
    },
    donations: gifts,
    donationCategories: categories.map((category) => ({
      category,
      ...donationTotals(donations.filter((r) => r.category === category)),
    })),
    inventory: inventoryTotals,
    inventoryCategories: categories.map((category) => ({
      category,
      ...stockTotals(inventory.filter((r) => r.category === category)),
    })),
    requirements: reqTotals,
    requirementCategories: categories.map((category) => ({
      category,
      ...needTotals(requirements.filter((r) => r.category === category)),
    })),
    priorities: (["CRITICAL", "HIGH", "NORMAL"] as const).map((priority) => {
      const rows = requirements.filter((r) => r.urgency === priority);
      return {
        priority,
        records: rows.length,
        outstanding: sum(
          rows.map((r) => requirementQuantities(r).remainingToDeliver),
        ),
        fulfilled: sum(rows.map((r) => r.deliveredQty)),
      };
    }),
    deliveries: {
      records: deliveries.length,
      ongoing: deliveries.filter(ongoing).length,
      awaitingAssignment: deliveries.filter((r) => r.state === "AVAILABLE")
        .length,
      awaitingPickup: deliveries.filter((r) =>
        ["AVAILABLE", "ASSIGNED"].includes(r.state),
      ).length,
      awaitingVerification: deliveries.filter(
        (r) => r.state === "AWAITING_VERIFICATION",
      ).length,
      verified: verified.length,
      cancelled: deliveries.filter((r) => r.state === "CANCELLED").length,
      allocated: sum(
        deliveries
          .filter((r) => r.state !== "CANCELLED")
          .map((r) => r.quantity),
      ),
      dispatched: missingDispatch
        ? null
        : sum(
            deliveries
              .filter((r) =>
                ["IN_TRANSIT", "AWAITING_VERIFICATION", "VERIFIED"].includes(
                  r.state,
                ),
              )
              .map((r) => r.dispatchedQty ?? r.quantity),
          ),
      verifiedReceived,
      missing: sum(verified.map((r) => r.missingQty ?? 0)),
      unresolved: unresolved.length,
      resolved: resolved.length,
      unresolvedMissing: sum(unresolved.map((r) => r.missingQty ?? 0)),
      writtenOff: sum(resolved.map((r) => r.missingQty ?? 0)),
      completionPercent: percentage(
        verified.length,
        deliveries.filter((r) => r.state !== "CANCELLED").length,
      ),
      states,
      duration,
      pickupToArrival,
      arrivalToVerification,
    },
    volunteers: {
      total: volunteers.length,
      active: volunteers.filter((r) => r.active).length,
      inactive: volunteers.filter((r) => !r.active).length,
      withAssignments: volunteers.filter((v) =>
        contributions.some((c) => c.id === v.userId && c.ongoing > 0),
      ).length,
      withCompletions: volunteers.filter((v) =>
        contributions.some((c) => c.id === v.userId && c.completed > 0),
      ).length,
      withoutCompletions: volunteers.filter(
        (v) => !contributions.some((c) => c.id === v.userId && c.completed > 0),
      ).length,
      unattributedDeliveries,
    },
    centres: [...centerIds].map((id) => {
      const org = centres.find((r) => r.id === id);
      return {
        id,
        name: org?.name ?? "Unresolved historical centre",
        active: org?.active ?? null,
        ...stockTotals(inventory.filter((r) => r.centreId === id)),
        donationReceived: sum(
          donations.filter((r) => r.centreId === id).map((r) => r.receivedQty),
        ),
      };
    }),
    shelters: [...shelterIds].map((id) => {
      const org = shelters.find((r) => r.id === id);
      return {
        id,
        name: org?.name ?? "Unresolved historical shelter",
        active: org?.active ?? null,
        ...needTotals(requirements.filter((r) => r.shelterId === id)),
      };
    }),
    volunteerContributions: contributions,
    activity: {
      received: sum(
        donations
          .filter(
            (r) =>
              r.status === "RECEIVED" && r.receivedAt && inPeriod(r.receivedAt),
          )
          .map((r) => r.receivedQty),
      ),
      verifiedDelivered:
        missingVerificationTimestamps && period !== "campaign"
          ? null
          : sum(
              verified
                .filter(
                  (r) =>
                    period === "campaign" ||
                    (r.verifiedAt && inPeriod(r.verifiedAt)),
                )
                .map(receipt),
            ),
      verifiedDeliveries:
        missingVerificationTimestamps && period !== "campaign"
          ? null
          : verified.filter(
              (r) =>
                period === "campaign" ||
                (r.verifiedAt && inPeriod(r.verifiedAt)),
            ).length,
    },
    trends: {
      available: missingVerificationTimestamps === 0,
      missingVerificationTimestamps,
      days: [...dayMap.values()].sort((a, b) => a.date.localeCompare(b.date)),
    },
    attention: [
      {
        kind: "critical",
        label: "Critical unmet requirements",
        count: reqTotals.critical,
        href: "/admin/requirements",
      },
      {
        kind: "verification",
        label: "Deliveries awaiting shelter verification",
        count: deliveries.filter((r) => r.state === "AWAITING_VERIFICATION")
          .length,
        href: "/admin/allocations",
      },
      {
        kind: "discrepancy",
        label: "Unresolved delivery discrepancies",
        count: unresolved.length,
        href: "/admin/allocations",
      },
      {
        kind: "assignment",
        label: "Deliveries awaiting assignment",
        count: deliveries.filter((r) => r.state === "AVAILABLE").length,
        href: "/admin/allocations",
      },
      {
        kind: "inventory",
        label: "Available items for distribution",
        count: inventoryTotals.available,
        href: "/admin/inventory",
      },
      {
        kind: "quality",
        label: "Data quality and completeness notices",
        count: warnings.length,
        href: "/admin/analytics#data-quality",
      },
    ],
    quality: {
      complete: true,
      consistency:
        "Near-current, strongly consistent partition reads; not an atomic campaign snapshot",
      sourceCounts: Object.fromEntries(
        Object.entries(source).map(([key, rows]) => [key, rows.length]),
      ),
      warnings,
      inventoryImbalances,
      unresolvedReferences,
    },
  };
  return analyticsSchema.parse(result);
}

export async function analyticsOverview(
  actor: Actor,
  period: ReportingPeriod,
  deadline?: number,
) {
  await managementActor(actor);
  const source = await loadAnalyticsSources(deadline);
  // Do not return an ADMIN report if access changed during source retrieval.
  await managementActor(actor);
  return calculateAnalytics(source, getEnvironment().CAMPAIGN_ID, period);
}
