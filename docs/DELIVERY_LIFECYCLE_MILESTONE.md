# Milestone 12: volunteer delivery lifecycle

Implemented locally on 18 December 2026. No deployment, live AWS verification,
live records, account changes, counter resets, commit or push. The existing dirty
workspace and deployed resource definitions were preserved. Read the six authoritative
specifications and M9–M11 reports; reused the established authentication, schemas,
SDK client, transaction, audit, cursor, idempotency, dashboard and RTK Query patterns.

## State machine, actors and API contracts

The existing combined entity continues at `PK=CAMP#<campaignId>#DEL`, `SK=<deliveryId>`,
`entityType=DELIVERY`, using **state**. Existing M11 AVAILABLE records work unchanged.
No assignment entity, table, index, migration or new Lambda was introduced.

| From → to | Route | Authorized actor | Strict JSON body |
| --- | --- | --- | --- |
| AVAILABLE → ASSIGNED | `POST /deliveries/{id}/claim` | Active VOLUNTEER; assignment from authenticated sub | `{expectedVersion}` |
| ASSIGNED → AVAILABLE | `POST /deliveries/{id}/release` | Assigned active VOLUNTEER, before pickup | `{expectedVersion}` |
| ASSIGNED → IN_TRANSIT | `POST /deliveries/{id}/pickup` | Active CENTRE_MANAGER bound to source centre | `{expectedVersion, actualQuantity}` |
| IN_TRANSIT → AWAITING_VERIFICATION | `POST /deliveries/{id}/arrive` | Assigned active VOLUNTEER | `{expectedVersion}` |
| AWAITING_VERIFICATION → VERIFIED | `POST /deliveries/{id}/verify` | Active SHELTER_MANAGER bound to destination shelter | `{expectedVersion, actualQuantity}` |
| AVAILABLE → CANCELLED | Existing `POST /deliveries/{id}/cancel` | ADMIN; unclaimed only | Existing `{expectedVersion}` |

All mutations require a UUID `Idempotency-Key` and return HTTP 200 Delivery DTO in
the existing success envelope. Exact physical count is required: integer 1–1000,
equal to the immutable task quantity. Mismatch returns 409 `QUANTITY_MISMATCH`, makes
no domain writes, logs only action/reason/requestId and directs the operator to the
coordinator. No partial verification, loss/return workflow or discrepancy database
entity was invented. Other approved conflicts include `DELIVERY_ALREADY_CLAIMED`,
`STALE_VERSION`, `INVALID_TRANSITION` and `IDEMPOTENCY_KEY_REUSED`.

Pickup is the transit transition; no extra PICKED_UP state or transit endpoint.
Volunteer arrival never verifies receipt. VERIFIED/CANCELLED are terminal. Quantity,
source, destination, campaign and requirement are never accepted as mutable body fields.

| Read route | Scope and projection |
| --- | --- |
| `GET /deliveries/available` | VOLUNTEER; eligible AVAILABLE/unclaimed tasks with active registered source/destination; minimized AvailableDelivery DTO, urgency derived from current requirement |
| `GET /deliveries` | VOLUNTEER own current assignment/history; CENTRE_MANAGER own outgoing; SHELTER_MANAGER own incoming; ADMIN campaign |
| `GET /deliveries/{id}` | Same participant/admin scope; volunteers may inspect unclaimed eligible AVAILABLE tasks with minimized DTO |

Lists accept category/state, limit (default 25/max 50), scoped cursor; centreId/shelterId
filters are admin-only. Available lists enforce AVAILABLE even if the caller omits
state and reject other state filters. Filters follow one bounded DEL Query; empty
pages keep continuation. Sorting is ascending delivery SK. Cursors bind route,
actor, role, campaign, organization and filters. No Scan or unbounded fetch loops.
Available projection caches organization and requirement Gets per distinct ID within
the <=50-record page, checks active/type/scope, and returns no partial campaign totals.

AvailableDelivery fields remain id, centreId, shelterId, category, unit, quantity,
state, urgency and version. Authorized full detail retains Delivery fields and adds
the permitted operational `centre`/`shelter` location projection: id, name, publicAddress
and optional valid coordinates. No staff email, phone, profile contents or beneficiary
information is added. Coordinates are displayed neither as GPS tracking nor a map.
List/mutation DTOs remain unchanged. API_SPECIFICATION documents this detail projection.

Released tasks lose volunteerId, so they no longer appear in that volunteer's own
history; no historical-assignment entity was added. Verified tasks retain volunteerId
and remain visible to their assigned volunteer. Timeline uses actual stored createdAt,
assignedAt, releasedAt, pickedUpAt, arrivedAt, verifiedAt and cancelledAt where present.
Verification actor/role is recorded in the immutable audit, without adding an
undocumented mutable actor field to delivery storage.

## Atomic conditions, quantities and idempotency

Every private route uses WarmBridgeJwtAuthorizer and the existing middleware's
access-token/current-profile check. Each mutation re-reads current actor, delivery,
applicable organizations and affected inventory/requirement/idempotency records
with `ConsistentRead: true`. Manager scope is checked before returning historical
idempotency results. Caller-supplied identity, role, campaign or assignment is rejected.

Claim, pickup, arrival and verification require registered active centre and shelter.
Release permits registered inactive organizations so the volunteer can relinquish
the task before an administrator releases the reservation; observed active flags and
versions remain transaction conditions. Existing inactive-organization cancellation
semantics are preserved. Missing/wrong-type/cross-campaign organizations fail closed.

| Transaction | Items, each targeting a distinct physical key |
| --- | --- |
| Claim / release / arrive (6) | Actor ConditionCheck; centre and shelter ConditionChecks; delivery Update; audit Put; idempotency Put |
| Pickup (7) | Same six plus inventory Update |
| Verify (8) | Same six plus inventory Update and requirement Update |

Actor conditions include active flag, role, campaign, identity, observed version and
manager organization assignment (or absence for volunteer). Organization conditions
include identity, type, campaign, version and applicable active flag. Delivery Update
conditions include state, version, identity, campaign, source/destination, requirement,
category, quantity and exact assignee, or `attribute_not_exists(volunteerId)` for claim.
Release removes volunteerId; it never frees the reservation by itself.

Inventory conditions compare observed version, identity/scope and all five counters.
Requirement verification conditions compare version, identity/scope, target, active
allocation, delivered count and status. Lower bounds are prechecked from validated
reads, then fenced by these exact values. This prevents races without unsupported
DynamoDB arithmetic comparisons. Counter arithmetic remains safe and nonnegative.

| Action | Inventory change | Requirement change |
| --- | --- | --- |
| Claim / release / arrive | None | None |
| Pickup q | reserved−q, inTransit+q | None |
| Verify q | inTransit−q, deliveredTotal+q | activeAllocatedQty−q, deliveredQty+q |
| Existing admin cancel q | reserved−q, available+q | activeAllocatedQty−q |

Each changed entity increments version/updatedAt. receivedTotal is preserved and
`receivedTotal=available+reserved+inTransit+deliveredTotal` remains enforced. Verification
preserves requestedQty and reuses shared status/quantity derivation. Reduced or
withdrawn targets do not invalidate committed quantities: verified excess remains
visible, and target zero remains CANCELLED. Claim/pickup/arrival never increase deliveredQty.

One conditional transaction creates the business change, immutable event and durable
idempotency result together. Claims racing other claims/cancellation have one winner.
Pickup and verification cannot move quantities twice, including with new keys after
the state advances. Failed conditions leave no partial stock, fulfillment or audit writes.
Audit actions are DELIVERY_CLAIMED, DELIVERY_RELEASED, DELIVERY_PICKED_UP,
DELIVERY_ARRIVED and DELIVERY_VERIFIED, reusing the existing safe event format.

Persistent replay uses existing actor/campaign/route/target scope and canonical body
hash, with seven-day TTL. Current role/scope precedes replay; replay precedes stale
state/version rejection. Exact authorized retries return the original response;
changed payloads return 409. Release remains replayable after assignment removal or
subsequent reclaim, returning only the original authorized response. No new data from
another volunteer's current assignment is exposed. Manager reassignment/inactive
profiles cannot use replay to escape current authorization.

On failure, authorization/idempotency and applicable state are re-read. Business
condition failures return a safe conflict; transient failures receive at most two
application attempts with jitter and fresh reads. Client expectedVersion stays fixed.
SDK errors are sanitized by existing helpers. After TTL deletion, permanent state/
version conditions still prevent duplicate transitions, but original-response replay
is no longer guaranteed.

## Frontend integration

- Volunteer `/volunteer/tasks`: real minimized available tasks, category filter,
  pagination and review links. `/volunteer/deliveries`: own assignments and history,
  category/state filters (including Verified). Detail route supports claim, release
  before pickup and arrival for the assigned volunteer; no volunteer pickup/self-verification.
- Centre `/centre/deliveries` and details: outgoing tasks, assigned volunteer reference,
  authorized locations, physically counted exact pickup with review and count checkbox.
- Shelter `/shelter/deliveries` and details: own incoming tasks and exact physical
  receipt verification, actual recorded timeline and current requirement fulfillment.
  Success refetches verified delivery, active allocation, remaining/unallocated need
  and overcommitment from the authoritative API; no optimistic fulfillment updates.
- Admin allocation history retains cancellation only for AVAILABLE/unclaimed records,
  refreshes on focus/reconnect, and links to read-only delivery details/timeline.

The existing shell, Inter, navy/amber theme, Tailwind v4 primitives, Lucide, Motion,
role guards and generic confirmation dialog are reused. Lists have bounded-page
empty/error/loading states and explicit refresh; no fake statistics or records.
Count mismatch explains coordinator resolution. No maps, uploads or notifications.

One RTK Query API adds Deliveries tags. All lifecycle actions invalidate Deliveries
and Allocations; pickup also Inventory; verification also Inventory/Requirements.
M11 confirm/cancel now invalidate Deliveries. New list/detail views refetch on focus,
reconnect and remount. Logout/account switching preserves existing cache/epoch protections.
Pending clicks are blocked. Uncertain review snapshots retain exact body/key and
display data even if a background refresh loses access; known rejection requires
refresh and deliberate new review. Dialogs preserve keyboard/reduced-motion behavior.

## Files added or modified

Added:

- `Backend/src/repositories/{delivery-read,delivery-write}.repository.ts`
- `Backend/src/services/delivery.service.ts`, `Backend/tests/unit/delivery-lifecycle.test.ts`
- `Frontend/src/features/deliveries/{api,contracts}.ts` and `DeliverySummary.tsx`
- `Frontend/src/pages/{DeliveriesPage,DeliveryDetailPage}.tsx`, `Frontend/tests/deliveries.test.tsx`
- This report, `docs/delivery-infrastructure-review.json`
- `Frontend/docs/deliveries/responsive-checks.json` and 26 viewport PNGs

Modified:

- `Backend/template.yaml`, `Backend/README.md`, `Backend/src/handlers/deliveries.ts`
- `Backend/src/repositories/audit.repository.ts`, `Backend/src/schemas/delivery.ts`,
  `Backend/src/types/allocations.ts`
- `Frontend/README.md`, `Frontend/src/services/api.ts`, `Frontend/src/app/router.tsx`
- `Frontend/src/features/allocations/api.ts`, `Frontend/src/layouts/DashboardLayout.tsx`
- `Frontend/src/pages/{DashboardPage,AllocationsPage}.tsx`, `docs/API_SPECIFICATION.md`

Ignored baselines, build and browser helpers are local validation artifacts. No
dependencies, lockfiles or unrelated source files were changed for M12.

## Validation, responsive evidence and SAM review

| Check | Local result |
| --- | --- |
| Backend typecheck | Passed |
| Backend tests | 504 passed / 10 files: 456 baseline + 48 new |
| SAM validate --lint | Passed |
| SAM build | Passed, seven existing Lambda functions |
| Frontend typecheck | Passed |
| Frontend ESLint | Passed |
| Frontend tests | 184 passed / 7 files: 161 baseline + 23 new |
| Frontend production build | Passed; existing large-chunk warning remains |
| git diff --check from both directories | Passed |
| Offline transformed SAM/IAM inspection | Passed |
| Responsive render | 13 scenes × 5 widths = 65 passed; no horizontal overflow or broken logos |

Backend regressions cover approved/invalid transitions, existing AVAILABLE schema,
strict bodies/roles/scopes/counts, strong reads, one-winner claim/cancel, release/reclaim,
duplicate/replayed transitions, stale delivery/inventory/requirement versions, revocation,
rollback/audit atomicity, transient retries/lost responses, safe arithmetic, minimized
reads, scoped cursors and reduced/withdrawn targets. Existing M11 cancellation/allocation
tests pass. Frontend regressions cover navigation, role actions, exact bodies, count
review, pending duplicate protection, uncertainty across background refresh, conflicts,
state history, manager scopes, actual fulfillment refresh and admin cancellation visibility.

All behavioral tests use mocks and synthetic local records. The memory transaction
simulator checks conditions before staged writes; it is not deployed DynamoDB/IAM proof.
Responsive evidence uses actual React DOM captured by component tests with production
CSS/fonts/logo in hidden Chrome, HTTP network blocked, at 375/640/768/1024/1440px.
It checks overflow, labels/field touch heights, logo and 240px desktop sidebar. Static
captures and component tests are not hosted E2E or accessibility certification.
Mobile shelter verification, desktop pickup review and verified fulfillment/timeline
captures were visually inspected; confirmation fits the viewport and counters remain
distinct from active commitments.

Offline SAM transform compares the M11 baseline to the built template after packaging/
metadata normalization: **45 existing resource IDs retained, 53 total**. The eight
additions are invoke permissions for the eight approved routes. Only API paths and
DeliveriesFunctionRole's additional Query grant change existing resource configuration.
The new query is restricted to the existing table ARN and `CAMP#*#DEL` LeadingKeys.
Existing scoped Get and transaction-only Put/Update/ConditionCheck grants suffice;
no Scan, Delete, wildcard action or nontransactional business-write grant was added.
Operations IAM, table, Cognito, JWT, public health/directory, CORS/preflight, throttling,
Node.js 22/x86_64, 256MB/10s, JSON logging and seven-day retention remain unchanged.
No resource deletion/replacement, new table/index/function/service, or dependency cycle.

## Limits and owner-run deployment

- No genuine specification conflict remains. Named routes/states and the existing
  combined entity are preserved; optional operational detail projection is documented.
- Live AWS authorization, IAM execution, throughput/latency and concurrency are still
  owner-run. Existing API/table budgets and ten-second timeout were not raised.
- Small-campaign listing uses filtered bounded pages; sparse pages can be empty with
  continuation. No total is inferred from an incomplete list. Available metadata lookups
  are cached within the bounded page, not an unbounded organization directory load.
- No private contact data exists in the approved organization schema. Existing public
  organization names/addresses are projected only for authorized operational detail.
- Inactive organizations require coordinator intervention for physical lifecycle
  actions; assigned volunteers may still release before existing admin cancellation.
- Timeline stores latest claim/release timestamps, not a separate assignment history.
  Released tasks disappear from the releasing volunteer's own list as specified.
- Unknown outcomes should retain the mounted review and retry the same action. After
  navigation/reload, reconcile current delivery state before starting another action.
- Exact counts only; discrepancy resolution, photos, QR/OTP, geofencing, loss/returns,
  analytics and Milestone 13 are outside this milestone. Nothing was deployed.

Run from Backend after review:

```powershell
npm.cmd run typecheck
npm.cmd run test
sam validate --lint
npm.cmd run build
git diff --check

# Owner-run only. Review and approve the proposed change set.
sam deploy --template-file .aws-sam/build/template.yaml --stack-name warmbridge-dev --region ap-south-1 --capabilities CAPABILITY_IAM --resolve-s3 --confirm-changeset
```

From Frontend: `npm.cmd run typecheck`, `npm.cmd run lint`, `npm.cmd run test`,
`npm.cmd run build`, `git diff --check`. Publish the frontend using the existing
authorized hosting process; no hosting changes were made.

## Manual live verification after owner deployment

Use existing approved role accounts and legitimate existing delivery records.
Do not create users, forge counters, manually migrate records or reset live inventory.
Run competing-account/revocation/load scenarios only in an isolated approved environment.

1. Review the change set: eight new invoke permissions, API route updates and one
   scoped Query grant; no replacement/deletion of deployed resources. Verify health,
   public directory, native JWT and unauthenticated approved-origin OPTIONS.
2. Missing/expired/ID tokens fail; donors cannot use delivery APIs. Check current
   active profiles/campaign isolation. Centre/shelter lists/details remain own-scope;
   another volunteer cannot inspect an assigned task. Available projections omit
   requirement IDs, assignees, timeline/private metadata and operational addresses.
3. Use an existing M11 AVAILABLE task. Record initial quantity, delivery version,
   inventory and requirement. Preview/listing/detail reads must not move counters.
4. Claim with an approved volunteer using `{expectedVersion}` and one saved UUID key.
   Verify ASSIGNED, exact authenticated volunteerId, assignedAt/version increment,
   one audit/key record and no stock/requirement movement. Replay exact key/body;
   changed payload must conflict. Two volunteers claiming, or claim/cancel racing:
   exactly one winner and conserved reservation.
5. Release ASSIGNED before pickup; assignment removed, AVAILABLE/releasedAt/version,
   reservation preserved. Reclaim deliberately. Verify another volunteer cannot act
   on that assignment, and old release history/replay respects current authorization.
6. Owning centre physically counts and reviews `{expectedVersion,actualQuantity}`.
   Exact pickup gives IN_TRANSIT/pickedUpAt, reserved−q/inTransit+q once; active
   allocation/delivered fulfillment unchanged. Mismatch/stale/repeated/new-key pickup
   must not move stock. Volunteer/admin cannot impersonate the centre.
7. Assigned volunteer submits `/arrive`: AWAITING_VERIFICATION/arrivedAt; stock remains
   inTransit, allocated and delivered quantities unchanged. No volunteer verification
   or skipped-stage endpoint is available.
8. Owning shelter counts and reviews exact physical receipt. Verify VERIFIED,
   verifiedAt, audit actor = shelter manager, inTransit−q/deliveredTotal+q, active−q/
   delivered+q, target preserved and shared status/remaining/unallocated/overcommit
   formulas correct. Repeat/race verification: fulfillment increments once.
9. In an isolated environment, revise target during transit/verification, including
   below commitment or zero. Existing task may complete; target zero remains CANCELLED.
   Requirement revision/revocation races fail safely with no partial stock/audit writes.
10. Check available/personal/history filters and empty-page cursors, detail addresses,
    recorded timeline, role-only actions, exact-count keyboard reviews and all five
    widths. Successful actions refresh deliveries/allocation history and affected
    stock/requirements. Admin cancellation disappears after claim. No optimistic
    fulfillment, background mutation retries or fabricated totals.
11. Recheck donor signup/pledges, centre receipts/walk-ins/inventory, shelter target
    changes, admin allocation/cancellation, logout/cache isolation and sanitized logs.
    Do not print access tokens, credentials, complete events or private user contents.

None of these live checks or deployment commands was executed here.

## Milestone 12.1 successor

The approved delivery discrepancy enhancement supersedes the former exact shelter receipt rule and five-counter inventory invariant. Exact pickup and other workflow boundaries remain. Current contracts, seven-counter accounting, actual fulfillment and explicit ADMIN write-off are documented in [DELIVERY_DISCREPANCY_MILESTONE.md](DELIVERY_DISCREPANCY_MILESTONE.md). Validation counts above are historical evidence for this milestone, not current test counts.
