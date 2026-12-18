import type { Inventory } from "../schemas/inventory.js";
export function discrepancyCounterCondition(current: Inventory) {
  return ["unaccountedQty", "writtenOffTotal"]
    .map((field) =>
      current[field as "unaccountedQty" | "writtenOffTotal"] === 0
        ? `(attribute_not_exists(${field}) OR ${field} = :${field})`
        : `${field} = :${field}`,
    )
    .join(" AND ");
}
export function discrepancyCounterValues(current: Inventory) {
  return {
    ":unaccountedQty": current.unaccountedQty,
    ":writtenOffTotal": current.writtenOffTotal,
  };
}
