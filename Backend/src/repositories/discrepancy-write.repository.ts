import { getEnvironment } from "../config/env.js";
import {
  discrepancyCounterCondition,
  discrepancyCounterValues,
} from "./inventory-conditions.js";
import { deliverySchema, type Delivery } from "../schemas/delivery.js";
import { inventorySchema, type Inventory } from "../schemas/inventory.js";
import type { TransactionItem } from "./transaction.js";
import { HttpError } from "../utils/errors.js";
/** Snapshot-conditioned write-off; all accounting is staged in the caller's one transaction. */
export function prepareDiscrepancyResolution(
  delivery: Delivery,
  inventory: Inventory,
  userId: string,
  resolutionNotes: string,
  now: string,
): { next: Delivery; items: TransactionItem[] } {
  const missingQty = delivery.missingQty;
  if (!missingQty)
    throw new HttpError(
      409,
      "INVALID_TRANSITION",
      "No pending missing quantity to resolve.",
    );
  const nextStock = inventorySchema.parse({
    ...inventory,
    unaccountedQty: inventory.unaccountedQty - missingQty,
    writtenOffTotal: inventory.writtenOffTotal + missingQty,
    version: inventory.version + 1,
    updatedAt: now,
  });
  const next = deliverySchema.parse({
    ...delivery,
    discrepancyStatus: "RESOLVED",
    resolutionNotes: resolutionNotes,
    resolvedBy: userId,
    resolvedAt: now,
    updatedAt: now,
    version: delivery.version + 1,
  });
  return {
    next,
    items: [
      {
        Update: {
          TableName: getEnvironment().TABLE_NAME,
          Key: { PK: inventory.PK, SK: inventory.SK },
          ConditionExpression:
            "#version = :version AND entityType = :entity AND campaignId = :campaign AND centreId = :centre AND category = :category AND receivedTotal = :received AND #available = :available AND #reserved = :reserved AND inTransit = :transit AND deliveredTotal = :delivered AND " +
            discrepancyCounterCondition(inventory),
          UpdateExpression:
            "SET unaccountedQty = :nextUnaccounted, writtenOffTotal = :nextWrittenOff, #version = :nextVersion, updatedAt = :now",
          ExpressionAttributeNames: {
            "#version": "version",
            "#available": "available",
            "#reserved": "reserved",
          },
          ExpressionAttributeValues: {
            ":version": inventory.version,
            ":entity": "INVENTORY",
            ":campaign": delivery.campaignId,
            ":centre": delivery.centreId,
            ":category": delivery.category,
            ":received": inventory.receivedTotal,
            ":available": inventory.available,
            ":reserved": inventory.reserved,
            ":transit": inventory.inTransit,
            ":delivered": inventory.deliveredTotal,
            ...discrepancyCounterValues(inventory),
            ":nextUnaccounted": nextStock.unaccountedQty,
            ":nextWrittenOff": nextStock.writtenOffTotal,
            ":nextVersion": nextStock.version,
            ":now": now,
          },
        },
      },
      {
        Update: {
          TableName: getEnvironment().TABLE_NAME,
          Key: { PK: delivery.PK, SK: delivery.SK },
          ConditionExpression:
            "#version = :version AND #state = :verified AND discrepancyStatus = :pending AND missingQty = :missing AND actualReceivedQty = :actual AND dispatchedQty = :dispatched AND #quantity = :quantity AND entityType = :entity AND campaignId = :campaign AND id = :id AND centreId = :centre AND shelterId = :shelter AND requirementId = :requirement AND category = :category",
          UpdateExpression:
            "SET discrepancyStatus = :resolved, resolutionNotes = :notes, resolvedBy = :actor, resolvedAt = :now, updatedAt = :now, #version = :nextVersion",
          ExpressionAttributeNames: {
            "#version": "version",
            "#state": "state",
            "#quantity": "quantity",
          },
          ExpressionAttributeValues: {
            ":version": delivery.version,
            ":verified": "VERIFIED",
            ":pending": "PENDING_REVIEW",
            ":missing": delivery.missingQty,
            ":actual": delivery.actualReceivedQty,
            ":dispatched": delivery.dispatchedQty,
            ":quantity": delivery.quantity,
            ":entity": "DELIVERY",
            ":campaign": delivery.campaignId,
            ":id": delivery.id,
            ":centre": delivery.centreId,
            ":shelter": delivery.shelterId,
            ":requirement": delivery.requirementId,
            ":category": delivery.category,
            ":resolved": "RESOLVED",
            ":notes": resolutionNotes,
            ":actor": userId,
            ":now": now,
            ":nextVersion": next.version,
          },
        },
      },
    ],
  };
}
