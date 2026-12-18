# Collection centre receipts and inventory milestone

Implemented locally on 18 December 2026. No deployment, live AWS writes, account creation,
record deletion, counter reset, authentication change, commit or push was performed.
The existing dirty workspace was preserved. Earlier milestone sections in the READMEs
are historical; this report describes the current receipt milestone.

## Specifications reviewed

The implementation follows `SYSTEM_ARCHITECTURE.md`, `DATABASE_SCHEMA.md`,
`API_SPECIFICATION.md`, `BACKEND_TECH_STACK.md`, `FRONTEND_TECH_STACK.md` and
`WarmBridge_UI_UX_Guidelines.md`. Existing authentication, organization/profile reads,
schemas, SDK client, persistent idempotency, audit, transaction and response helpers
were reused. The browser still uses the existing dashboard shell and single RTK Query
API, shared UI primitives, Inter, Tailwind v4, navy/amber theme, Lucide and Motion.

## API contracts

All four routes require the existing native JWT authorizer and current active profile.
Every mutation also requires the existing UUID `Idempotency-Key` header. Bodies are
strict: unknown fields, fractions, nonpositive quantities and invalid enum values fail.

| Route | Role and scope | Body / query | Success |
| --- | --- | --- | --- |
| `POST /donations/{id}/receive` | CENTRE_MANAGER; active assigned CENTRE; same campaign and donation centre | `{ "expectedVersion": 1, "actualQuantity": 8 }`; count 1..pledgedQty | 200 Donation DTO |
| `POST /donations/walk-in` | CENTRE_MANAGER; active assigned CENTRE in configured campaign | `{ "category": "BLANKET", "quantity": 5, "condition": "NEW" }`; quantity 1..1000; no caller-supplied centreId/donorId | 201 Donation DTO |
| `POST /donations/{id}/cancel` | DONOR; owns pledge in configured campaign | `{ "expectedVersion": 1 }` | 200 Donation DTO |
| `GET /inventory` | CENTRE_MANAGER assigned centre; ADMIN configured campaign | optional `centreId`, `category`, `limit` (default 25, max 50), `cursor` | 200 Inventory DTO list + cursor |

Categories: BLANKET, JACKET, SWEATER, SOCKS. Conditions: NEW, GOOD. Units come from
the shared category mapping: blanket, jacket, sweater, pair. A centre manager may
repeat their own centreId filter, but cannot use it to broaden scope.

Mutation envelopes remain `{success:true,data:DonationDto,requestId}`. Lists remain
`{success:true,data:InventoryDto[],meta:{nextCursor:string|null},requestId}`.
Errors use the existing `{success:false,error:{code,message},requestId}` envelope.
Relevant conflicts: `STALE_VERSION`, `INVALID_TRANSITION`, `QUANTITY_MISMATCH`,
`IDEMPOTENCY_KEY_REUSED` (409). Excess receipt quantity directs the operator to a
separate walk-in record. Wrong-role requests are forbidden; missing or inaccessible
donation references return the existing indistinguishable 404.
An admin filter for an unknown/non-centre organization returns NOT_FOUND (404), so
an input mistake does not trigger the client's account-revocation handling for 403.

Donation DTOs omit donor identity and physical storage keys. They retain pledgedQty,
receivedQty, origin, status, version and applicable receipt/cancellation timestamps.
Receipt preserves the original pledge. Only PLEDGE+RECEIVED records show a quantity
difference; a walk-in is a received donation with pledgedQty=0, not a shortfall.

## Inventory model and reads

One existing table, no new indexes or condition-specific buckets:

```json
{
  "PK": "CAMP#winter-demo-2026#INV",
  "SK": "centre-a#BLANKET",
  "entityType": "INVENTORY",
  "campaignId": "winter-demo-2026",
  "centreId": "centre-a",
  "category": "BLANKET",
  "receivedTotal": 8,
  "available": 8,
  "reserved": 0,
  "inTransit": 0,
  "deliveredTotal": 0,
  "version": 1,
  "createdAt": "2026-12-18T00:00:00.000Z",
  "updatedAt": "2026-12-18T00:00:00.000Z"
}
```

This is an illustrative record, not seeded data. Every stored record is validated.
Counters are nonnegative safe integers; version is a positive safe integer. BigInt
comparison verifies `receivedTotal = available + reserved + inTransit + deliveredTotal`
without silently rounding a large sum. Arithmetic overflow rejects the action.
The public Inventory DTO is centreId, category, mapped unit, those five counters,
version and updatedAt. Storage keys, discriminator and campaign internals are omitted.

Business reads use ConsistentRead. Inventory listing performs one bounded Query;
centre queries use `begins_with(SK, "<assigned-centre>#")`. Admin category filtering
uses a Query filter and can produce an empty page with a continuation cursor. The
client preserves that cursor. Cursors bind user, campaign, role, centre and category;
inventory composite keys use a separate cursor validator without loosening domain IDs.
Returned rows are checked against registered CENTRE organizations. Admins can inspect
historical stock at an inactive registered centre; inactive centres cannot receive.
An orphan or invalid stock row fails the read rather than appearing as zero stock.

## Transactions, concurrency and idempotency

Stock is lazily initialized by a conditional complete Put **inside** an authorized
receipt transaction. There is no independent stock initialization/mutation API.
Competing creators cannot overwrite stock: the loser rereads and attempts a versioned
increment. Existing stock updates condition on the observed version, all five counters,
campaign, centre, category and discriminator. They change only receivedTotal,
available, version and updatedAt, preserving other counters and createdAt.

| Transaction | Operations on distinct items |
| --- | --- |
| Receipt (6) | Actor ConditionCheck; active centre ConditionCheck; conditional donation Update; conditional inventory Update/initial Put; audit conditional Put; idempotency conditional Put |
| Walk-in (6) | Actor ConditionCheck; active centre ConditionCheck; donation conditional Put; inventory Update/initial Put; audit conditional Put; idempotency conditional Put |
| Cancellation (4) | Actor ConditionCheck; conditional donation Update; audit conditional Put; idempotency conditional Put |

Actor checks include current role, active flag, campaign, identity, observed profile
version and organization assignment. Centre checks include active/type/campaign/id
and observed organization version. Donation transitions condition on PLEDGED, origin,
version, owner, centre, campaign, original pledged quantity, zero received quantity
and discriminator. A received quantity cannot be changed through these handlers.
No transaction contains two operations for the same physical item. A cancelled
pledge performs no inventory read or mutation. Receipt/cancellation races have one
winner because both condition the same original donation state/version.

Audit actions are DONATION_RECEIVED, WALK_IN_RECEIVED and DONATION_CANCELLED, reusing
the existing record layout and actor/request metadata. They capture the actual count,
inventory delta (zero for cancellation) and applicable transition. No token, email,
credentials, complete event or request body is logged.

Existing persistent idempotency uses `IDEMP#<opaque-sub>` and a route hash/key sort
key. Campaign, POST route and target enter the route hash; the canonical validated
body enters the request hash. Authorization and donation ownership precede replay;
replay precedes terminal-state rejection. A matching result is authoritative even if
its seven-day expiresAt timestamp has passed while the row still exists. A changed
body returns IDEMPOTENCY_KEY_REUSED. Once TTL deletes a receipt/cancellation replay
record, permanent donation state/version still prevents a second transition.

After transaction failure the service rereads current authorization, donation and
idempotency state. Matching concurrent commits replay their result. Stock contention
or transient failures get at most one additional application attempt (two total),
with a small jitter and fresh reads; generated walk-in identity and submitted scope
remain unchanged within those attempts. Exhausted stock contention is a conflict;
exhausted transient failures return dependency-unavailable. SDK retry behavior remains
the existing client default. Failed transactions leave no partial donation, stock,
audit or idempotency writes.

## Infrastructure and IAM review

`Backend/template.yaml` reuses DonationsFunction for all donation mutations. Its
GetItem scope adds inventory; transactional PutItem scope adds first-stock creation;
transactional UpdateItem is limited to donation/inventory partitions. Existing
ConditionCheckItem remains USER/ORG only. Writes are restricted by
`dynamodb:EnclosingOperation = TransactWriteItems` and LeadingKeys conditions on
the existing table ARN. No DeleteItem, Scan or wildcard table/action permission was
added. Campaign is enforced by trusted configuration and repository/transaction
conditions; IAM retains the existing `CAMP#*#...` partition-family convention.

OperationsFunction is read-only: GetItem for USER/ORG, Query for INV. It inherits
Node.js 22, x86_64, 256 MB, 10 seconds and JSON logging, and has a seven-day log group.
All four routes explicitly use WarmBridgeJwtAuthorizer. Public health/directory,
existing routes, Cognito, table, CORS/preflight, throttling and existing log groups
are preserved. No queue, extra table, stream, backup feature or other service added.

The locally transformed built SAM template contains 31 resources, up from 24:
Operations Lambda, its role/log group/invoke permission, and three donation route
invoke permissions. No old resource was removed. Resource properties for table,
Cognito, health, identity and post-confirmation remain unchanged after normalizing
build-only packaging/metadata. The dependency graph is acyclic. See
`centre-receipt-infrastructure-review.json` for the local transform review result.
The transform used synthetic package/account placeholders in memory and made no AWS
calls; it is not a deployable packaged template or a live change-set review.

For expression compatibility, reserved fields use attribute aliases following the
[DynamoDB reserved-word guidance](https://docs.aws.amazon.com/amazondynamodb/latest/developerguide/ReservedWords.html).

## Browser behavior and pages

- `/centre`: existing overview/profile with receipt, walk-in and inventory shortcuts.
- `/centre/receive`: pending PLEDGED donations, bounded next/previous pages, refresh
  and exact-reference navigation to the existing donation detail API.
- `/centre/receive/:id`: original pledge plus React Hook Form/Zod actual count,
  difference display, native modal review and required counted/usable confirmation.
  Success shows the committed actual count and locks historical receipt quantities.
- `/centre/walk-in`: category/quantity/condition only, assigned centre from profile
  with public name when available, physical confirmation and committed reference.
- `/centre/inventory`: five actual counters by category, available distinguished
  from cumulative receipts, category filter, empty/error/loading/retry/pagination.
- `/admin/inventory`: same read-only stock with centre reference/category filters;
  no receipt confirmation or direct stock editing control.
- Donor history/details: actual receipt and applicable difference/timestamps;
  confirmation before cancelling a PLEDGED pledge. Received donations have no cancel
  or quantity-edit control.

Successful receipt/walk-in invalidates Donations+Inventory; cancellation invalidates
Donations. Pending actions disable repeat submission. A confirmation snapshots body
and expected version; first confirm generates a key. An uncertain response retains
that exact key/body and offers only same-submission retry. Known state conflicts
request the current donation and require an explicit new review. Native dialogs
provide keyboard modality, focus management and Escape before an attempt; uncertain
attempts remain open for retry. Existing logout/session-epoch cache handling remains.

## Files created and modified for this milestone

Paths below are relative to the repository; pre-existing unrelated dirty files are
excluded from this milestone list.

Created backend files:

- `Backend/src/handlers/operations.ts`
- `Backend/src/repositories/inventory.repository.ts`
- `Backend/src/schemas/inventory.ts`
- `Backend/src/services/receipt.service.ts`
- `Backend/src/types/inventory.ts`
- `Backend/tests/helpers/memory-dynamodb.ts`
- `Backend/tests/unit/receipts.test.ts`

Modified backend files:

- `Backend/template.yaml`, `Backend/README.md`
- `Backend/src/handlers/donations.ts`
- `Backend/src/repositories/{audit.repository,donation.repository,profile.repository,transaction}.ts`
- `Backend/src/schemas/donation.ts`, `Backend/src/services/donation.service.ts`
- `Backend/src/types/donations.ts`, `Backend/src/utils/{cursor,request}.ts`
- `Backend/tests/unit/donations.test.ts` (shared actor-check alias and now-supported route expectations)

Created frontend files:

- `Frontend/src/components/shared/ConfirmDialog.tsx`
- `Frontend/src/features/donations/{ActionConfirmation.tsx,actionErrors.ts}`
- `Frontend/src/features/inventory/api.ts`
- `Frontend/src/pages/{CentreDonationsPage,ReceiveDonationPage,WalkInPage,InventoryPage}.tsx`
- `Frontend/tests/receipts.test.tsx`
- `Frontend/docs/receipts/responsive-checks.json` and nine mobile/desktop PNG pairs:
  pending, receipt-form, receipt-review, receipt-success, walk-in, inventory,
  admin-inventory, cancel-review and donor-history at 320/1440px.

Modified frontend files:

- `Frontend/README.md`, `Frontend/src/app/router.tsx`, `Frontend/src/services/api.ts`
- `Frontend/src/layouts/DashboardLayout.tsx`
- `Frontend/src/features/donations/{api.ts,DonationSummary.tsx}`
- `Frontend/src/pages/{DashboardPage,DonationDetailPage}.tsx`

Created repository documentation: this report and `docs/centre-receipt-infrastructure-review.json`.
Ignored local build/cache artifacts and review helpers are not application sources.
No dependencies or lockfiles were changed for this milestone.

## Validation

All checks below were run locally with mocked services for automated behavioral tests.

| Check | Result |
| --- | --- |
| Backend `npm.cmd run typecheck` | Passed |
| Backend `npm.cmd run test` | 277 tests passed, 6 files; includes 58 new cases |
| Backend `sam validate --lint` | Passed |
| Backend `npm.cmd run build` | Passed; all five Lambda bundles built |
| Frontend `npm.cmd run typecheck` | Passed |
| Frontend `npm.cmd run lint` | Passed |
| Frontend `npm.cmd run test` | 103 tests passed, 4 files; includes 30 new cases |
| Frontend `npm.cmd run build` | Passed; existing large-chunk warning remains |
| `git diff --check` from Backend and Frontend | Passed |
| Local transform/preservation/IAM/dependency review | Passed, 31 resources |
| Responsive production-CSS render | 9 scenes × 5 widths = 45 layouts; no horizontal overflow or broken logo |

Backend cases cover full/partial receipt, invalid/over-pledge quantity, bad category/
condition and forbidden fields, role/centre/campaign/active boundaries, commit-time
revocation, changed-key payload, matching replay, removed-TTL guards, stale state,
same-donation concurrency, existing/missing inventory contention, permanent/transient
transaction failure rollback, walk-in, cancellation, both receipt/cancel race winners,
scope/cursors/projection and safe nonnegative stock conservation/overflow.
The memory transaction simulator evaluates conditions before applying staged writes;
it does not emulate every DynamoDB expression/service or prove live IAM authorization.

Frontend cases cover list/reference lookup, form errors, partial difference, physical
confirmation, strict payload/version, duplicate blocking, exact retry key/body for
receipt/walk-in/cancellation, stale refresh, immutable history, cache invalidation,
filtered empty pagination, real counter projection, admin read-only filters and role
navigation. All prior 219 backend and 73 frontend cases remain passing.

Responsive evidence uses actual React DOM captured by mocked component tests, rendered
in local Chrome with production CSS and all network blocked at 320, 375, 768, 1024 and
1440px. It checks overflow, labels/control heights, images and desktop shell width;
native modal snapshots are reopened as modal dialogs. Screenshots at the smallest and
largest widths are retained. This is static layout evidence, not live AWS browser E2E.

## Exact validation and deployment commands

From the repository root, PowerShell:

```powershell
Set-Location Backend
npm.cmd run typecheck
npm.cmd run test
sam validate --lint
npm.cmd run build
git diff --check

# Owner-run deployment only, after reviewing this milestone and the change set.
sam deploy --template-file .aws-sam/build/template.yaml --stack-name warmbridge-dev --region ap-south-1 --capabilities CAPABILITY_IAM --resolve-s3 --confirm-changeset

Set-Location ../Frontend
npm.cmd run typecheck
npm.cmd run lint
npm.cmd run test
npm.cmd run build
git diff --check
```

No deployment command above was executed. Publish the resulting Frontend/dist through
the project's existing hosting workflow only when authorized; this task does not add
or configure hosting. Before approving SAM execution, inspect the proposed change set:
existing Cognito/table resources must not be replaced or deleted.

## Owner-run verification after deployment

Read-only inspection and unauthenticated checks (from any directory with AWS CLI):

```powershell
aws cloudformation describe-stacks --stack-name warmbridge-dev --region ap-south-1 --query 'Stacks[0].Outputs' --output table
aws cloudformation list-stack-resources --stack-name warmbridge-dev --region ap-south-1 --output table
$stackDescription = aws cloudformation describe-stacks --stack-name warmbridge-dev --region ap-south-1 --output json | ConvertFrom-Json
$apiBase = ($stackDescription.Stacks[0].Outputs | Where-Object OutputKey -eq ApiBaseUrl).OutputValue
curl.exe -i "$apiBase/health"
curl.exe -i "$apiBase/collection-centres?limit=25"
curl.exe -i "$apiBase/inventory"
curl.exe -i -X OPTIONS "$apiBase/inventory" -H 'Origin: http://localhost:5173' -H 'Access-Control-Request-Method: GET' -H 'Access-Control-Request-Headers: authorization'

# Use an existing signed-in centre-manager access token supplied securely by the owner.
# Do not paste tokens into source, logs, reports or command text.
$centreHeaders = @{ Authorization = "Bearer $env:WARMBRIDGE_CENTRE_ACCESS_TOKEN" }
Invoke-RestMethod -Uri "$apiBase/me" -Headers $centreHeaders
Invoke-RestMethod -Uri "$apiBase/inventory?limit=25" -Headers $centreHeaders
Invoke-RestMethod -Uri "$apiBase/donations?status=PLEDGED&limit=25" -Headers $centreHeaders
```

Expected: health/directory 200 without credentials; inventory 401 without a token;
allowed-origin preflight succeeds without authorization; manager inventory is scoped.
Use existing role accounts for the following deliberate domain writes; do not run
against unrelated or historically received donations. Record a stock baseline and
compare **deltas**, without resetting counters. A reference such as `<pledge-id>` below
must be replaced with an eligible owner-approved test pledge.

```powershell
# Physical receipt: keep this key and body for any uncertain retry.
$receiptKey = [guid]::NewGuid().ToString()
$receiptHeaders = @{ Authorization = "Bearer $env:WARMBRIDGE_CENTRE_ACCESS_TOKEN"; 'Idempotency-Key' = $receiptKey }
$receiptBody = @{ expectedVersion = 1; actualQuantity = 8 } | ConvertTo-Json -Compress
Invoke-RestMethod -Method Post -Uri "$apiBase/donations/<pledge-id>/receive" -Headers $receiptHeaders -ContentType application/json -Body $receiptBody
# Repeat the exact preceding request with the same headers/body: same result, no stock delta.

$walkInHeaders = @{ Authorization = "Bearer $env:WARMBRIDGE_CENTRE_ACCESS_TOKEN"; 'Idempotency-Key' = [guid]::NewGuid().ToString() }
$walkInBody = @{ category = 'BLANKET'; quantity = 5; condition = 'NEW' } | ConvertTo-Json -Compress
Invoke-RestMethod -Method Post -Uri "$apiBase/donations/walk-in" -Headers $walkInHeaders -ContentType application/json -Body $walkInBody

$cancelHeaders = @{ Authorization = "Bearer $env:WARMBRIDGE_DONOR_ACCESS_TOKEN"; 'Idempotency-Key' = [guid]::NewGuid().ToString() }
$cancelBody = @{ expectedVersion = 1 } | ConvertTo-Json -Compress
Invoke-RestMethod -Method Post -Uri "$apiBase/donations/<different-unreceived-pledge-id>/cancel" -Headers $cancelHeaders -ContentType application/json -Body $cancelBody
```

1. As the owning donor, arrange an eligible pledge of 10 blankets to the manager's
   centre. Confirm it is PLEDGED, receivedQty=0 and has not changed inventory.
2. In Receive donations, find that reference, enter 8, review the difference of 2,
   confirm counted/usable and submit. Verify RECEIVED, original pledge 10, actual 8,
   version +1 and timestamps. Received total and available each increase by 8;
   other stock counters remain unchanged. Donor history shows the same partial receipt.
3. Repeat the exact request/key: same DTO, no stock increase or extra audit. Change
   the body with that key: IDEMPOTENCY_KEY_REUSED. Use a fresh key for the already
   received donation: INVALID_TRANSITION. There must be no received-quantity edit UI.
4. Record a walk-in of 5: no donor identity/centre override accepted, new server ID,
   origin WALK_IN, pledgedQty0, receivedQty5, RECEIVED/version1 and +5 available/received.
   Repeat the same request/key: no second stock increase and no mismatch label.
5. Cancel a different unreceived pledge using its owner account. Verify CANCELLED,
   timestamp/version and history refresh, with zero inventory delta. Cancellation
   after receipt, another donor's reference and a manager/admin cancellation must fail.
6. Check another centre's reference is inaccessible. Check wrong roles, inactive
   profiles/centres and cross-campaign assignments fail in a controlled test environment;
   do not disable live/demo accounts just to perform this test.
7. With the existing admin, filter inventory by centre/category. Check all five
   counters and pagination, including empty filtered pages. Confirm admin has no stock
   mutation/physical-receipt controls. A manager's different-centre filter must fail.
8. In an isolated test environment, race two different pledges in one category (with
   and without a prior stock row), and race receipt against cancellation for one pledge.
   Verify exactly-once receipt/state and conserved summed counters; bounded conflicts
   may require an explicit refresh/review. Inspect audit/idempotency with authorized
   operator tooling if needed; never edit/delete them to force a replay.
9. Review phone/tablet/desktop flow, keyboard dialog behavior, loading/error/retry,
   sign-out/cache isolation and lost-response same-key retry. Inspect operational
   metrics and sanitized logs for unexpected errors; never log bearer headers/events.

## Remaining limitations

- No live deployment or AWS integration/concurrency/IAM execution was performed.
  The owner must perform the post-deployment checks above.
- A walk-in has no pre-existing target ID. Once its seven-day idempotency row is
  physically deleted, the server cannot identify the same old physical donation
  from a new creation request. Do not retry old walk-ins beyond retention; reconcile
  the returned reference and stock with an operator. Receipt/cancellation retain
  their permanent donation-state guard after TTL removal.
- Browser submission snapshots live in the current mounted page, matching the
  existing pledge pattern. Reloading, navigating away or ending the session loses
  that local key. For an uncertain result, keep the page open and retry there; after
  leaving it, reconcile history/inventory before beginning a new walk-in.
- Listing remains one bounded Query page; category/status filters can leave sparse
  pages. Admin inventory validates at most 50 distinct centre organizations per page,
  incurring bounded additional consistent reads. There is no unbounded Search/Scan
  or campaign aggregate count presented as complete.
- The public directory supplies up to 50 centre names per walk-in page; if the
  assignment is absent from that page, its authoritative profile reference is shown.
- Frontend production build retains the existing large initial bundle warning;
  no new package or unrelated bundle redesign was introduced.
- Pooled stock is not linked to a donor's final recipient. Allocation, shelter
  requirements, pickup/delivery, maps, tracking and analytics remain future milestones.

## Milestone 12.1 successor

The approved delivery discrepancy enhancement supersedes the former exact shelter receipt rule and five-counter inventory invariant. Exact pickup and other workflow boundaries remain. Current contracts, seven-counter accounting, actual fulfillment and explicit ADMIN write-off are documented in [DELIVERY_DISCREPANCY_MILESTONE.md](DELIVERY_DISCREPANCY_MILESTONE.md). Validation counts above are historical evidence for this milestone, not current test counts.
