# Milestone 13.2: safe activation and deactivation review

Date: 20 December 2026. **Proposal only; owner approval required before implementation.** This review changes no application behavior, business transaction, infrastructure, identity or deployed record.

## 1. Recommendation and approval boundary

Use **organization-scoped and user-scoped monotonic revision guards**, updated in the same DynamoDB transaction as each relevant mutation. Read their revisions **before** inspecting lifecycle blockers; commit a lifecycle change only if all inspected revisions are unchanged. Preserve existing actor, organization, inventory, requirement and delivery conditions.

This combines scoped safeguards with optimistic versioning. It is materially different from adding another read-only active-status check: **every blocker-changing write advances a shared revision**. It avoids a persistent campaign freeze, obligation-counter backfill and a new draining state machine. Its tradeoff is extra transactional writes and possible lifecycle conflicts while the target is busy. That is appropriate for this small, bounded hackathon campaign: ask the administrator to retry a quiet target rather than stop unrelated deliveries.

Do not implement the campaign-wide barrier. It can be made safe, but its crash recovery can leave all campaign writes blocked. The original management plan proposed it; the earlier [concurrency review](LIFECYCLE_CONCURRENCY_REVIEW.md) preferred further scoped design. This review supplies a concrete scoped alternative. Neither earlier document constitutes approval to introduce a barrier.

Approval would authorize a later local implementation phase, not deployment, live backfill, Cognito operations or resource changes. Legacy directory coverage, guarded-writer rollout and isolated concurrency validation are prerequisites to enabling lifecycle actions. If these cannot be established, leave actions unavailable; there is no check-then-write fallback.

## 2. Repository findings and evidence

Read the [management plan](ADMIN_ORGANIZATION_MANAGEMENT_PLAN.md), [recovery report](MILESTONE_13_2_RECOVERY_REPORT.md), [frontend report](MILESTONE_13_2_FRONTEND_IMPLEMENTATION_REPORT.md), [TODO](MILESTONE_13_2_TODO.md), [database specification](DATABASE_SCHEMA.md) and [API specification](API_SPECIFICATION.md), and inspected current source and SAM. Specifications include proposed capabilities; the following findings describe actual code.

The working tree already contains extensive tracked and untracked map-removal and management changes. `git status --short` and `git diff --stat` were inspected. Those changes, including the unrelated shelter card edit, are preserved. No frontend work is repeated here.

| Finding | Current implementation |
| --- | --- |
| Authentication | [auth.ts](../Backend/src/middleware/auth.ts) trusts API Gateway verified access-token claims and consistently reads the current profile. Missing/inactive profiles are refused. It checks neither token cutoff nor authentication generation. |
| Transactional actor check | [profile.repository.ts](../Backend/src/repositories/profile.repository.ts) checks active, role, campaign, sub, association and profile version. Domain actions do not increment the actor profile version. |
| Organization check | [organization.repository.ts](../Backend/src/repositories/organization.repository.ts) checks identity, type, campaign, active and version. `requireActive=false` checks the observed active value; it does not remove the condition. Domain writes do not advance organization version. |
| Transaction boundary | [transaction.ts](../Backend/src/repositories/transaction.ts) forwards transaction items; it has no lifecycle gate. Services interpret cancellation reasons by item position, so adding items requires updating that mapping. |
| Lifecycle | No activation/deactivation routes, Cognito enable/disable grants, cutoff field, revision guard or campaign fence. New organizations remain inactive. |
| Provisioning | [provisioning.service.ts](../Backend/src/services/provisioning.service.ts) durably reserves an operation/email, records provider intent before dispatch, creates inactive PROFILE/MEMBER together and activates them at READY. Matching email is never ownership proof. |
| Manager bootstrap | Provisioning permits an inactive organization, with its exact original expected version. An intervening edit can already stop later stages. Inactive organization does not imply its managers cannot sign in; operational authorization remains separate. |
| Directory | MEMBER covers accounts created through management, not all legacy managers/volunteers. Empty MEMBER results cannot prove no managers. There is no coverage certificate or approved backfill. |
| Infrastructure | Existing table/pool/API/SAM stack; no GSI. HTTP Lambdas have a 10-second default timeout. Table caps are 100 read and 50 write request units. Management currently grants only AdminCreateUser and AdminGetUser. Cognito SDK is already a production dependency. |

Current operation stages are RESERVED, CREATE_REQUESTED, IDENTITY_RECORDED, PROFILE_CREATED, INVITE_REQUESTED, INVITE_QUEUED, READY and REQUIRES_REVIEW. They are provisioning stages, not a generic lifecycle schema. Existing operation responses and strict validators must remain compatible.

## 3. Existing write operations and required participation

`O(c)` and `O(s)` below mean centre and shelter revision guards. `U(v)` means the assigned volunteer's guard, if present. A manager lifecycle inspection also includes its organization guard; therefore new work performed by *other* users cannot evade that inspection. All entries below are proposed additions, not current safeguards.

| Lambda / service / action | Existing transactional behavior and status checks | Required guard writes |
| --- | --- | --- |
| DonationsFunction / donation.service / create pledge | Active donor and centre checks; new PLEDGED donation, audit, idempotency. No stock yet. | O(c) |
| DonationsFunction / receipt.service / receive pledge, walk-in | Active owning manager and centre; conditional donation and stock increase; audit/idempotency. Stock row may be created lazily. | O(c) |
| DonationsFunction / receipt.service / cancel pledge | Owning active donor and PLEDGED version; no organization condition and no inventory change. | O(c), derived from authoritative donation |
| RequirementsFunction / requirement.service / create, edit, withdraw | Active owning shelter manager and shelter; requirement version and quantities; preserve existing allocated/delivered quantities. Withdrawal is requestedQty=0, not deletion. | O(s) |
| OperationsFunction / allocation.service / confirm | Active admin, both active organizations, inventory/requirement versions and quantities; reserve stock, commit demand, create AVAILABLE delivery. | O(c), O(s) |
| DeliveriesFunction / allocation.service / cancel reservation | Admin; AVAILABLE and unassigned only; return reserved stock to available, reduce commitment. Registered inactive organizations are deliberately allowed. | O(c), O(s) |
| DeliveriesFunction / delivery.service / claim | Active volunteer; AVAILABLE, no assignee; both active organizations. Does not change stock. | O(c), O(s), U(claiming actor) |
| Same / release | Assigned active volunteer; ASSIGNED only. Observed inactive organizations allowed. Reservation remains; assignee removed. | O(c), O(s), U(previous assignee), captured before removal |
| Same / pickup | Owning active centre manager; ASSIGNED, exact count; both organizations active; reserved to inTransit. Assigned volunteer is not the actor profile check. | O(c), O(s), U(assignee) |
| Same / arrive | Assigned active volunteer; IN_TRANSIT to AWAITING_VERIFICATION; both organizations active. | O(c), O(s), U(assignee) |
| Same / verify | Owning active shelter manager; awaiting verification; both organizations active; inTransit reduced by dispatch, delivered increased by actual, shortage to unaccounted; requirement commitment reduced by dispatch. | O(c), O(s), U(assignee) |
| DeliveriesFunction / discrepancy.service / resolve | Active admin; VERIFIED/PENDING_REVIEW and stock conditions. Intentionally no active-organization condition; historical reconciliation remains possible. | O(c), O(s), U(historical assignee), if present |
| AdminManagementFunction / organization-management.service | Inactive organization creation, versioned name/manual location edits, audit/idempotency. Active location edits refused. | Create O(new org) atomically; advance O(org) on edits |
| AdminManagementFunction / provisioning.service | Reserve operation, email claim, stage transitions, PROFILE/MEMBER creation and READY activation; manager association conditions at relevant checkpoints. | O(org) on manager reservation and every manager checkpoint; create U(new sub) with profile, then advance it at subsequent stages |
| Same / editManagedUser | Name-only, active managed profile; PROFILE/MEMBER/audit/idempotency together. | U(user), plus O(org) for managers; conservative inclusion simplifies coverage |
| Proposed lifecycle/resolution actions | New local status, membership, operation-ownership and reconciliation changes. | All involved O and U guards, including old/new orgs if reassociation is ever separately approved |

Read-only allocation generation, listings, details, `/me` and public directory do not advance guards. Neither do already-committed result replays or merely recording another accepted response for the same provisioning operation; actual stage advancement must participate. All replays still require current authentication and authorization.

Direct runtime writes outside `commitTransaction` are donor-only `createProfileIfAbsent`, used by post-confirmation registration and donor recovery. They cannot create manager/volunteer membership or stock, so they are excluded from organization blocker revisions. Preserve that narrow constructor and the donor-only trigger; do not turn it into a generic lifecycle writer.

Operator `seed-demo.ts` and `configure-location.ts` contain direct Put/TransactWrite calls. Seed/reconciliation tools able to change business data must either implement the same protocol or have their write access prohibited during lifecycle operation. The donor-only recovery exception remains narrow. An unrestricted operator write bypasses every application-level design in this review.

### Why current version conditions are insufficient

Example: lifecycle reads centre version 4 and finds no pledges. A donor transaction checks version 4 and creates a new pledge, without updating the centre. Lifecycle then conditionally changes centre version 4 to inactive/version 5. Both transactions can succeed, in that order. The pledge has been stranded despite a consistent query and a versioned deactivation.

The same phantom problem affects new requirement IDs, assignments and pending provisioning. Checking all previously observed records does not check records that did not exist or match the query at inspection time. Checking zero inventory counters alone covers neither pledges nor membership. A read-only guard check does not solve this race either.

## 4. Conservative lifecycle policy

Ordinary lifecycle management is an idle-target workflow, not emergency offboarding. Never cancel a delivery, release stock, withdraw a requirement, write off stock, change a historical assignee or delete a record as a side effect. Existing explicit business actions remain the way to settle obligations.

| Target | Block deactivation when any condition holds |
| --- | --- |
| Centre | Related AVAILABLE, ASSIGNED, IN_TRANSIT or AWAITING_VERIFICATION delivery; positive available/reserved/inTransit/unaccounted inventory in any category; PLEDGED donation; PENDING_REVIEW discrepancy; active manager; pending/ambiguous manager provisioning; unknown directory coverage or inconsistent data. |
| Shelter | Related nonterminal delivery; any activeAllocatedQty; OPEN/PARTIALLY_FULFILLED unmet requirement; unresolved discrepancy; active manager; pending/ambiguous manager provisioning; unknown coverage or inconsistent data. A cancelled requirement with remaining commitments still blocks. |
| Volunteer | ASSIGNED/IN_TRANSIT/AWAITING_VERIFICATION delivery, an associated unresolved discrepancy, unfinished provisioning or another unresolved lifecycle operation. AVAILABLE tasks without this assignee do not block. |
| Centre manager | Relevant centre obligations above, excluding the manager's own active membership; another conflicting provisioning/lifecycle operation. Do not treat other managers as replacement for settling those obligations. |
| Shelter manager | Relevant shelter obligations above, excluding own active membership; another conflicting operation. Pending shelter verification is always a blocker. |

Historical RECEIVED/CANCELLED donations, terminal deliveries without pending discrepancy, settled requirements, cumulative received/delivered/writtenOff counters and inactive historical associations are retained and do not alone block. VERIFIED with partial or zero receipt is terminal for transport but can still block because of its shortage. Do not equate VERIFIED with fully received.

All four category rows must be checked. Missing lazy stock rows are zero only after validating coverage and the absence of conflicting stock/delivery records; malformed rows, broken conservation, orphan references or incomplete inspection fail closed as DATA_REVIEW_REQUIRED. No automatic repair follows.

### Last-manager transition: avoid a circular rule and an unmanaged active organization

The earlier plan allowed disabling the last manager of an idle active organization with a warning. That can leave the active organization accepting new work without an operator. Tighten that proposal:

- A manager of an inactive organization may be disabled after the normal safety inspection.
- An idle active organization with another ready, active, correctly associated manager may lose a manager. Verify the remaining manager's current PROFILE, MEMBER and completed provisioning, not just a count.
- Refuse standalone deactivation of its last ready manager with LAST_MANAGER_HANDOVER_REQUIRED.
- Offer a separately confirmed **combined deactivation of the idle organization and its last manager**. The request explicitly names both targets and both expected versions. Atomically set both inactive, update MEMBER, advance both guards and write separate audit events plus one durable operation. Cognito disable follows afterward. No other manager is silently disabled.

Standard organization deactivation still blocks on active managers. With multiple managers, explicitly deactivate idle non-last managers first, then use the combined action. This avoids requiring unsupported reassociation or automatically changing a second target. This additional policy/action needs approval with the concurrency design; without it, keep last-manager deactivation unavailable.

### Activation

Organization activation requires a valid current address, explicitly reviewed privacy/source metadata, correct type/campaign, complete directory coverage, no unresolved conflicting operation and at least one ready active associated manager whose provider enablement was confirmed. Coordinates may be absent; supplied pairs must be finite, in range and accept zero. Preserve coordinates and classifications exactly; protected shelter activation does not make its location public. Do not reclassify legacy records automatically.

Reactivation also inspects legacy obligations/invariants. Unexpected open work on an already inactive organization requires a separate operator recovery decision, rather than assuming it is a new idle organization. No activation changes quantities or historical states.

A manager may be activated for an inactive organization as an explicit bootstrap step; existing organization-active checks still deny operational mutations. Otherwise new organizations could never acquire the active manager needed for activation. Their UI must explain that limitation. No reassociation, donor/admin lifecycle or emergency override is included.

## 5. Concurrency alternatives compared

| Approach | Genuine safety requirement | Complexity and workflow changes | Availability and recovery | Cost and compatibility |
| --- | --- | --- | --- | --- |
| Campaign OPEN/FROZEN barrier | Every relevant writer checks the supported open epoch, captured before business reads. Freeze serializes with those transactions; inspect only while held; final target change/reopen conditioned on owner/epoch. All bypasses closed. | Shared hook, but all five mutation Lambdas and operator paths still change. Durable freeze ownership, checkpoints, takeover and recovery required. No provider call while frozen. | Every covered campaign write stops from freeze acquisition through all query pages and committed reopen. Crash/reopen failure can prolong outage indefinitely until recovery. Reads continue. | Small transactional guard read per attempt, plus acquire/reopen writes and queries. One shared conflict point. Old Lambda ignores it; mixed rollout unsafe. |
| Per-organization OPEN/FROZEN gates | Both endpoint gates for cross-organization work, plus appropriate user/assignment safeguard. Target-scoped owner/epoch and complete membership coverage. | Must identify scopes anyway; multiple gate acquisition/recovery, ordering and stale owner handling. Draining needs a separate writer action matrix. | Target organizations pause; their cross-org deliveries also pause. Crash can strand a scope until recovery. | One/two organization reads plus user checks and lock writes. Same all-writer rollout requirement. |
| Existing authoritative records/version checks, unchanged | **Insufficient** for query absence/phantoms. Inventory and delivery CAS protect their own transitions, not a changing set of obligations. | Few edits, but no reliable safety guarantee. | Appears available while accepting unsafe races. | Low incremental cost is not a reason to accept it. |
| Authoritative org/profile version increment on every related write | Can be safe if lifecycle reads version before inspection and every relevant writer advances it atomically; target CAS closes the interval. | Replace org ConditionChecks with conditional Updates; fold checks; every donation changes public org version and invalidates manager provisioning's stored expected org version. Updating user/profile versions also entails MEMBER consistency. | No persistent freeze; conflicts on busy scopes. Many avoidable stale-form/provisioning conflicts in this repository. | Transactional writes instead of checks. Old writers invalidate proof. |
| **Recommended: separate scoped revision guards** | Every blocker mutation atomically advances its O/U guards. Lifecycle captures all revisions before inspection and CAS-advances them with the status change. | Explicit scope coverage and guard builder; no obligation counters, freeze lease or drain mode. Existing organization/profile business versions retain their meaning. | No intentional write pause. Concurrent work invalidates inspection; bounded retry, then explicit conflict. A scan timeout leaves statuses unchanged. | Extra transactional write per guard. Small hot scopes can contend, but unrelated organizations have separate logical guard items. Same partition still shares table capacity. Compatible-reader/all-writer rollout still mandatory. |

An organization-scoped counter design could make final checks cheaper, but would require reconciled initial counts and exact deltas for every pledge, claim, withdrawal, partial/zero receipt, cancellation and discrepancy transition. It adds accounting invariants to an accounting-sensitive app. Defer it until measured need justifies that complexity.

### Campaign blocking duration and costs

There is no measured lifecycle scan duration. The campaign-barrier interval would include every relevant page, retries and final commit, not only the freeze write. A 10-second Lambda cannot guarantee completion. Cross-invocation continuation deliberately extends the outage; TTL unlock is unsafe. A blocked/cancelled operation must conditionally reopen, and a lost final response must be resolved by reading the operation/fence. Old owners need epochs. These requirements are why a global barrier is not the recommended small-deployment shortcut.

For estimates, a small transactional guard check consumes two read units up to 4 KB; a guard write consumes two write units up to 1 KB. Recommended incremental successful-transaction demand is roughly `2 * numberOfDistinctGuards` write units. A verification touching two organizations and one assignee adds three guard writes, roughly six write units, before existing items, inspection reads and retries. A campaign fence would instead add roughly two read units to each participating transaction. These are sizing estimates, not a price or latency promise. Transaction processing and unsuccessful attempts consume capacity. [AWS transaction capacity](https://docs.aws.amazon.com/amazondynamodb/latest/developerguide/transaction-apis.html#transaction-capacity-handling).

Strong inspection reads consume capacity on evaluated pages, including rows filtered out. Organization-scoped logical guards do not make the current campaign-partition queries organization-keyed. Measure page counts, p95/p99 latency, conflicts and consumed capacity against the existing caps; do not raise caps or claim monetary cost without a separately approved regional/load estimate.

## 6. Exact proposed revision protocol

### Same-table additions

| Key | Proposed fields |
| --- | --- |
| PK=CAMP#campaign#LIFECYCLE, SK=ORG#organizationId | entityType=LIFECYCLE_GUARD, campaignId, targetType=ORGANIZATION, targetId, protocol=1, revision positive safe integer, updatedAt, optional pendingOperationId |
| Same PK, SK=USER#sub | Same guard fields, targetType=USER, targetId=opaque sub; optional pendingOperationId |
| Same PK, SK=COVERAGE | entityType=LIFECYCLE_COVERAGE, protocol=1, version, state=VERIFIED/REQUIRES_REVIEW, reviewedAt, approved inventory/directory reconciliation reference |
| Existing USER#sub / PROFILE | Optional tokensValidAfter epoch seconds and authorizationEpoch nonnegative safe integer; absent fields retain legacy behavior until first lifecycle transition. MEMBER embeds the identical profile. |
| New operation record shape under existing MGMT partition | Discriminated lifecycle kind, immutable target(s)/reason reference/expected versions, actor, stage/state/version/timestamps, owned canonical Cognito username/sub where verified, inspection revisions and provider outcome. No TTL on unfinished operations. |

Guard revision is not an obligation count, authorization source or public organization version. Never reset, delete or TTL it. Overflow/missing/unsupported guard fails closed once enforcement is enabled. Creating a new organization/profile creates its guard atomically. Existing targets require separately approved initialization after all old writers are drained; revision 1 does not certify clean inventory or complete membership.

Do not add lifecycle fields to the existing provisioning operation strict object in place. Introduce a kind-discriminated union with a compatibility parser for legacy provisioning records that lack kind, and preserve their current DTOs/stages. Add a reviewed legacy MEMBER provenance variant rather than fabricating a completed provisioning operation for imported accounts. Current list/detail readers must understand that variant before backfill.

### Normal mutation

1. Authenticate using current profile and verified token policy. Resolve orgs/assignee from authoritative domain records; claims use the authenticated volunteer. Never trust client-provided guard scopes.
2. Build the current transaction unchanged in its business arithmetic, plus one guard Update for each distinct relevant scope. Advance `revision` by one, condition on identity/campaign/protocol, existing guard, and safe numeric limit. Normal mutations do not need a prior revision read or equality condition; atomic increment is sufficient.
3. Keep guard increments, domain items, audit and committed-result idempotency in **one** transaction. A failed transaction advances nothing. Replays do not increment again. Retry only after existing safe authorization/conflict handling, retaining the request key/body.
4. Use a server-only scoped transaction builder and coverage tests. A generic hook cannot infer both endpoint IDs and a removed assignee from arbitrary Update expressions. Update cancellation-reason indexing explicitly; guard conflicts must not masquerade as quantity or actor failures.

### Lifecycle inspection and final commit

1. Reauthorize an active campaign ADMIN. Validate strict intent and expected versions; reserve a durable operation and idempotent 202 result. Claim all required target operation bindings atomically with conditional guard updates, rather than acquiring a partial set of locks. Only one lifecycle/provider operation per user may remain unresolved. An organization binding also prevents incompatible organization management operations; ordinary business writes may continue. Exclude this operation's own binding from its conflicting-operation blockers.
2. Determine the complete inspection scope: organization alone; volunteer alone; manager plus its organization; combined last-manager action plus organization/user. Read **all** guard revisions and the VERIFIED coverage version consistently **before** reading any blocker pages or authoritative status used in the decision. If resolving scope used an earlier profile read, reread/validate profile association and version after capturing guards.
3. Read base-table domain partitions with ConsistentRead=true, processing every page through LastEvaluatedKey, including filtered-empty pages. Query DONATION, INV, REQ, DEL, MEMBER and MGMT as relevant. Get exact current PROFILEs for candidate managers; MEMBER alone is not authoritative. Include pending operations, unknown outcomes and directory provenance. Do not use a GSI/eventually consistent aggregate, frontend cache or allocation preview as proof.
4. Bound each domain to the existing small-campaign ceiling of 2,000 evaluated records. Use a proposed eight-second internal deadline within the current ten-second function, reserving time for the final response/transaction. This is a configurable budget to benchmark, not a completion guarantee. A cap, timeout, missing page, malformed record or conflict yields no status change. Do not carry a partly scanned absence result into a later attempt; restart from new revisions and page one.
5. On zero blockers, submit one transaction: current administrator condition; target expected version/identity/status/association; PROFILE/MEMBER together when applicable; conditional Update of **each** inspected guard requiring its captured revision and operation binding, incrementing it; coverage-version condition; audit(s); operation stage/result. Fold lifecycle lock changes into that same guard Update. Never combine ConditionCheck and Update on one key.
6. If blockers are found, persist a safe, versioned BLOCKED result and clear only that operation's binding. Optionally CAS the inspected revisions to certify a consistent blocker report; otherwise label it advisory. Either way no deactivation occurs. Race/cap/deadline failures are RETRYABLE/inspection-incomplete, never zero blockers. Use at most one bounded in-request rescan if budget remains; otherwise explicit authorized retry starts a new inspection.
7. A lost transaction response is unknown, not failed. Consistently inspect operation and target; retry the same accepted operation. No new intent/key is silently manufactured. GET status is read-only.

### Safety argument and limits

Let r be a guard revision read before inspection. Any relevant committed mutation after that read atomically advances r. Therefore the final lifecycle CAS cannot succeed after such a mutation. If lifecycle commits first, subsequent new-work transactions encounter the changed organization/profile active state and fail their existing transactional conditions. If business work commits first, lifecycle retries and sees the obligation. Include all inspected guards in the final transaction, so sequential initial guard reads do not create a cross-scope gap. Even a change followed by reversal advances the monotonic revision; there is no ABA reset.

This is an application protocol built on DynamoDB's serializable item transactions, **not** a claim that paginated Query is a snapshot. It fails if a writer omits a required scope, the initial revision is captured after inspection, the revision is reused across retries, or deployment permits old writers. [AWS isolation guarantees](https://docs.aws.amazon.com/amazondynamodb/latest/developerguide/transaction-apis.html#transaction-isolation).

Historical cancellation/release/write-off paths keep their existing inactive-organization semantics. They still advance guards; do not add an active-org check that strands remediation. An idle-target deactivation cannot race with a preexisting reservation because both the record and counters block it. Future explicit manager provisioning into an inactive organization remains permitted for bootstrap, but cannot reactivate the organization automatically.

Transactions must deduplicate all physical keys and stay within 100 distinct items/4 MB. Existing eight-item verification becomes eleven with three guards; no batching across all users is proposed. Combined deactivation targets one organization and one named manager, not an unbounded bulk operation. [AWS transaction limits](https://docs.aws.amazon.com/amazondynamodb/latest/APIReference/API_TransactWriteItems.html).

## 7. Cognito lifecycle and stale-token protection

### Authorization invariant

Retain the consistent PROFILE read on **every protected API**, including `/me`, reads, writes, operation status, replay and retry. Inactive is denied even if API Gateway accepts the unexpired JWT. No positive-profile authorization cache is introduced. Public health/centre directory remain deliberately public and minimized. An already authorized read cannot be recalled after bytes have been sent; transactional writes must still fence authorization at commit.

Cognito disabling blocks sign-in and revokes access tokens, but a verifier using only token signature/expiration can still accept revoked JWTs. Application profile enforcement is therefore essential. [AdminDisableUser](https://docs.aws.amazon.com/cognito-user-identity-pools/latest/APIReference/API_AdminDisableUser.html), [revocation behavior](https://docs.aws.amazon.com/cognito/latest/developerguide/token-revocation.html).

Add tokensValidAfter and authorizationEpoch to the strict profile schema and embedded MEMBER reader before writing either field. On first disable and every reactivation, raise the cutoff monotonically to at least the **next whole second**, and increment authorizationEpoch. Never clear either field when reactivating.

For a profile with a cutoff, accept only verified access claims with well-formed safe integer `iat` **and `auth_time`**, both at/after the cutoff. Normalize numeric Gateway claim strings strictly; reject missing/malformed/future-invalid claims, never decode an unverified header payload. Do not grant a skew allowance that accepts claims older than the cutoff. Fresh sign-in may need to wait past the boundary; fail closed if clocks disagree.

`iat` alone is inadequate: refresh creates a newly issued token from an older authentication session. Cognito distinguishes issue time from authentication time and preserves authentication time on refresh. A fresh `iat` with pre-cutoff `auth_time` must fail. This strengthens the original plan's issue-time-only proposal. [Access-token claims](https://docs.aws.amazon.com/cognito/latest/developerguide/amazon-cognito-user-pools-using-the-access-token.html), [authentication time across refresh](https://docs.aws.amazon.com/cognito/latest/developerguide/cognito-user-pools-step-up-authentication.html).

Carry the authenticated authorizationEpoch in the server's internal request context. Every later service profile reread must match it; do not silently replace the authenticated epoch with a newer active profile. Existing prepareActorCheck must condition the same epoch together with current profile version/role/campaign. This closes a request authenticated before disable that resumes after reactivation. Epoch need not be exposed in `/me`. Existing application name edits need not invalidate sessions.

### Durable provider sequence

| Action | Ordering and recoverable stages |
| --- | --- |
| Disable user | RESERVED -> SAFETY_CHECKING -> **LOCAL_DISABLED** (profile false, MEMBER, cutoff/epoch, guards, audit and stage atomic) -> SIGNOUT_REQUESTED/CONFIRMED -> DISABLE_REQUESTED/CONFIRMED -> SUCCEEDED. Verify identity ownership before provider dispatch. Failure at any provider stage leaves local authorization denied. |
| Enable user | RESERVED -> IDENTITY_VERIFIED -> ENABLE_REQUESTED -> ENABLE_CONFIRMED -> **LOCAL_ACTIVATED** -> SUCCEEDED. Keep local profile inactive until provider Enabled=true, target/association/readiness/operation checks and final guard CAS pass. Commit a fresh cutoff/epoch with local activation; require a fresh sign-in after it. |
| Combined last-manager disable | Organization and manager LOCAL_DISABLED in one inspected transaction, then the same user disable saga. Organization stays inactive if Cognito fails. |

Use AdminUserGlobalSignOut on disable to revoke refresh/ID/access sessions as well as AdminDisableUser to block sign-in, and confirm Enabled=false with AdminGetUser. The local gate does not depend on either call succeeding. Sign-out and disable have independently persisted dispatch/outcome stages; report application access revoked separately from provider completion. [AdminUserGlobalSignOut](https://docs.aws.amazon.com/cognito-user-identity-pools/latest/APIReference/API_AdminUserGlobalSignOut.html), [AdminEnableUser](https://docs.aws.amazon.com/cognito-user-identity-pools/latest/APIReference/API_AdminEnableUser.html).

Before provider calls, require the exact owned canonical username and returned sub to match the target campaign profile/provisioning provenance. Do not identify/adopt by email or assume username=sub. Legacy correspondence needs explicit verified operator reconciliation. Provider enablement does not establish application role, and local active status alone must not be reported as provider confirmation. Preserve FORCE_CHANGE_PASSWORD and the existing first-login flow; no password storage/setter, silent resend or account deletion.

### Partial failures and conflicting workers

| Scenario | Required result |
| --- | --- |
| Disable commits locally, Cognito times out/fails | Keep inactive and durable pending/review status; retry/reconcile only the proven owned identity. No rollback to active. |
| Enable succeeds, DynamoDB commit fails or loses response | Profile stays inactive unless final atomic commit is found. Recheck provider, operation, target versions and all readiness conditions before any later local activation. |
| Unknown enable/disable outcome | Inspect exact owned account and durable stage. Retry the same desired state only when dispatch ownership is safe; no automatic opposite action. |
| Delayed old provider request | DynamoDB CAS cannot cancel an already dispatched Cognito call. Provider APIs have no application epoch condition. Do not declare a timed-out request dead merely because a lease expires. |
| Two lifecycle intents for one user | pendingOperationId prevents competing operations, including opposite enable/disable and provisioning READY. Keep unresolved provider dispatch bound; do not allow automatic lease takeover into an opposite intent. |
| Worker crashes after dispatch | Explicit authorized reconciliation; confirm no prior invocation can still run, inspect provider state and retain review status if ordering remains uncertain. A late enable cannot reopen local APIs while profile remains inactive. Reconcile provider desired state without claiming cross-service atomicity. |
| Administrator loses permission mid-operation | Reauthorize each durable advance/provider dispatch. An already sent provider call cannot be recalled. Subsequent local privilege commit must fail its actor check; reviewed recovery is explicit. |
| Pending provisioning or ambiguous invitation | Block lifecycle; do not force READY, adopt identity, send another invitation or delete an orphan. Original provisioning recovery rules remain in force. |

No Cognito call is inside a DynamoDB transaction or held campaign lock. The user operation binding persists across provider stages and beyond idempotency TTL. No new daemon, queue or scheduler is required: authorized POST retry advances safe stages; GET never does. A 202 response remains acceptance until status confirms completion. In a partial disable, UI must say application access is blocked and identity disable remains pending.

## 8. Proposed API and file changes after approval

These endpoints do not currently exist. All are ADMIN/campaign-scoped with strict bodies, existing error envelopes, a UUID Idempotency-Key and a reason of 5-500 characters. No arbitrary `active` PATCH or client-selected Cognito pool/username is accepted.

| Proposed route | Body / result |
| --- | --- |
| POST /organizations/{id}/activate | {expectedVersion,reason,confirm:true}; 202 {operationId}; status confirms final success. |
| POST /organizations/{id}/deactivate | Same; active managers and listed obligations block. |
| POST /users/{id}/activate | Same; manager/volunteer only, owned identity and readiness required. |
| POST /users/{id}/deactivate | Same; last-manager restriction applies. |
| POST /organizations/{id}/deactivate-with-last-manager | {expectedVersion,managerId,expectedManagerVersion,reason,confirmOrganization:true,confirmManager:true}; 202; exactly one verified last ready manager plus org, with explicit joint confirmation. |
| Existing GET /management-operations/{id} and POST .../retry | Extend supported lifecycle operation kinds/statuses and server-derived retry permissions compatibly; retry body remains expected operation version. |

Use safe blocker codes/counts, not raw rows or addresses: NONTERMINAL_DELIVERIES, AVAILABLE_STOCK, RESERVED_STOCK, IN_TRANSIT_STOCK, UNACCOUNTED_STOCK, PENDING_PLEDGES, OPEN_REQUIREMENTS, PENDING_DISCREPANCIES, ACTIVE_MANAGERS, LAST_MANAGER_HANDOVER_REQUIRED, PENDING_PROVISIONING, DIRECTORY_UNVERIFIED and DATA_REVIEW_REQUIRED. Distinguish known blockers (409/status BLOCKED), concurrent changes (409/retryable inspection) and dependency/incomplete coverage failures (503). Never show partial counts as definitive zero.

| File/group | Exact intended responsibility |
| --- | --- |
| New repositories/lifecycle.repository.ts and schemas/lifecycle.ts | Guard/coverage keys and schemas, scope deduplication, revision increments, snapshot CAS and operation binding. |
| New services/lifecycle.service.ts | Blocker queries, bounded full inspection, policy/readiness, local transition transactions, same-operation recovery. |
| New services/account-lifecycle.service.ts | Owned-identity enable/disable/signout stages and conservative provider reconciliation. Reuse existing SDK dependency. |
| Existing domain services in section 3; transaction.ts | Explicit scopes for every mutation; preserve calculations/DTOs and audit/idempotency; correct cancellation-reason mapping. No wholesale state-machine rewrite. |
| organization-management.service.ts; provisioning.service.ts | Atomic guard creation/advancement, lifecycle binding checks, bootstrap preservation; no incompatible takeover of pending provisioning. |
| profile/management schemas, types/profile.ts, middleware/auth.ts | Compatible optional cutoff/epoch readers, internal auth generation, strict verified-claim checks, epoch-bound service reauthorization; MEMBER compatibility. |
| handlers/management.ts; management repository/audit adapters | Named routes, compatible operation dispatch/status/retry, lifecycle audits with target/operation IDs, old/new state and safe reason codes. No credentials, emails, protected locations or raw provider errors in audit/logs. |
| template.yaml | Explicit JWT routes and scoped policies below; preserve current table/pool/client/API identities and other resource settings. |
| Operator scripts/new reviewed directory reconciliation tool | Dry-run coverage/provenance report; separately approved apply/bootstrap and protocol participation or enforced maintenance exclusion. |
| Frontend management contracts/API/panels, later only | Add approved review dialogs, reasons, blocker/status feedback and joint-target confirmation using current design. Preserve existing forms/drafts/keys; no dashboard redesign or premature success. |
| API/database/architecture/TODO and focused tests | Coordinate approved contracts and rollout documentation. This review leaves those files unchanged. |

## 9. IAM and security scope

| Role | Proposed minimum additions |
| --- | --- |
| DonationsFunction, OperationsFunction, DeliveriesFunction, RequirementsFunction | Existing table, transactional UpdateItem on configured campaign LIFECYCLE guard partition only. Preserve existing actor/org/domain rights. No Cognito privileges. |
| AdminManagementFunction | GetItem on scoped guards/coverage; Query on relevant campaign DONATION/INV/REQ/DEL/MEMBER/MGMT partitions for inspection; existing PROFILE/ORG reads; transactional guard UpdateItem/PutItem and coverage ConditionCheckItem, plus required profile/MEMBER/ORG/operation/audit/idempotency writes. |
| Same management role, Cognito | Add AdminEnableUser, AdminDisableUser and AdminUserGlobalSignOut on **existing pool ARN only**; retain AdminGetUser and existing provisioning AdminCreateUser. No DeleteUser, SetUserPassword, pool/group administration or broad ListUsers grant. |
| Identity and other protected read Lambdas | Existing consistent profile GetItem suffices for cutoff/epoch checks. No per-request Cognito call or new authorization service. |
| Separate reviewed operator | Only approved coverage/backfill/bootstrap targets and identity inspection; no inherited general browser/runtime admin authority. |

Use underlying DynamoDB item actions with `dynamodb:EnclosingOperation=TransactWriteItems` for transactional write grants, and campaign `LeadingKeys` restrictions where supported. There is no blanket DynamoDB transaction IAM action to substitute. Item SK restrictions and ownership still require server validation. [AWS transaction IAM](https://docs.aws.amazon.com/amazondynamodb/latest/developerguide/transaction-apis-iam.html).

No new table, GSI, Cognito pool/client, Mapbox configuration, paid request, map rendering, KMS key, queue or AWS resource recreation is justified here. Preserve public donor registration, role/campaign restrictions, protected/unreviewed shelter privacy, and all historical access rules. Inactive-profile denial takes precedence over access to that user's own historical records; authorized administrators retain history.

## 10. Required test plan

1. **Writer coverage and transaction shapes:** every section 3 action, both cancellation integrations and every provisioning checkpoint advance precisely the required guards. Deduplicate keys, preserve actor/org conditions, validate item limits and cancellation codes. Deliberately omitted guard fails coverage tests. Direct-write/operator exclusions are explicit.
2. **Races using controlled interleavings:** pledge versus centre disable; requirement create/withdraw versus shelter disable; allocation versus either endpoint disable; claim versus volunteer disable; pickup/arrival/verification versus manager/volunteer disable; release/cancel/write-off versus inspection; manager provisioning READY/reservation versus org lifecycle; two manager disables versus last-manager count. Assert either work wins and lifecycle refuses/retries, or lifecycle wins and unsafe work cannot commit.
3. **Revision proof edge cases:** changes before first guard read, between guard reads and pages, between last page and final commit; create-then-cancel ABA; two endpoint scopes; old epoch/request context; retry must reacquire revisions and restart pagination. Guard/cutoff/epoch overflow or missing protocol fails closed.
4. **Blocker policy:** every delivery state, all four categories/counters, lazy absent inventory, PLEDGED versus historical donations, cancelled-but-committed requirements, full/partial/zero verification, pending discrepancy on terminal delivery, inactive historical managers, missing legacy coverage, orphan references and conservation mismatch. No automatic stock, requirement or delivery changes.
5. **Pagination/deadlines:** blockers after empty filtered pages or on final page; exact ceiling and over-cap cases; incomplete reads, throttles, timeout and lost final response. No false zero, stale cross-invocation checkpoint or operation success on acceptance.
6. **Authentication/security:** all existing protected handler families with inactive profile and still-valid access JWT; all roles/campaigns; replay/retry after disable; pre-cutoff JWT after reactivation; freshly refreshed token with new iat but old auth_time; missing/malformed claims and second boundaries; fresh authentication accepted. Pause an authenticated request across disable/reactivate and prove generation checks stop its write. ID tokens and header-decoded claims remain refused.
7. **Cognito faults with mocks:** every stage before/after dispatch, timeout/unknown outcomes, disabled or FORCE_CHANGE_PASSWORD identity, wrong sub/canonical username, email collision, enable success/local failure, disable failure/local inactive, duplicate and opposite intents, expired worker ownership and delayed provider response. Local access never depends on provider success; no passwords stored or displayed.
8. **Manager policy:** bootstrap active manager/inactive organization; standard org disable with active manager blocked; standalone last-manager disable blocked; explicitly confirmed combined action atomic; concurrent provisioning/new work invalidates its inspection; partial provider disable leaves both local targets inactive. Reassociation remains unsupported.
9. **Regression and browser after implementation:** stock conservation, allocation ordering/Haversine, receipt/partial/zero/discrepancy invariants, donor signup/first-login, all authorization and management suites. Verify existing navigation and new dialogs/status at the eight approved widths. Do not repeat completed frontend work during this review.
10. **Isolated DynamoDB/Cognito integration before enablement:** unit memory mocks are insufficient proof of isolation, real conditional increments, IAM or provider ordering. First use local DynamoDB where available; then separately authorize synthetic non-production AWS concurrency/provider tests with bounded costs and cleanup policy. No live test is authorized by this review.

## 11. Rollout, rollback and operational requirements

1. Approve this review, including the scoped revision protocol, conservative blocker policy, last-manager combined action, token cutoff/generation policy and extra write-capacity tradeoff. Keep all lifecycle actions disabled meanwhile.
2. Implement compatible readers first: optional profile fields and MEMBER provenance, old/new operation union, operation status and audit readers. Deploying new fields before strict readers understand them can deny existing users. Preserve existing workflows and old idempotency responses.
3. Implement/test all writer participation and narrow IAM with lifecycle actions disabled. Missing guards may be tolerated **only before enforcement and before any lifecycle change**, never as an enabled-runtime fallback. Distinguish optional pre-rollout instrumentation from the enforced protocol.
4. Obtain separate deployment/bootstrap approval. Use a brief planned maintenance window to stop relevant writes and provisioning starts, drain in-flight invocations and provider operations, reconcile domain consistency, verify legacy PROFILE/MEMBER/identity coverage, then initialize guards and the coverage certificate. Existing seed/operator privileges must be constrained. No live records are modified by this document.
5. MEMBER cannot prove its own completeness. Existing profiles have per-user PKs, so runtime campaign queries cannot discover all of them. Use an explicitly approved offline export or narrowly controlled operator scan/inventory to establish legacy coverage and verified associations; do not add runtime Scan or fabricate provenance. Ambiguous identities remain review-required. Unknown coverage prevents enablement.
6. Verify **all** deployed writer versions, aliases/event integrations, warm/in-flight invocations and scripts are compatible; a feature flag alone cannot fence old code. Enable guard enforcement first, prove normal operations and capacity headroom, then separately enable lifecycle endpoints/UI. No deployed-state claim is made from local SAM source.
7. Benchmark bounded largest-campaign inspections and representative concurrency. Record p50/p95/p99, conflicts/retries, evaluated pages, read/write demand and provider-stage latency. If the scan cannot finish in the deadline, leave the operation retryable or unavailable and review an index/counter/scoped-gate alternative. Never silently remove inspection coverage or increase timeout/caps.
8. Document explicit recovery owner and runbook for stuck operation bindings, unknown provider calls, coverage invalidation and throttling. No TTL unlock and no automatic opposite Cognito action. Ordinary inspection failure leaves application status unchanged; partial disable leaves local status inactive. Operator recovery must use the same guarded/audited protocol.
9. Rollback means disable lifecycle acceptance, reconcile unresolved operations and retain compatible guarded writers/readers plus token-cutoff enforcement. Rolling back auth to ignore cutoffs would revive stale tokens after reactivation. Rolling back to unguarded writers while a lifecycle operation is possible invalidates the safety proof. Do not remove fields/guards or reactivate profiles as a rollback shortcut; prefer a forward fix.
10. Before any later deployment, review SAM build/validation, generated IAM and actual CloudFormation change set for stable existing logical/physical resources. No infrastructure replacement, live backfill, test user creation or deployment follows automatically from architecture approval.

## 12. Review-session verification and stop point

This session inspected source, working-tree changes, manifests, SAM and the requested documents, and checked AWS primary references. It created only this review document. A SHA-256 comparison of 1,613 pre-existing files found no changes or removals. Application code, tests, dependencies, prior documentation and infrastructure remain unchanged. Git diff whitespace, this untracked document's whitespace and all its local links passed checks; this is not runtime lifecycle certification.

No frontend/backend suite was rerun for a document-only change. The completed frontend report remains the actual latest frontend evidence: **348/359 passing, exactly 11 known baseline failures**, and the same two existing lint errors. Recovery focused backend evidence remains **139/139**, including 41 management tests; that is historical evidence, not a fresh full backend result. No assertions were weakened.

**Stop for owner approval.** No lifecycle code, campaign barrier, unsafe deactivation, Cognito enable/disable action, business transaction change, cloud mutation, map/geocoding, deployment, commit or push has been performed. The milestone TODO correctly remains pending for lifecycle implementation.
