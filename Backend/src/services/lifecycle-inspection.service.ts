import { QueryCommand } from "@aws-sdk/lib-dynamodb";
import { documentClient } from "../config/dynamodb.js";
import { getEnvironment } from "../config/env.js";
import { databaseFailure } from "../utils/database.js";
import { HttpError } from "../utils/errors.js";
import {
  organizationSchema,
  type Organization,
} from "../schemas/organization.js";
import { donationSchema } from "../schemas/donation.js";
import { inventorySchema } from "../schemas/inventory.js";
import { requirementSchema } from "../schemas/requirement.js";
import { deliverySchema } from "../schemas/delivery.js";
import {
  managedMemberSchema,
  type LifecycleOperation,
  type LifecycleBlocker,
  type ManagedMember,
} from "../schemas/lifecycle.js";
import { managementOperationRecordSchema } from "../schemas/management.js";
import { getProfileBySub } from "../repositories/profile.repository.js";
import {
  managementGet,
  managementPartition,
  notFound,
} from "../repositories/management.repository.js";
import {
  readGuard,
  readLifecycleCoverage,
  organizationScope,
  userScope,
} from "../repositories/lifecycle.repository.js";
import type { UserProfile } from "../types/profile.js";

export const incomplete = () =>
  new HttpError(
    503,
    "LIFECYCLE_INSPECTION_INCOMPLETE",
    "The complete safety inspection could not be confirmed. Retry the same operation.",
  );
export function checkDeadline(deadline: number) {
  if (Date.now() >= deadline) throw incomplete();
}
export const organizationAction = (op: LifecycleOperation) =>
  op.kind.endsWith("ORGANIZATION") ||
  op.kind === "DEACTIVATE_ORGANIZATION_AND_LAST_MANAGER";
export function operationScopes(op: LifecycleOperation) {
  return organizationAction(op)
    ? [
        organizationScope(op.targetId),
        ...(op.managerId ? [userScope(op.managerId)] : []),
      ]
    : [
        userScope(op.targetId),
        ...(op.organizationId ? [organizationScope(op.organizationId)] : []),
      ];
}
export function dataReview(): never {
  throw new HttpError(
    409,
    "DATA_REVIEW_REQUIRED",
    "The records require operator review before a lifecycle change.",
  );
}
export async function targetUser(id: string) {
  const raw = await managementGet(managementPartition("MEMBER"), id);
  if (!raw) throw notFound();
  const member = managedMemberSchema.parse(raw);
  if (member.campaignId !== getEnvironment().CAMPAIGN_ID || member.SK !== id)
    throw notFound();
  const profile = await getProfileBySub(id);
  if (!profile || JSON.stringify(profile) !== JSON.stringify(member.profile))
    dataReview();
  return { member, profile };
}
export async function targetOrganization(id: string): Promise<Organization> {
  const raw = await managementGet(managementPartition("ORG"), id);
  if (!raw) throw notFound();
  const org = organizationSchema.parse(raw);
  if (
    org.campaignId !== getEnvironment().CAMPAIGN_ID ||
    org.id !== id ||
    org.PK !== managementPartition("ORG") ||
    org.SK !== id
  )
    throw notFound();
  return org;
}

// Query the base table, not a filtered page/summary/GSI. Empty pages still continue.
export async function lifecycleRows(
  domain: string,
  deadline: number,
): Promise<unknown[]> {
  const PK = `CAMP#${getEnvironment().CAMPAIGN_ID}#${domain}`;
  const rows: unknown[] = [];
  let cursor: Record<string, unknown> | undefined;
  let evaluated = 0;
  const seen = new Set<string>();
  do {
    checkDeadline(deadline);
    let page;
    try {
      page = await documentClient.send(
        new QueryCommand({
          TableName: getEnvironment().TABLE_NAME,
          KeyConditionExpression: "PK = :pk",
          ExpressionAttributeValues: { ":pk": PK },
          ConsistentRead: true,
          Limit: 50,
          ...(cursor ? { ExclusiveStartKey: cursor } : {}),
        }),
      );
    } catch (error) {
      throw databaseFailure(error, "Query");
    }
    const items = page.Items ?? [];
    const count = page.ScannedCount ?? items.length;
    if (!Number.isSafeInteger(count) || count < items.length)
      throw incomplete();
    evaluated += count;
    if (evaluated > 2000) throw incomplete();
    for (const row of items) {
      if (
        row.PK !== PK ||
        row.campaignId !== getEnvironment().CAMPAIGN_ID ||
        (domain === "ORG" && row.SK !== row.id)
      )
        dataReview();
      rows.push(row);
    }
    cursor = page.LastEvaluatedKey;
    if (cursor) {
      if (
        cursor.PK !== PK ||
        typeof cursor.SK !== "string" ||
        !cursor.SK ||
        evaluated >= 2000
      )
        throw incomplete();
      const key = JSON.stringify(cursor);
      if (seen.has(key)) throw incomplete();
      seen.add(key);
    }
  } while (cursor);
  checkDeadline(deadline);
  return rows;
}

export type Inspection = Awaited<ReturnType<typeof inspectLifecycle>>;
export async function inspectLifecycle(
  op: LifecycleOperation,
  deadline: number,
) {
  checkDeadline(deadline);
  // ALL revisions/coverage precede target rereads and every blocker query.
  const guards = await Promise.all(operationScopes(op).map(readGuard));
  const coverage = await readLifecycleCoverage();
  if (guards.some((guard) => guard.pendingOperationId !== op.SK))
    throw new HttpError(
      409,
      "MANAGEMENT_CONFLICT",
      "Operation ownership changed.",
    );
  const uid = organizationAction(op) ? op.managerId : op.targetId;
  const user = uid ? await targetUser(uid) : undefined;
  const orgId = organizationAction(op) ? op.targetId : op.organizationId;
  const org = orgId ? await targetOrganization(orgId) : undefined;
  if (user && (user.profile.role === "ADMIN" || user.profile.role === "DONOR"))
    dataReview();
  if (
    user &&
    user.profile.organizationId !==
      (organizationAction(op) ? org?.id : op.organizationId)
  )
    dataReview();
  if (
    user &&
    org &&
    org.type !== (user.profile.role === "CENTRE_MANAGER" ? "CENTRE" : "SHELTER")
  )
    dataReview();
  const blockers: LifecycleBlocker[] = [];
  const block = (code: LifecycleBlocker["code"], count = 1) => {
    if (count) blockers.push({ code, count });
  };
  const activating = op.kind.startsWith("ACTIVATE");
  const versionTarget = organizationAction(op) ? org : user?.profile;
  if (
    !versionTarget ||
    versionTarget.version !== op.expectedVersion ||
    versionTarget.active === activating ||
    (op.managerId && user?.profile.version !== op.expectedManagerVersion) ||
    (op.managerId && !user?.profile.active)
  )
    block("STALE_VERSION");

  const deliveries = (await lifecycleRows("DEL", deadline)).map((row) =>
    deliverySchema.parse(row),
  );
  const operations = (await lifecycleRows("MGMT", deadline)).map((row) =>
    managementOperationRecordSchema.parse(row),
  );
  const relevantDeliveries = deliveries.filter((d) =>
    org
      ? d.centreId === org.id || d.shelterId === org.id
      : d.volunteerId === uid,
  );
  // Activation of a manager may restore service at an active organization; it creates no obligations.
  const checkOrgObligations = !!org && !(op.kind === "ACTIVATE_USER");
  const obligationDeliveries = checkOrgObligations
    ? relevantDeliveries
    : deliveries.filter((d) => d.volunteerId === uid);
  block(
    "NONTERMINAL_DELIVERIES",
    obligationDeliveries.filter(
      (d) => !["VERIFIED", "CANCELLED"].includes(d.state),
    ).length,
  );
  block(
    "PENDING_DISCREPANCIES",
    obligationDeliveries.filter((d) => d.discrepancyStatus === "PENDING_REVIEW")
      .length,
  );
  const pending = operations.filter((other) => {
    if (other.SK === op.SK) return false;
    if ("intent" in other)
      return (
        other.stage !== "READY" &&
        ((org &&
          other.intent.role !== "VOLUNTEER" &&
          other.intent.organizationId === org.id) ||
          (uid && other.userId === uid))
      );
    return (
      !["SUCCEEDED", "BLOCKED"].includes(other.state) &&
      ((uid &&
        (other.targetId === uid ||
          other.managerId === uid ||
          other.userId === uid)) ||
        (org &&
          (other.organizationId === org.id ||
            (organizationAction(other) && other.targetId === org.id))))
    );
  });
  block("PENDING_PROVISIONING", pending.length);
  const managers: { member: ManagedMember; profile: UserProfile }[] = [];
  if (org) {
    const members = (await lifecycleRows("MEMBER", deadline)).map((row) =>
      managedMemberSchema.parse(row),
    );
    for (const member of members.filter(
      (m) => m.profile.organizationId === org.id,
    )) {
      checkDeadline(deadline);
      const current = await targetUser(member.SK);
      if (
        current.profile.role !==
        (org.type === "CENTRE" ? "CENTRE_MANAGER" : "SHELTER_MANAGER")
      )
        dataReview();
      if (current.profile.active) managers.push(current);
    }
    if (checkOrgObligations) {
      const donations = (await lifecycleRows("DONATION", deadline)).map((row) =>
        donationSchema.parse(row),
      );
      const inventory = (await lifecycleRows("INV", deadline)).map((row) =>
        inventorySchema.parse(row),
      );
      const requirements = (await lifecycleRows("REQ", deadline)).map((row) =>
        requirementSchema.parse(row),
      );
      const organizations = (await lifecycleRows("ORG", deadline)).map((row) =>
        organizationSchema.parse(row),
      );
      inspectOrganizationObligations(
        org,
        deliveries,
        donations,
        inventory,
        requirements,
        organizations,
        block,
      );
    }
    if (op.kind === "DEACTIVATE_ORGANIZATION")
      block("ACTIVE_MANAGERS", managers.length);
    if (
      op.kind === "DEACTIVATE_ORGANIZATION_AND_LAST_MANAGER" &&
      (managers.length !== 1 || managers[0]?.profile.userId !== op.managerId)
    )
      block("ACTIVE_MANAGERS");
    if (
      op.kind === "ACTIVATE_ORGANIZATION" &&
      (!org.publicAddress.trim() ||
        /\p{Cc}/u.test(org.publicAddress) ||
        !org.locationPrivacy ||
        !org.locationReviewedBy ||
        !org.locationReviewedAt ||
        (org.locationSource !== "MANUAL" && org.locationSource !== "MAPBOX"))
    )
      block("DATA_REVIEW_REQUIRED");
  }
  checkDeadline(deadline);
  return { guards, coverage, org, user, managers, blockers };
}

/** Shared read-only accounting validation; bootstrap ignores idle-only blockers. */
export function inspectOrganizationObligations(
  org: Organization,
  deliveries: ReturnType<typeof deliverySchema.parse>[],
  donations: ReturnType<typeof donationSchema.parse>[],
  inventory: ReturnType<typeof inventorySchema.parse>[],
  requirements: ReturnType<typeof requirementSchema.parse>[],
  organizations: Organization[],
  block: (code: LifecycleBlocker["code"], count?: number) => void,
) {
  const relevantDeliveries = deliveries.filter(
    (d) => d.centreId === org.id || d.shelterId === org.id,
  );
  for (const delivery of relevantDeliveries) {
    const requirement = requirements.find(
      (r) => r.id === delivery.requirementId,
    );
    if (
      !requirement ||
      requirement.shelterId !== delivery.shelterId ||
      requirement.category !== delivery.category ||
      !organizations.some(
        (o) => o.id === delivery.centreId && o.type === "CENTRE",
      ) ||
      !organizations.some(
        (o) => o.id === delivery.shelterId && o.type === "SHELTER",
      )
    )
      dataReview();
  }
  const sum = <T>(rows: T[], value: (row: T) => number) =>
    rows.reduce((total, row) => total + BigInt(value(row)), 0n);
  for (const req of requirements.filter(
    (r) =>
      r.shelterId === org.id ||
      relevantDeliveries.some((d) => d.requirementId === r.id),
  )) {
    const related = deliveries.filter((d) => d.requirementId === req.id);
    if (
      sum(
        related.filter((d) => !["VERIFIED", "CANCELLED"].includes(d.state)),
        (d) => d.quantity,
      ) !== BigInt(req.activeAllocatedQty) ||
      sum(
        related.filter((d) => d.state === "VERIFIED"),
        (d) => d.actualReceivedQty ?? d.quantity,
      ) !== BigInt(req.deliveredQty)
    )
      dataReview();
  }
  if (org.type === "CENTRE") {
    const rows = inventory.filter((i) => i.centreId === org.id);
    block("AVAILABLE_STOCK", rows.filter((i) => i.available > 0).length);
    block("RESERVED_STOCK", rows.filter((i) => i.reserved > 0).length);
    block("IN_TRANSIT_STOCK", rows.filter((i) => i.inTransit > 0).length);
    block("UNACCOUNTED_STOCK", rows.filter((i) => i.unaccountedQty > 0).length);
    block(
      "PENDING_PLEDGES",
      donations.filter((d) => d.centreId === org.id && d.status === "PLEDGED")
        .length,
    );
    for (const category of ["BLANKET", "JACKET", "SWEATER", "SOCKS"]) {
      const row = rows.find((i) => i.category === category);
      const related = relevantDeliveries.filter((d) => d.category === category);
      const received = sum(
        donations.filter(
          (d) =>
            d.centreId === org.id &&
            d.category === category &&
            d.status === "RECEIVED",
        ),
        (d) => d.receivedQty,
      );
      const reserved = sum(
        related.filter((d) => ["AVAILABLE", "ASSIGNED"].includes(d.state)),
        (d) => d.quantity,
      );
      const transit = sum(
        related.filter((d) =>
          ["IN_TRANSIT", "AWAITING_VERIFICATION"].includes(d.state),
        ),
        (d) => d.quantity,
      );
      const verified = related.filter((d) => d.state === "VERIFIED");
      const delivered = sum(verified, (d) => d.actualReceivedQty ?? d.quantity);
      const missing = sum(
        verified.filter((d) => d.discrepancyStatus === "PENDING_REVIEW"),
        (d) => d.missingQty ?? 0,
      );
      const written = sum(
        verified.filter((d) => d.discrepancyStatus === "RESOLVED"),
        (d) => d.missingQty ?? 0,
      );
      if (
        [received, reserved, transit, delivered, missing, written].some(
          (v, index) =>
            v !==
            BigInt(
              row
                ? [
                    row.receivedTotal,
                    row.reserved,
                    row.inTransit,
                    row.deliveredTotal,
                    row.unaccountedQty,
                    row.writtenOffTotal,
                  ][index]!
                : 0,
            ),
        )
      )
        dataReview();
    }
  } else {
    block(
      "OPEN_REQUIREMENTS",
      requirements.filter(
        (r) =>
          r.shelterId === org.id &&
          (r.activeAllocatedQty > 0 ||
            (["OPEN", "PARTIALLY_FULFILLED"].includes(r.status) &&
              r.requestedQty > r.deliveredQty)),
      ).length,
    );
  }
}
