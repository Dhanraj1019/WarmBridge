import { z } from "zod";
import { userProfileSchema } from "../../src/schemas/profile.js";
import { organizationSchema } from "../../src/schemas/organization.js";
import { donationSchema } from "../../src/schemas/donation.js";
import { inventorySchema } from "../../src/schemas/inventory.js";
import { requirementSchema } from "../../src/schemas/requirement.js";
import { deliverySchema } from "../../src/schemas/delivery.js";
import {
  managedMemberSchema,
  lifecycleGuardSchema,
  lifecycleCoverageSchema,
} from "../../src/schemas/lifecycle.js";
import { managementOperationRecordSchema } from "../../src/schemas/management.js";
import { inspectOrganizationObligations } from "../../src/services/lifecycle-inspection.service.js";
import { auditSchema } from "../../src/repositories/audit.repository.js";
import {
  targetSchema,
  snapshotSchema,
  text,
  digestSchema,
  type Item,
  type Snapshot,
  type Port,
  type Tx,
  hash,
  same,
  requireSafe,
  keyOf,
  lifePartition,
  opPartition,
  newId,
  attest,
  put,
  check,
  audit,
  validateTransaction,
} from "./contracts.js";

const bindingSchema = z.strictObject({
  sub: text,
  username: text,
  userPoolId: text,
  reviewReference: z.uuid(),
});
export const reviewSchema = z.strictObject({
  bindings: z.array(bindingSchema).max(2000),
  exclusions: z
    .array(
      z.strictObject({ sub: text, reason: z.string().trim().min(5).max(500) }),
    )
    .max(10000),
});
export const manifestSchema = z.strictObject({
  format: z.literal(1),
  id: z.uuid(),
  target: targetSchema,
  createdAt: z.iso.datetime(),
  review: reviewSchema,
  source: snapshotSchema,
  sourceHash: digestSchema,
  plannedChanges: z
    .array(
      z.strictObject({
        PK: text,
        SK: text,
        classification: z.enum([
          "ALREADY_COMPATIBLE",
          "MISSING_MEMBER_REVIEWED_LEGACY",
          "RESTORE_PROVISIONED_MEMBER",
          "REVIEWED_LEGACY_LINK",
          "INITIALIZE_GUARD",
          "PRESERVE_GUARD",
        ]),
        after: z.record(z.string(), z.unknown()),
      }),
    )
    .optional(),
});
export type Manifest = z.infer<typeof manifestSchema>;
const managed = (r: Item) =>
  ["CENTRE_MANAGER", "SHELTER_MANAGER", "VOLUNTEER"].includes(String(r.role));
function sourceRows(s: Snapshot) {
  const prefix = `CAMP#${s.target.campaignId}#`;
  return s.records
    .filter(
      (r) =>
        r.campaignId === s.target.campaignId &&
        ((r.SK === "PROFILE" && managed(r)) ||
          ["ORG", "MGMT", "DONATION", "INV", "REQ", "DEL"].some(
            (p) => r.PK === prefix + p,
          )),
    )
    .sort((a, b) => keyOf(a).localeCompare(keyOf(b)));
}
export function sourceHash(s: Snapshot) {
  return hash({
    records: sourceRows(s),
    identities: [...s.identities].sort((a, b) => a.sub.localeCompare(b.sub)),
  });
}
export function inventory(raw: unknown, rawReview: unknown) {
  const s = snapshotSchema.parse(raw),
    review = reviewSchema.parse(rawReview),
    t = s.target,
    prefix = `CAMP#${t.campaignId}#`;
  requireSafe(
    new Set(s.records.map(keyOf)).size === s.records.length,
    "DUPLICATE_KEYS",
  );
  requireSafe(
    new Set(s.identities.map((i) => i.sub)).size === s.identities.length &&
      new Set(s.identities.map((i) => i.username)).size === s.identities.length,
    "DUPLICATE_IDENTITIES",
  );
  requireSafe(
    new Set(review.bindings.map((b) => b.sub)).size ===
      review.bindings.length &&
      new Set(review.exclusions.map((e) => e.sub)).size ===
        review.exclusions.length,
    "DUPLICATE_REVIEW",
  );
  const rows = (domain: string) => {
    const found = s.records.filter((r) => r.PK === prefix + domain);
    requireSafe(found.length <= 2000, "DOMAIN_TOO_LARGE");
    return found;
  };
  // Discover profiles independently of MEMBER, including malformed privileged rows.
  const allProfiles = s.records
    .filter((r) => r.SK === "PROFILE" || r.entityType === "PROFILE")
    .map((r) => {
      const p = userProfileSchema.parse(r);
      requireSafe(p.PK === `USER#${p.userId}`, "PROFILE_KEYS");
      return p;
    });
  const profiles = allProfiles.filter(
    (p) => p.campaignId === t.campaignId && managed(p),
  );
  const organizations = rows("ORG").map((r) => organizationSchema.parse(r));
  const members = rows("MEMBER").map((r) => managedMemberSchema.parse(r));
  const operations = rows("MGMT").map((r) =>
    managementOperationRecordSchema.parse(r),
  );
  for (const op of operations)
    requireSafe(
      "intent" in op
        ? op.stage === "READY"
        : ["SUCCEEDED", "BLOCKED"].includes(op.state),
      "PENDING_PROVIDER_OR_MANAGEMENT_OPERATION",
    );
  for (const member of members)
    if (member.invitationOperationId) {
      const invitation = operations.find(
        (op) => op.SK === member.invitationOperationId,
      );
      requireSafe(
        invitation &&
          "intent" in invitation &&
          invitation.kind === "RESEND_INVITATION" &&
          invitation.userId === member.SK &&
          invitation.stage === "READY",
        "INVITATION_REFERENCE_REQUIRES_REVIEW",
      );
    }
  for (const r of [...organizations, ...members, ...operations])
    requireSafe(r.campaignId === t.campaignId, "CROSS_CAMPAIGN_RECORD");
  const donations = rows("DONATION").map((r) => donationSchema.parse(r));
  const stocks = rows("INV").map((r) => inventorySchema.parse(r));
  const requirements = rows("REQ").map((r) => requirementSchema.parse(r));
  const deliveries = rows("DEL").map((r) => deliverySchema.parse(r));
  for (const r of [...donations, ...stocks, ...requirements, ...deliveries])
    requireSafe(r.campaignId === t.campaignId, "CROSS_CAMPAIGN_RECORD");
  const orgExists = (id: string, type: string) =>
    organizations.some((o) => o.id === id && o.type === type);
  for (const d of donations)
    requireSafe(
      orgExists(d.centreId, "CENTRE") && d.SK === d.id,
      "DONATION_REFERENCE",
    );
  for (const i of stocks)
    requireSafe(
      orgExists(i.centreId, "CENTRE") && i.SK === `${i.centreId}#${i.category}`,
      "INVENTORY_REFERENCE",
    );
  for (const r of requirements)
    requireSafe(
      orgExists(r.shelterId, "SHELTER") && r.SK === r.id,
      "REQUIREMENT_REFERENCE",
    );
  for (const d of deliveries)
    requireSafe(
      d.SK === d.id &&
        (!d.volunteerId ||
          profiles.some(
            (p) => p.userId === d.volunteerId && p.role === "VOLUNTEER",
          )),
      "DELIVERY_ASSIGNEE",
    );
  for (const o of organizations)
    inspectOrganizationObligations(
      o,
      deliveries,
      donations,
      stocks,
      requirements,
      organizations,
      () => {},
    );
  for (const m of members)
    requireSafe(
      profiles.some((p) => p.userId === m.SK && same(p, m.profile)),
      "MEMBER_PROFILE_CONFLICT",
    );
  const desiredMembers: Item[] = [];
  for (const p of profiles) {
    if (p.role !== "VOLUNTEER")
      requireSafe(
        orgExists(
          p.organizationId!,
          p.role === "CENTRE_MANAGER" ? "CENTRE" : "SHELTER",
        ),
        "MANAGER_ASSOCIATION",
      );
    const m = members.find((m) => m.SK === p.userId);
    const binding = review.bindings.find((b) => b.sub === p.userId);
    requireSafe(
      binding && binding.userPoolId === t.poolId,
      "IDENTITY_REVIEW_MISSING",
    );
    const identity = s.identities.find((i) => i.sub === p.userId);
    requireSafe(
      identity && identity.username === binding.username,
      "IDENTITY_LINKAGE_CONFLICT",
    );
    requireSafe(
      !p.active || identity.enabled,
      "ACTIVE_PROFILE_PROVIDER_DISABLED",
    );
    if (m && "operationId" in m) {
      const op = operations.find((o) => o.SK === m.operationId);
      requireSafe(
        op &&
          "intent" in op &&
          op.kind !== "RESEND_INVITATION" &&
          op.stage === "READY" &&
          op.userId === p.userId &&
          op.username === identity.username &&
          op.intent.role === p.role &&
          (op.intent.role === "VOLUNTEER" ||
            op.intent.organizationId === p.organizationId),
        "PROVISIONING_PROVENANCE",
      );
      desiredMembers.push(m);
    } else if (m) {
      requireSafe(
        m.provenance.kind === "REVIEWED_LEGACY" &&
          (!m.provenance.identity ||
            same(m.provenance.identity, {
              sub: p.userId,
              username: binding.username,
              userPoolId: t.poolId,
            })),
        "LEGACY_PROVENANCE_CONFLICT",
      );
      desiredMembers.push(
        managedMemberSchema.parse({
          ...m,
          provenance: {
            ...m.provenance,
            identity: {
              sub: p.userId,
              username: binding.username,
              userPoolId: t.poolId,
            },
          },
        }),
      );
    } else {
      const sources = operations.filter(
        (o) =>
          "intent" in o &&
          o.kind !== "RESEND_INVITATION" &&
          o.userId === p.userId,
      );
      requireSafe(sources.length <= 1, "AMBIGUOUS_PROVISIONING_SOURCE");
      const source = sources[0];
      if (source && "intent" in source) {
        requireSafe(
          source.username === identity.username &&
            source.intent.role === p.role &&
            (source.intent.role === "VOLUNTEER" ||
              source.intent.organizationId === p.organizationId),
          "PROVISIONING_PROVENANCE",
        );
        desiredMembers.push(
          managedMemberSchema.parse({
            PK: prefix + "MEMBER",
            SK: p.userId,
            entityType: "MEMBER",
            campaignId: t.campaignId,
            profile: p,
            operationId: source.SK,
          }),
        );
      } else
        desiredMembers.push(
          managedMemberSchema.parse({
            PK: prefix + "MEMBER",
            SK: p.userId,
            entityType: "MEMBER",
            campaignId: t.campaignId,
            profile: p,
            provenance: {
              kind: "REVIEWED_LEGACY",
              reconciliationReference: binding.reviewReference,
              reviewedAt: s.capturedAt,
              identity: {
                sub: p.userId,
                username: binding.username,
                userPoolId: t.poolId,
              },
            },
          }),
        );
    }
  }
  requireSafe(
    review.bindings.every((b) => profiles.some((p) => p.userId === b.sub)),
    "UNUSED_IDENTITY_BINDING",
  );
  for (const i of s.identities) {
    if (profiles.some((p) => p.userId === i.sub)) {
      requireSafe(
        !review.exclusions.some((e) => e.sub === i.sub),
        "MANAGED_ACCOUNT_EXCLUDED",
      );
      continue;
    }
    requireSafe(
      allProfiles.some(
        (p) => p.userId === i.sub && ["DONOR", "ADMIN"].includes(p.role),
      ) || review.exclusions.some((e) => e.sub === i.sub),
      "UNREVIEWED_UNLINKED_IDENTITY",
    );
  }
  requireSafe(
    review.exclusions.every((e) => s.identities.some((i) => i.sub === e.sub)),
    "UNUSED_EXCLUSION",
  );
  const guards = rows("LIFECYCLE")
    .filter((r) => r.entityType !== "LIFECYCLE_COVERAGE")
    .map((r) => lifecycleGuardSchema.parse(r));
  for (const g of guards)
    requireSafe(
      !g.pendingOperationId && g.revision < Number.MAX_SAFE_INTEGER,
      "BOUND_OR_EXHAUSTED_GUARD",
    );
  const coverageRaw = rows("LIFECYCLE").find((r) => r.SK === "COVERAGE");
  const coverage = coverageRaw
    ? lifecycleCoverageSchema.parse(coverageRaw)
    : undefined;
  const scopes = [
    ...organizations.map((o) => ({
      targetType: "ORGANIZATION" as const,
      targetId: o.id,
      source: o,
    })),
    ...profiles.map((p) => ({
      targetType: "USER" as const,
      targetId: p.userId,
      source: p,
    })),
  ];
  requireSafe(
    guards.every((g) =>
      scopes.some(
        (sc) => sc.targetId === g.targetId && sc.targetType === g.targetType,
      ),
    ),
    "ORPHAN_GUARD",
  );
  return {
    snapshot: s,
    review,
    profiles,
    organizations,
    desiredMembers,
    guards,
    coverage,
    scopes,
  };
}
export function planBootstrap(snapshot: unknown, review: unknown): Manifest {
  const parsed = inventory(snapshot, review);
  return manifestSchema.parse({
    format: 1,
    id: newId(),
    target: parsed.snapshot.target,
    createdAt: parsed.snapshot.capturedAt,
    review: parsed.review,
    source: parsed.snapshot,
    sourceHash: sourceHash(parsed.snapshot),
    plannedChanges: plannedChanges(parsed),
  });
}
function plannedChanges(parsed: ReturnType<typeof inventory>) {
  return [
    ...parsed.desiredMembers.map((after) => {
      const before = parsed.snapshot.records.find(
        (r) => r.PK === after.PK && r.SK === after.SK,
      );
      return {
        PK: after.PK,
        SK: after.SK,
        classification: before
          ? same(before, after)
            ? "ALREADY_COMPATIBLE"
            : "REVIEWED_LEGACY_LINK"
          : "operationId" in after
            ? "RESTORE_PROVISIONED_MEMBER"
            : "MISSING_MEMBER_REVIEWED_LEGACY",
        after,
      };
    }),
    ...parsed.scopes.map((scope) => {
      const existing = parsed.guards.find(
        (g) =>
          g.targetType === scope.targetType && g.targetId === scope.targetId,
      );
      const after = existing ?? {
        PK: lifePartition(parsed.snapshot.target),
        SK: `${scope.targetType === "USER" ? "USER" : "ORG"}#${scope.targetId}`,
        entityType: "LIFECYCLE_GUARD",
        campaignId: parsed.snapshot.target.campaignId,
        targetType: scope.targetType,
        targetId: scope.targetId,
        protocol: 1,
        revision: 1,
        updatedAt: parsed.snapshot.capturedAt,
      };
      return {
        PK: after.PK,
        SK: after.SK,
        classification: existing ? "PRESERVE_GUARD" : "INITIALIZE_GUARD",
        after,
      };
    }),
  ];
}
export function validateManifest(raw: unknown) {
  const m = manifestSchema.parse(raw);
  const planned = inventory(m.source, m.review);
  requireSafe(
    !m.plannedChanges || same(m.plannedChanges, plannedChanges(planned)),
    "MANIFEST_PLAN_CHANGED",
  );
  requireSafe(
    same(m.target, m.source.target) &&
      m.createdAt === m.source.capturedAt &&
      m.sourceHash === sourceHash(m.source),
    "MANIFEST_SOURCE_CHANGED",
  );
  return {
    manifest: m,
    planned,
    digest: hash(m),
  };
}
/** Read-only verification; never repairs records or certifies coverage. */
export async function verifyBootstrap(raw: unknown, port: Port) {
  const { manifest: m, planned, digest } = validateManifest(raw);
  await port.inspect(m.target);
  const snapshot = await port.snapshot(m.target),
    current = inventory(snapshot, m.review);
  requireSafe(sourceHash(snapshot) === m.sourceHash, "SOURCE_CHANGED");
  requireSafe(
    current.coverage?.state === "VERIFIED" &&
      current.coverage.reconciliationReference === m.id,
    "CERTIFICATE_NOT_CONFIRMED",
  );
  requireSafe(
    current.guards.length === planned.scopes.length &&
      current.desiredMembers.every((member) =>
        snapshot.records.some((r) => same(r, member)),
      ),
    "INCOMPLETE_COVERAGE",
  );
  for (const scope of planned.scopes) {
    const guard = current.guards.find(
      (g) => g.targetType === scope.targetType && g.targetId === scope.targetId,
    );
    const original = planned.guards.find(
      (g) => g.targetType === scope.targetType && g.targetId === scope.targetId,
    );
    requireSafe(
      guard &&
        (original
          ? same(guard, original)
          : guard.revision === 1 && guard.updatedAt === m.createdAt),
      "GUARD_CHANGED",
    );
  }
  for (const step of [
    "BEGIN",
    ...planned.scopes.map((_, i) => `SCOPE-${i}`),
    "CERTIFY",
  ]) {
    const checkpoint = await port.get(m.target, {
      PK: opPartition(m.target),
      SK: `${m.id}#${step}`,
    });
    requireSafe(
      checkpoint?.manifestHash === digest &&
        checkpoint.reference === m.id &&
        checkpoint.step === step,
      "CHECKPOINT_CONFLICT",
    );
  }
  return {
    mode: "VERIFIED_READ_ONLY",
    manifestHash: digest,
    guards: current.guards.length,
    members: current.desiredMembers.length,
  };
}
export async function applyBootstrap(
  raw: unknown,
  port: Port,
  approval?: unknown,
) {
  const { manifest: m, planned, digest } = validateManifest(raw);
  if (approval === undefined)
    return {
      mode: "DRY_RUN",
      manifestHash: digest,
      guards: planned.scopes.length,
      members: planned.desiredMembers.length,
    };
  const fresh = async () => {
    const e = await attest(port, approval, m.target, digest);
    requireSafe(
      e.revisionMode === "DISABLED",
      "BOOTSTRAP_REQUIRES_DARK_MAINTENANCE",
    );
    const s = await port.snapshot(m.target);
    requireSafe(
      same(s.target, m.target) && sourceHash(s) === m.sourceHash,
      "SOURCE_CHANGED",
    );
    return { e, data: inventory(s, m.review) };
  };
  await fresh();
  const t = m.target,
    coverageKey = { PK: lifePartition(t), SK: "COVERAGE" };
  const journalKey = (step: string) => ({
    PK: opPartition(t),
    SK: `${m.id}#${step}`,
  });
  const commit = async (
    step: string,
    writes: Tx[],
    e: Awaited<ReturnType<typeof attest>>,
    action: "LIFECYCLE_BOOTSTRAP_APPLIED" | "LIFECYCLE_COVERAGE_CERTIFIED",
  ) => {
    const proof = {
      ...journalKey(step),
      entityType: "OPERATOR_CHECKPOINT",
      manifestHash: digest,
      reference: m.id,
      step,
    };
    const done = await port.get(t, journalKey(step));
    if (done) {
      requireSafe(same(done, proof), "CHECKPOINT_CONFLICT");
      return;
    }
    const event = audit(
      t,
      m.id,
      step,
      digest,
      e.operatorArn,
      m.createdAt,
      action,
    );
    auditSchema.parse(event);
    const items = [...writes, put(t, proof), put(t, event)];
    validateTransaction(items);
    try {
      await port.transact(
        t,
        items,
        hash([digest, step, e.operatorArn]).slice(0, 36),
      );
    } catch {
      requireSafe(
        same(await port.get(t, journalKey(step)), proof),
        "BATCH_NOT_CONFIRMED",
      );
    }
    await port.pause();
  };
  let state = await fresh();
  const before = state.data.coverage;
  requireSafe(
    !planned.coverage ||
      planned.coverage.version <= Number.MAX_SAFE_INTEGER - 2,
    "COVERAGE_VERSION_EXHAUSTED",
  );
  const certified =
    before?.state === "VERIFIED" && before.reconciliationReference === m.id;
  const reviewCoverage = lifecycleCoverageSchema.parse({
    ...coverageKey,
    entityType: "LIFECYCLE_COVERAGE",
    campaignId: t.campaignId,
    protocol: 1,
    version:
      planned.coverage?.version !== undefined
        ? planned.coverage.version + 1
        : 1,
    state: "REQUIRES_REVIEW",
    reviewedAt: m.createdAt,
    reconciliationReference: m.id,
  });
  if (!certified) {
    requireSafe(
      !before || same(before, planned.coverage) || same(before, reviewCoverage),
      "COVERAGE_CONFLICT",
    );
    await commit(
      "BEGIN",
      same(before, reviewCoverage)
        ? [check(t, reviewCoverage)]
        : [put(t, reviewCoverage, before)],
      state.e,
      "LIFECYCLE_BOOTSTRAP_APPLIED",
    );
  }
  for (const [index, sc] of planned.scopes.entries()) {
    state = await fresh();
    const expectedCoverage = certified ? before! : reviewCoverage;
    requireSafe(
      same(state.data.coverage, expectedCoverage),
      "COVERAGE_CHANGED",
    );
    const name = `${sc.targetType === "USER" ? "USER" : "ORG"}#${sc.targetId}`;
    const old = planned.guards.find((g) => g.SK === name);
    const desired =
      old ??
      lifecycleGuardSchema.parse({
        PK: lifePartition(t),
        SK: name,
        entityType: "LIFECYCLE_GUARD",
        campaignId: t.campaignId,
        targetType: sc.targetType,
        targetId: sc.targetId,
        protocol: 1,
        revision: 1,
        updatedAt: m.createdAt,
      });
    const current = state.data.guards.find((g) => g.SK === name);
    requireSafe(!old || current, "EXISTING_GUARD_REMOVED");
    requireSafe(!current || same(current, desired), "GUARD_CHANGED");
    const items: Tx[] = [
      check(t, expectedCoverage),
      check(t, sc.source),
      current ? check(t, current) : put(t, desired),
    ];
    if (sc.targetType === "USER") {
      const member = planned.desiredMembers.find(
        (row) => row.SK === sc.targetId,
      )!;
      const memberBefore = m.source.records.find(
        (r) => r.PK === member.PK && r.SK === member.SK,
      );
      const actual = state.data.snapshot.records.find(
        (r) => r.PK === member.PK && r.SK === member.SK,
      );
      requireSafe(
        same(actual, memberBefore) || same(actual, member),
        "MEMBER_CHANGED",
      );
      items.push(
        same(actual, member) ? check(t, member) : put(t, member, actual),
      );
      const profile = sc.source;
      if (profile.organizationId)
        items.push(
          check(
            t,
            planned.organizations.find((o) => o.id === profile.organizationId)!,
          ),
        );
    }
    await commit(
      `SCOPE-${index}`,
      items,
      state.e,
      "LIFECYCLE_BOOTSTRAP_APPLIED",
    );
  }
  state = await fresh();
  requireSafe(
    state.data.guards.length === planned.scopes.length &&
      state.data.desiredMembers.every((member) =>
        state.data.snapshot.records.some((r) => same(r, member)),
      ),
    "INCOMPLETE_COVERAGE",
  );
  for (const sc of planned.scopes)
    requireSafe(
      state.data.guards.some(
        (g) => g.targetType === sc.targetType && g.targetId === sc.targetId,
      ),
      "MISSING_GUARD",
    );
  for (const g of state.data.guards) {
    const old = planned.guards.find((x) => x.SK === g.SK);
    requireSafe(
      old
        ? same(g, old)
        : g.revision === 1 &&
            g.updatedAt === m.createdAt &&
            !g.pendingOperationId,
      "FINAL_GUARD_CHANGED",
    );
  }
  if (!certified) {
    requireSafe(same(state.data.coverage, reviewCoverage), "COVERAGE_CHANGED");
    const final = lifecycleCoverageSchema.parse({
      ...reviewCoverage,
      version: reviewCoverage.version + 1,
      state: "VERIFIED",
    });
    await commit(
      "CERTIFY",
      [put(t, final, reviewCoverage)],
      state.e,
      "LIFECYCLE_COVERAGE_CERTIFIED",
    );
  } else {
    requireSafe(
      await port.get(t, journalKey("CERTIFY")),
      "UNCHECKPOINTED_CERTIFICATE",
    );
  }
  const final = await port.get(t, coverageKey);
  requireSafe(
    final?.state === "VERIFIED" && final.reconciliationReference === m.id,
    "CERTIFICATE_NOT_CONFIRMED",
  );
  return {
    mode: "APPLIED",
    manifestHash: digest,
    guards: planned.scopes.length,
    members: planned.desiredMembers.length,
  };
}
