# Milestone 11: allocation and matching

Implemented locally on 18 December 2026. No deployment, live AWS verification,
live records, users, commit or push. Existing dirty changes were preserved.
Reviewed the six authoritative specifications and the M9/M10 implementation reports.

## Implementation and API contracts

The existing Operations function now supports deterministic read-only previews,
individual reservation confirmation and confirmed history. A Deliveries function
supports administrative cancellation. `/admin/allocations` uses the existing shell,
role guard, shared components, theme, Motion and RTK Query API; no dependencies added.

All four routes require `WarmBridgeJwtAuthorizer`, an access token and a current,
active ADMIN profile in the configured campaign. Backend checks enforce this
independently of frontend routing. Responses retain existing envelopes and safe DTOs.

| Route | Strict body or documented query | Result |
| --- | --- | --- |
| `POST /allocations/generate` | `{}` or `{ "category": "BLANKET" }` | 200 `{proposals, generatedAt, remainingUnallocated}` |
| `POST /allocations/confirm` | Body below; UUID `Idempotency-Key` | 201 Delivery DTO |
| `GET /allocations` | Optional `category`, `state`, `centreId`, `shelterId`, `limit`, `cursor` | 200 Delivery DTO list and `meta.nextCursor` |
| `POST /deliveries/{id}/cancel` | `{ "expectedVersion": 1 }`; UUID `Idempotency-Key` | 200 Delivery DTO |

The confirmation request accepts exactly these five fields:

```json
{
  "centreId": "centre-a",
  "requirementId": "req-a",
  "quantity": 30,
  "expectedInventoryVersion": 1,
  "expectedRequirementVersion": 1
}
```

Quantity must be an integer from 1 through 1000. Versions are positive safe integers.
Unknown fields are rejected. Category, shelter, campaign and inventory key are derived
from current server records. Insufficient quantity is rejected, never reduced silently.
Lists default to 25, maximum 50 evaluated records, ascending delivery SK order.
Filters run after reads; empty filtered pages retain continuation. Cursors bind
actor, campaign and filters. Storage keys, internal discriminators and profiles are omitted.

## Planner and input bounds

`algorithms/allocation.ts` is pure and immutable. It orders requirements by CRITICAL,
HIGH, NORMAL, then actual creation time and stable ID. Within each requirement it
matches campaign/category and orders centres by known Haversine distance ascending,
then stable centre ID. Unknown distances sort last with stable ID ties. Missing,
incomplete, nonfinite or out-of-range coordinates produce `null`; real zero is valid.
Distances are explicitly straight-line, never road distances or travel times.

Scratch stock and need counters allocate `min(available, unallocatedNeed)`, supporting
partial fulfillment and multiple centres without double counting. Inactive/missing/
wrong-type organizations, cancelled requirements, fulfilled/fully committed or
overcommitted demand and unavailable stock are excluded. The optional category
filter applies consistently. Proposals retain the original inventory/requirement
versions; the planner does not predict post-confirmation versions. Unmet demand is
grouped by eligible requirement. Identical valid inputs are independent of input order.

The loader queries the entire configured INV, REQ and ORG partitions, in parallel
across domains and sequentially within each domain. It uses no Scan, per-row Get,
filter that hides input size, index or audit-history load. The approved maximum is
**2,000 records per partition**, including inactive records and other categories.
Each Query reads at most 50 records; pagination follows LastEvaluatedKey. An extra
one-record probe handles an exact-limit continuation. A finite maximum of 2,001
queries per partition also bounds abnormal/very small pages; normal full pages need
at most 41. Overflow returns HTTP 413 `PROCESSING_LIMIT_EXCEEDED`, with no partial
plan and no writes. Corrupt stored records or cursor progress fail closed.

## Combined delivery entity and transactional guarantees

There is exactly one allocation/delivery record:
`PK=CAMP#<campaignId>#DEL`, `SK=<server-generated UUID>`, `entityType=DELIVERY`.
Confirmation creates `state=AVAILABLE`, version 1, with no volunteer assignment.
Cancellation sets `state=CANCELLED`, increments version and adds `cancelledAt`.
Approved identity/category/quantity/history fields are preserved. The schema/DTO
allow the documented optional lifecycle timestamps for future compatibility;
claiming, pickup, transit and verification endpoints remain unimplemented.

Terminology conflict resolved explicitly: the request sometimes says “status”,
but DATABASE_SCHEMA/API_SPECIFICATION require **`state`** for deliveries and filters.
The implementation preserves `state` throughout storage, DTOs and UI.

All authoritative profile, organization, requirement, inventory, delivery and
idempotency Gets use `ConsistentRead: true`. Preview and history Queries also use
consistent reads. Confirmation/cancellation each commit **one eight-item transaction**:

| Item | Atomic protection/change |
| --- | --- |
| Actor profile | Current active ADMIN, campaign, identity, version and no organization assignment |
| Centre organization | Correct type, campaign, identity, version and applicable active state |
| Shelter organization | Correct type, campaign, identity, version and applicable active state |
| Inventory | Exact observed version and all five counters, centre/category/campaign/discriminator; move available ↔ reserved, increment version/time |
| Requirement | Exact observed version, target, active/delivered counters, status and identity/scope; change active commitment only and derive status |
| Combined delivery | Conditional nonexistence Put on confirm; identity/version/AVAILABLE plus `attribute_not_exists(volunteerId)` on cancel |
| Immutable audit | Conditional Put, actor/request identity and safe quantity/state metadata |
| Persistent idempotency | Conditional Put of canonical request hash and original safe response |

Each physical item appears once. Organization types prevent a centre/shelter key
collision. Sufficient stock/need is precomputed from validated strong reads; exact
counter and version conditions make that decision atomic without unsupported
arithmetic comparisons. Inventory conservation and safe nonnegative quantities are
validated before constructing writes. Updates preserve received/in-transit/delivered
stock totals and requirement target/delivered counters. Any failed condition aborts
the entire transaction, including delivery, audit and idempotency writes.

Relevant commit races cannot bypass those conditions: actor/org revocation,
stock/need contention, target revisions, assignment and future delivery transitions.
Failures reread authorization/idempotency and relevant authoritative state for
business conflicts. Transient failures receive at most two application attempts,
with jitter and fresh reads; submitted expected versions remain fixed. Expected
business conflicts use existing 409 codes; temporary dependency failures use 503.
Logs contain only action/request/status, without raw SDK messages or user contents.

Persistent idempotency reuses `IDEMP#<opaque-sub>` and campaign/method/route/target hash
plus UUID key. Current authorization precedes replay; replay precedes stale state
checks. Same key/body returns the committed original result, including concurrent
or lost-response retries. Changed payload returns `IDEMPOTENCY_KEY_REUSED` (409).
The existing seven-day TTL remains; existing expired rows stay authoritative until
deleted. After deletion, old expected versions still prevent a duplicate transition,
but the original response can no longer be replayed.

Cancellation is implemented. Only AVAILABLE/unclaimed tasks qualify. Reserved stock
and active requirement commitment must each cover the authoritative delivery quantity.
Cancellation allows **registered inactive organizations**, consistent with the approved
reservation cancellation contract, so stock is not stranded. It conditions their
observed active flag, identity/type/campaign and version, rejecting changes during
commit; confirmation still requires both organizations active. Withdrawn target zero
remains CANCELLED, verified deliveries are preserved, and overcommitment after target
reductions is supported. Requirement edits never automatically cancel deliveries.

## Frontend behavior

The admin navigation and overview link open the allocation workspace. Independent,
bounded supply/demand pages show actual available inventory and unallocated needs
per category, with explicit page scope and no misleading campaign totals. Organization
references are shown honestly; no shelter directory/name data was invented.

Generation has category/loading/error/empty/processing-limit states. Proposals show
source/destination, quantity/unit/category, urgency, reason, nullable straight-line
distance and unmet demand. Explicit review explains reservation and task creation.
Only the five approved confirmation fields are sent. No bulk confirmation exists.

The shared confirmation dialog prevents duplicate pending submissions and retains
the exact reviewed body/key after an uncertain result. Known rejection requires
new review. Success or business conflict clears the **entire preview**, refreshes
Inventory/Requirements/Allocations and requires explicit generation before another
proposal. History supports real states, category/centre/shelter filters and pagination.
Only AVAILABLE/unclaimed rows expose explicit cancellation review. Cancellation
explains stock release and preserves target/verified delivery semantics. It refreshes
all affected caches, clears proposals and leaves replanning to the administrator.

## Important files

Added:

- `Backend/src/algorithms/{allocation,distance}.ts`
- `Backend/src/types/allocations.ts`, `Backend/src/schemas/delivery.ts`
- `Backend/src/repositories/{allocation-input,allocation-write,delivery}.repository.ts`
- `Backend/src/services/allocation.service.ts`, `Backend/src/handlers/deliveries.ts`
- `Backend/tests/helpers/allocation-fixtures.ts`
- `Backend/tests/unit/{allocation-planner,allocations}.test.ts`
- `Frontend/src/features/allocations/{api,contracts}.ts`
- `Frontend/src/pages/AllocationsPage.tsx`, `Frontend/tests/allocations.test.tsx`
- This report, `docs/allocations-infrastructure-review.json`
- `Frontend/docs/allocations/responsive-checks.json` and 16 PNGs

Modified:

- `Backend/template.yaml`, `Backend/README.md`, `Backend/src/handlers/operations.ts`
- `Backend/src/repositories/{audit,organization}.repository.ts`, `Backend/src/utils/request.ts`
- `Frontend/README.md`, `Frontend/src/services/api.ts`, `Frontend/src/app/router.tsx`
- `Frontend/src/layouts/DashboardLayout.tsx`, `Frontend/src/pages/DashboardPage.tsx`

Ignored build/visual/review helpers are local validation artifacts. Pre-existing dirty
files outside this manifest were not changed for this milestone.

## Validation and infrastructure review

All required commands passed locally. Mock transaction tests do not establish
deployed IAM behavior or full live DynamoDB concurrency.

| Check | Result |
| --- | --- |
| Backend typecheck | Passed |
| Backend tests | 456 passed in 9 files: 352 existing + 104 new, including focused pre-deployment review |
| SAM lint | Passed |
| SAM build | Passed, seven Lambda functions |
| Frontend typecheck | Passed |
| Frontend ESLint | Passed |
| Frontend tests | 161 passed in 6 files: 135 existing + 26 new |
| Frontend production build | Passed; existing large-chunk warning remains |
| `git diff --check` from both directories | Passed |
| Offline transformed SAM review | Passed |
| Responsive layouts | 8 scenes × 5 widths = 40 passed |

Tests cover planner priority/age/ID/distance ordering, immutability, bounds, scratch
allocation, categories/campaigns and eligibility; strict API/auth/version checks;
strong reads and complete bounded pagination; transaction races, rollback, revocation,
idempotency, lost responses, retry exhaustion, history and cancellation invariants.
Frontend tests exercise role guards, states, exact payloads, duplicate protection,
uncertain retry keys, cache invalidation, stale recovery, distance labels, history,
cancellation and explicit replanning. All use synthetic local mocks.

Focused pre-deployment review found no runtime defect or transaction-condition
bypass. Two regressions were added to `Backend/tests/unit/allocations.test.ts`:
3,600 available stock and 2,400 unallocated demand produce proposals of
1,000/1,000/400 that satisfy the strict confirmation schema; confirmation and
cancellation use the same single DEL record, with stale shared-row versions rejected.
An individual stored requirement above the existing 1,000 target limit fails schema
validation before preview or confirmation writes. Thus aggregate demand may exceed
1,000 while each eligible requirement/proposal remains bounded. Runtime code,
frontend and SAM were unchanged by this review. Backend typecheck, all 456 tests
and `git diff --check` passed again; prior build/frontend results above remain from
milestone implementation. No live operations were performed.

The offline transform compares the pre-milestone template with the built template,
normalizing packaging/metadata. All **38 existing resource IDs remain**. The result
has **45 resources**: new Deliveries Lambda, execution role, seven-day log group,
cancel invoke permission and three Operations route invoke permissions. Existing
configuration changes are limited to HTTP API paths and Operations IAM; Lambda code
bundles update normally. Table, Cognito, JWT issuer/audience, health/directory auth,
CORS, preflight, throttling, runtime and other resources are preserved. Dependencies
are acyclic. No tables, indexes, streams, backup features or unrelated services added.

IAM uses the existing table ARN and domain LeadingKeys. Operations can Get USER/ORG/
INV/REQ/IDEMP, Query INV/REQ/ORG/DEL, transaction-Put DEL/AUDIT/IDEMP, transaction-Update
INV/REQ and transaction-ConditionCheck USER/ORG. Deliveries can Get USER/ORG/INV/REQ/
DEL/IDEMP, transaction-Put AUDIT/IDEMP, transaction-Update INV/REQ/DEL and transaction-
ConditionCheck USER/ORG. It has no Query or delivery-creation permission. No wildcard
action, table Scan, Delete or unrelated resource permission was introduced. Transaction
IAM follows [AWS's underlying item-action permissions and EnclosingOperation guidance](https://docs.aws.amazon.com/amazondynamodb/latest/developerguide/transaction-apis-iam.html).
Expression aliases protect reserved attributes such as state/status/version/available;
see [AWS reserved-word guidance](https://docs.aws.amazon.com/amazondynamodb/latest/developerguide/ReservedWords.html).

Responsive evidence renders actual test-captured React DOM with production CSS,
fonts and logo in Chrome, all HTTP network blocked, at 375/640/768/1024/1440px.
No horizontal overflow or broken logo; fields have labels and at least 44px height;
desktop shell remains 240px. Mobile/desktop proposals and modal reviews were inspected.
Static rendering plus component tests are not hosted-browser E2E or accessibility certification.

## Limits and owner-run deployment

- Preview queries are not one atomic campaign snapshot. Concurrent changes can make
  proposals stale; every confirmation checks current records and transaction conditions.
- The approved 2,000-record cap is a processing boundary, not a latency guarantee.
  Existing 10-second timeout and table budget caps remain. Live latency/throttling at
  the campaign boundary needs owner-run measurement; no partial result is returned.
- Corrupt stored coordinates fail stored-schema validation; the pure distance helper
  treats invalid/missing coordinates as unknown. No geocoding or fabricated positions.
- Supply/demand/history are paginated, not analytics. Organization references are used
  where an authorized name directory does not exist. Preview itself is bounded, unpaginated.
- Uncertain dialog snapshots last while the page is mounted. After leaving/reloading,
  reconcile history before starting another action. No offline mutation queue exists.
- The existing frontend large-chunk warning remains. No unrelated bundle redesign.
- Live deployment/IAM/concurrency and hosted E2E remain owner-run. No unresolved
  cancellation blocker; later volunteer lifecycle work remains out of scope.

Run from the repository root:

```powershell
Set-Location Backend
npm.cmd run typecheck
npm.cmd run test
sam validate --lint
npm.cmd run build
git diff --check

# Owner-run only; review and approve the CloudFormation change set.
sam deploy --template-file .aws-sam/build/template.yaml --stack-name warmbridge-dev --region ap-south-1 --capabilities CAPABILITY_IAM --resolve-s3 --confirm-changeset

Set-Location ../Frontend
npm.cmd run typecheck
npm.cmd run lint
npm.cmd run test
npm.cmd run build
git diff --check
```

## Manual live verification after owner deployment

Use existing accounts and legitimate existing stock/requirements. Do not create users,
inject counters, reset inventory or fabricate AWS records. Use isolated environments
for revocation/race/load tests; mock regressions already cover destructive scenarios.

1. Review the change set: no replacement/deletion of table, Cognito or existing IDs.
   Check Lambda routes, exact-table IAM and seven-day log retention after deployment.
2. Verify public `/health`, `/collection-centres` and approved-origin unauthenticated
   OPTIONS for allocation/cancellation. Verify missing/expired/ID tokens rejected.
3. Verify ADMIN access; donor/centre/shelter/volunteer blocked. Current inactive or
   cross-campaign profiles remain forbidden and `/me` behavior is preserved.
4. Generate `{}` and optional category preview. Compare current supply/demand and
   priority/distance/null labels. Verify preview creates no reservations, tasks or audits.
5. Review one legitimate proposal. Confirm the exact five-field body with one saved
   UUID key. Verify available−q/reserved+q, requirement allocated+q, versions, exactly
   one AVAILABLE/unclaimed DEL, audit and idempotency record; conserved totals.
6. Repeat that key/body: original result, no additional writes. Reuse with changed
   payload: 409. Old preview versions or simultaneous competing confirmations:
   one valid commit and clear conflicts; never over-reserve or over-allocate.
7. UI success/conflict clears every old proposal and refetches all three domains.
   Regeneration must be deliberate. Check loading, errors, limit message, pagination
   including filtered-empty pages, keyboard review and all five viewport widths.
8. Review cancellation of that AVAILABLE/unclaimed task. Save expectedVersion/key,
   confirm once and retry exactly: release once; CANCELLED/version/cancelledAt;
   target and delivered counters unchanged; audit atomic. A fresh key cannot release
   it twice. Assigned/ineligible tasks stay protected; no lifecycle endpoint is added.
9. Verify cancellation clears preview and refreshes stock, requirements and history;
   only explicit generation replans. Legitimate withdrawn requirements remain withdrawn.
10. Recheck existing donor registration/pledges, centre receipts/walk-ins/inventory,
    shelter requirements, logout/cache isolation and sanitized errors/logs. Do not
    print tokens, raw events or user contents during verification.

Read-only smoke commands (credentials supplied securely through existing environment):

```powershell
$stackDescription = aws cloudformation describe-stacks --stack-name warmbridge-dev --region ap-south-1 --output json | ConvertFrom-Json
$apiBase = ($stackDescription.Stacks[0].Outputs | Where-Object OutputKey -eq ApiBaseUrl).OutputValue
$adminHeaders = @{ Authorization = "Bearer $env:WARMBRIDGE_ADMIN_ACCESS_TOKEN" }
curl.exe -i "$apiBase/health"
curl.exe -i "$apiBase/allocations"
curl.exe -i -X OPTIONS "$apiBase/allocations/confirm" -H 'Origin: http://localhost:5173' -H 'Access-Control-Request-Method: POST' -H 'Access-Control-Request-Headers: authorization,content-type,idempotency-key'
Invoke-RestMethod -Uri "$apiBase/allocations?limit=25&state=AVAILABLE" -Headers $adminHeaders
Invoke-RestMethod -Method Post -Uri "$apiBase/allocations/generate" -Headers $adminHeaders -ContentType application/json -Body '{}'
```

Confirmation and cancellation writes require deliberate review in the implemented UI
or an owner-prepared exact request. None of these live commands was executed here.

## Milestone 12.1 successor

The approved delivery discrepancy enhancement supersedes the former exact shelter receipt rule and five-counter inventory invariant. Exact pickup and other workflow boundaries remain. Current contracts, seven-counter accounting, actual fulfillment and explicit ADMIN write-off are documented in [DELIVERY_DISCREPANCY_MILESTONE.md](DELIVERY_DISCREPANCY_MILESTONE.md). Validation counts above are historical evidence for this milestone, not current test counts.
