# Milestone 10 — Shelter requirements management

Implemented locally on 18 December 2026. No deployment, live AWS record creation,
demo-account changes, counter resets, deletion, commit or push was performed.
Existing dirty workspace changes and working features were preserved.

## Specifications and implementation reviewed

Read the six approved documents: `SYSTEM_ARCHITECTURE.md`, `BACKEND_TECH_STACK.md`,
`DATABASE_SCHEMA.md`, `API_SPECIFICATION.md`, `FRONTEND_TECH_STACK.md` and
`WarmBridge_UI_UX_Guidelines.md`, plus `CENTRE_RECEIPT_MILESTONE.md` and the existing
backend/frontend implementation. The single table, domain-grouped native handlers,
SDK client, profile/organization authorization, transactions, idempotency, audit,
response/cursor utilities, dashboard shell and single authenticated RTK Query API
were reused. No dependencies, lockfiles or authentication configuration changed.
SAM extends the existing API with the new function/routes while preserving old
resource settings and route behavior.

## Features and API contracts

Four new routes use WarmBridgeJwtAuthorizer and the existing access-token/current
profile middleware. The campaign remains server-configured `winter-demo-2026`.

| Route | Access | Input | Success |
| --- | --- | --- | --- |
| POST /requirements | Active SHELTER_MANAGER, active assigned SHELTER in current campaign | Strict category, requestedQty 1..1000, urgency, optional reason ≤500 characters; Idempotency-Key | 201 Requirement DTO |
| GET /requirements | SHELTER_MANAGER own active shelter; ADMIN current campaign | category, status, limit (default25/max50), opaque cursor | 200 list + nextCursor |
| GET /requirements/{id} | Assigned shelter manager or campaign admin | Server/seed-format ID | 200 Requirement DTO |
| PATCH /requirements/{id} | Owning active SHELTER_MANAGER; active assigned SHELTER | Required expectedVersion and at least one of requestedQty 0..1000, urgency, reason; Idempotency-Key | 200 committed Requirement DTO |

Categories reuse BLANKET/JACKET/SWEATER/SOCKS and the shared blanket/jacket/sweater/
pair unit mapping. Urgency is NORMAL/HIGH/CRITICAL. Status is OPEN,
PARTIALLY_FULFILLED, FULFILLED or CANCELLED. The UI labels CANCELLED as “Withdrawn”.
Unknown body/query attributes are rejected. Client-controlled identity, shelter,
campaign, category changes, status, version changes and allocation/delivery counters
are never accepted through PATCH. Omitted editable fields preserve their values;
an explicit empty reason removes the stored optional reason. IDs and UTC timestamps
come from the server. Creation starts OPEN, version1, allocated0 and delivered0.

Success and error envelopes reuse the existing contracts:

```text
{ success:true, data:RequirementDto, requestId }
{ success:true, data:RequirementDto[], meta:{nextCursor:string|null}, requestId }
{ success:false, error:{code,message}, requestId }
```

DTO fields: id, shelterId, category, mapped unit, urgency, requestedQty,
activeAllocatedQty, deliveredQty, remainingToDeliver, unallocatedNeed,
overcommittedQty, status, optional reason, version and updatedAt. PK, SK,
entityType, campaign internals and createdAt are omitted from the approved DTO.
Reason is returned only through these authorized operational views. Missing and
out-of-scope IDs return 404. Wrong roles/invalid assignments return 403; invalid
identity returns 401/403 through existing middleware. Malformed input is 400;
stale conditions use 409 STALE_VERSION; changed idempotent payloads use 409
IDEMPOTENCY_KEY_REUSED. Unrepresentable derived counts use 409 QUANTITY_MISMATCH.

Lists use one strongly consistent bounded Query on the REQ partition, with server
shelter/category/status filters and post-read scope validation. A filtered-empty
page retains its next cursor. Cursors bind entity, campaign, user, role, shelter
and filters. No Scan, unbounded fetch loop or new Search/organization endpoint exists.

## Database entity and calculations

Physical keys: `PK=CAMP#<campaignId>#REQ`, `SK=<server-generated requirementId>`.
The discriminator is `entityType=REQUIREMENT`.

```json
{
  "PK": "CAMP#winter-demo-2026#REQ",
  "SK": "req-example",
  "entityType": "REQUIREMENT",
  "id": "req-example",
  "campaignId": "winter-demo-2026",
  "shelterId": "shelter-a",
  "category": "BLANKET",
  "requestedQty": 60,
  "activeAllocatedQty": 20,
  "deliveredQty": 10,
  "urgency": "CRITICAL",
  "status": "PARTIALLY_FULFILLED",
  "reason": "Illustrative synthetic need",
  "version": 4,
  "createdAt": "2026-12-18T04:00:00.000Z",
  "updatedAt": "2026-12-18T04:00:00.000Z"
}
```

The example is documentation only. Synthetic commitment counters are used only in
mocked tests; no allocation/delivery records or counters were written to AWS.
All stored entities are strictly validated, including physical identity and status.
Authoritative quantities are nonnegative safe integers; request targets are bounded
to 1000. Derived quantities are calculated in DTO construction and never persisted:

```text
remainingToDeliver = max(0, requestedQty - deliveredQty)
unallocatedNeed = max(0, requestedQty - deliveredQty - activeAllocatedQty)
overcommittedQty = max(0, deliveredQty + activeAllocatedQty - requestedQty)
```

`Backend/src/lib/requirement-quantities.ts` is a pure reusable calculation shared
with the browser. BigInt intermediate arithmetic avoids silent rounding; every
output must remain a safe integer. The browser catches an unsupported preview and
blocks review; the backend rejects it before any write.

Status precedence: target0→CANCELLED; positive target and delivered0→OPEN;
0<delivered<target→PARTIALLY_FULFILLED; delivered≥positive target→FULFILLED.
An allocation alone never counts as delivered. A reduced target can be accepted
below existing commitments: allocated/delivered counts stay intact, overcommitment
appears, and unallocatedNeed becomes zero. No deliveries are cancelled and no stock
changes. Raising a withdrawn/fulfilled target recalculates status and reopens demand
when appropriate. Future allocation code must use unallocatedNeed and participate
in the same conditional version/counter protocol; no allocation code was added here.

## Authorization, transactions and concurrency

Creation and update each commit five distinct items in one TransactWriteCommand:

1. Current profile ConditionCheck: active, role, campaign, subject, organization
   assignment and observed profile version.
2. Assigned shelter ConditionCheck: active SHELTER, campaign, identity and observed
   organization version, using the generalized existing organization check.
3. Conditional requirement Put on creation, or conditional Update on edit.
4. Immutable conditional audit Put.
5. Conditional idempotency Put, containing the committed response projection.

No item appears twice in a transaction. Requirement Update conditions include the
expected version, observed target, allocated/delivered counters, status, shelter,
category, campaign and discriminator. Update changes target/urgency/reason/status/
version/updatedAt only, preserving immutable identity/createdAt and both commitment
counters. Future delivery/allocation writes must increment this same requirement
version; counter equality additionally detects a writer that omitted the increment.
There is no check-then-unconditional-write or partial audit/idempotency commit.

Reads for business decisions are strongly consistent. Failures reread current
authorization, ownership, requirement and idempotency before resolving a winner or
conflict. Different concurrent edits with the same observed version have one winner.
There is no automatic retry that silently adopts a new expectedVersion. Only
transient conflicts/errors get one additional application attempt (two total),
with fresh reads and small jitter; the existing SDK retry policy remains unchanged.

Matching retries return the original committed DTO after current authorization,
before checking the now-old expectedVersion. Keys are scoped by actor, campaign,
method, route/target and canonical validated body, using the existing seven-day TTL.
Rows still present after their expiresAt time remain authoritative. Changed payload
returns IDEMPOTENCY_KEY_REUSED. No raw request bodies, reason text, events, credentials
or tokens are logged. Audit actions REQUIREMENT_CREATED/REQUIREMENT_UPDATED contain
safe shelter/category/target/urgency/status metadata, not reason text. The authorized
response/idempotency summary can contain the optional reason as part of the contract.

## Infrastructure and IAM

RequirementsFunction follows the existing esbuild/native handler conventions, with
Node22/x86_64, 256MB, 10-second timeout, JSON logging, existing table/campaign config
and a seven-day log group. DynamoDB permissions on the existing table ARN:

| Action | Allowed partition families |
| --- | --- |
| GetItem | USER, ORG, REQ, IDEMP |
| Query | REQ only |
| Transactional PutItem | REQ, AUDIT, IDEMP |
| Transactional UpdateItem | REQ only |
| Transactional ConditionCheckItem | USER, ORG |

All writes require EnclosingOperation=TransactWriteItems. LeadingKeys use the
existing `CAMP#*#<entity>`/`USER#*`/`IDEMP#*` convention; trusted configuration and
record/transaction authorization enforce the current campaign/user. No Scan,
DeleteItem, inventory/delivery permission, new table/index/queue or additional
service was introduced.

The local transform of the built template passed: 38 resources (31 preserved,
7 additions: Lambda, role, log group and four route invocation permissions). All
four new operations explicitly use WarmBridgeJwtAuthorizer. Existing resource
properties and old OpenAPI operations match the previous milestone after normalizing
build-only packaging/metadata. Public health/directory, protected /me, all donation/
inventory routes, CORS/preflight, throttling, Cognito, table and existing IAM remain
preserved. The dependency graph is acyclic. See `requirements-infrastructure-review.json`.
This was a local SAM transform with synthetic packaging/account placeholders, not
an AWS change set or live IAM authorization test.

## Frontend workflow

- Shelter sidebar: Overview, Requirements, New requirement, My profile; original
  logout/authentication remain. Overview links to functional requirements pages.
- `/shelter/requirements`: actual API data, category/status filters, bounded
  pagination including filtered-empty pages, loading skeleton, empty/error/retry.
- `/shelter/requirements/new`: assigned shelter reference from the authorized
  profile, category/quantity/urgency/optional reason, RHF/Zod validation, review
  dialog and success only after a committed response.
- `/shelter/requirements/:id`: target, active allocation, verified delivery,
  remaining/unallocated need, urgency/status/reason, IST update time, delivery-only
  progress and amber overcommitment warning.
- `/shelter/requirements/:id/edit`: original/proposed target, preview from current
  counters, urgency/reason edits, changed fields only in PATCH, explicit withdrawal
  confirmation and immutable category/shelter/commitment counters.
- `/admin/requirements` and `/:id`: campaign read-only views. Shelter references
  are shown honestly; no authorized shelter-name directory currently exists.
  No create/edit/withdraw controls or new organization workflow were added.

The existing confirmation component was generalized to typed response data and
domain error messages without changing donor/centre behavior. A reviewed submission
snapshots body and expectedVersion; the first confirm generates a stable UUID key.
Pending requests block duplicate submission. Uncertain results lock editing and
retain the exact body/key for retry. A known rejection refreshes details, explains
the conflict and requires a deliberate new review. A stale form resets to the loaded
server version, with a persistent conflict message; it never silently overwrites.
Success invalidates Requirements only, including subscribed lists/details. No
inventory invalidation or optimistic stock mutation is needed for requirement edits.

The authenticated base query now distinguishes business 403 from identity failure:
it checks `/me` once without replaying the forbidden action. A valid unchanged
subject/role/campaign/organization keeps its session and sees the business error.
Invalid/inactive/mismatched/unverifiable profiles still fail closed and reset API
state. 404 does not expire the session. Epoch checks protect account-switch races;
logout still clears all user-specific caches and no token is stored in Redux.

## Files created and modified

Created:

- `Backend/src/types/requirements.ts`
- `Backend/src/lib/requirement-quantities.ts`
- `Backend/src/schemas/requirement.ts`
- `Backend/src/repositories/requirement.repository.ts`
- `Backend/src/services/requirement.service.ts`
- `Backend/src/handlers/requirements.ts`
- `Backend/tests/unit/requirements.test.ts`
- `Frontend/src/features/requirements/{contracts.ts,api.ts,RequirementSummary.tsx}`
- `Frontend/src/pages/{RequirementsPage,RequirementFormPage,RequirementDetailPage}.tsx`
- `Frontend/tests/requirements.test.tsx`
- `Frontend/docs/requirements/responsive-checks.json` and 16 PNGs (375/1440px pairs
  for create, create-review, list, detail, overcommitted, admin, edit, withdrawal)
- This report and `docs/requirements-infrastructure-review.json`

Modified:

- `Backend/template.yaml`, `Backend/README.md`
- `Backend/src/repositories/{audit.repository,organization.repository}.ts`
- `Backend/src/utils/request.ts`
- `Backend/tests/helpers/memory-dynamodb.ts` (mock SET/REMOVE support for reason clearing)
- `Frontend/README.md`, `Frontend/src/services/api.ts`, `Frontend/src/app/router.tsx`
- `Frontend/src/layouts/DashboardLayout.tsx`, `Frontend/src/pages/DashboardPage.tsx`
- `Frontend/src/features/donations/ActionConfirmation.tsx`

Ignored local caches/builds/review helpers are not application source files.
Pre-existing unrelated dirty changes are excluded from this milestone manifest.

## Validation and responsive evidence

| Check | Local result |
| --- | --- |
| Backend typecheck | Passed |
| Backend tests | 352 passed across 7 files (277 existing + 75 new) |
| SAM validate --lint | Passed |
| SAM build | Passed, all six Lambda bundles |
| Frontend typecheck | Passed |
| Frontend ESLint | Passed |
| Frontend tests | 135 passed across 5 files (103 existing + 32 new) |
| Frontend production build | Passed; existing large-chunk warning remains |
| git diff --check, both directories | Passed |
| Built-template route/IAM/preservation/dependency inspection | Passed |
| Responsive render | 8 scenes × 5 widths = 40 layouts; no horizontal overflow/broken logo |

Backend regressions cover creation, strict validation, missing keys, replay/conflict,
roles/scopes/campaigns, inactive and commit-time-revoked profiles/organizations,
pagination/cursors, dynamic increases/decreases, urgency/reason-only edits, clearing,
withdrawal/reopening, status/formula correctness, overcommitment, safe arithmetic,
concurrent edits and simulated delivery-counter changes, rollback and no stock writes.
Frontend regressions cover role navigation, validation/review/create, list/details,
loading/empty/error/retry, filters/cursors, editing/withdrawal/overcommitment, stale
recovery, unchanged-edit rejection, stable retry keys, duplicate prevention, cache
invalidation, admin restrictions and business-error/invalid-identity handling.

All behavioral tests use mocks and synthetic local records. The transaction simulator
checks conditions before staged writes but does not emulate all DynamoDB behavior or
prove deployed IAM/concurrency. Responsive captures use actual React DOM from mocked
component tests with production CSS in local Chrome, all network blocked, at 375,
640, 768, 1024 and 1440px. Inputs/textareas/labels, overflow, logo and desktop shell
width were checked; native dialogs are reopened modally for captures. Static layouts
were visually inspected; full live-browser/AWS E2E and accessibility certification
are not claimed.

## Validation and owner-run deployment

From the repository root in PowerShell:

```powershell
Set-Location Backend
npm.cmd run typecheck
npm.cmd run test
sam validate --lint
npm.cmd run build
git diff --check

# Owner-run only, after reviewing the proposed change set.
sam deploy --template-file .aws-sam/build/template.yaml --stack-name warmbridge-dev --region ap-south-1 --capabilities CAPABILITY_IAM --resolve-s3 --confirm-changeset

Set-Location ../Frontend
npm.cmd run typecheck
npm.cmd run lint
npm.cmd run test
npm.cmd run build
git diff --check
```

Deployment was not executed. Inspect the change set before confirming: no replacement
or deletion of existing Cognito/table/resources is expected. Existing Lambda code
bundles may update because shared helpers changed. Publish Frontend/dist using the
existing hosting workflow only when authorized; no hosting changes were added.

## Manual end-to-end verification after deployment

Use existing role accounts. Do not create users, forge allocation/delivery counters,
reset inventory or disable live accounts for testing. Obtain existing access tokens
securely and reference environment variables without putting values in reports/logs.

```powershell
$stackDescription = aws cloudformation describe-stacks --stack-name warmbridge-dev --region ap-south-1 --output json | ConvertFrom-Json
$apiBase = ($stackDescription.Stacks[0].Outputs | Where-Object OutputKey -eq ApiBaseUrl).OutputValue
aws cloudformation list-stack-resources --stack-name warmbridge-dev --region ap-south-1 --output table
curl.exe -i "$apiBase/health"
curl.exe -i "$apiBase/collection-centres?limit=25"
curl.exe -i "$apiBase/requirements"
curl.exe -i -X OPTIONS "$apiBase/requirements/req-example" -H 'Origin: http://localhost:5173' -H 'Access-Control-Request-Method: PATCH' -H 'Access-Control-Request-Headers: authorization,content-type,idempotency-key'

$shelterHeaders = @{ Authorization = "Bearer $env:WARMBRIDGE_SHELTER_ACCESS_TOKEN" }
Invoke-RestMethod -Uri "$apiBase/me" -Headers $shelterHeaders
Invoke-RestMethod -Uri "$apiBase/requirements?limit=25&category=BLANKET" -Headers $shelterHeaders

# Deliberate owner-run domain writes. Retain each original key/body for uncertain retries.
$createHeaders = @{ Authorization = "Bearer $env:WARMBRIDGE_SHELTER_ACCESS_TOKEN"; 'Idempotency-Key' = [guid]::NewGuid().ToString() }
$createBody = @{ category = 'BLANKET'; requestedQty = 60; urgency = 'CRITICAL'; reason = 'Owner-approved verification need' } | ConvertTo-Json -Compress
$created = Invoke-RestMethod -Method Post -Uri "$apiBase/requirements" -Headers $createHeaders -ContentType application/json -Body $createBody
$requirementId = $created.data.id
Invoke-RestMethod -Uri "$apiBase/requirements/$requirementId" -Headers $shelterHeaders

$editHeaders = @{ Authorization = "Bearer $env:WARMBRIDGE_SHELTER_ACCESS_TOKEN"; 'Idempotency-Key' = [guid]::NewGuid().ToString() }
$editBody = @{ expectedVersion = $created.data.version; requestedQty = 40; urgency = 'HIGH'; reason = '' } | ConvertTo-Json -Compress
$edited = Invoke-RestMethod -Method Patch -Uri "$apiBase/requirements/$requirementId" -Headers $editHeaders -ContentType application/json -Body $editBody

$withdrawHeaders = @{ Authorization = "Bearer $env:WARMBRIDGE_SHELTER_ACCESS_TOKEN"; 'Idempotency-Key' = [guid]::NewGuid().ToString() }
$withdrawBody = @{ expectedVersion = $edited.data.version; requestedQty = 0 } | ConvertTo-Json -Compress
$withdrawn = Invoke-RestMethod -Method Patch -Uri "$apiBase/requirements/$requirementId" -Headers $withdrawHeaders -ContentType application/json -Body $withdrawBody

$reopenHeaders = @{ Authorization = "Bearer $env:WARMBRIDGE_SHELTER_ACCESS_TOKEN"; 'Idempotency-Key' = [guid]::NewGuid().ToString() }
$reopenBody = @{ expectedVersion = $withdrawn.data.version; requestedQty = 80 } | ConvertTo-Json -Compress
Invoke-RestMethod -Method Patch -Uri "$apiBase/requirements/$requirementId" -Headers $reopenHeaders -ContentType application/json -Body $reopenBody

$adminHeaders = @{ Authorization = "Bearer $env:WARMBRIDGE_ADMIN_ACCESS_TOKEN" }
Invoke-RestMethod -Uri "$apiBase/requirements?limit=25" -Headers $adminHeaders
```

Expected checks:

1. Health/directory stay public; requirements without a token is 401; approved-origin
   PATCH preflight succeeds without a bearer token. Existing /me stays protected.
2. Shelter creates a 60-blanket need: correct assigned shelter, OPEN/version1,
   allocated/delivered0, remaining/unallocated60. No stock changes. UI shows only
   confirmed real quantities and no organization selector.
3. Repeating exact create/update key+body returns the original result without extra
   requirement/audit/version writes. Changing body with the same key returns 409.
4. Decrease to40 and urgencyHIGH, clear reason, verify version increments and omitted
   counters remain unchanged. Urgency-only/reason-only updates preserve the target.
5. Withdraw via explicit confirmation: target0/CANCELLED, retained counters/history.
   Increase target80: OPEN when delivered0, correct remaining and unallocated need.
6. Two tabs edit the same version: one wins, the other shows a conflict and refreshed
   server values, with no silent overwrite. Lost-response retry keeps the same key.
7. Another shelter cannot read/update this reference (404). Wrong-role mutations
   return403, admin list/detail work but mutation fails, and admin UI is read-only.
   Verify business403 does not expire a valid identity, while genuinely invalid
   identities still fail closed. Use isolated environments for deactivation tests.
8. Check category/status filters and cursor progression, including empty filtered
   pages; changed filters or unauthorized scopes cannot reuse the cursor.
9. Overcommitment/fulfilled reopening with nonzero commitments is verified in mocked
   tests only at this milestone: e.g. target60/allocated20/delivered10→target5 gives
   remaining0/unallocated0/overcommit25; target0 gives CANCELLED/overcommit30; raising
   target80 gives PARTIALLY_FULFILLED/remaining70/unallocated50. Never inject those
   counters into the deployed database just to produce a screenshot.
10. Recheck existing registration, donor pledge/receipt/cancellation, centre walk-in/
    inventory and admin inventory; keyboard dialogs, responsive forms, logout/cache
    isolation, metrics and sanitized errors. Never capture credentials or raw events.

## Known limitations

- Live AWS deployment, integration/concurrency, IAM execution and hosted-browser E2E
  remain owner-run. Local transform/mock tests are not evidence of live behavior.
- Allocation, delivery, geocoding, maps and tracking remain deferred. There are no
  live endpoints to create allocation/delivery counters during this milestone.
- Pagination evaluates one bounded page before filters; sparse pages can occur.
  These views are not unbounded campaign aggregates and do not sum different units.
- Names for shelters are not available through an existing authorized organization
  directory. Actual shelter references are shown without fabricated display names.
- Idempotency retention remains seven days. Once a creation record is physically
  TTL-deleted, an old create retry cannot be identified and can create another need.
  Old update retries normally fail their stale expectedVersion after TTL deletion.
  Reconcile history instead of resubmitting old actions after retention.
- Browser confirmation snapshots last for the mounted page. Keep uncertain actions
  open and retry the same submission; after navigation/reload/account change,
  reconcile existing requirements before starting a new creation.
- Business403 handling incurs one authoritative /me request. If that profile cannot
  be verified or does not match the cached identity/scope, the client fails closed.
- The existing large initial frontend bundle warning remains; no dependencies or
  unrelated bundle refactoring were introduced.

## Milestone 12.1 successor

The approved delivery discrepancy enhancement supersedes the former exact shelter receipt rule and five-counter inventory invariant. Exact pickup and other workflow boundaries remain. Current contracts, seven-counter accounting, actual fulfillment and explicit ADMIN write-off are documented in [DELIVERY_DISCREPANCY_MILESTONE.md](DELIVERY_DISCREPANCY_MILESTONE.md). Validation counts above are historical evidence for this milestone, not current test counts.
