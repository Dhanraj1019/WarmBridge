# Milestone 12.1 — Delivery discrepancy management

## Approved contract (recorded before implementation)

The existing combined `CAMP#<campaignId>#DEL` / `<deliveryId>` entity and lifecycle remain. `quantity` is immutable original allocated quantity. Exact pickup records `dispatchedQty = quantity`. Verification records `actualReceivedQty`, `missingQty`, `discrepancyReason` (trimmed, 5–1000 characters when missing > 0), `discrepancyStatus` (`NONE`, `PENDING_REVIEW`, `RESOLVED`) and `verifiedBy`; existing `verifiedAt` remains the timestamp. Resolution adds `resolutionNotes` (trimmed, 5–2000 characters), `resolvedBy`, `resolvedAt`. Resolution notes and actor are ADMIN-only projections. Historical counts/reason remain immutable.

Inventory adds `unaccountedQty` and `writtenOffTotal`; absent counters mean zero for valid legacy rows. All counters are nonnegative safe integers and receivedTotal = available + reserved + inTransit + deliveredTotal + unaccountedQty + writtenOffTotal.

Existing POST `/deliveries/{id}/verify` accepts `{expectedVersion, actualQuantity, discrepancyReason?}`. Actual quantity is an integer 0 through dispatched quantity; pickup continues to require exact positive count. New ADMIN-only POST `/deliveries/{id}/resolve-discrepancy` accepts `{expectedVersion, confirmWriteOff: true, resolutionNotes}` with persistent Idempotency-Key. Existing GET `/deliveries` supports ADMIN-only `discrepancyStatus=PENDING_REVIEW|RESOLVED`, bounded pages and filter-scoped cursors. Existing response envelopes, authorization and error conventions remain.

Verified legacy exact deliveries derive actualReceivedQty and dispatchedQty from quantity only in VERIFIED state. Unverified deliveries never receive an actual-receipt fallback. Historical idempotency payloads remain parseable. No migration, automatic allocation, write-off, recovery, returns or volunteer penalties. No deployment, commit or push is authorized.

Baseline measured locally: backend 508 tests / 10 files; frontend 184 tests / 7 files, all passing.

## 1. Implementation summary

Implemented Milestone 12.1 in the existing backend, frontend and single-table model. Shelter verification now records actual physical receipt, including zero. A short receipt creates a pending discrepancy on the same delivery. An administrator can inspect the case, leave it pending or explicitly confirm that the entire missing quantity is unrecoverable. Inventory conservation, actual fulfillment, audit and persistent response records remain transactional. No deployment, commit, push or Milestone 13 work was performed.

The six authoritative documents and four preceding milestone reports were reviewed; the affected specifications now include this contract. Existing workspace changes, delivery routes, `.js` Lambda module imports, strict Zod responses, authentication and CORS integration remain. The approved business-rule change supersedes the prior exact shelter-receipt rule; no unresolved specification conflict was found.

## 2. Final business rules

- Pledges are intended quantities. Collection-centre receipt/walk-ins still add only physically accepted stock within existing limits.
- Allocation uses available stock and current unallocated demand only, with existing delivery limits, priority/age ordering, deterministic tie-breaking, greedy allocation, Haversine distance and processing limits.
- Volunteers claim and release tasks themselves. Pickup remains an exact match to the reserved quantity. A mismatch rejects without stock movement and instructs the centre to contact the administrator. Reservation cancellation is not evidence that missing/damaged physical stock was found; do not use cancellation as stock adjustment.
- Arrival records arrival only. Shelter verification independently accepts integers 0..dispatched; a shortage requires a factual observation. Neither arrival nor the VERIFIED lifecycle label proves full fulfillment.
- Missing stock goes to unaccounted, never available. No automatic write-off, volunteer accusation/penalty or replacement allocation occurs.

Example: target 60, dispatched 50, actual receipt 46 gives deliveredQty=46, activeAllocatedQty=0, remainingToDeliver=14, unallocatedNeed=14, fulfillment=76.67%, missingQty=4, discrepancyStatus=PENDING_REVIEW. The requirement is eligible for subsequent explicit allocation under existing rules. With actual zero, deliveredQty remains zero and all 50 await review. Withdrawn targets stay CANCELLED; historical delivered and unrelated commitments remain.

## 3. Updated API contracts

All mutations use the existing JSON response envelope and persistent `Idempotency-Key`. Bodies are strict; the server derives campaign, actor, centre, shelter, category, requirement and quantity identities.

| Route | Body/query | Authorization and result |
| --- | --- | --- |
| POST `/deliveries/{id}/verify` | `{expectedVersion,actualQuantity,discrepancyReason?}` | Owning active shelter manager and active organizations; awaiting verification; actual integer 0..dispatched; reason trimmed 5..1000 if short; 200 Delivery DTO |
| GET `/deliveries` | Existing filters plus `discrepancyStatus=PENDING_REVIEW|RESOLVED` | Discrepancy filter ADMIN-only; existing role projections and scoped pagination preserved |
| GET `/allocations` | Same discrepancy filter in existing ADMIN workspace | Existing 25/default, 50/max evaluated-row pages; filter-bound cursors |
| POST `/deliveries/{id}/resolve-discrepancy` | `{expectedVersion,confirmWriteOff:true,resolutionNotes}` | Active ADMIN in campaign; notes trimmed 5..2000; pending VERIFIED case; 200 Delivery DTO |

Invalid counts, bounds, blank reasons, missing confirmation/notes or extra client-calculated fields return 400 VALIDATION_ERROR. Existing 401/403/404 scope conventions remain. Stale state/version/counters cause 409; changed key payload causes IDEMPOTENCY_KEY_REUSED. Transient failures use existing sanitized 503 behavior with at most two application attempts and fresh reads. Matching retries replay after current authorization. No factual reasons or administrator notes are logged.

## 4. Delivery and inventory schemas

Delivery keys remain `PK=CAMP#<campaignId>#DEL`, `SK=<deliveryId>`. Existing `quantity` is original allocated quantity; `dispatchedQty` equals it at exact pickup. Verification records `actualReceivedQty`, `missingQty`, `discrepancyReason` when short, `discrepancyStatus`, `verifiedBy`, existing `verifiedAt`, and increments version/updatedAt. Review status is NONE for full receipt, PENDING_REVIEW for short receipt and RESOLVED after explicit write-off. Existing state sequence and all allocation/pickup history remain.

Resolution adds `resolutionNotes`, `resolvedBy`, `resolvedAt`, preserving original counts/reason and verification history. Notes and resolution actor are included only in ADMIN read/resolve projections; other authorized roles can see status/time and original receipt facts. Available volunteer task projections remain minimized.

Inventory keys remain `CAMP#<campaignId>#INV` / `<centreId>#<category>`. The DTO now contains receivedTotal, available, reserved, inTransit, deliveredTotal, unaccountedQty, writtenOffTotal, existing identity/unit/version/updatedAt. All counters are nonnegative safe integers.

## 5. Inventory invariant

```text
receivedTotal = available + reserved + inTransit + deliveredTotal
              + unaccountedQty + writtenOffTotal
```

The invariant is checked using BigInt sums, with safe-integer arithmetic/version guards. `unaccountedQty` means dispatched items absent from shelter receipt and awaiting review. `writtenOffTotal` means explicitly confirmed unrecoverable items. Neither contributes to availability or reduces cumulative receivedTotal. Receipt, reservation, cancellation, pickup and new mutations preserve this invariant.

## 6. Exact atomic transaction operations

Verification uses one transaction with eight distinct items:

1. Profile ConditionCheck: authenticated identity, active/role, campaign, organization assignment and observed version.
2. Centre ConditionCheck: identity, campaign, type, active and observed version.
3. Shelter ConditionCheck with equivalent organization guards.
4. Delivery Update: guard current AWAITING_VERIFICATION/version, identity, immutable allocation quantity and assignee; write VERIFIED and the authoritative receipt/discrepancy fields/verification actor/time/version.
5. Inventory Update: guard identity, version and all observed counters; subtract the full dispatched q from inTransit, add actual a to deliveredTotal and q−a to unaccountedQty. Preserve receivedTotal/available/reserved/writtenOffTotal. Increment version/time.
6. Requirement Update: guard identity, version, shelter/category, requested target, previous active/delivered counters and status. Subtract q from activeAllocatedQty and add a to deliveredQty, preserve requestedQty, derive status, increment version/time.
7. Conditional immutable DELIVERY_VERIFIED audit Put with original/actual/missing quantities and authenticated actor/request metadata.
8. Conditional persistent idempotency response Put.

Resolution uses one transaction with five distinct items: active ADMIN profile check; conditional inventory Update (unaccounted−m, writtenOff+m, version/time); conditional delivery Update (VERIFIED/PENDING_REVIEW to review status RESOLVED with notes/actor/time/version); immutable DISCREPANCY_WRITTEN_OFF audit Put; persistent response Put. Delivery conditions include original/actual/missing quantities, identity and expected version. Inventory conditions protect identity/version and every counter. No requirement Update occurs. Organization activity does not block accounting for a historical discrepancy; the administrator profile and authoritative entity identities remain guarded.

Reads for decisions and replay are strongly consistent. The transaction checks repeat the applicable authorization/resource facts at commit, protecting actor revocation, requirement revisions, relevant organization changes, insufficient transit/commitment, concurrent verification/resolution and overflow. No item receives two transaction actions. Failed transactions stage no partial stock, fulfillment, delivery, audit or response changes.

## 7. Administrator review and resolution

The existing allocation history supports pending/resolved filters and links to delivery details. Details provide centre/shelter locations, volunteer reference, allocated/dispatched/actual/missing quantities, factual reason, timeline, verification time and review status. An administrator can simply leave a case pending. Write-off requires meaningful notes and a separate explicit confirmation explaining unchanged availability/fulfillment and retained history. The operation resolves the entire authoritative missing quantity once; no client quantity is accepted. Same-key retries replay; different-key duplicate or concurrent resolution fails safely.

## 8. Backward compatibility

Missing new inventory attributes normalize to zero only on otherwise valid records. All affected stock writers protect both counters; a zero snapshot condition accepts absent or zero, while a positive snapshot requires exact equality. Existing receipt/reserve/cancel writers can leave absent zero attributes absent; pickup/verification may materialize them. New stock records initialize both to zero. No migration, deletion, reset or manual live edit is needed.

Existing in-progress delivery records continue through exact pickup/arrival/verification. Legacy exact VERIFIED records derive actual receipt/dispatched quantity from original quantity on authorized reads; unverified records never receive actual-receipt fallback. Explicit zero remains zero. Strict response parsers continue accepting historical persisted idempotency summaries without the new fields, so successful old operations replay without rewriting history or repeating accounting. A dedicated regression removes those fields from a saved verification response and checks replay.

## 9. Important files

- Added `Backend/src/services/discrepancy.service.ts`, `Backend/src/repositories/discrepancy-write.repository.ts`, `Backend/src/repositories/inventory-conditions.ts`.
- Updated delivery/inventory schemas and DTOs; delivery service, read/write repositories, stock/reservation helpers, audit, query validation, delivery handler and `Backend/template.yaml`.
- Added `Frontend/src/features/deliveries/DiscrepancyReview.tsx`; updated delivery/allocations contracts and API endpoints, DeliverySummary, DeliveryDetailPage, AllocationsPage, InventoryPage, requirement progress and dashboard wording.
- Extended `Backend/tests/unit/delivery-lifecycle.test.ts`, its memory transaction evaluator and `Frontend/tests/deliveries.test.tsx`.
- Updated the six authoritative specifications and linked successor notes in four historical milestone reports.
- Added `docs/discrepancy-infrastructure-review.json`, this report, `Frontend/docs/delivery-discrepancies/responsive-checks.json` and 20 responsive PNGs.

No dependency, lockfile or unrelated infrastructure changes were required by M12.1. The workspace already contained uncommitted/untracked prior milestone work and the preceding favicon fix; those remain.

## 10. Actual local validation results

| Check | Result |
| --- | --- |
| Measured initial backend baseline | 508 passing / 10 files |
| Measured initial frontend baseline | 184 passing / 7 files |
| Backend `npm.cmd run typecheck` | Passed |
| Backend `npm.cmd run test` | 564 passed / 10 files (56 additional cases) |
| `sam validate --lint` | Passed |
| Backend `npm.cmd run build` | Passed, existing seven Lambda functions |
| Frontend `npm.cmd run typecheck` | Passed |
| Frontend `npm.cmd run lint` | Passed |
| Frontend `npm.cmd run test` | 198 passed / 7 files (14 additional cases) |
| Frontend `npm.cmd run build` | Passed; existing large-bundle warning remains |
| `git diff --check` | Passed |
| Offline transformed SAM review | Passed; 53 existing IDs retained, 54 total |

Regression coverage includes full/partial/zero receipt; invalid quantities/reasons; correct stock and restored demand; legacy inventory and response replay; existing role/campaign restrictions, claim/release/arrival/exact pickup and cancellation; stale/commit-time revisions, rollback/audit atomicity, concurrency/idempotency and planner exclusion of both discrepancy buckets. Write-off coverage includes authorization/notes/confirmation, expected versions, counter races, current actor revocation, concurrent same/different keys, lost response replay, privacy, route envelope and preserved availability/fulfillment. Frontend cases cover explicit zero/empty/invalid input, observations, confirmation content, actual fulfillment, administrator filters/review, uncertain same-key retry, duplicate blocking, inventory tag invalidation and seven counters.

These are mocked service/component tests with synthetic data and an atomic memory transaction evaluator. They do not establish live DynamoDB/IAM execution, Cognito authorization or hosted end-to-end behavior. Initial SAM attempts hit sandbox metadata/build restrictions; validation and the final build passed after approved execution outside the sandbox.

## 11. Responsive verification

Used the existing hidden Chrome convention: actual React DOM captured by component tests, production CSS/fonts/logo, all HTTP network blocked. Ten affected scenes were rendered at 375, 640, 768, 1024 and 1440px: 50 layouts passed overflow, broken-image, labelled-field/touch-height and desktop-sidebar checks. Scenes include partial/zero review and verified receipt, pending listing, administrator details/write-off/resolution and administrator/centre inventory. Screenshots at 375/1440px and the detailed JSON evidence are in `Frontend/docs/delivery-discrepancies/`.

Mobile zero-receipt review and desktop write-off confirmation were visually inspected. Dialog content remains scrollable on small viewports. Static DOM rendering plus component interaction tests are not hosted browser end-to-end tests or accessibility certification.

## 12. Transformed SAM and IAM review

Offline SAM translation compares the pre-M12.1 route template with the built template after normalizing packaging metadata and using synthetic account/region placeholders. All 53 existing logical resource IDs and their configuration are preserved except the API path addition. The sole new resource is `DeliveriesFunctionResolveDiscrepancyPermission` (`AWS::Lambda::Permission`). The POST route requires WarmBridgeJwtAuthorizer and invokes existing DeliveriesFunction.

IAM policies are unchanged: existing DEL Query, scoped GetItem and transaction-only business writes suffice. No Scan, DeleteItem, wildcard action, nontransactional write grant, table/index/function/service or dependency cycle was added. Cognito, table configuration, CORS/preflight, public routes, throttling, Node.js 22, memory/timeout and logging retention remain. See the JSON review for exact statement scopes. No CloudFormation change set or live IAM execution was performed.

## 13. Known limitations

Recovery of found stock, physical returns, partial recovery/write-off, compensation, volunteer penalties, partial pickup, generic stock adjustment and replacement automation remain outside scope. Pending cases may remain pending. Cancellation releases an accounting reservation; it must not be used to assert that missing/damaged physical items are available. Investigate pickup count differences before dispatch through administrator coordination.

Queries retain small-campaign limits and filtered pages can be empty with a continuation cursor. There is no inferred campaign total from a partial page. Old browser/backend releases do not understand nonzero discrepancy buckets. Existing deployment, live concurrency/IAM and role-specific account verification remain owner-run. No new budgeted AWS service was introduced.

## 14. Safe deployment and rollback

1. Review the complete local changes and built artifacts. Retain previous artifacts for reference. Use the existing owner-controlled deployment process; pause mutations during the backend cutover to avoid mixed old/new stock writers.
2. Deploy the complete backend stack first, updating every function that reads/writes inventory or delivery DTOs. Verify stack completion, existing endpoints and role scopes before exposing new frontend actions. Do not deploy only DeliveriesFunction while other inventory functions still use the old invariant.
3. Publish the new frontend build through existing hosting after the backend is ready. Require users to refresh old tabs; an old strict frontend may reject new inventory/delivery fields. Keep backend-compatible frontend artifacts available for a UI-only rollback.
4. Perform the manual checks below, then resume normal mutations. Monitor existing CloudWatch errors and the existing credit/budget guardrails.

CloudFormation rollback does not reverse DynamoDB business transactions. Once new fields/persisted response summaries are written, a pre-M12.1 backend may reject strict delivery records; once unaccounted/written-off counters are nonzero it also rejects the old inventory conservation model. Do not redeploy old arithmetic/schema code or remove counters to force rollback. Prefer a forward fix or a reviewed compatibility-preserving release, retaining the seven-counter model and historical receipt data. No destructive migration/reset is a rollback strategy. Even before the first shortage, new pickup/verification fields can make old strict delivery readers incompatible.

## 15. Manual deployment command

Owner-run only, after review, from `Backend`:

```powershell
sam deploy --template-file .aws-sam/build/template.yaml --stack-name warmbridge-dev --region ap-south-1 --capabilities CAPABILITY_IAM --resolve-s3 --confirm-changeset
```

Review the change set: one new route/invoke permission; no existing resource removal/replacement, new IAM policy scope or additional service. From `Frontend`, use the existing hosting pipeline with `npm.cmd run build` and publish `dist` only after backend readiness. No deployment command above was executed.

## 16. Manual live verification checklist

Use approved role accounts and legitimate records. Prepare race/revocation/failure cases only in an isolated approved environment; do not forge counters, reset inventory or manually edit live records.

1. Confirm stack health, native JWT, access-token handling, existing API routing and approved-origin unauthenticated OPTIONS/CORS. Recheck donor receipt/walk-in, inventory, requirement edit and allocation operations.
2. Record an eligible delivery, original allocation, stock and requirement versions. Claim/release with the volunteer; confirm the centre still rejects an inexact pickup without mutation. Exact pickup records dispatchedQty and moves reserved to inTransit once.
3. Volunteer arrival must not alter fulfillment. Shelter full receipt should record actual=dispatched, missing=0/NONE and normal accounting.
4. On another eligible delivery, independently count a genuine short receipt. Review actual quantity and reason, confirm once, and verify original allocation/pickup history, actual/missing/status/actor/time, stock conservation, requirement counters and remaining demand. Check the 60/50/46 example in an isolated approved test dataset, including 14 unallocated and 76.67% progress.
5. Explicit zero receipt requires observation and warning, produces actual=0 with the whole dispatch unaccounted and does not increase delivered fulfillment. Greater-than-dispatched, negative, fractional, blank input/reason and forged missing quantities must fail.
6. Review pending cases as ADMIN with bounded pagination/filters and detail timeline. Other roles cannot filter administrator cases, write off items or view administrator resolution notes. Verify manager ownership/campaign and active actor/organization boundaries.
7. Leave a case pending without mutation. For confirmed unrecoverable stock only, enter factual resolution notes, review the bucket transfer and explicitly confirm. Verify unaccounted decreases/writtenOff increases by the authoritative full shortage; availability, received total and shelter fulfillment do not change; history and reason remain.
8. Replay the same key/body for verification and resolution: identical committed response and no extra stock/audit changes. Change the payload under that key: conflict. A fresh duplicate/stale version must fail. In the isolated test environment, race two verifications/resolutions and revise actor, organization, inventory or requirement before commit: one winner or safe conflict, no partial writes.
9. Check existing legacy inventory/verified responses without rewriting them. Confirm old in-progress tasks still complete, planner uses available stock only, and partial receipt makes future eligible demand visible without automatically allocating it.
10. Recheck all five responsive widths, required observations, zero warning, administrator notes/confirmation, same-key retry after uncertain response, success refetches, inventory counters and logout cache isolation. Inspect sanitized logs and existing budget limits.

No live AWS verification was performed for M12.1. Implementation stops here for owner review and manual deployment.
