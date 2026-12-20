# WarmBridge — DynamoDB Database Schema & Transaction Design

### Milestone 13.2.1 — permanent location provenance (local, provider disabled)

No new table/index or capacity changes. Existing ORGANIZATION keys remain `CAMP#campaign#ORG / id`. Optional `locationSource` now accepts MAPBOX in addition to MANUAL; MAPBOX requires PUBLIC classification, paired valid coordinates and strict `geocodingProvenance: { provider: MAPBOX, permanent: true, method: SEARCH|MAP_MARKER, featureId, resolvedAt }`. Provenance is forbidden for other sources. Legacy missing fields remain valid. Name-only writes preserve location and provenance. Explicit manual replacement clears old Mapbox provenance. The legacy coordinate-only operator tool refuses Mapbox-sourced records so it cannot retain false provenance after a rewrite; use the administrator form for those records.

New records share `CAMP#campaign#GEO`. `GEOCODING_QUOTA` keys identify temporary/permanent actor-minute and campaign-day buckets; version/count replacement is conditional and atomic with actor authorization and dispatch reservation. Quota records expire after two days; expiry is housekeeping, never authorization. Fixed allowances are 30 temporary/5 permanent attempts per actor-minute and 100 temporary/10 permanent attempts per campaign-day. Contended reservation fails closed; no unbounded scan or in-memory-only quota.

`GEOCODING_OPERATION / OP-<request fingerprint>` binds actor, campaign and ticket/context fingerprint. DISPATCHING is durably reserved before outbound permanent traffic; it stores no temporary address, coordinates, feature reference or ticket. RESOLVED adds only validated permanent data. COMMITTED adds organization ID/version and submission hash. The RESOLVED-to-COMMITTED conditional replacement shares the organization/audit/idempotency transaction, preventing duplicate organization creation or permanent-result consumption. Operation records have no TTL that could permit a second paid dispatch after uncertain outcomes. Audits add LOCATION_RESOLUTION_RESERVED and LOCATION_RESOLUTION_COMPLETED with existing minimal management metadata, without addresses, credentials or raw provider messages.

These operational GEO transactions do not alter inventory or lifecycle calculations. Final organization transactions retain existing actor/epoch, expected-version and scoped guard behavior. Scoped enforcement and lifecycle actions are not enabled by this addition.

**Version:** 1.1 (modular documentation)  
**Date:** 17 December 2026 (IST)  
**Project:** WarmBridge — Blanket Run (PS-05), WeMakeDevs × AWS Winter Hacks  
**Scope:** Authoritative physical keys, logical fields, data invariants, transactional mutations, idempotency, query patterns and audit.  
**Status:** Implementation specification; no infrastructure or endpoints have been deployed or tested by these documents.

This document is part of a four-file technical specification, split from the original backend v1.0. The approved AWS serverless decisions and four-day MVP remain unchanged. Each document owns its stated scope; update the corresponding authoritative specification and linked consumers together when a contract changes.

### Milestone 13.2 invitation and operator additions (local implementation)

No table, index, capacity limit or existing resource ID changes. All additions use the existing table and strict backward-compatible readers.

| Record / physical key | Addition and invariant |
| --- | --- |
| MEMBER: CAMP#campaign#MEMBER / userId | Optional invitationOperationId UUID points to the latest RESEND_INVITATION operation; original operationId or reviewed legacy provenance remains unchanged. The complete profile snapshot remains equal to authoritative USER#userId / PROFILE. A profile-version plus prior-invitation CAS serializes competing sends even before guard enforcement. Completed references are retained; pending/unknown references prevent another operation. |
| MANAGEMENT_OPERATION: CAMP#campaign#MGMT / UUID | Existing provisioning shape accepts kind RESEND_INVITATION with required intentVersion, canonical username and userId; restricted stages RESERVED, INVITE_REQUESTED, READY, REQUIRES_REVIEW. intent retains validated managed-role intent; credentials/passwords/provider bodies are never stored. Original absent/PROVISION_USER kind remains valid. A resend is never accepted as original account provisioning provenance. |
| LIFECYCLE_GUARD: CAMP#campaign#LIFECYCLE / USER#id or ORG#id | ENFORCED resend atomically claims, advances and finally releases only its own pendingOperationId. Revision is monotonic and each transition uses CAS. Managers include both organization and user scopes; volunteers include their user scope. Missing/malformed/conflicting guards fail closed. No guard is created by resend while mode is DISABLED. |
| AUDIT: CAMP#campaign#AUDIT / timestamp#UUID | INVITATION_RESEND_RESERVED and INVITATION_RESEND_ADVANCED with strict management metadata: operationId, kind, stage, targetId, expectedVersion and operation version. No email, password, token or raw provider exception. |
| OPERATOR_CHECKPOINT: CAMP#campaign#OPS / manifestUUID#step | Existing conditional bootstrap/recovery journal: immutable manifestHash, reference and step, atomic with effects/audit. No TTL unlock; duplicate/lost-ack runs re-read checkpoints and resulting state. Runtime roles do not gain OPS/Scan privileges. |

Each resend reservation/transition has 5 base transactional items (actor, operation, MEMBER exclusion, PROFILE check, audit); reservation additionally persists the existing idempotency record. Managers add one organization check. ENFORCED mode adds one user guard and, for managers, one organization guard: reservation 7 volunteer / 9 manager items, each dispatch/result transition 6 volunteer / 8 manager items. Thus a normal three-transaction send is 19 / 25 items in ENFORCED mode, excluding retries and strong preflight reads. DynamoDB transactional writes charge twice ordinary write units per rounded item size; checks add transactional read demand. Table caps remain unchanged at 100 read / 50 write request units; invitation volume and large operation/profile records must be measured during isolated certification.

Bootstrap manifests now include optional explicit plannedChanges, recomputed during validation; older complete manifests remain readable. New independent read-only verification checks all scope checkpoints, exact preserved/new guards and MEMBER coverage against the reviewed source and existing VERIFIED certificate. It never creates or repairs coverage. Pending resend operations or dangling invitation references block bootstrap certification.

Receipt-backed provisioning recovery also supports managed resends: exact original or reviewed legacy identity, operation/version, active PROFILE/MEMBER, organization, provider observations and bound guard conditions. INVITE_CONFIRMED advances only the operation to READY and releases its own guards; independently proved INVITE_NOT_EXECUTED returns to RESERVED while retaining exclusion. Profile state, cutoffs and epochs are unchanged. Separate operator approval, writer exclusion and drained provider dispatch are mandatory; matching email/status or elapsed time cannot authorize recovery.

### Companion documents

- [BACKEND_TECH_STACK.md](BACKEND_TECH_STACK.md) — Backend tooling, project organization, AWS infrastructure, security implementation, development, deployment, tests and cost governance.
- [SYSTEM_ARCHITECTURE.md](SYSTEM_ARCHITECTURE.md) — Product scope, cloud architecture, domain lifecycle, matching policy, dynamic requirement behavior and cross-service responsibilities.
- [API_SPECIFICATION.md](API_SPECIFICATION.md) — Authoritative REST-style routes, authentication, authorization, validation, request/response DTOs, frontend integration and error conventions.
- [FRONTEND_TECH_STACK.md](FRONTEND_TECH_STACK.md) — React/Vite stack, RTK Query and frontend development.
- [WarmBridge_UI_UX_Guidelines.md](WarmBridge_UI_UX_Guidelines.md) — Approved visual and interaction design.

---

## 1. Physical table, logical entities, quantities and access patterns

Use a single DynamoDB Standard on-demand table for the MVP, with generic string partition key `PK` and sort key `SK`. Use type-and-campaign partitions because the app has one small demo campaign, not a large multi-tenant workload. This minimizes infrastructure and supports strongly consistent campaign queries. It is a deliberate bounded-MVP design, not an unlimited-scale access pattern.

Every campaign entity has `campaignId`, a server-defined identity (UUID for new records or composite key for inventory), ISO-8601 UTC timestamps, and an integer `version` on mutable records. IDs contain no PII. Quantities are positive integers and one record represents one category. Dates are rendered in IST by the frontend. Use one category unit dictionary across frontend/backend:

| Category | Unit |
|---|---|
| BLANKET | blanket |
| JACKET | jacket |
| SWEATER | sweater |
| SOCKS | pair |

Defer fractional weights, money, sizing and condition-specific matching. Record item condition on donation, accept only usable items (NEW or GOOD), reject unusable stock.

### Physical table keys and access patterns

| Entity | PK | SK | Key data |
|---|---|---|---|
| Profile | USER#sub | PROFILE | Role, organization, campaign, active |
| Organization | CAMP#campaignId#ORG | organizationId | Type CENTRE/SHELTER, name, public address, coordinates, active |
| Donation | CAMP#campaignId#DONATION | donationId | origin, donorId if pledged, centreId, category, pledgedQty, receivedQty, condition, status |
| Inventory | CAMP#campaignId#INV | centreId#category | receivedTotal, available, reserved, inTransit, deliveredTotal, unaccountedQty, writtenOffTotal, version |
| Requirement | CAMP#campaignId#REQ | requirementId | shelterId, category, requestedQty, activeAllocatedQty, deliveredQty, urgency, status, version |
| Allocation / delivery | CAMP#campaignId#DEL | deliveryId | centreId, shelterId, requirementId, category, quantity, volunteerId, state, versions, timeline timestamps |
| Audit event | CAMP#campaignId#AUDIT | occurredAt#uuid | actorId, action, entityId, quantity delta, requestId |
| Idempotency | IDEMP#sub | routeHash#key | campaign/route-scoped request hash, response summary, createdAt, expiresAt (epoch seconds) |

Use the authenticated campaign ID to construct keys, not arbitrary client PK values. IDs are generated with `crypto.randomUUID()`. Seed stock records with zero counters for each centre/category. Do not change entity key fields with PATCH. Store one combined allocation/delivery record to avoid an extra synchronization problem; allocation confirmation creates a claimable task.

For P0, query the appropriate partition with optional server-side scope filter (donorId, centreId, shelterId, volunteerId, status) and `LastEvaluatedKey`; use GetItem by exact key for details and authorization. Strong consistent reads for business decisions. Filters apply *after* DynamoDB reads, so they do not reduce read consumption; continue paging correctly even if a page filters to zero items. Return only authorized projections via DTOs. No unbounded scans. Because the small MVP campaign is bounded, no GSI is required initially. Target at most 2,000 records per domain partition for hackathon; cap list page input at 50 and bound evaluated pages per request; expose next cursor. Add scoped GSIs or partition sharding before operating beyond this workload. Audit is paginated, not fetched exhaustively per request.

### Derived quantities and invariants

Inventory is authoritative for stock:

```text
receivedTotal = available + reserved + inTransit + deliveredTotal + unaccountedQty + writtenOffTotal
all quantities >= 0
reserved = sum(quantity of AVAILABLE or ASSIGNED tasks for centre/category)
inTransit = sum(quantity of IN_TRANSIT or AWAITING_VERIFICATION tasks)
deliveredTotal = sum(actualReceivedQty of VERIFIED tasks; historical exact VERIFIED records use quantity)
```

`receivedTotal` and `deliveredTotal` are cumulative; stock currently at centre = available + reserved. A pledge is not stock. `unaccountedQty` is dispatched stock not received and awaiting administrator resolution. `writtenOffTotal` is explicitly confirmed unrecoverable stock. Neither is allocatable; neither reduces receivedTotal. Missing new counters default to zero for otherwise valid legacy records. All seven counters are nonnegative safe integers; compare the conservation sum with BigInt. Recovery, returns and general stock adjustment remain outside scope.

Requirement:

```text
activeAllocatedQty = sum(quantity of nonterminal, noncancelled tasks for requirement)
deliveredQty = sum(actualReceivedQty of VERIFIED tasks for requirement; historical exact VERIFIED records use quantity)
remainingToDeliver = max(0, requestedQty - deliveredQty)
unallocatedNeed = max(0, requestedQty - deliveredQty - activeAllocatedQty)
overcommittedQty = max(0, deliveredQty + activeAllocatedQty - requestedQty)
```

Do not confuse outstanding delivery with unallocated need. A planned or in-transit delivery is not delivered. If a shelter reduces its target below already committed/verified items, store the updated request and show overcommit separately. Do not retroactively modify shipped items. Default behavior preserves active commitments; see [SYSTEM_ARCHITECTURE.md](SYSTEM_ARCHITECTURE.md), Dynamic requirements and mid-route changes.

### Derived requirement view (illustrative DTO)

```json
{
  "id": "req-123",
  "shelterId": "shelter-a",
  "category": "BLANKET",
  "unit": "blanket",
  "urgency": "CRITICAL",
  "requestedQty": 60,
  "activeAllocatedQty": 20,
  "deliveredQty": 10,
  "remainingToDeliver": 50,
  "unallocatedNeed": 30,
  "overcommittedQty": 0,
  "status": "PARTIALLY_FULFILLED",
  "version": 4
}
```

For requirements use status OPEN if delivered=0 and target>0, PARTIALLY_FULFILLED if 0<delivered<target, FULFILLED if delivered>=target for a positive target. Allow target zero as withdrawn/cancelled (status CANCELLED) with commitments still visible; preserve historical counters. Only generate new allocations where unallocatedNeed>0 and request not cancelled. Persist status and counters atomically, derive display fields in DTOs.

## 2. Logical attributes and data types

DynamoDB is schemaless beyond the physical keys; these logical schemas are enforced by the TypeScript repository/service layer and Zod. This is not a relational SQL schema. All identifiers are opaque strings; ISO timestamps are UTC strings. Integers are DynamoDB numbers and must be safe JavaScript integers. Use optional attribute omission rather than storing empty or NULL assignment ID. `entityType` is a server-controlled discriminator. Each persistent mutable entity has createdAt, updatedAt and version (start 1 unless seed inventory starts at 1); do not expose storage PK, SK or internal discriminator in external responses.

| Logical entity | Required fields (besides PK, SK, entityType and common timestamps) | Optional fields / notes |
|---|---|---|
| Profile | userId: string, campaignId: string, role: enum, active: boolean, displayName: string, version: int | organizationId: string required for CENTRE_MANAGER/SHELTER_MANAGER, omitted for other roles |
| Organization | id: string, campaignId: string, type: CENTRE/SHELTER, name: string, publicAddress: string, active: boolean, version: int | latitude, longitude: finite numbers or omitted as appropriate; coordinates are a pair |
| Donation | id, campaignId, centreId: string, origin: PLEDGE/WALK_IN, category: enum, condition: NEW/GOOD, pledgedQty: int, receivedQty: int, status: enum, version: int | donorId required for PLEDGE; absent for WALK_IN (origin identifies walk-in). receivedAt only if RECEIVED; cancelledAt only if CANCELLED. Pledge quantity is 0 for walk-in; receivedQty records actual accepted units. Mismatch is derived for pledge as pledgedQty-receivedQty; do not treat walk-ins as mismatches. |
| Inventory | campaignId, centreId: string, category: enum, receivedTotal, available, reserved, inTransit, deliveredTotal, unaccountedQty, writtenOffTotal: nonnegative safe ints, version: int | absent unaccountedQty/writtenOffTotal mean zero on legacy reads |
| Requirement | id, campaignId, shelterId: string, category: enum, requestedQty, activeAllocatedQty, deliveredQty: nonnegative ints, urgency: enum, status: enum, version: int | reason: optional string ≤500 chars; computed remainingToDeliver, unallocatedNeed and overcommittedQty are not separate mutable counters |
| Allocation/delivery | id, campaignId, centreId, shelterId, requirementId: string, category: enum, quantity: positive int, state: enum, version: int | volunteerId and existing timeline; dispatchedQty at exact pickup; actualReceivedQty, missingQty, discrepancyReason, discrepancyStatus, verifiedBy at verification; resolutionNotes, resolvedBy, resolvedAt at resolution; see M12.1 below |
| Audit event | id, campaignId, actorId, actorRole, action, entityId, occurredAt, requestId: strings | safe quantity delta or status transition; immutable, no secrets/raw body |
| Idempotency | actor/sub scope in key, campaignId, routeHash, requestHash: strings, responseStatus: int, responseSummary: object, createdAt: ISO string, expiresAt: epoch seconds integer | response projection only; TTL 7 days; don't store credentials or signed URLs |

### Shared enumerations

```ts
type Role = "DONOR" | "CENTRE_MANAGER" | "SHELTER_MANAGER" | "VOLUNTEER" | "ADMIN";
type Category = "BLANKET" | "JACKET" | "SWEATER" | "SOCKS";
type Condition = "NEW" | "GOOD";
type Urgency = "NORMAL" | "HIGH" | "CRITICAL";
type DonationStatus = "PLEDGED" | "RECEIVED" | "CANCELLED";
type RequirementStatus = "OPEN" | "PARTIALLY_FULFILLED" | "FULFILLED" | "CANCELLED";
type DeliveryState = "AVAILABLE" | "ASSIGNED" | "IN_TRANSIT" | "AWAITING_VERIFICATION" | "VERIFIED" | "CANCELLED";
```

Use shared enum/DTO definitions with frontend (e.g. generated types or a common TypeScript package only if team agrees). Keep delivery field `state` distinct from donation and requirement `status`; this distinction applies to API payloads too. Allocation and delivery are one record. All relationships are logical application constraints, not foreign keys enforced automatically by DynamoDB. Validate parent organizations active, correct type, category and campaign before creation; condition affected current versions in transactions. Organization, profile and donation identifiers are server-controlled, not generated from personal data.

### Key examples

For synthetic campaign `winter-demo-2026`:

| Entity | Example PK | Example SK |
|---|---|---|
| Organization | CAMP#winter-demo-2026#ORG | centre-a |
| Donation | CAMP#winter-demo-2026#DONATION | donation-001 |
| Inventory | CAMP#winter-demo-2026#INV | centre-a#BLANKET |
| Requirement | CAMP#winter-demo-2026#REQ | req-a |
| Allocation/delivery | CAMP#winter-demo-2026#DEL | delivery-a |
| Audit | CAMP#winter-demo-2026#AUDIT | 2026-12-17T08:00:00.000Z#audit-id |
| Profile | USER#cognito-sub | PROFILE |
| Idempotency | IDEMP#cognito-sub | route-and-campaign-hash#idempotency-uuid |

These identifiers illustrate the pattern; production request-created IDs are UUIDs. Keep seed IDs explicit/non-personal and validate allowed formats. Map `origin` above to the original walk-in policy without storing WALK_IN as a synthetic Cognito subject.

### Optional proof metadata (P1 only)

If S3 proof is implemented, store upload authorization metadata separately (e.g. `PK=CAMP#campaignId#PROOF`, `SK=uploadId`) with deliveryId, authorizedUploaderId, server-generated objectKey, expected MIME/size, expiry and confirmation status. Bind confirmation to the recorded upload; once validated, conditionally attach object key and metadata to delivery, audit the change and do not move inventory. If proof is unimplemented, omit this entity and API routes. See backend stack for upload safety.

## 3. Transaction design, concurrency and idempotency

This section is the core engineering differentiator. A check-then-write without a conditional operation is forbidden for inventory and delivery transitions.

Use SDK v3 `TransactWriteCommand` via `DynamoDBDocumentClient`. Transactions coordinate all affected items in one Region. DynamoDB supports up to 100 distinct items in a transaction; our common mutations touch only a few. The same item cannot appear twice in a transaction: fold checks into the condition of its Update/Put, aggregate updates per key if ever batching. Use explicit expression attribute names and values.

### Atomic mutation contract

| Action | Preconditions and conditions | Atomic changes |
|---|---|---|
| Receive pledge | Own centre; pledge PLEDGED, expected version; actual count valid | Donation RECEIVED; inventory receivedTotal += q, available += q; audit + idempotency |
| Walk-in receive | Centre manager; usable category/condition; unique new donation | New RECEIVED donation; stock receivedTotal and available += q; audit + key |
| Cancel pledge | Owning donor; PLEDGED, expected version | Donation CANCELLED; audit + key; no stock movement |
| Create requirement | Owning shelter; active org; valid category, target and urgency; unique requirement ID | New requirement with activeAllocatedQty=0 and deliveredQty=0; audit + key |
| Confirm allocation | Admin; same campaign/category, active orgs; stock available >= q, requirement unallocated need >= q; versions unchanged | Inventory available -= q, reserved += q; requirement activeAllocatedQty += q; new AVAILABLE delivery; audit + key |
| Claim task | Volunteer; active, same campaign; task AVAILABLE and no assignee | Delivery ASSIGNED, volunteerId=self, assignedAt; audit + key; no stock movement |
| Release claim | Assigned volunteer; ASSIGNED only; version unchanged | Delivery AVAILABLE, remove volunteerId; audit + key; reservation stays |
| Cancel reservation | Admin; delivery AVAILABLE; matching reserved/active quantities >= q | Delivery CANCELLED; inventory reserved -= q, available += q; requirement activeAllocatedQty -= q; audit + key |
| Confirm pickup | Owning centre; delivery ASSIGNED, exact count; reserved >= q | Delivery IN_TRANSIT, pickedUpAt; inventory reserved -= q, inTransit += q; audit + key |
| Record arrival | Assigned volunteer; IN_TRANSIT | Delivery AWAITING_VERIFICATION, arrivedAt; audit + key |
| Verify delivery | Owning shelter; AWAITING_VERIFICATION; integer actual a in 0..q, reason if a<q; inTransit and activeAllocatedQty >= q; actor/org/entity versions unchanged | Delivery VERIFIED with actual a, missing q−a, review status; inventory inTransit -= q, deliveredTotal += a, unaccountedQty += q−a; requirement activeAllocatedQty -= q, deliveredQty += a, derived status; audit + key |
| Resolve discrepancy | Active ADMIN; explicit confirmation and notes; expected version; VERIFIED/PENDING_REVIEW with missing m>0; inventory unaccountedQty >= m | unaccountedQty -= m; writtenOffTotal += m; delivery RESOLVED with notes/actor/time; audit + key; no requirement or availability change |
| Update requirement | Own shelter; valid quantity/urgency, expected version | Change target/urgency, recompute status; preserve activeAllocatedQty, deliveredQty; audit + key |

Each mutable entity increments version in the transaction. Before building a transaction, use strongly consistent reads for impacted items, calculate exact expected next state using current values, and condition on versions/status plus lower bounds. Database expression arithmetic comparisons cannot be assumed to support arbitrary expressions: precompute allowed quantities from read values and condition on the observed version/counters, then update by bounded delta. A conflict aborts the entire transaction. On failure, re-read authoritative state and map expected business conflicts to 409.

Inventory must never be changed through a generic `PATCH /inventory`. Every quantity mutation corresponds to a named, audited domain event.

### Simultaneous claim example

Two sessions attempt to claim the same task D-001. Both may see AVAILABLE in a list. DynamoDB checks the condition at write time. The winner writes ASSIGNED and volunteerId; the loser fails its condition and receives 409 `DELIVERY_ALREADY_CLAIMED`. The reserved stock stays unchanged in both cases.

Simplified transaction shape (illustrative TypeScript, not a complete deployable handler):

```ts
await docClient.send(new TransactWriteCommand({
  TransactItems: [
    {
      Update: {
        TableName: tableName,
        Key: deliveryKey,
        ConditionExpression:
          "#state = :available AND attribute_not_exists(volunteerId) AND #v = :expected",
        UpdateExpression:
          "SET #state = :assigned, volunteerId = :sub, assignedAt = :now, #v = :next, updatedAt = :now",
        ExpressionAttributeNames: { "#state": "state", "#v": "version" },
        ExpressionAttributeValues: {
          ":available": "AVAILABLE", ":assigned": "ASSIGNED",
          ":sub": actor.userId, ":now": now,
          ":expected": current.version, ":next": current.version + 1
        }
      }
    },
    // ConditionCheck for active, scoped profile if immediate revocation is required.
    // Put audit item and conditional Put durable idempotency item.
  ]
}));
```

Use attribute_not_exists for assignee (not NULL). On release remove the attribute. Never derive the winner from client timestamp.

### Persistent idempotency

- Require `Idempotency-Key: <UUID>` on all business mutations except read-only preview; frontend stores one key per user action and reuses it on network retry.
- Scope key to authenticated subject, campaign, method/route and target resource; hash the canonical validated body (including business fields and expected version).
- Before mutation, read the idempotency item consistently. If same key and hash, return stored original status/result. If hash differs return 409 IDEMPOTENCY_KEY_REUSED.
- Include conditional Put of the idempotency result in the same transaction as business writes and audit. If concurrent requests conflict, reread this item and return previous result if matching. Store only minimal non-sensitive response and IDs. For optional proof-upload, persist only uploadId and authorization metadata; matching retries may issue a fresh short-lived policy for the same authorized, unconfirmed upload within its allowed lifetime. Never store the presigned URL or policy in the idempotency record. If upload expired or was confirmed, return its safe state and require an explicit new action where allowed.
- Use a 7-day TTL on idempotency items (epoch seconds); expired items may remain until DynamoDB deletes them. Treat an existing item as authoritative until deleted; never log the raw keys. For new actions use fresh UUIDs.
- DynamoDB ClientRequestToken provides a shorter native idempotency window (10 minutes) for an unchanged transaction. If used, keep the exact transaction body and token the same on retry; do not regenerate timestamps/UUIDs for that token. It is not a substitute for persistent business idempotency.
- Permanent state/conditional guards prevent duplicate receipt/verification even after idempotency TTL; creation replay after TTL is not guaranteed deduplicated. Document this limit; treat unknown outcome by reading current resource/list first.
- Retry only transient throttling/transaction conflicts with bounded exponential backoff and jitter. Never retry authorization, validation or a known failed business precondition as if it were transient.

## 4. Queries, scope and repository access patterns

| Use case | Query / get | Read and authorization rule |
|---|---|---|
| Current actor | GetItem USER#sub / PROFILE | Consistent; check active/campaign/role |
| Directory | Query CAMP#campaignId#ORG | Project public CENTRE fields only to anonymous caller; admin sees campaign scope |
| Donor history | Query ...#DONATION filter donorId | Scoped by actor; paginate evaluated records |
| Centre receipt/donations | GetItem donation by ID; query same partition filter centreId | Check ownership before details/mutation |
| Centre inventory | Query ...#INV with begins_with(SK, centreId#) | Admin can query full campaign; centre limited to own ID |
| Shelter requirements | Query ...#REQ filter shelterId | Shelter restricted to own; admin full campaign |
| Matching preview | Query ...#INV / #REQ / #ORG | Consistent snapshots for decision; no transaction guarantee across queries |
| Available tasks | Query ...#DEL filter state AVAILABLE | Volunteer gets minimized data; include cursor even with empty filtered page |
| Assigned tasks/history | Query ...#DEL filter volunteerId self | Only current/previous assigned history as allowed; released tasks no longer owned |
| Centre/shelter incoming | Query ...#DEL filter centreId or shelterId | Actor org is key to scope |
| Delivery actions | GetItem exact delivery key | Consistent, authorize, then condition on state and version |
| Analytics | Bounded paginated campaign queries | Aggregate approved scope; return error rather than incomplete totals |
| Audit | Query ...#AUDIT sorted by timestamp SK | Admin only, page limit/cursor |
| Idempotency | GetItem IDEMP#sub / routeHash#key | Consistent; stored request hash and same scoped actor |

No GSI is mandated initially; this is intentional for the single small demo campaign. Do not let frontend choose keys, filters outside a predefined allowlist, or campaigns. See API specification for cursor and request shape. Add scoped indexes and partition strategy before substantially increasing data/traffic.

## 5. Analytics and audit

Admin overview derives receivedTotal, available, reserved, inTransit, deliveredTotal, unaccountedQty and writtenOffTotal from authoritative inventory counters. Requirements totals by category, unallocated shortages, critical counts and fulfillment are computed from current requirements; distinguish allocated vs verified. Count users/active volunteers and completed deliveries based on actual records, not placeholders. Scope manager dashboard to own center/shelter. Public impact can be omitted; if included show aggregated verified item counts and label sample data clearly.

For small campaign queries, compute analytics using bounded paginated queries; avoid silent truncation. If exceeding processing bounds return an error/too-large signal, not a partial number shown as final. Overview is near-current reporting, not a transactionally consistent snapshot across all partitions. Include generatedAt; use per-record invariants for real stock decisions. Do not claim people served by counting blankets.

Audit records are append-only (application does not expose edit/delete audit routes) and added atomically to domain transactions. Store actorId, role, entityId, action, occurredAt, safe numeric deltas, requestId. No PII, token or raw request bodies. Operator-only reconciliation script reads tables, recomputes counters from receipts and deliveries, reports discrepancies; never silently repairs production inventory.

## 6. Database verification and limitations

Reconcile the inventory counters against RECEIVED donation records and noncancelled/verified deliveries after each test scenario. Reconcile requirement activeAllocatedQty and deliveredQty against delivery states. Verify the roll-up includes all pages and is per category. For nontrivial discrepancies, stop affected mutations and inspect audit; do not silently repair counters.

Required AWS integration tests: competing allocations against last stock, simultaneous volunteer claim, duplicate receipt/verification, claim versus cancel, requirement revision versus allocation confirmation, and retry after unknown result. The full test plan lives in [BACKEND_TECH_STACK.md](BACKEND_TECH_STACK.md). This data model is not an unlimited-volume production schema; application-enforced referential integrity, transaction conditions and load/privacy tests are required.

Official references: [DynamoDB transactions](https://docs.aws.amazon.com/amazondynamodb/latest/APIReference/API_TransactWriteItems.html), [on-demand throughput](https://docs.aws.amazon.com/amazondynamodb/latest/developerguide/on-demand-capacity-mode-max-throughput.html), [transaction IAM](https://docs.aws.amazon.com/amazondynamodb/latest/developerguide/transaction-apis-iam.html), [DynamoDB pricing](https://aws.amazon.com/dynamodb/pricing/).

## Milestone 12.1 storage and transaction details

The combined delivery PK/SK, immutable quantity (original allocation), state and pickup timeline are preserved. Exact pickup writes dispatchedQty=quantity. Verification writes actualReceivedQty (0..dispatchedQty), missingQty=dispatchedQty-actualReceivedQty, verifiedBy and existing verifiedAt. discrepancyReason is trimmed 5..1000 characters when missing>0. discrepancyStatus is NONE for full receipt, PENDING_REVIEW for a shortage and RESOLVED only after explicit write-off. Resolution writes trimmed resolutionNotes (5..2000), resolvedBy and resolvedAt; all original counts/reason remain. Resolution notes and actor are ADMIN-only DTO fields. Historical exact VERIFIED deliveries may project actualReceivedQty=quantity and missingQty=0; unverified records never get this fallback. Stored historical records and persistent response summaries need no rewrite.

Verification has eight distinct transaction items: actor check, centre check, shelter check, conditional delivery Update, conditional inventory Update, conditional requirement Update, immutable audit Put, idempotency Put. Actor/organization checks protect observed identity, type, campaign, active status, assignment and versions. Delivery protects original state/version/identity/quantity/assignee. Inventory protects identity, version and every observed counter; missing new counters may equal zero only via `(attribute_not_exists(field) OR field = :zero)`. Requirement protects version, identity, category, target, activeAllocatedQty, deliveredQty and status, preserving withdrawn behavior. Reads are strongly consistent, arithmetic safe, and any failed condition rolls back all writes.

Resolution has five distinct items: active ADMIN check, conditional inventory Update, conditional VERIFIED/PENDING_REVIEW delivery Update, audit Put (DISCREPANCY_WRITTEN_OFF) and persistent response Put. It guards expected delivery version, original counts and identities, inventory version and all counters, and current administrator profile. It needs no organization-state dependency: an administrator can account for historical stock even if an organization is subsequently inactive. No requirement item is touched. Concurrent attempts have one winner; exact-key retries replay after current authorization, changed payloads conflict. Audit stores actor, request, action and authoritative original/actual/missing quantities.

Receipt, walk-in, reserve/cancel and transport writes preserve and condition both new buckets. New inventory rows include zero counters; old rows are normalized on read without a destructive migration. Once nonzero buckets exist, old code using the former conservation invariant is incompatible. See DELIVERY_DISCREPANCY_MILESTONE.md for deployment sequencing and rollback limits.

## Milestone 13 coordinates and operator audit

Organization PK/SK and existing optional coordinates are unchanged: finite latitude -90..90 and longitude -180..180, paired or both absent; zero is valid. No location entity or delivery coordinate snapshot is stored. Authorized API projections read current organizations. Missing/invalid coordinates never become invented map points. The seven-counter inventory invariant, requirement fulfillment and delivery/discrepancy mutation transactions remain unchanged.

An approved operator save conditions organization identity/campaign/type/active/address and expected version, updating latitude/longitude/version/updatedAt with one immutable AUDIT Put. Existing audit keys/discriminator remain; actorId is the IAM identity, actorRole is OPERATOR, action ORGANIZATION_LOCATION_CONFIGURED, metadata original version/new coordinates/source MANUAL or REVIEWED_GEOCODING. OPERATOR is audit-only and does not extend Cognito/profile roles. See [MAPS_LOCATION_MILESTONE.md](MAPS_LOCATION_MILESTONE.md).
