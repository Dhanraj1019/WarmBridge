import type { Analytics } from "./api";
export const reportNames = {
  summary: "Campaign summary",
  centres: "Collection centre performance",
  shelters: "Shelter fulfillment",
  volunteers: "Volunteer contributions",
  inventory: "Inventory category breakdown",
  deliveries: "Delivery performance summary",
} as const;
export type ReportKind = keyof typeof reportNames;
type Cell = string | number | boolean | null;
export function csvCell(value: Cell): string {
  let text = value === null ? "Unavailable" : String(value);
  if (
    typeof value === "string" &&
    /^(?:[\t\r\n]|[\s\uFEFF]*[=+\-@])/u.test(text)
  )
    text = "'" + text;
  return '"' + text.replaceAll('"', '""') + '"';
}
export function createReport(report: Analytics, kind: ReportKind) {
  const rows: Cell[][] = [
    ["Report", reportNames[kind]],
    ["Generated at (UTC)", report.generatedAt],
    ["Campaign", report.campaignId],
    [
      "Reporting scope",
      "Current/campaign totals; selected period affects activity and trends only",
    ],
    ["Selected activity period", report.period.key],
    ["Activity from (UTC)", report.period.from ?? "Campaign start"],
    ["Activity to (UTC)", report.period.to],
    [
      "Units",
      "Clothing units; socks counted as pairs. Percentages are quantity-weighted. Durations in minutes.",
    ],
    [
      "Data completeness",
      report.quality.complete
        ? "All source pages retrieved; near-current, not atomic"
        : "Incomplete",
    ],
    ["Quality notices", report.quality.warnings.join(" | ") || "None"],
    [],
  ];
  if (kind === "summary")
    rows.push(
      ["Metric", "Value", "Unit", "Scope"],
      [
        "Actual items received",
        report.donations.received,
        "clothing units",
        "Campaign",
      ],
      [
        "Verified items delivered",
        report.deliveries.verifiedReceived,
        "clothing units",
        "Campaign",
      ],
      [
        "Requirement fulfillment",
        report.requirements.fulfillmentPercent,
        "percent",
        "Current requested quantities",
      ],
      [
        "Available inventory",
        report.inventory.available,
        "clothing units",
        "Current",
      ],
      ["Active volunteers", report.volunteers.active, "profiles", "Current"],
      ["Ongoing deliveries", report.deliveries.ongoing, "records", "Current"],
      [
        "Critical unmet requirements",
        report.requirements.critical,
        "records",
        "Current",
      ],
      [
        "Unresolved discrepancies",
        report.deliveries.unresolved,
        "records",
        "Current",
      ],
      [
        "Period receipts",
        report.activity.received,
        "clothing units",
        report.period.key,
      ],
      [
        "Period verified deliveries",
        report.activity.verifiedDelivered,
        "clothing units",
        report.period.key,
      ],
    );
  if (kind === "centres")
    rows.push(
      [
        "Name",
        "Active",
        "Received units",
        "Available units",
        "Reserved units",
        "In-transit units",
        "Delivered units",
        "Unaccounted units",
        "Written-off units",
      ],
      ...report.centres.map((r) => [
        r.name,
        r.active,
        r.received,
        r.available,
        r.reserved,
        r.inTransit,
        r.delivered,
        r.unaccounted,
        r.writtenOff,
      ]),
    );
  if (kind === "shelters")
    rows.push(
      [
        "Name",
        "Active",
        "Current requested units",
        "Verified fulfilled units (including withdrawn history)",
        "Outstanding units",
        "Committed units",
        "Fulfillment percent",
        "Open records",
        "Critical unmet records",
      ],
      ...report.shelters.map((r) => [
        r.name,
        r.active,
        r.requested,
        r.fulfilled,
        r.outstanding,
        r.committed,
        r.fulfillmentPercent,
        r.open,
        r.critical,
      ]),
    );
  if (kind === "volunteers")
    rows.push(
      [
        "Display name",
        "Active",
        "Assigned records",
        "Ongoing records",
        "Verified completed records",
        "Verified delivered units",
      ],
      ...report.volunteerContributions.map((r) => [
        r.name,
        r.active,
        r.assigned,
        r.ongoing,
        r.completed,
        r.verifiedItems,
      ]),
    );
  if (kind === "inventory")
    rows.push(
      [
        "Category",
        "Received units",
        "Available units",
        "Reserved units",
        "In-transit units",
        "Delivered units",
        "Unaccounted units",
        "Written-off units",
      ],
      ...report.inventoryCategories.map((r) => [
        r.category,
        r.received,
        r.available,
        r.reserved,
        r.inTransit,
        r.delivered,
        r.unaccounted,
        r.writtenOff,
      ]),
    );
  if (kind === "deliveries")
    rows.push(
      ["Metric", "Value", "Unit"],
      ...report.deliveries.states.map((r) => [r.state, r.records, "records"]),
      [
        "Confirmed allocated (excluding cancelled)",
        report.deliveries.allocated,
        "clothing units",
      ],
      ["Actual dispatched", report.deliveries.dispatched, "clothing units"],
      [
        "Verified received",
        report.deliveries.verifiedReceived,
        "clothing units",
      ],
      ["Missing", report.deliveries.missing, "clothing units"],
      ["Unresolved discrepancies", report.deliveries.unresolved, "records"],
      ["Resolved discrepancies", report.deliveries.resolved, "records"],
      [
        "Outstanding missing",
        report.deliveries.unresolvedMissing,
        "clothing units",
      ],
      ["Written off", report.deliveries.writtenOff, "clothing units"],
      [
        "Completion rate (non-cancelled records)",
        report.deliveries.completionPercent,
        "percent",
      ],
      [
        "Creation to verification",
        report.deliveries.duration.minutes,
        "minutes",
      ],
      ["Duration sample size", report.deliveries.duration.samples, "records"],
      [
        "Pickup to arrival",
        report.deliveries.pickupToArrival.minutes,
        "minutes",
      ],
      [
        "Pickup to arrival samples",
        report.deliveries.pickupToArrival.samples,
        "records",
      ],
      [
        "Arrival to verification",
        report.deliveries.arrivalToVerification.minutes,
        "minutes",
      ],
      [
        "Arrival to verification samples",
        report.deliveries.arrivalToVerification.samples,
        "records",
      ],
    );
  return (
    "\uFEFF" +
    rows.map((row) => row.map(csvCell).join(",")).join("\r\n") +
    "\r\n"
  );
}
export function downloadReport(report: Analytics, kind: ReportKind) {
  const url = URL.createObjectURL(
    new Blob([createReport(report, kind)], { type: "text/csv;charset=utf-8" }),
  );
  const anchor = document.createElement("a");
  anchor.href = url;
  anchor.download = `warmbridge-${kind}-${report.campaignId.replace(/[^\w-]/g, "_")}-${report.period.key}-${report.generatedAt.slice(0, 10)}.csv`;
  document.body.append(anchor);
  anchor.click();
  anchor.remove();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}
