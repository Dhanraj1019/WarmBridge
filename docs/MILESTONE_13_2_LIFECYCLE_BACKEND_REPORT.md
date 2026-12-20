# Milestone 13.2 lifecycle backend implementation

Date: 20 December 2026. Scope: local backend implementation following the approved scoped revision-guard foundation. No frontend lifecycle controls or live operations were added or executed.

## Result and rollout state

Collection centres, shelters, centre managers, shelter managers and volunteers now have backend activation/deactivation services. The explicit combined organization/last-manager action is implemented. The existing revision/authentication foundation is reused; business calculations and transaction writers were not recreated.

**Actions remain unavailable by default.** SAM sets `LIFECYCLE_ACTIONS_ENABLED: "false"`; the foundation still sets `LIFECYCLE_REVISION_MODE: DISABLED`. Both action enablement and enforced guards are required, otherwise lifecycle mutation endpoints return 404. Missing or malformed guards/coverage never become permission to proceed. Nothing initializes guards, changes deployed records or enables enforcement.

## APIs and contracts

All routes use the existing management Lambda, API, JWT authorizer, current ADMIN profile/epoch authorization and configured campaign:

| Method and path | Behavior |
| --- | --- |
| POST `/organizations/{id}/activate` | Validate inactive organization/version, reviewed manual location metadata, verified coverage and at least one eligible active manager with a confirmed, enabled owned account. |
| POST `/organizations/{id}/deactivate` | Inspect obligations and manager associations; an organization with active managers cannot use this ordinary action. |
| POST `/users/{id}/activate` | Enable the exact owned manager/volunteer identity, re-inspect application readiness, then activate PROFILE and MEMBER atomically. |
| POST `/users/{id}/deactivate` | Inspect obligations and manager handover, deny application access atomically, then globally sign out and disable the owned identity. |
| POST `/organizations/{id}/deactivate-with-last-manager` | Explicitly confirm both targets/versions; deactivate an idle organization and its sole active eligible manager together before provider disable. |
| GET `/management-operations/{id}` | Read the durable provisioning or lifecycle operation without advancing it or calling the provider. |
| POST `/management-operations/{id}/retry` | Reuse the existing strict retry contract and dispatch to the correct operation service; only an authorized safe stage is retryable. |

Ordinary action body: `{expectedVersion, reason, confirm: true}`. Combined body: `{expectedVersion, managerId, expectedManagerVersion, reason, confirmOrganization: true, confirmManager: true}`. Reasons are trimmed, 5-500 characters and reject control characters. Unknown body fields, duplicate query fields and lifecycle mutation query parameters are rejected. Retry body remains `{expectedVersion}` for the operation version. Mutation/retry requests require the existing `Idempotency-Key` contract.

Accepted requests return HTTP 202 with `operationId`, including when synchronous progress happens to finish. Acceptance does not assert completion. The persisted operation must reach `SUCCEEDED` before completion is reported. Replaying a key preserves the original accepted result; changing its semantic payload conflicts. An uncertain request must retain its key. A later deliberate retry uses its reviewed operation version and a key for that retry request; uncertain replay of that retry retains the same key/body.

The lifecycle status DTO includes opaque operation/target IDs, kind, state, stage, version, timestamp, blocker codes/counts, sanitized error code and retry/review flags. It excludes canonical provider usernames, ownership proofs, raw provider errors, credentials and passwords. Existing provisioning DTOs remain compatible, and the existing provisioning list does not expose lifecycle entries as provisioning records. No frontend action is introduced.

## Safety inspections and transaction boundaries

The service first reserves a durable operation and binds every affected scoped guard in one transaction with audit/idempotency records and the administrator condition. Scopes are organization guard for organization actions; user guard plus organization guard for managers; user guard for volunteers; both organization and last-manager guards for the combined action. A conflicting operation cannot claim a bound target. There is no campaign-wide transaction barrier or expiring lock lease.

Each safety inspection captures all relevant guard revisions and verified coverage **before** target rereads and blocker queries. Queries use the base table with `ConsistentRead`, pages of at most 50 evaluated rows and continuation through empty pages. Every queried domain is bounded at 2,000 evaluated rows; malformed/repeated pagination keys, malformed records, insufficient time or incomplete queries fail closed. The handler allows at most eight seconds, reserving time before the existing ten-second Lambda deadline. There is no Scan, index, summary-only decision or silently truncated zero-blocker result.

The final application transaction compares the captured guard revisions/operation ownership, coverage version/state/protocol, expected target version/status/campaign, directory linkage and current administrator/epoch. Guard revisions advance in that same transaction. PROFILE and MEMBER updates, operation stage and audit writes either commit together or roll back. Duplicate physical keys continue to be rejected by the existing transaction helper. A concurrent relevant business mutation invalidates the inspection and requires fresh inspection/recovery.

Inspections conservatively reject:

- Nonterminal allocations/deliveries, including available, assigned, picked-up and pending-verification obligations.
- Centre available, reserved, in-transit or unaccounted stock, and pending donation pledges.
- Open/unmet shelter requirements and active allocation obligations, including inconsistent cancelled requirements with outstanding counters.
- Pending discrepancy reviews, pending/ambiguous provisioning or conflicting lifecycle operations.
- Inconsistent current profile/directory associations, missing referenced records, invalid accounting or unverified directory coverage.
- Active managers for ordinary organization deactivation, absence of a ready replacement for ordinary last-manager deactivation, or a combined target that is not the sole active eligible manager.

Accounting checks use strict stored schemas and integer/BigInt rollups for all four item categories. They reconcile donation receipts, inventory counters, delivery reservations/transit/verified actuals, discrepancies and requirement allocation/delivery totals. An explicit zero or partial receipt remains its actual value. Historical exact receipts use only the established compatible fallback. Resolved discrepancies and explicitly withdrawn requirements retain their records and established effects. The service never cancels a delivery, releases stock, withdraws/deletes a requirement, writes off inventory or deletes history.

Manual location data is validated using the existing organization schema: paired finite in-range coordinates, including zero, are preserved; a reviewed privacy classification and usable address are required for activation. No coordinates are invented, reclassified or sent to geocoding. Protected/unreviewed shelter locations are not exposed in operation DTOs. Existing inactive-organization manager provisioning can bootstrap a manager; user activation may restore that manager before organization activation. Organization readiness requires an enabled `CONFIRMED` manager; a manager still in first-login password-change status cannot make an organization ready yet.

## Cognito and authentication lifecycle

Provider calls use the existing pool and only `AdminGetUser`, `AdminEnableUser`, `AdminDisableUser` and `AdminUserGlobalSignOut`. Provisioned identity ownership must match its prior READY provisioning operation, canonical username and exact subject/role/campaign/organization. A reviewed legacy directory record may optionally carry an internal exact `{username, sub, userPoolId}` proof; without that reviewed linkage the action is blocked for identity review. Matching email never adopts an account. This phase writes no legacy proofs or backfills. Internal proofs are stripped from management directory DTOs.

Deactivation first commits local `active: false`, increased profile version/authorization epoch and a monotonic `tokensValidAfter` to PROFILE and MEMBER. The combined action commits organization inactivity in that same transaction. This denies protected application access while provider disable or sign-out fails. Existing verified `iat`/`auth_time` checks and actor epoch transaction conditions remain in use; refresh of an old authentication session cannot regain access after reactivation.

Provider intent is persisted before dispatch, with separate requested/confirmed stages for global sign-out, disable and enable. Every dispatch revalidates owned identity and the required inactive local profile. SDK automatic retries are disabled; bounded connection/request/abort deadlines apply. Known not-executed failures can return to a safe retryable stage. Transport/timeouts or an interrupted requested stage remain bound and require operator review; no automatic repeat or opposite operation is permitted.

Activation leaves the application profile inactive while enablement runs. After known enable confirmation, the service repeats the full guard/coverage/readiness inspection and confirms the provider before committing local activation, fresh cutoff and epoch. `FORCE_CHANGE_PASSWORD` is permitted for user activation so Cognito still enforces the existing first-login challenge; organization readiness remains stricter. A failed local commit after provider enable leaves local access closed and can resume from the confirmed stage without enabling twice.

A known acknowledged enable/disable followed by a disagreeing confirming read stays at its confirmed stage as `RETRYABLE`. Its retry only observes provider state and repeats applicable safety checks; it does not resend the acknowledged command. Lost final-commit acknowledgments are reconciled against the durable operation. Confirmed success releases target bindings. A pre-provider terminal blocker also releases bindings; ambiguity or a post-provider unsafe condition retains them for review. GET status performs no recovery side effects.

This is recoverable at explicitly safe durable checkpoints. It deliberately does not provide an operator resolution tool for ambiguous dispatched commands; those targets remain quarantined until a separately reviewed resolution protocol is available.

## Source and IAM changes

New files: `Backend/src/services/lifecycle.service.ts`, `Backend/src/services/lifecycle-inspection.service.ts` and `Backend/tests/unit/lifecycle-backend.test.ts`.

Extended files: management handler dispatch; lifecycle request/operation/legacy-proof schemas; audit action/metadata schemas; provisioning directory DTO sanitization; existing management function IAM/events and documentation. Existing runtime business writers, revision helper implementation, authentication middleware, frontend, package manifests and lockfiles are unchanged by this phase.

The management role adds enable/disable/global-sign-out privileges only on the existing pool ARN; `AdminGetUser` was already required for provisioning. Strongly consistent Query access is extended only to the configured campaign's DONATION/INV/REQ/DEL partitions. A transactional ConditionCheck permission on that campaign's LIFECYCLE partition supports coverage validation. Existing transactional profile/member/org/operation/audit/idempotency and scoped guard permissions are reused. No Scan, wildcard pool access, new table/index/service or capacity change is introduced. Existing logical IDs and core table/pool/client/API definitions are preserved.

IAM partition restrictions do not replace server-side target ownership validation. Real-service IAM/expression/isolation validation remains a rollout gate; passing memory tests and SAM lint does not certify it.

## Verification

Raw command logs and JSON results: [lifecycle-backend/](lifecycle-backend/). All provider and database lifecycle tests use isolated synthetic fixtures/mocks; no live endpoint or real account is used.

| Check | Actual result |
| --- | --- |
| Backend typecheck | Passed, `npm run typecheck`. |
| Frontend typecheck | Passed, including test types. |
| Focused backend suites | **147/147 passed:** 56 lifecycle backend, 46 foundation and 45 management. |
| Full backend regression | **752/752 passed**, compared with foundation 696/696; 56 new lifecycle cases. |
| Full frontend regression | **350/361 passed**, exactly the same 11 baseline failure names, no new failures. See frontend-comparison.json. |
| Targeted backend lint | Passed for all seven affected backend source/test files, using the existing frontend ESLint configuration; no backend flat configuration was invented. |
| Frontend lint | The same two baseline `react-refresh/only-export-components` errors: RecordDetails.tsx:3 and DeliverySummary.tsx:13. |
| SAM validation | Passed, `sam validate --lint`, local template valid. |
| Backend production build | Passed, SAM/esbuild for all existing functions, rebuilt after the final provider-confirmation refinement. |
| Frontend production build | Passed, exit 0; existing chunk-size warning remains. PowerShell records stderr warnings as NativeCommandError text even though the build succeeds. |
| Whitespace | `git diff --check` passed; all ten affected/new source, template and document files have no trailing whitespace. Git's existing LF-to-CRLF notices remain advisory. |
| Preservation | All 1,641 initially present nonignored working-tree files remain; only six initial files changed, all within this phase's scope. The three new source/test files, report and evidence are additions. Frontend/dependencies/prior reports/unrelated local changes are unchanged. |

The final focused command reran the lifecycle backend, foundation and management suites after the provider-confirmation refinement. Final totals, infrastructure comparison and preservation/whitespace results are recorded in verification.json. The full run includes all 56 new cases. Earlier focused/regression results before the final confirmation refinement are retained as historical evidence rather than presented as final coverage.

The new tests exercise both organization types and all three managed roles; conservative blockers and handover; combined atomicity; actual partial/zero receipt and discrepancy records; paginated empty pages/later blockers/caps/deadlines; missing/malformed guards and coverage; authorization and campaign boundaries; persistent key replay; exact ownership and legacy proof privacy; stale JWT rejection after reactivation; known and unknown provider outcomes; and failure recovery without repeated acknowledged provider commands. Interleaved real business-service calls against the memory database cover pledge creation, allocation/receipt rollback, volunteer claims, pickup, zero verification and provisioning races. Guard/coverage changes reject stale final commits.

These are deterministic mocked concurrency tests, not real DynamoDB isolation, Cognito consistency, provider ordering, IAM or deployed Lambda certification. Existing assertions and the 11 known frontend failures were not weakened or hidden.

SAM commands used previously authorized local metadata/cache access outside the workspace with telemetry disabled. They were local validation/build operations, with no deploy/sync/cloud testing. No suggested deployment command printed by SAM was executed.

## Capacity and operational limits

No capacity limit changes: the existing read/write caps remain 100/50. Disabled actions add no lifecycle request traffic. When enabled, a small-item guard advancement adds approximately one strongly consistent guard read and two transactional write units per scope, before retries. Final inspections additionally read coverage and the full queried campaign domains; transaction coverage checks also consume capacity. Operation, audit, profile/member, organization and idempotency writes are additional to guard costs.

Without errors, organization activation/deactivation uses two guard-writing transactions; user activation uses five; user deactivation uses seven. Each uses one scope for volunteers/ordinary organization actions and two for managers/combined actions. Thus, guard writes alone are approximately 4 write units for an organization transition, 10/14 for volunteer activation/deactivation and 20/28 for manager activation/deactivation at <=1 KB per guard. Combined deactivation has the two-scope deactivation cost plus its organization write/audit. These are arithmetic planning estimates, not measured throughput or billing. Failures, retries, larger records and consistency confirmation add demand.

Full partition inspection is intentionally conservative for this small deployment, with a per-domain cap. Growth beyond the cap, malformed unrelated records in a queried domain, slow reads or provider latency can make an operation incomplete rather than safe. Shared organization guard contention and the existing 50-write cap can throttle mixed business/lifecycle traffic. Do not interpret repeated incomplete inspections as permission to raise the cap or bypass safeguards; assess an approved isolated workload first.

## Remaining gates and review boundary

1. Separately review and authorize directory/identity reconciliation, complete coverage and guard bootstrap. No bootstrap/backfill has been run or supplied as an automatic side effect.
2. Drain incompatible runtime/provider writers and ensure every deployed writer participates before enforcement. Keep `seed-demo.ts` and `configure-location.ts`, old Lambda versions and other privileged direct writers administratively excluded or upgrade them under review. Existing donor-only registration/recovery exceptions remain narrow.
3. Validate real DynamoDB transactions/expressions/IAM and Cognito ordering/recovery in an explicitly authorized isolated non-production environment. Review ambiguous-operation resolution before enabling actions.
4. Use compatible readers first, bootstrap only under the separately approved protocol, then enable guard enforcement only when coverage is established. Enable lifecycle actions last, under separate deployment approval. Never roll back to unguarded writers or cutoff-unaware authentication after transitions have occurred; an emergency action shutdown must preserve guards/authentication protections and durable stages.
5. Frontend lifecycle controls and any invitation resend/reassociation/operator reconciliation work remain separate scopes. Existing unsupported actions stay unavailable.

The local backend is ready for implementation review, not live enablement. No frontend controls, campaign-wide barrier, live data/account changes, maps/geocoding, deployment, commit or push were performed. Stop for review.
