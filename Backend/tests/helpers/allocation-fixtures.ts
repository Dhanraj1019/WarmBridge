import { inventorySchema } from "../../src/schemas/inventory.js";
import { requirementSchema } from "../../src/schemas/requirement.js";
import { organizationSchema } from "../../src/schemas/organization.js";
import { requirementQuantities } from "../../src/lib/requirement-quantities.js";
import type { Actor } from "../../src/types/profile.js";
export const campaignId = "winter-demo-2026",
  now = "2026-12-18T00:00:00.000Z";
export const admin = {
  userId: "admin-sub",
  role: "ADMIN",
  campaignId,
  active: true,
  displayName: "Synthetic admin",
} satisfies Actor;
export const profile = (changes = {}) => ({
  PK: "USER#admin-sub",
  SK: "PROFILE",
  entityType: "PROFILE",
  ...admin,
  version: 1,
  createdAt: now,
  updatedAt: now,
  ...changes,
});
export const org = (
  id = "centre-a",
  type: "CENTRE" | "SHELTER" = "CENTRE",
  changes = {},
) =>
  organizationSchema.parse({
    PK: `CAMP#${campaignId}#ORG`,
    SK: id,
    entityType: "ORGANIZATION",
    id,
    campaignId,
    type,
    name: `Synthetic ${id}`,
    publicAddress: "Synthetic address",
    active: true,
    version: 1,
    createdAt: now,
    updatedAt: now,
    ...changes,
  });
export const stock = (centreId = "centre-a", changes = {}) =>
  inventorySchema.parse({
    PK: `CAMP#${campaignId}#INV`,
    SK: `${centreId}#BLANKET`,
    entityType: "INVENTORY",
    campaignId,
    centreId,
    category: "BLANKET",
    available: 60,
    reserved: 0,
    inTransit: 0,
    deliveredTotal: 0,
    receivedTotal: 60,
    version: 1,
    createdAt: now,
    updatedAt: now,
    ...changes,
  });
export function requirement(id = "req-a", changes = {}) {
  const value = {
    PK: `CAMP#${campaignId}#REQ`,
    SK: id,
    entityType: "REQUIREMENT",
    campaignId,
    id,
    shelterId: "shelter-a",
    category: "BLANKET",
    requestedQty: 80,
    activeAllocatedQty: 0,
    deliveredQty: 0,
    urgency: "HIGH",
    version: 1,
    createdAt: now,
    updatedAt: now,
    ...changes,
  };
  return requirementSchema.parse({
    ...value,
    status: requirementQuantities(value).status,
  });
}
export const confirmation = {
  centreId: "centre-a",
  requirementId: "req-a",
  quantity: 40,
  expectedInventoryVersion: 1,
  expectedRequirementVersion: 1,
};
export const key = "00000000-0000-4000-8000-000000000001",
  key2 = "00000000-0000-4000-8000-000000000002";
