import {
  discrepancyCounterCondition,
  discrepancyCounterValues,
} from "./inventory-conditions.js";
import { getEnvironment } from "../config/env.js";
import { inventorySchema, type Inventory } from "../schemas/inventory.js";
import { requirementSchema, type Requirement } from "../schemas/requirement.js";
import { deliverySchema, type Delivery } from "../schemas/delivery.js";
import { requirementQuantities } from "../lib/requirement-quantities.js";
import type { DeliveryAction } from "../types/allocations.js";
import type { TransactionItem } from "./transaction.js";
export function prepareDeliveryTransition(
  current: Delivery,
  action: DeliveryAction,
  userId: string,
  now: string,
  receipt?: { actualQuantity: number; discrepancyReason?: string },
): { item: TransactionItem; next: Delivery } {
  const transitions = {
    claim: "ASSIGNED",
    release: "AVAILABLE",
    pickup: "IN_TRANSIT",
    arrive: "AWAITING_VERIFICATION",
    verify: "VERIFIED",
  } as const;
  const timestamp = {
    claim: "assignedAt",
    release: "releasedAt",
    pickup: "pickedUpAt",
    arrive: "arrivedAt",
    verify: "verifiedAt",
  } as const;
  const candidate = {
    ...current,
    state: transitions[action],
    version: current.version + 1,
    updatedAt: now,
    [timestamp[action]]: now,
  };
  if (action === "claim") candidate.volunteerId = userId;
  if (action === "release") delete candidate.volunteerId;
  const extra =
    action === "pickup"
      ? { dispatchedQty: current.quantity }
      : action === "verify" && receipt
        ? {
            dispatchedQty: current.dispatchedQty ?? current.quantity,
            actualReceivedQty: receipt.actualQuantity,
            missingQty: current.quantity - receipt.actualQuantity,
            discrepancyStatus:
              receipt.actualQuantity < current.quantity
                ? "PENDING_REVIEW"
                : "NONE",
            ...(receipt.discrepancyReason
              ? { discrepancyReason: receipt.discrepancyReason }
              : {}),
            verifiedBy: userId,
          }
        : {};
  const next = deliverySchema.parse({ ...candidate, ...extra });
  const extraKeys = Object.keys(extra);
  return {
    next,
    item: {
      Update: {
        TableName: getEnvironment().TABLE_NAME,
        Key: { PK: current.PK, SK: current.SK },
        ConditionExpression:
          "#version = :version AND #state = :state AND id = :id AND entityType = :entity AND campaignId = :campaign AND centreId = :centre AND shelterId = :shelter AND requirementId = :requirement AND category = :category AND #quantity = :quantity AND " +
          (current.volunteerId === undefined
            ? "attribute_not_exists(volunteerId)"
            : "volunteerId = :volunteer"),
        UpdateExpression: `SET #state = :nextState, #version = :nextVersion, updatedAt = :now, #timestamp = :now${extraKeys.map((key) => `, #${key} = :${key}`).join("")}${action === "claim" ? ", volunteerId = :assignee" : action === "release" ? " REMOVE volunteerId" : ""}`,
        ExpressionAttributeNames: {
          "#version": "version",
          "#state": "state",
          "#quantity": "quantity",
          "#timestamp": timestamp[action],
          ...Object.fromEntries(extraKeys.map((key) => [`#${key}`, key])),
        },
        ExpressionAttributeValues: {
          ...Object.fromEntries(
            extraKeys.map((key) => [`:${key}`, next[key as keyof Delivery]]),
          ),
          ":version": current.version,
          ":state": current.state,
          ":id": current.id,
          ":entity": "DELIVERY",
          ":campaign": current.campaignId,
          ":centre": current.centreId,
          ":shelter": current.shelterId,
          ":requirement": current.requirementId,
          ":category": current.category,
          ":quantity": current.quantity,
          ":nextState": next.state,
          ":nextVersion": next.version,
          ":now": now,
          ...(current.volunteerId === undefined
            ? {}
            : { ":volunteer": current.volunteerId }),
          ...(action === "claim" ? { ":assignee": userId } : {}),
        },
      },
    },
  };
}
export function prepareTransportStock(
  current: Inventory,
  quantity: number,
  verify: boolean,
  now: string,
  actualQuantity = quantity,
): TransactionItem {
  const next = inventorySchema.parse({
    ...current,
    reserved: current.reserved - (verify ? 0 : quantity),
    inTransit: current.inTransit + (verify ? -quantity : quantity),
    deliveredTotal: current.deliveredTotal + (verify ? actualQuantity : 0),
    unaccountedQty:
      current.unaccountedQty + (verify ? quantity - actualQuantity : 0),
    version: current.version + 1,
    updatedAt: now,
  });
  return {
    Update: {
      TableName: getEnvironment().TABLE_NAME,
      Key: { PK: current.PK, SK: current.SK },
      ConditionExpression:
        "#version = :version AND #available = :available AND #reserved = :reserved AND inTransit = :transit AND receivedTotal = :received AND deliveredTotal = :delivered AND centreId = :centre AND category = :category AND campaignId = :campaign AND entityType = :entity" +
        " AND " +
        discrepancyCounterCondition(current),
      UpdateExpression:
        "SET #reserved = :nextReserved, inTransit = :nextTransit, deliveredTotal = :nextDelivered, unaccountedQty = :nextUnaccounted, writtenOffTotal = :writtenOffTotal, #version = :nextVersion, updatedAt = :now",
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
        ":received": current.receivedTotal,
        ":delivered": current.deliveredTotal,
        ":centre": current.centreId,
        ":category": current.category,
        ":campaign": current.campaignId,
        ":entity": "INVENTORY",
        ":nextReserved": next.reserved,
        ":nextTransit": next.inTransit,
        ":nextDelivered": next.deliveredTotal,
        ":nextUnaccounted": next.unaccountedQty,
        ":nextVersion": next.version,
        ":now": now,
      },
    },
  };
}
export function prepareVerifiedRequirement(
  current: Requirement,
  quantity: number,
  now: string,
  actualQuantity = quantity,
): TransactionItem {
  const candidate = {
    ...current,
    activeAllocatedQty: current.activeAllocatedQty - quantity,
    deliveredQty: current.deliveredQty + actualQuantity,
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
        "#version = :version AND id = :id AND entityType = :entity AND campaignId = :campaign AND shelterId = :shelter AND category = :category AND requestedQty = :target AND activeAllocatedQty = :allocated AND deliveredQty = :delivered AND #status = :status",
      UpdateExpression:
        "SET activeAllocatedQty = :nextAllocated, deliveredQty = :nextDelivered, #status = :nextStatus, #version = :nextVersion, updatedAt = :now",
      ExpressionAttributeNames: { "#version": "version", "#status": "status" },
      ExpressionAttributeValues: {
        ":version": current.version,
        ":id": current.id,
        ":entity": "REQUIREMENT",
        ":campaign": current.campaignId,
        ":shelter": current.shelterId,
        ":category": current.category,
        ":target": current.requestedQty,
        ":allocated": current.activeAllocatedQty,
        ":delivered": current.deliveredQty,
        ":status": current.status,
        ":nextAllocated": next.activeAllocatedQty,
        ":nextDelivered": next.deliveredQty,
        ":nextStatus": next.status,
        ":nextVersion": next.version,
        ":now": now,
      },
    },
  };
}
