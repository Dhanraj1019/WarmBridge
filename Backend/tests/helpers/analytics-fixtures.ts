import { donationSchema } from "../../src/schemas/donation.js";
import { deliverySchema } from "../../src/schemas/delivery.js";
import { managedMemberSchema } from "../../src/schemas/lifecycle.js";
import {
  campaignId,
  now,
  org,
  stock,
  requirement,
  profile,
} from "./allocation-fixtures.js";
import type { AnalyticsSources } from "../../src/repositories/analytics.repository.js";
export const analyticsClock = new Date("2026-12-20T12:00:00.000Z");
export function analyticsFixtures(): AnalyticsSources {
  const gift = (id: string, changes = {}) =>
    donationSchema.parse({
      PK: `CAMP#${campaignId}#DONATION`,
      SK: id,
      id,
      entityType: "DONATION",
      campaignId,
      centreId: "centre-a",
      category: "BLANKET",
      origin: "PLEDGE",
      donorId: "donor-a",
      condition: "GOOD",
      pledgedQty: 20,
      receivedQty: 17,
      status: "RECEIVED",
      version: 1,
      createdAt: "2026-11-01T00:00:00.000Z",
      updatedAt: now,
      receivedAt: now,
      ...changes,
    });
  const trip = (id: string, changes = {}) =>
    deliverySchema.parse({
      PK: `CAMP#${campaignId}#DEL`,
      SK: id,
      id,
      entityType: "DELIVERY",
      campaignId,
      centreId: "centre-a",
      shelterId: "shelter-a",
      requirementId: "req-a",
      category: "BLANKET",
      quantity: 2,
      state: "VERIFIED",
      volunteerId: "volunteer-a",
      version: 1,
      createdAt: "2026-12-17T00:00:00.000Z",
      updatedAt: now,
      assignedAt: "2026-12-17T00:05:00.000Z",
      pickedUpAt: "2026-12-17T01:00:00.000Z",
      arrivedAt: "2026-12-17T02:00:00.000Z",
      verifiedAt: now,
      ...changes,
    });
  return {
    organizations: [
      org(),
      org("shelter-a", "SHELTER", { locationPrivacy: "PROTECTED" }),
    ],
    inventory: [
      stock("centre-a", {
        receivedTotal: 20,
        available: 10,
        reserved: 1,
        inTransit: 2,
        deliveredTotal: 5,
        unaccountedQty: 1,
        writtenOffTotal: 1,
      }),
    ],
    requirements: [
      requirement("req-a", {
        requestedQty: 10,
        deliveredQty: 5,
        activeAllocatedQty: 1,
        urgency: "CRITICAL",
      }),
    ],
    donations: [
      gift("received"),
      gift("walk-in", {
        origin: "WALK_IN",
        donorId: undefined,
        pledgedQty: 0,
        receivedQty: 3,
      }),
      gift("pending", {
        pledgedQty: 5,
        receivedQty: 0,
        status: "PLEDGED",
        receivedAt: undefined,
      }),
      gift("cancelled", {
        pledgedQty: 4,
        receivedQty: 0,
        status: "CANCELLED",
        receivedAt: undefined,
        cancelledAt: now,
      }),
    ],
    deliveries: [
      trip("partial", {
        quantity: 4,
        dispatchedQty: 4,
        actualReceivedQty: 3,
        missingQty: 1,
        discrepancyReason: "One item missing",
        discrepancyStatus: "PENDING_REVIEW",
      }),
      trip("zero", {
        quantity: 1,
        dispatchedQty: 1,
        actualReceivedQty: 0,
        missingQty: 1,
        discrepancyReason: "All items missing",
        discrepancyStatus: "RESOLVED",
        resolvedAt: now,
        resolvedBy: "admin-sub",
        resolutionNotes: "Approved explicit write off",
      }),
      trip("legacy"),
      trip("available", {
        state: "AVAILABLE",
        quantity: 1,
        volunteerId: undefined,
        assignedAt: undefined,
        pickedUpAt: undefined,
        arrivedAt: undefined,
        verifiedAt: undefined,
      }),
      trip("assigned", {
        state: "ASSIGNED",
        quantity: 1,
        pickedUpAt: undefined,
        arrivedAt: undefined,
        verifiedAt: undefined,
      }),
      trip("transit", {
        state: "IN_TRANSIT",
        dispatchedQty: 2,
        arrivedAt: undefined,
        verifiedAt: undefined,
      }),
      trip("awaiting", {
        state: "AWAITING_VERIFICATION",
        quantity: 1,
        dispatchedQty: 1,
        verifiedAt: undefined,
      }),
      trip("cancelled", {
        state: "CANCELLED",
        pickedUpAt: undefined,
        arrivedAt: undefined,
        verifiedAt: undefined,
        cancelledAt: now,
      }),
    ],
    members: [
      managedMemberSchema.parse({
        PK: `CAMP#${campaignId}#MEMBER`,
        SK: "volunteer-a",
        entityType: "MEMBER",
        campaignId,
        profile: profile({
          PK: "USER#volunteer-a",
          userId: "volunteer-a",
          role: "VOLUNTEER",
          displayName: "Synthetic volunteer",
          active: false,
        }),
        provenance: {
          kind: "REVIEWED_LEGACY",
          reconciliationReference: "00000000-0000-4000-8000-000000000001",
          reviewedAt: now,
        },
      }),
    ],
  };
}
