# Milestone 13.2 implementation

## Milestone 13.2.1 follow-up

Dual administrator location selection is implemented locally under the revised map-picker scope. Provider use and lifecycle flags remain disabled. The current checklist, actual verification and remaining account/deployment gates are maintained in [the location milestone report](ADMIN_ORGANIZATION_MAPBOX_LOCATION_MILESTONE.md). Existing milestone history below is preserved.

Owner approval: local implementation only. No deployment, cloud mutations, commits or pushes.

- [x] 1. Backward-compatible contracts and first-login authentication. Recovery: stale challenge failures cannot sign out a newer session; 37 authentication and 24 public-registration tests pass.
- [x] 2. Manual organization management backend.
- [x] 3. Local durable manager/volunteer provisioning, reviewed reconciliation/bootstrap/recovery tooling and explicit invitation-resend backend/frontend are implemented. Real-service reconciliation/certification remains an operational gate. No deployed backfill or account recovery was executed.
- [x] 4. Administrator management frontend completed against existing supported APIs (20 December 2026): organization and volunteer workflows, mobile rows/desktop tables, confirmed feedback, protected locations, draft/idempotency preservation, and authorized provisioning recovery. Focused tests 18/18; real Chrome checks 167/167 at all eight requested widths. See MILESTONE_13_2_FRONTEND_IMPLEMENTATION_REPORT.md for final regression/build results and server limitations.
- [ ] 5. Lifecycle rollout: scoped revision architecture, backend services and administrator lifecycle frontend are implemented locally. Actions and enforcement remain disabled by default. Reviewed bootstrap, operator reconciliation, isolated integration certification and deployment approval remain outstanding. Campaign-wide barrier rejected. See the lifecycle backend and frontend reports.
- [ ] 6. Overall milestone certification: final local backend regression 828/828, focused administrator frontend 68/68 and full frontend 398/409. Exactly the 11 documented baseline failures remain; the recurring allocation timeout passed this run. Both typechecks, targeted backend lint, production builds and SAM validation passed; frontend lint retains two baseline errors. New invitation controls passed 108 browser checks at all eight widths. Real-service certification and regression disposition remain outstanding.
- [ ] 7. Overall deployment approval and operational certification. Rollout plan and local bootstrap/reconciliation/recovery tooling are ready for review; real-service integration, regression disposition, operational apply and deployment/enablement approval remain outstanding. See MILESTONE_13_2_OPERATIONAL_TOOLING_REPORT.md.

Mapbox autocomplete, geocoding and interactive maps are deferred. Preserve the existing dependency and ignored configuration. Existing records are not reclassified or migrated.

Baseline: frontend 327/338 passing (11 existing failures); two existing frontend lint errors. Backend 605/605 passing. Evidence and individual failures: `admin-organization-audit/verification.json` and `admin-organization-audit/frontend-comparison.json`. These issues remain separate from this implementation.

Phase checks: first-login/authentication 35/35 passing; management backend 30/30 passing. Manual-only APIs and durable provisioning are implemented. Phase 4 is wired and under verification. Backend `npm run lint` cannot start because the existing project has no flat ESLint configuration; targeted new-source lint will be reported separately.

## Recovery checkpoint ? 19 December 2026

Recovery continues the interrupted files without resetting, deleting or reverting them. See `MILESTONE_13_2_RECOVERY_REPORT.md` and `admin-organization-audit/recovery/` for evidence. Previously checked provisioning was corrected to partial after inspection. Functional recovery evidence does not imply completion of every proposal in the architecture plan. No subsequent implementation phase was begun.

Both typechecks pass. Focused frontend: 70/70 (37 auth, 24 public registration, 9 management). Focused backend: 139/139 (41 management, 49 identity, 49 post-confirmation). Targeted backend lint passes. Frontend lint retains exactly its two documented existing errors. The previous extra allocation-test timeout passes in isolation with its unchanged 5-second timeout and assertions; the final full-suite comparison is recorded in the recovery report.

Cognito SDK 3.1192.0 is installed and correctly listed as a production dependency in both manifest and lockfile. SAM inspection confirms 11 new JWT-authorized routes and no changes to existing resource definitions. No cloud calls or deployment validation against live resources were performed. No browser completion is claimed from the previously interrupted approval/tool batch.

Stop boundary: recovery of the current implementation only. Do not begin lifecycle implementation or another major phase without review. Do not deploy, commit or push.

Final recovery frontend regression: **339/350 passing, exactly the 11 known baseline failures, no new failures**. The previous allocation timeout did not recur. See `admin-organization-audit/recovery/frontend-comparison.json`. Recovery is stopped for review; phases 3?7 retain the explicit partial/pending boundaries above.

## Administrator frontend completion - 20 December 2026

The owner authorized continuing the frontend after the recovery checkpoint. Existing components and RTK Query integrations were extended; no backend APIs, infrastructure, dependencies or dashboard shell were changed.

- [x] Collection centre and shelter lists, create/detail/edit, manual paired coordinates, protected/unreviewed privacy, manager invitations and confirmed provisioning status.
- [x] Volunteer list/create/details/permitted editing, pending-account guidance and authorized provisioning recovery.
- [x] Desktop tables/mobile rows; loading, empty, error, success and pending states; preserved drafts and uncertain-retry keys.
- [x] Actual Chrome checks at 375, 390, 640, 768, 1024, 1280, 1440 and 1920 pixels, including navigation: 167 checks, no page runtime errors or external page requests.
- [x] Frontend typecheck; lint has only the two baseline errors; focused management tests 18/18; production build passed with a chunk-size warning; whitespace checks passed.
- [x] Final full-regression comparison: 348/359 passing, exactly the 11 recovery baseline failures, no new failures. Final production rebuild passed. Detailed evidence and screenshots are in admin-organization-frontend/.

Backend provisioning additions/legacy backfill and lifecycle remain separate incomplete work. No unsupported activation, deactivation, reassociation or resend action was exposed. No maps, geocoding, barrier, live AWS mutation, deployment, commit or push. Stop for review after this frontend phase.


## Lifecycle foundation completion - 20 December 2026

The owner approved scoped organization/user revision guards and rejected a campaign-wide transaction barrier. This task implemented the foundation only; full lifecycle service work stops for review.

- [x] Strict backward-compatible guard/coverage, profile cutoff/epoch, directory provenance and operation readers.
- [x] Explicit guard scopes across relevant runtime business writers and provisioning stages; atomic revision writes, deduplication, rollback and conflict handling.
- [x] Verified iat/auth_time cutoff checks, hidden request epoch, epoch-bound service rereads and actor transaction conditions.
- [x] Narrow existing-role guard IAM; enforcement remains DISABLED in code defaults and SAM. Missing/malformed guards fail closed when later enabled.
- [x] Backend/frontend typechecks; focused backend 189/189 and frontend 57/57; full backend 696/696; full frontend 350/361 with exactly the same 11 baseline failures.
- [x] Targeted backend lint passed; frontend retains exactly two baseline lint errors; SAM validation/build and frontend production build passed; whitespace and preservation checks passed.
- [x] Runtime/operator writer inventory, incremental capacity demand and rollout/rollback risks documented in MILESTONE_13_2_LIFECYCLE_FOUNDATION_REPORT.md and lifecycle-foundation/ evidence.
- [ ] Full blocker inspection/lifecycle service, explicit combined last-manager action and provider lifecycle saga: not implemented in this task.
- [ ] Reviewed operator protocol, legacy coverage/backfill, guard bootstrap, isolated integration and deployment/enforcement approval: outstanding. No live action was performed.

No lifecycle endpoints/frontend controls, campaign barrier, unsafe deactivation, Mapbox work, real Cognito action, deployment, commit or push. Stop for foundation review before the next implementation phase.

## Lifecycle backend completion - 20 December 2026

The owner authorized the backend implementation after foundation review. Earlier checkpoint statements above describe their historical scope; the backend is now implemented locally, with rollout disabled.

- [x] Five JWT-authorized ADMIN lifecycle routes, strict confirmations/versions/reasons, persistent accepted-operation idempotency and shared status/retry endpoints.
- [x] Bounded, strongly consistent paginated blocker inspections; captured scoped revisions and verified coverage checked atomically with application transitions; no campaign barrier.
- [x] Conservative centre/shelter/manager/volunteer policies, last-manager protection and explicit atomic organization-plus-last-manager application deactivation. Historical records and operational obligations are preserved.
- [x] Exact owned-identity Cognito observation/enable/disable/global sign-out stages, local access denial before provider disable, monotonic cutoff/epoch updates and fresh readiness inspection before local activation.
- [x] Durable recovery at confirmed stages; ambiguous provider dispatch remains bound for operator review. Confirmed-command/read disagreement permits read-only confirmation retry without repeating the command.
- [x] Narrow existing-pool Cognito permissions, campaign-partition Query/coverage checks and five existing-function API events. Existing resource IDs and capacity limits are preserved.
- [x] Both typechecks, focused backend suites 147/147, full backend regression 752/752, full frontend regression 350/361 with exactly the same 11 baseline failures, targeted backend lint, SAM validation/build and frontend production build passed. Frontend lint retains exactly the two baseline errors. Whitespace and 1,641-file preservation checks passed. Evidence: lifecycle-backend/.
- [ ] Reviewed directory/identity reconciliation, guard/coverage bootstrap, old runtime/operator writer exclusion, real-service integration certification and deployment/enforcement approval remain prerequisites.
- [ ] New frontend lifecycle controls and operator resolution of ambiguous provider outcomes remain outside this backend phase.

LIFECYCLE_ACTIONS_ENABLED remains false and LIFECYCLE_REVISION_MODE remains DISABLED. No live reconciliation, guard initialization, AWS mutation, real Cognito lifecycle call, Mapbox work, deployment, commit or push. Stop for backend review.

## Lifecycle frontend completion - 20 December 2026

The owner authorized the frontend after backend review. Earlier checkpoint exclusions remain historical descriptions of their own phases.

- [x] Collection centre/shelter organization controls and manager/volunteer account controls within the existing design; application status separate from invitation/provider status.
- [x] Required reasons and confirmation dialogs, captured expected versions, separately selected combined action with two confirmations/versions, draft/key preservation and duplicate-dispatch prevention.
- [x] All 16 blocker explanations, durable lifecycle status/recovery through existing endpoints, lower-version response rejection, confirmed-only completion and provisioning compatibility.
- [x] Default-off VITE_ADMIN_LIFECYCLE_ENABLED switch, unavailable guidance and no lifecycle recovery mutations when off. Backend action/enforcement settings remain unchanged.
- [x] Focused frontend tests 64/64; frontend typecheck and production build passed; targeted lint passed; full lint retains exactly the two known errors.
- [x] Real Chrome responsive and keyboard validation: 145 checks across 375, 390, 640, 768, 1024, 1280, 1440 and 1920 pixels; no overflow, runtime exceptions or external page requests. Screenshots in lifecycle-frontend/browser/.
- [x] One full frontend suite executed: 393/405 passed. All 44 new lifecycle cases passed; the 11 baseline failures remain, plus recurrence of the previously documented unchanged allocation keyboard-tabs test's five-second timeout. The unchanged case passed in isolation in 3.14 seconds. Exact comparison is recorded in MILESTONE_13_2_LIFECYCLE_FRONTEND_REPORT.md; no timeout/assertion was changed and the full run was not repeated to conceal this result.
- [x] Backend files, dependencies and unrelated local work preserved; local report and evidence created.
- [ ] Real-service integration, reviewed directory/identity/guard bootstrap, ambiguous-provider operator resolution, coordinated rollout and deployment approval remain outstanding. No enforcement/action flag was enabled against deployed infrastructure.

Stop for administrator review. No AWS changes, production reconciliation, maps/geocoding, deployment, commit, push or Milestone 13.3 work.

## Integration and rollout readiness review - 20 December 2026

- [x] Created MILESTONE_13_2_ROLLOUT_PLAN.md with exact guard/coverage schemas, legacy PROFILE/MEMBER/identity compatibility, certificate prerequisites, writer/operator inventory, IAM/routes and isolated integration acceptance criteria.
- [x] Documented staged deployment/maintenance/bootstrap/enforcement/action/frontend enablement, future commands with approval boundaries, provider uncertainty, capacity/deadline risks and an ENFORCED/actions-off rollback target.
- [x] Preserved the actual quality baseline: backend 752/752 at its prior checkpoint; frontend focused 64/64 and browser 145 checks; latest full frontend 393/405 with 11 baseline failures plus the recurring allocation timeout; two baseline lint errors. No completed tests/builds were rerun for this documentation review.
- [ ] Implement and review missing dry-run/apply reconciliation/bootstrap tooling and ambiguous-provider operator resolution under separate approval; current scripts are not suitable substitutes.
- [ ] Obtain target-specific isolated real-service integration/cost/cleanup approval and evidence; verify deployed writer versions, IAM/routes and enforceable operator exclusion.
- [ ] Resolve or explicitly accept named regression/lint issues, approve immutable change sets, maintenance/outage/recovery plan, bootstrap and coordinated enablement. No operational approval is implied by this document.

Readiness decision: reviewable, not ready for live enablement. LIFECYCLE_REVISION_MODE remains DISABLED; LIFECYCLE_ACTIONS_ENABLED remains false; frontend lifecycle presentation remains default-off. No live AWS operation, deployment, commit or push. Stop for approval.

## Reconciliation and operational tooling - 20 December 2026

- [x] Local operator CLI with offline default dry-run, strict target/snapshot/review/approval manifests, private exclusive-create artifacts and explicit service-read/apply boundaries.
- [x] PROFILE/MEMBER/canonical Cognito linkage reconciliation and original provisioning provenance; conditional organization/user guard initialization, same-table durable checkpoints, resumable batches and OPERATOR audit evidence.
- [x] Coverage remains unverified until complete re-inventory/read-back and certificate CAS; interrupted, duplicate, conflicting and incomplete runs are locally tested.
- [x] Safe lifecycle and receipt-backed provisioning recovery to explicit retry checkpoints; no automatic provider command, identity adoption, profile activation or binding removal.
- [x] Target-specific isolated integration plan and injected synthetic scenario harness prepared; no live-service executor/CLI is enabled.
- [x] Full backend regression 804/804 (52 new tooling cases), focused suites 199/199, backend typecheck, targeted lint and local SAM build; whitespace and 1,708-file preservation checks passed. Frontend/browser/template checks were not repeated; existing frontend regression/lint issues remain separately documented.
- [x] Operator guide and MILESTONE_13_2_OPERATIONAL_TOOLING_REPORT.md created, including limitations, future commands, evidence requirements and operator permissions.
- [ ] Approve target-specific service reads and real-service integration transport/fixture/cost/cleanup work; certify actual IAM, writer exclusion, provider ordering and maintenance duration.
- [ ] Separately approve operational reconciliation/bootstrap/recovery apply, enforced handoff, deployment and coordinated feature enablement. Manual attestations are not evidence that these steps occurred.

All lifecycle flags remain disabled. No live AWS command, deployed record change, real account/provider action, cloud provisioning, deployment, commit or push. Stop for approval before real-service integration testing.

## Remaining administrator implementation completed locally - 20 December 2026

- [x] Reuse and complete operator modes: offline validation, explicit planned-change classifications, dry run, reviewed manifests, conditional resumable apply, independent read-only final verification and documented npm commands.
- [x] Extend reviewed receipt-backed recovery to durable managed invitation resend while preserving exact ownership, profile/cutoff/epoch state and guarded operation bindings.
- [x] Implement centre manager, shelter manager and volunteer invitation eligibility/resend APIs and existing-interface controls, persistent request identity across navigation, status tracking and authorized pre-dispatch resume. Provider uncertainty requires operator review.
- [x] Executable local integration runner with deterministic synthetic fixtures and actual mocked service/tool suites; no live execution switch or cloud fixture writes.
- [x] Final backend 828/828; focused administrator frontend 68/68; full frontend 398/409 with exactly the 11 documented baseline failures. Both typechecks, targeted backend lint, production builds, SAM validation and whitespace/preservation checks passed. Frontend lint has exactly two baseline errors. New controls: 108 focused browser checks at requested widths, including loading and submission locks.
- [x] Consolidated operational tooling report, API and database contracts updated. All 1,728 pre-task files and unrelated local changes retained; both lockfiles unchanged from session start.
- [ ] Separately authorize isolated real-service certification, operational apply, deployment, enforcement and feature enablement; disposition existing regression/lint issues. No live action is authorized by local completion.

Current result: requested local implementation complete, overall Milestone 13.2 operational certification pending. Lifecycle flags remain disabled. Stop for review.

## Subsequent milestone tracking

- [x] Milestone 14 local analytics API, administrator dashboard, accessible charts, reporting tables and six CSV reports implemented using existing resources. See [Milestone 14 consolidated report](MILESTONE_14_ANALYTICS_REPORT.md) for verification, limitations and deployment gate. This does not certify Milestone 13.2 lifecycle coverage or enable lifecycle actions.

## Urgent administrator connectivity diagnosis - 20 December 2026

- [x] Read-only verification of the actual existing stack/API/Lambda/table/pool: local configuration and authorizer match; all 18 management routes and AdminManagementFunction are undeployed. The three directory calls return 404 without CORS headers; isolated Chrome confirms the CORS-masked network failures.
- [x] Existing records preserved and validated: one centre, one shelter, three managed profiles with correct associations and Cognito subjects; zero MEMBER records. The existing identities need reviewed directory reconciliation after deployment.
- [x] Correct misleading legacy directory descriptions and specific missing-backend/CORS/compatibility error guidance. Focused frontend management 31/31, backend management 67/67, frontend typecheck and targeted lint passed. No full regression or operational-tooling rerun.
- [x] Prepare exact missing-route evidence and existing-stack/artifact-bucket deployment configuration. See ADMIN_API_CONNECTIVITY_FIX.md for the bounded approval steps and pending authenticated acceptance checks.
- [x] Owner approved preparation and execution of reviewed change set samcli-deploy1797734754. Existing warmbridge-dev stack reached UPDATE_COMPLETE; 18 management routes are deployed with JWT authentication; existing table/pool/client/API physical IDs preserved; Cognito trigger wiring and scoped invoke permission verified; lifecycle flags remain disabled. Anonymous listing checks return 401 with CORS instead of 404. Evidence: admin-api-connectivity/deployment-result.json.
- [ ] Separately approve reviewed legacy reconciliation and authenticated account-list acceptance checks. No reconciliation, test signup, lifecycle enablement, commit or push was performed during deployment verification.
