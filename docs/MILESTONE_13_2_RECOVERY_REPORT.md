# Milestone 13.2 recovery report — 19 December 2026

This session continued the interrupted implementation. It did not reset the working tree, delete newly created files, restore removed map files, or begin lifecycle implementation. The existing map-removal work and unrelated PriorityRequirementCard change were preserved.

## Recovered state

| Phase | Evidence-based status |
| --- | --- |
| 1. Contracts and first login | Implemented; repaired stale challenge rejection handling. Authentication and public registration checks pass. Passwords remain outside Redux and application API payloads. |
| 2. Manual organization backend | Implemented and covered by management tests: create inactive organizations, list/details, versioned edits, paired finite coordinates including zero, explicit privacy review. Active location changes are refused; name edits preserve existing coordinates/classification. |
| 3. Provisioning | Core initial provisioning and safe retry implemented and tested for centre managers, shelter managers and volunteers. Durable operation/email reservation precedes Cognito; profile/member writes are atomic; ambiguous provider outcomes stop for review. This is not completion of every proposed invitation/directory feature. |
| 4. Administrator frontend | Existing pages, routes, navigation, API contracts, forms and status/retry views recovered. Nine functional management tests pass after repairs. Browser/responsive certification remains pending. |
| 5. Lifecycle | Not implemented or enabled. Separate concurrency review exists; explicit approval remains required. No campaign barrier or check-then-write deactivation was added. |
| 6. Milestone-wide validation | Partially complete. Focused recovery checks pass; responsive browser, isolated AWS integration and clean SAM build certification are outstanding. |
| 7. Documentation/deployment review | TODO and recovery evidence updated. Full deployment review remains outstanding; no deployment is authorized. |

The Cognito SDK move succeeded: `@aws-sdk/client-cognito-identity-provider` is in production dependencies in both Backend manifests; its lockfile entry has no `dev` flag, and installed version is **3.1192.0**. No reinstall was needed during recovery.

SAM inspection shows one added management Lambda, its log group and eleven JWT-authorized routes. Removing that added block produces the original tracked template exactly: existing Cognito, table, API and function resource definitions remain unchanged. This source comparison does not certify a future deployed change set.

## Repairs and tests

- A rejected, stale `confirmSignIn` request now checks the session epoch before taking any action. Previously it could sign out a newer authenticated session. The added regression test reproduced that failure before repair.
- The disabled privacy selector for an active legacy organization now displays **UNREVIEWED**, matching the stored record. Previously it displayed Protected. The added regression test reproduced that discrepancy before repair; the submitted edit still contains only name and expected version.
- Management mutations invalidate cached records only after a confirmed successful response. Failed writes retain the draft and original retry key. A focused edit test verifies identical retry payloads and keys.
- Added direct management-handler tests for access-token requirements, every non-admin role, invalid/duplicate query fields, missing mutation keys, refused ADMIN provisioning and absent lifecycle routes. Cognito and DynamoDB are mocked.

Only three application files were changed during recovery: `Frontend/src/features/auth/session.ts`, `Frontend/src/features/management/api.ts`, and `Frontend/src/pages/AdminOrganizationsPage.tsx`. Additional changes are focused tests, this report, the TODO and recovery evidence. No backend production source, dependency, infrastructure or authentication configuration was changed during recovery.

## Verification

| Check | Recovery result |
| --- | --- |
| Frontend `npm.cmd run typecheck` | Passed separately, including after repairs. |
| Backend `npm.cmd run typecheck` | Passed separately, including the new handler tests. |
| Frontend focused tests | **70/70 passed:** 37 authentication, 24 public registration, 9 management. |
| Backend focused tests | **139/139 passed:** 41 management, 49 identity/authorization, 49 post-confirmation. Management covers persistent idempotency, concurrent provisioning, coordinate rules and partial failure recovery. |
| Prior additional allocation timeout | **Passed in isolation in 2.47 seconds**, with the existing 5-second timeout and assertions unchanged. Final full-suite comparison is recorded below. |
| Frontend lint | Exactly the two known `react-refresh/only-export-components` errors in RecordDetails.tsx and DeliverySummary.tsx. No new lint failures. |
| Targeted backend lint | Passed for management/auth-compatible schemas, management handler/repository/services, audit schema and relevant test/helper files. |
| Backend package lint | Existing `npm run lint` cannot start: no backend flat ESLint configuration. Its previous failed log is retained; targeted lint uses the existing frontend configuration without changing project configuration. |
| Browser harness syntax | `node --check tests/browser/check-management.mjs` passed. This does not certify browser behavior. |
| Preservation | Recovery-start source/document hashes and status were captured; no initially present files were removed. Final comparison is recorded in recovery evidence. |

Raw focused results, failure reproductions and the preservation snapshot are in [recovery evidence](admin-organization-audit/recovery/). The original **11 frontend baseline failures** remain documented separately in [the baseline comparison](admin-organization-audit/frontend-comparison.json). No baseline test assertions or timeouts were relaxed.

The interrupted run had saved **635/635 backend** tests and **334/346 frontend** tests: the eleven baseline frontend failures plus one allocation-test timeout. Those are historical results, not fresh recovery totals.

## Outstanding implementation and verification limits

- The MEMBER directory contains accounts created through this management flow. Existing manager/volunteer profiles are not automatically indexed or adopted. No live backfill was run, and a page with no managed members must not be used as proof that an organization has no existing managers.
- Explicit re-invitation for an already provisioned account is not implemented. Resume supports only safe durable stages; ambiguous create/invitation stages require operator review and cannot be forced from the browser. No operator reconciliation tool was added.
- A manager operation retains its originally expected organization version. An intervening organization edit can block its later checkpoints; status does not currently explain that conflict in detail. Do not claim unattended recovery for every case.
- Organization activation/deactivation, user enable/disable, manager reassociation and token-cutoff lifecycle policies remain absent. New organizations therefore remain inactive.
- The original architecture plan contains broader proposed DTOs, filters and endpoints. Current code uses a separate `/management/organizations` list and minimal management DTOs; active-status filtering, manager counts, richer provider status and all proposal variants are not claimed implemented.
- No responsive/browser result was produced by the interrupted management harness. The previous final tool batch requested elevated SAM metadata access and an isolated Chrome launch; it has no successful completion evidence. The available SAM log reports a valid template followed by local metadata permission errors. Recovery did not repeat that elevated batch or treat it as success.
- The previous frontend build log reports a completed Vite bundle and a chunk-size warning, while its PowerShell invocation returned an error on stderr. It is not counted as a clean recovery build. Clean build/SAM and browser verification remain pending.

Interactive maps and geocoding remain absent. `mapbox-gl@3.37.0` and ignored environment configuration were preserved. No live DynamoDB records, real Cognito users, AWS resources or paid Mapbox calls were changed or created. No deployment, commit or push occurred.

Recovery stops here for review before another major implementation phase. The lifecycle decision remains in [the focused concurrency review](LIFECYCLE_CONCURRENCY_REVIEW.md).

## Final frontend regression comparison

**339/350 passed; exactly the 11 known baseline failures remain. No new failures and no baseline failures hidden or removed.** The extra allocation timeout from the interrupted run did not recur. See `admin-organization-audit/recovery/frontend-regression.json` and `frontend-comparison.json` for raw results and the exact failure-name comparison.

The final preservation comparison checked 279 initially present source/document/test files: no removals and no unrelated edits. Only the three application repairs, three focused test files and the existing TODO changed among those files; the recovery report/evidence are additions.
