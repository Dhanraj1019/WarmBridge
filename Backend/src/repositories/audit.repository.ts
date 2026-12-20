import { lifecycleOperationSchema } from "../schemas/lifecycle.js";
import { randomUUID } from "node:crypto";
import { z } from "zod";
import { getEnvironment } from "../config/env.js";
import {
  categorySchema,
  domainIdSchema,
  quantitySchema,
} from "../schemas/donation.js";
import { roleSchema } from "../schemas/profile.js";
import type { Actor } from "../types/profile.js";
import { conditionalPut } from "./transaction.js";
import {
  requirementStatusSchema,
  urgencySchema,
} from "../schemas/requirement.js";
import { deliveryStateSchema } from "../schemas/delivery.js";
const donationMetadata = z.strictObject({
  centreId: domainIdSchema,
  category: categorySchema,
  quantity: quantitySchema,
  inventoryDelta: z.number().int().min(0).max(1000).optional(),
  fromStatus: z.enum(["PLEDGED"]).optional(),
  toStatus: z.enum(["RECEIVED", "CANCELLED"]).optional(),
});
const requirementMetadata = z.strictObject({
  shelterId: domainIdSchema,
  category: categorySchema,
  requestedQty: z.number().int().min(0).max(1000),
  previousRequestedQty: z.number().int().min(0).max(1000).optional(),
  urgency: urgencySchema,
  toStatus: requirementStatusSchema,
});
const allocationMetadata = z.strictObject({
  centreId: domainIdSchema,
  shelterId: domainIdSchema,
  requirementId: domainIdSchema,
  category: categorySchema,
  quantity: quantitySchema,
  toState: z.enum(["AVAILABLE", "CANCELLED"]),
});
const deliveryMetadata = allocationMetadata.extend({
  actualReceivedQty: z.number().int().min(0).max(1000).optional(),
  missingQty: z.number().int().min(0).max(1000).optional(),
  fromState: deliveryStateSchema,
  toState: deliveryStateSchema,
});
export const auditSchema = z
  .strictObject({
    PK: z.string(),
    SK: z.string(),
    entityType: z.literal("AUDIT"),
    id: z.uuid(),
    campaignId: z.string().min(1),
    actorId: z.string().min(1),
    actorRole: z.union([roleSchema, z.literal("OPERATOR")]),
    action: z.enum([
      "DONATION_PLEDGED",
      "DONATION_RECEIVED",
      "WALK_IN_RECEIVED",
      "DONATION_CANCELLED",
      "REQUIREMENT_CREATED",
      "REQUIREMENT_UPDATED",
      "ALLOCATION_CONFIRMED",
      "DELIVERY_CANCELLED",
      "DELIVERY_CLAIMED",
      "DELIVERY_RELEASED",
      "DELIVERY_PICKED_UP",
      "DELIVERY_ARRIVED",
      "DELIVERY_VERIFIED",
      "DISCREPANCY_WRITTEN_OFF",
      "ORGANIZATION_LOCATION_CONFIGURED",
      "ORGANIZATION_CREATED",
      "ORGANIZATION_UPDATED",
      "LOCATION_RESOLUTION_RESERVED",
      "LOCATION_RESOLUTION_COMPLETED",
      "USER_PROVISIONING_RESERVED",
      "USER_PROVISIONING_ADVANCED",
      "INVITATION_RESEND_RESERVED",
      "INVITATION_RESEND_ADVANCED",
      "MANAGED_USER_UPDATED",
      "LIFECYCLE_RESERVED",
      "LIFECYCLE_ADVANCED",
      "ORGANIZATION_ACTIVATED",
      "ORGANIZATION_DEACTIVATED",
      "MANAGED_USER_ACTIVATED",
      "MANAGED_USER_DEACTIVATED",
      "LIFECYCLE_BOOTSTRAP_APPLIED",
      "LIFECYCLE_COVERAGE_CERTIFIED",
      "LIFECYCLE_OPERATOR_RECOVERED",
    ]),
    entityId: domainIdSchema,
    occurredAt: z.iso.datetime(),
    requestId: z.string().min(1),
    metadata: z.union([
      z.strictObject({
        operatorTool: z.literal(true),
        manifestHash: z.string().regex(/^[a-f0-9]{64}$/),
        step: z.string().min(1),
      }),
      z.strictObject({ management: z.literal(true) }),
      z.strictObject({
        management: z.literal(true),
        operationId: z.uuid(),
        kind: z.literal("RESEND_INVITATION"),
        stage: z.enum([
          "RESERVED",
          "INVITE_REQUESTED",
          "READY",
          "REQUIRES_REVIEW",
        ]),
        targetId: domainIdSchema,
        expectedVersion: z.number().int().positive(),
        version: z.number().int().positive(),
      }),
      z.strictObject({
        management: z.literal(true),
        operationId: z.uuid(),
        kind: lifecycleOperationSchema.shape.kind,
        stage: lifecycleOperationSchema.shape.stage,
        state: lifecycleOperationSchema.shape.state,
        targetId: z.string().min(1),
        managerId: z.string().min(1).optional(),
      }),
      donationMetadata,
      requirementMetadata,
      allocationMetadata,
      deliveryMetadata,
      z.strictObject({
        previousVersion: z
          .number()
          .int()
          .positive()
          .max(Number.MAX_SAFE_INTEGER),
        latitude: z.number().finite().min(-90).max(90),
        longitude: z.number().finite().min(-180).max(180),
        source: z.enum(["MANUAL", "REVIEWED_GEOCODING"]),
      }),
    ]),
  })
  .refine(
    (record) =>
      (record.actorRole === "OPERATOR") ===
      [
        "ORGANIZATION_LOCATION_CONFIGURED",
        "LIFECYCLE_BOOTSTRAP_APPLIED",
        "LIFECYCLE_COVERAGE_CERTIFIED",
        "LIFECYCLE_OPERATOR_RECOVERED",
      ].includes(record.action),
  )
  .refine(
    (record) =>
      [
        "LIFECYCLE_BOOTSTRAP_APPLIED",
        "LIFECYCLE_COVERAGE_CERTIFIED",
        "LIFECYCLE_OPERATOR_RECOVERED",
      ].includes(record.action) ===
      "operatorTool" in record.metadata,
  );
export function prepareDeliveryAudit(
  actor: Actor,
  entityId: string,
  requestId: string,
  now: string,
  metadata: z.infer<typeof deliveryMetadata>,
  action:
    | "DELIVERY_CLAIMED"
    | "DELIVERY_RELEASED"
    | "DELIVERY_PICKED_UP"
    | "DELIVERY_ARRIVED"
    | "DELIVERY_VERIFIED"
    | "DISCREPANCY_WRITTEN_OFF",
) {
  return prepareAudit(actor, entityId, requestId, now, metadata, action);
}
export function prepareAllocationAudit(
  actor: Actor,
  entityId: string,
  requestId: string,
  now: string,
  metadata: z.infer<typeof allocationMetadata>,
  action: "ALLOCATION_CONFIRMED" | "DELIVERY_CANCELLED",
) {
  return prepareAudit(actor, entityId, requestId, now, metadata, action);
}
export function prepareDonationAudit(
  actor: Actor,
  entityId: string,
  requestId: string,
  now: string,
  metadata: z.infer<typeof donationMetadata>,
  action:
    | "DONATION_PLEDGED"
    | "DONATION_RECEIVED"
    | "WALK_IN_RECEIVED"
    | "DONATION_CANCELLED" = "DONATION_PLEDGED",
) {
  return prepareAudit(actor, entityId, requestId, now, metadata, action);
}
export function prepareRequirementAudit(
  actor: Actor,
  entityId: string,
  requestId: string,
  now: string,
  metadata: z.infer<typeof requirementMetadata>,
  action: "REQUIREMENT_CREATED" | "REQUIREMENT_UPDATED",
) {
  return prepareAudit(actor, entityId, requestId, now, metadata, action);
}
function prepareAudit(
  actor: Actor,
  entityId: string,
  requestId: string,
  now: string,
  metadata: z.infer<typeof auditSchema>["metadata"],
  action: z.infer<typeof auditSchema>["action"],
) {
  const id = randomUUID();
  return conditionalPut(
    auditSchema.parse({
      PK: `CAMP#${getEnvironment().CAMPAIGN_ID}#AUDIT`,
      SK: `${now}#${id}`,
      entityType: "AUDIT",
      id,
      campaignId: actor.campaignId,
      actorId: actor.userId,
      actorRole: actor.role,
      action,
      entityId,
      occurredAt: now,
      requestId,
      metadata,
    }),
  );
}
