import {
  discrepancyCounterCondition,
  discrepancyCounterValues,
} from "./inventory-conditions.js";
import { getEnvironment } from "../config/env.js";
import { inventorySchema, type Inventory } from "../schemas/inventory.js";
import { requirementSchema, type Requirement } from "../schemas/requirement.js";
import { requirementQuantities } from "../lib/requirement-quantities.js";
import type { TransactionItem } from "./transaction.js";
/** Exact observed counters plus version make prechecked arithmetic atomic. */
export function prepareReservation(
  current: Inventory,
  delta: number,
  now: string,
): TransactionItem {
  const next = inventorySchema.parse({
    ...current,
    available: current.available - delta,
    reserved: current.reserved + delta,
    version: current.version + 1,
    updatedAt: now,
  });
  return {
    Update: {
      TableName: getEnvironment().TABLE_NAME,
      Key: { PK: current.PK, SK: current.SK },
      ConditionExpression:
        "#version = :version AND #available = :available AND #reserved = :reserved AND inTransit = :transit AND deliveredTotal = :delivered AND receivedTotal = :received AND centreId = :centre AND category = :category AND campaignId = :campaign AND entityType = :entity" +
        " AND " +
        discrepancyCounterCondition(current),
      UpdateExpression:
        "SET #available = :nextAvailable, #reserved = :nextReserved, #version = :nextVersion, updatedAt = :now",
      ExpressionAttributeNames: {
        "#version": "version",
        "#available": "available",
        "#reserved": "reserved",
      },
      ExpressionAttributeValues: {
        ":version": current.version,
        ":available": current.available,
        ...discrepancyCounterValues(current),
        ":reserved": current.reserved,
        ":transit": current.inTransit,
        ":delivered": current.deliveredTotal,
        ":received": current.receivedTotal,
        ":centre": current.centreId,
        ":category": current.category,
        ":campaign": current.campaignId,
        ":entity": "INVENTORY",
        ":nextAvailable": next.available,
        ":nextReserved": next.reserved,
        ":nextVersion": next.version,
        ":now": now,
      },
    },
  };
}
export function prepareCommitment(
  current: Requirement,
  delta: number,
  now: string,
): TransactionItem {
  const candidate = {
    ...current,
    activeAllocatedQty: current.activeAllocatedQty + delta,
    version: current.version + 1,
    updatedAt: now,
  };
  const next = requirementSchema.parse({
    ...candidate,
    status: requirementQuantities(candidate).status,
  });
  return {
    Update: {
      TableName: getEnvironment().TABLE_NAME,
      Key: { PK: current.PK, SK: current.SK },
      ConditionExpression:
        "#version = :version AND requestedQty = :target AND activeAllocatedQty = :allocated AND deliveredQty = :delivered AND #status = :status AND shelterId = :shelter AND category = :category AND campaignId = :campaign AND entityType = :entity AND id = :id",
      UpdateExpression:
        "SET activeAllocatedQty = :nextAllocated, #status = :nextStatus, #version = :nextVersion, updatedAt = :now",
      ExpressionAttributeNames: { "#version": "version", "#status": "status" },
      ExpressionAttributeValues: {
        ":version": current.version,
        ":target": current.requestedQty,
        ":allocated": current.activeAllocatedQty,
        ":delivered": current.deliveredQty,
        ":status": current.status,
        ":shelter": current.shelterId,
        ":category": current.category,
        ":campaign": current.campaignId,
        ":entity": "REQUIREMENT",
        ":id": current.id,
        ":nextAllocated": next.activeAllocatedQty,
        ":nextStatus": next.status,
        ":nextVersion": next.version,
        ":now": now,
      },
    },
  };
}
