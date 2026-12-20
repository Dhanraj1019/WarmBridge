# WarmBridge — System Architecture & Domain Workflows

> Current rendering status: map rendering has been removed for the cleanup milestone. The Mapbox package remains installed but unused. See [MAP_REMOVAL_MILESTONE.md](MAP_REMOVAL_MILESTONE.md); prior mapping sections below are historical context.


**Version:** 1.1 (modular documentation)  
**Date:** 17 December 2026 (IST)  
**Project:** WarmBridge — Blanket Run (PS-05), WeMakeDevs × AWS Winter Hacks  
**Scope:** Product scope, cloud architecture, domain lifecycle, matching policy, dynamic requirement behavior and cross-service responsibilities.  
**Status:** Implementation specification; no infrastructure or endpoints have been deployed or tested by these documents.

This document is part of a four-file technical specification, split from the original backend v1.0. The approved AWS serverless decisions and four-day MVP remain unchanged. Each document owns its stated scope; update the corresponding authoritative specification and linked consumers together when a contract changes.

### Companion documents

- [BACKEND_TECH_STACK.md](BACKEND_TECH_STACK.md) — Backend tooling, project organization, AWS infrastructure, security implementation, development, deployment, tests and cost governance.
- [DATABASE_SCHEMA.md](DATABASE_SCHEMA.md) — Authoritative physical keys, logical fields, data invariants, transactional mutations, idempotency, query patterns and audit.
- [API_SPECIFICATION.md](API_SPECIFICATION.md) — Authoritative REST-style routes, authentication, authorization, validation, request/response DTOs, frontend integration and error conventions.
- [FRONTEND_TECH_STACK.md](FRONTEND_TECH_STACK.md) — React/Vite stack, RTK Query and frontend development.
- [WarmBridge_UI_UX_Guidelines.md](WarmBridge_UI_UX_Guidelines.md) — Approved visual and interaction design.

---

## 1. Project objectives and constraints

WarmBridge coordinates winter donations across donors, collection centres, shelters, volunteers and campaign administrators. The complete MVP must support:

1. A donor pledges winter essentials.
2. A collection centre physically counts and accepts items into stock.
3. A shelter declares quantities and urgency.
4. A deterministic allocation engine recommends destinations for existing stock.
5. An administrator confirms a proposed allocation, reserving stock and publishing a delivery task.
6. Exactly one volunteer claims a given task.
7. The collection centre confirms pickup; the volunteer records arrival; the shelter verifies receipt.
8. Requirement fulfillment, stock and impact counters reflect the verified result.
9. Changed requirements and simultaneous actions do not corrupt inventory or active deliveries.

The [official Blanket Run brief](https://www.wemakedevs.org/aws/winter) emphasizes coordination across collection points, shelter needs and claimed pickups, with particular attention to stock correctness during concurrent claims and mid-route demand changes. The official development window is 17 Dec 2026, 08:00 IST to 20 Dec 2026, midnight IST. Follow all event rules; begin actual project development only within the permitted window.

### Non-goals for the hackathon

- Separate mobile backend, microservices platform, EC2 server, container orchestration or persistent WebSockets.
- Generative AI, ML forecasting, route optimization, live GPS, payments or beneficiary identity database.
- Automatic partial delivery reconciliation, complex donor-level stock provenance, multi-region replication and offline stock mutations.
- Unsupervised reallocation of supplies already assigned to volunteers or in transit.
- Production-grade unlimited scale, regulatory certification or real-world impact claims before validation.

Build the strongest complete workflow before optional features.

## 2. Cloud architecture and request lifecycle

API Gateway is the HTTP listener and route dispatcher. Lambda executes our actual Node.js backend in response to requests. DynamoDB stores durable state; no state depends on a warm Lambda instance. The frontend still sends ordinary GET, POST and PATCH requests. No `app.listen()`, port forwarding, OS patching or always-on server is required.

```mermaid
flowchart TD
    U[Donor / Centre / Shelter / Volunteer / Admin] --> F[React PWA on Amplify Hosting]
    F -->|Sign-in and session| C[Amazon Cognito User Pool]
    C -->|Access token| F
    F -->|HTTPS JSON + Bearer access token| A[API Gateway HTTP API]
    C -.->|Issuer and token validation configuration| A
    A --> H[Native Lambda handlers]
    H --> S[Services / Zod / RBAC / Matching]
    S -->|Queries and conditional transactions| D[(DynamoDB)]
    S -->|Optional authorized presigned upload| B[(Private S3)]
    F -.->|Optional direct authorized upload| B
    H --> L[CloudWatch logs and metrics]
    I[AWS SAM + IAM] -.-> A
    I -.-> H
    I -.-> D
```

SAM manages infrastructure; Amplify hosts the static frontend. Neither requires a provisioned EC2 instance, NAT Gateway or VPC for this application.

### Example request lifecycle

`POST /donations` → API Gateway validates JWT and invokes handler → handler validates request with Zod → authorization derives donor identity from authenticated user → service creates pledge → DynamoDB writes pledge and idempotency record → Lambda returns HTTP 201 JSON → RTK Query invalidates donation list.

Creating a pledge must not increment available stock. Only verified receipt does so.

## 3. MVP feature scope

| Priority | Feature | Definition of done |
|---|---|---|
| P0 | Authentication and roles | Five seeded/demo roles, authorized routes, cross-role tests |
| P0 | Donor pledges and receipt | Valid pledge, centre receipt once, stock accurately updated |
| P0 | Inventory management | Available, reserved, in-transit and delivered per centre/category |
| P0 | Shelter requirements | Create/list/update, urgency, outstanding and allocated quantities |
| P0 | Intelligent matching | Explainable priority/distance recommendations, admin confirms transactionally |
| P0 | Volunteer delivery tasks | Available list, atomic claim/release, assigned task visibility |
| P0 | Delivery verification | Exact centre pickup, volunteer arrival, independent shelter receipt of 0..dispatched; explicit administrator discrepancy review |
| P0 | Dynamic demand | Raise/lower demand, protect existing assignments, surface excess and rerun matching |
| P0 | Basic operational analytics | Verified counts and shortages, not fabricated impact |
| P0 | Audit and safety | Conditions, idempotency, scope checks, errors, logging |
| P1 | Proof photo | S3 direct upload, private read access; no requirement for photo to verify |
| P1 | Public donor onboarding | Self-registration only into safe donor role; verification and anti-abuse |
| P1 | Admin user management UI | If time; use secure operator seed workflow first |
| P2 | Notifications, advanced maps, automatic rerouting, offline sync | Defer |

A donor can track their own pledge and confirmed receipt. Stock is pooled by category/centre; individual-donor allocation or delivery claims must not be shown unless batch provenance is implemented later.

## 4. Component boundaries and integration ownership

| Component | Responsibility | Authoritative contract |
|---|---|---|
| React PWA / Amplify Hosting | User experience, static build, requests via RTK Query | Frontend technology stack and API specification |
| Cognito user pool | Authenticate users; issue access tokens | API specification |
| API Gateway HTTP API | HTTPS entry point, JWT authorizer, CORS, explicit routing | API specification and backend stack |
| Native Node.js Lambda handlers | Request processing and server-side authorization | Backend stack and API specification |
| Domain services | Inventory, requirement and delivery operations; matching | This architecture and database specification |
| DynamoDB | Durable state, conditional writes, atomic transactions and audit | Database schema |
| Private S3 (P1) | Optional non-identifying proof files only | Backend stack and API specification |
| CloudWatch / AWS Budgets | Monitoring, logs and cost guardrails | Backend stack |

Deploy one isolated campaign in a single region initially (proposed Mumbai, ap-south-1). Frontend hosting and backend SAM stack are separate; the browser must never access DynamoDB directly. Defer automatic routing, long-running workers, real-time sockets and multi-region infrastructure.

### Core sequence

```mermaid
sequenceDiagram
    participant Donor
    participant Centre
    participant Shelter
    participant Admin
    participant Volunteer
    participant API as API Gateway + Lambda
    participant DB as DynamoDB
    Donor->>API: Create pledge
    API->>DB: Store pledge (no stock change)
    Centre->>API: Confirm physical receipt
    API->>DB: Atomic receipt + available stock
    Shelter->>API: Create requirement
    API->>DB: Save requested quantity and urgency
    Admin->>API: Preview allocations
    API->>DB: Read inventory + unallocated requirements
    API-->>Admin: Explainable proposals
    Admin->>API: Confirm one allocation
    API->>DB: Atomic reserve + requirement commitment + task
    Volunteer->>API: Claim task
    API->>DB: Conditional single-winner assignment
    Centre->>API: Confirm pickup
    API->>DB: Reserved to inTransit
    Volunteer->>API: Report arrival
    API->>DB: Awaiting verification
    Shelter->>API: Independently record actual physical receipt
    API->>DB: Atomic verified delivery + fulfillment
```

Every private request first passes the token and actor/resource checks in [API_SPECIFICATION.md](API_SPECIFICATION.md). All invariants and transaction write conditions are in [DATABASE_SCHEMA.md](DATABASE_SCHEMA.md). This sequence shows expected behavior, not a completed deployment.

## 5. Donation and delivery state machines

### Donation lifecycle

`PLEDGED → RECEIVED` or `PLEDGED → CANCELLED`.

- Donor pledge has category, condition, quantity, centre and reference.
- A centre accepts actual counted quantity (1 through pledgedQty; for additional items use a separate walk-in record). Store mismatch explicitly. If count is zero, reject receipt without mutation and leave the pledge pending until the donor cancels or the coordinator resolves it; do not give the centre an unauthorized cancel endpoint.
- Receipt may occur once. Cannot edit received quantity with a generic PATCH.
- Walk-in donation creates a RECEIVED record and increments inventory in the same transaction.
- Receipt state and stock updates are atomic. Donor history exposes own pledge and receipt, not pooled item-level destination.

### Delivery lifecycle

```mermaid
stateDiagram-v2
    [*] --> AVAILABLE: Admin confirms allocation
    AVAILABLE --> ASSIGNED: Volunteer claims
    ASSIGNED --> AVAILABLE: Assigned volunteer releases before pickup
    AVAILABLE --> CANCELLED: Admin cancels reservation
    ASSIGNED --> IN_TRANSIT: Centre confirms exact pickup
    IN_TRANSIT --> AWAITING_VERIFICATION: Assigned volunteer arrives
    AWAITING_VERIFICATION --> VERIFIED: Shelter records actual receipt (0..dispatched)
    VERIFIED --> [*]
    CANCELLED --> [*]
```

| State | Meaning | Inventory bucket |
|---|---|---|
| AVAILABLE | Reserved stock, unclaimed task | Reserved |
| ASSIGNED | Reserved for named volunteer | Reserved |
| IN_TRANSIT | Centre confirmed pickup | In transit |
| AWAITING_VERIFICATION | Volunteer reported arrival, shelter still must verify | In transit |
| VERIFIED | Shelter recorded actual receipt, including partial/zero | Actual receipt delivered; missing items unaccounted or explicitly written off |
| CANCELLED | Reservation cancelled before assignment | Available restored |

Pickup event timestamp is also a timeline milestone; do not require two separate state writes for PICKED_UP and IN_TRANSIT. The centre confirms pickup, volunteer confirms arrival, shelter verifies; no volunteer self-verification. Claim does not reserve a second time. Release removes assignment but retains reservation. Admin cancellation is only allowed for AVAILABLE tasks: an ASSIGNED task must first be released by its volunteer, unless an explicit future supervised cancellation workflow is added.

Pickup must match the reserved quantity exactly; otherwise return 409 QUANTITY_MISMATCH without mutation and instruct the centre to contact the administrator. Resolve allocation changes through release, cancellation and explicit replanning before dispatch; cancellation must not imply missing or damaged stock is physically available. Partial pickup and general stock adjustment remain outside scope.

Milestone 12.1 permits independent shelter verification of an integer actual receipt from zero through dispatched quantity, with a trimmed 5–1000 character reason or factual observation for shortages. VERIFIED records that counting occurred, not full fulfillment. Atomically remove the whole dispatched commitment/inTransit amount, add actual receipt to delivered counters and move the missing quantity into unaccountedQty. Only an active ADMIN may explicitly write off an entire pending discrepancy as unrecoverable with meaningful notes and confirmation; move unaccountedQty to writtenOffTotal without changing availability or shelter fulfillment. Review status NONE/PENDING_REVIEW/RESOLVED is separate from the lifecycle. No automatic blame, penalties, replacement allocation or write-off. Recovery/returns/partial recovery remain outside scope. See [the milestone contract](DELIVERY_DISCREPANCY_MILESTONE.md).

## 6. Allocation algorithm

Implement deterministic TypeScript logic; no AI service is necessary. Allocation policy should be explainable and tested, not described as machine learning.

Input: current inventory by centre/category, requirements and unmet quantities, active organizations with coordinates. Output: proposed rows, reason codes, expected versions, remaining stock/unallocated need.

Priority order:
1. Urgency CRITICAL, HIGH, NORMAL (strict primary criterion).
2. Within same urgency, oldest request first, then stable requirement ID.
3. For each requirement choose centres with available matching category, nearest known coordinates first.
4. Prefer deterministic centre ID ordering for equal distances or missing coordinates. Mark missing distance; do not pretend zero distance.
5. Allocate minimum of centre available and requirement unallocatedNeed, allowing partial fulfillment. Reduce scratch counters in planner so the same units cannot be proposed twice.
6. Stop when matching stock or unmet need is exhausted. Exclude inactive organizations and cancelled/fulfilled needs without shortage.

Use Haversine distance in kilometres (straight line, not road travel time); validate latitude [-90,90], longitude [-180,180]. If coordinates missing, leave distance null and retain urgency rules. No paid maps required on backend.

Complexity for MVP: approximately O(R log R + R × C log C) for R requirements, C matching centres. Small bounded campaign queries. Split into one output row per centre/category/requirement to facilitate a single atomic task.

```ts
// Pure planner concept: snapshots are not guarantees of availability.
function suggestAllocations(requirements, stock) {
  const proposals = [];
  const remaining = copyStockCounters(stock);
  for (const need of sortByUrgencyAgeId(requirements)) {
    let outstanding = Math.max(
      0, need.requestedQty - need.deliveredQty - need.activeAllocatedQty
    );
    for (const centre of sortEligibleCentresByDistance(need, remaining)) {
      const qty = Math.min(outstanding, centre.available);
      if (qty <= 0) continue;
      proposals.push(makeProposal(need, centre, qty));
      centre.available -= qty;
      outstanding -= qty;
      if (outstanding === 0) break;
    }
  }
  return proposals;
}
```

This is pseudocode: implementation must use explicit domain types, clone counters rather than mutating stored state, and exclude invalid/inactive records.

### Preview vs confirmation

`POST /allocations/generate` returns read-only proposals with a versioned snapshot; no stock changes. The frontend shows quantity, reason, source, destination, distance if known and remaining need. Admin confirms one proposal at a time using `POST /allocations/confirm`. Server re-reads stock and requirement, checks current available quantity, open target, same category, active centers/shelters and current version/quantity constraints; do not blindly trust frontend proposals. Version checks are preconditions, not authorization. When multiple rows share stock or requirement, re-fetch/re-preview after each confirmation; avoid stale versions on subsequent rows. Do not claim all rows were committed if only some were.

### Worked example (illustrative)

Centre A has 100 verified blankets. Shelter A requests 60 critical, B requests 30 high, C requests 40 normal.

| Shelter | Target | Suggested | Unallocated after suggested |
|---|---:|---:|---:|
| A | 60 | 60 | 0 |
| B | 30 | 30 | 0 |
| C | 40 | 10 | 30 |
| Total | 130 | 100 | 30 |

After the admin confirms all three rows in sequence: available=0, reserved=100, inTransit=0, delivered=0. After A is picked up: reserved=40, inTransit=60. After A verifies: reserved=40, inTransit=0, delivered=60. Target total still 130; B/C outstanding=70. Unallocated need remains 30.

## 7. Dynamic requirements and mid-route changes

Shelter managers can update target quantities and urgency while deliveries are active. Implementation must separate actual current needs from committed and verified logistics.

Example: Shelter C has target 40, an assigned/in-transit task of 10, delivered=0. If target rises to 70, unallocatedNeed becomes 60; current 10 stays committed. New stock can be allocated to the now higher need. If target falls to 5 while 10 is in transit, overcommittedQty=5 and unallocatedNeed=0. Do not cancel or divert that shipment automatically; admin sees exception and coordinates receiving or follow-up manually.

For unclaimed reservations:
- Request update commits new target and urgency with expected version, without altering active deliveries.
- Show unclaimed tasks contributing to excess in admin dashboard; admin may explicitly cancel excess AVAILABLE tasks, releasing stock and activeAllocatedQty in one transaction.
- Rerun preview and confirm corrected allocations. Rebalancing is explicit, not silent. Avoid automatic task resizing, as the MVP task quantity is immutable.
- If claim and cancellation race, only one conditional write wins. If a volunteer claims before admin cancels, show 409 and preserve commitment.
- If allocation confirmation races a requirement change, compare requirement version and reject stale allocation; rerun preview. If confirmation legitimately wins first and target later decreases, surface overcommit.
- If verification races requirement update, version-condition protects counters; on conflict reread and conditionally retry, never increment delivered twice.
- Historical receipts are immutable. A request can reopen after fulfillment if target rises. A withdrawal sets target=0 and CANCELLED, keeps any outstanding committed quantities visible.

This intentionally favors transparent, safe human-controlled replanning over a more complex automatic rerouting engine in four days.

## 8. Impact and dashboard behavior

Admin needs a campaign-wide operational overview; centre and shelter managers see only their own scope. Donors see their pledge and received quantity; volunteers see available and assigned tasks. Display committed quantities separately from verified delivery. Maintain visible shortages and overcommit after changing needs. Do not estimate beneficiaries served from items delivered.

See [DATABASE_SCHEMA.md](DATABASE_SCHEMA.md) for authoritative aggregates, stored quantities, and reconciliation. See [API_SPECIFICATION.md](API_SPECIFICATION.md) for analytics and role-specific response projections. Use actual data or clearly marked synthetic demo data.

## 9. Key architecture decisions and limits

- Native Lambda and HTTP API replace a constantly running Express server. Node.js and TypeScript are retained.
- One small, bounded campaign and a single table with type/campaign partitions. Implement exact keys from the database specification; do not introduce an ORM or another database.
- A combined allocation/delivery record avoids synchronizing duplicate entities. Confirm one proposal per transaction; never treat read-only preview as committed stock.
- Deterministic urgency, age and straight-line distance; no paid AI or road routing API.
- Centre confirms pickup, volunteer confirms arrival, shelter confirms receipt. Exact-count verification only; discrepancies require supervised resolution.
- Mid-route target changes are supported without silently diverting already assigned shipments. Admin may cancel available reservations and replan.
- Public signup, photo uploads, deeper analytics and automation are optional or deferred; the core workflow takes priority.

Event scope: [official Blanket Run problem statement](https://www.wemakedevs.org/aws/winter). Technology and cost assumptions are detailed in [BACKEND_TECH_STACK.md](BACKEND_TECH_STACK.md). Architecture is a proposal; the account, actual costs, performance, security and concurrency must be verified during implementation.

## Milestone 13 maps and delivery connections

Mapbox GL JS visualizes authoritative organization coordinates, unreserved allocation proposals and individual delivery relationships. Explicitly opened, authorized public collection-centre maps may use the configured Mapbox street style; operational shelter views default to a local SVG schematic with no provider initialization or requests for privacy. The explicitly approved winter-demo-2026 Jaipur demonstration tuples may use tiles only when every displayed location snapshot and connection endpoint matches that policy. Approval uses the authenticated profile campaign and exact organization IDs/types/coordinate pairs, never names. Changed/mixed/unapproved scopes tear down the external map before protected coordinates reach the local schematic. Mapbox GeoJSON lines are straight connections, never road routes, volunteer GPS, ETA or distance-based progress. Existing REST refresh and M12.1 states, actual receipt and accounting remain authoritative. Google directions open only on an authorized user click; synthetic destinations stay labelled demo and cannot navigate. Public-address geocoding is occasional operator-only suggestion/review/save; private/synthetic addresses are excluded. Continuous tracking, WebSockets and internal routing remain deferred. See [MAPS_LOCATION_MILESTONE.md](MAPS_LOCATION_MILESTONE.md).

## Milestone 13.2A provider migration

The browser now uses Mapbox GL JS with an existing public browser token. The SDK is never loaded for a protected scope. No AWS service, backend token, coordinate write, DTO or business transaction changed. Existing Haversine calculations and authorized Google navigation remain unchanged. Mapbox map-load billing is separate from AWS credits. Address autocomplete and permanent geocoding remain deferred. See [MAPBOX_MIGRATION_MILESTONE.md](MAPBOX_MIGRATION_MILESTONE.md).

## Map removal cleanup: current frontend architecture

The frontend currently renders no interactive map, provider canvas, schematic, markers or connection polylines. The deleted src/features/maps directory remains absent. There are no runtime SDK, tile, style, glyph, sprite or geocoding requests. mapbox-gl 3.37.0 is intentionally retained as an unused dependency for a separate future milestone; its public-token environment configuration is ignored and unchanged.

Provider-independent coordinate validation, DTO location schemas, straight-line distance formatting, organization fetching and explicit Google Maps destination links live in src/features/locations. Their authorized input contracts and synthetic-location restrictions are preserved. Allocations, delivery records and all role pages use compact textual locations; no coordinate or Haversine allocation logic changed. The new location browser harness blocks every external request and checks all five roles. Backend operator-only Nominatim provisioning tools and historical map reports are retained unchanged.

## Milestone 13.2.1 — administrator form location picker (local)

The revised milestone explicitly permits a compact Mapbox GL JS 3.37.0 picker only within administrator organization forms. This supersedes the earlier blanket no-renderer rule for that one surface. Full dashboard/discovery/delivery maps remain absent; the deleted features/maps directory stays absent. The shared locations feature provides debounced temporary forward/reverse selection, explicit confirmation and permanent resolution only inside existing organization submission. Server-owned provider/billing flags default off; protected/unreviewed/demo locations remain manual. Scoped tickets, same-table quotas and durable dispatch/resolution/consumption records prevent forged provenance and automatic duplicate paid attempts. Organization readers are backward compatible; active-location restrictions, accounting/Haversine, manager provisioning and disabled lifecycle flags remain. The legacy operator tool refuses MAPBOX-provenance records rather than leaving stale provenance after coordinate changes. Live account/credential/billing and deployment checks await approval. See ADMIN_ORGANIZATION_MAPBOX_LOCATION_MILESTONE.md for implementation, verification, rollout and limitations.
