# Milestone 13.2 administrator lifecycle frontend

20 December 2026. Local frontend implementation against the completed lifecycle backend. The dashboard shell, navigation destinations, backend production files, business transactions, infrastructure and dependencies are preserved.

## Implemented workflows

Collection centre and shelter detail pages now show current organization status, activation/deactivation review and a refresh action. Manager rows show application-account status separately from their invitation link and provide manager lifecycle review. Volunteer details provide the same account controls alongside existing name editing and provisioning status. No additional routes or dashboard redesign were needed.

Every action requires a trimmed reason of 5-500 characters without control characters and explicit confirmation in the existing native modal. Review captures the displayed expected record version; a version change while the dialog is open disables submission and asks for a fresh review. Failed submissions preserve the reason, confirmations and original reviewed version. Actions are disabled while submitting or when their source details are stale/loading. A synchronous in-flight guard prevents duplicate dispatch.

Combined deactivation is a separate, explicitly selected manager-row action. The dialog identifies the organization and manager, states the consequences and preserves both expected versions. Two independent confirmations are required. The frontend does not infer last-manager eligibility from a potentially paginated directory and never automatically selects combined deactivation. The backend decides readiness, blockers and sole-manager eligibility.

No status is changed optimistically. HTTP 202 means accepted and opens durable operation tracking with a link to the existing operation detail route. Only backend `SUCCEEDED` displays confirmed completion and invalidates target caches for fresh reads. An inactive application account is distinguished from invitation readiness/provider recovery, and reactivated users are told to authenticate again. No password, token, provider username, ownership proof or sensitive provider identifier is rendered.

## API integration and compatibility

The existing RTK Query management API now supports:

| Action | Existing endpoint and request |
| --- | --- |
| Organization activation/deactivation | POST `/organizations/{id}/activate` or `/deactivate`; `{expectedVersion, reason, confirm: true}` |
| Manager/volunteer activation/deactivation | POST `/users/{id}/activate` or `/deactivate`; same strict body |
| Organization and last manager deactivation | POST `/organizations/{id}/deactivate-with-last-manager`; `{expectedVersion, managerId, expectedManagerVersion, reason, confirmOrganization: true, confirmManager: true}` |
| Operation tracking | GET `/management-operations/{id}`; strict provisioning-or-lifecycle response union |
| Permitted recovery | POST `/management-operations/{id}/retry`; `{expectedVersion}` for the operation, with its idempotency key |

Each mutation uses the existing `Idempotency-Key` header and response envelope. Submission keys are retained for the same failed semantic request, including returning to an unchanged draft. Explicit recovery uses the currently confirmed operation version. An uncertain retry retains the same key and body. Accepted responses are not treated as proof of completed local or Cognito transitions.

Lifecycle responses validate every implemented kind, state, stage, blocker and sanitized error code. Provisioning schemas, READY invitation wording and authorized safe provisioning resume remain compatible. Shared operation-query cache merging refuses a lower operation version, so a delayed read cannot replace a newer confirmed status. Failed status reads retain the last confirmed lifecycle status but hide recovery until a successful read; refresh/in-flight states disable recovery dispatch.

The interface distinguishes pending/running, confirmed success, terminal blocked, retryable and operator-review outcomes. Retry requires the backend's permission, a nonterminal safe stage, no review flag, a successful current read and the frontend rollout switch. Requested enable/disable/sign-out stages never expose retry, even if an inconsistent response claims otherwise. Review guidance prohibits repeating provider commands or starting opposite actions and directs the administrator to the campaign operator with the operation reference.

All 16 backend blocker codes have plain-language explanations: available/reserved/in-transit/unaccounted stock, pending pledges, open requirements, nonterminal deliveries/verification, unresolved discrepancies, active managers, last-manager handover, pending provisioning/lifecycle operations, unverified coverage, account readiness, identity ownership, inconsistent records and stale versions. Sanitized incomplete-inspection, concurrency, dependency and unknown-provider errors are also explained. No frontend action cancels deliveries, releases stock, withdraws requirements or writes off inventory.

The backend list endpoint still returns provisioning operations only. It was not broadened or replaced. A UUID operation-reference lookup on the existing management operations page opens either kind of operation. Accepted lifecycle links can be bookmarked/reopened; there is no invented campaign-wide lifecycle listing endpoint.

## Default-off rollout

No backend capability endpoint exists. The frontend therefore uses **`VITE_ADMIN_LIFECYCLE_ENABLED`**, enabled only by the exact string `true`; absent, false or invalid values leave controls unavailable and show rollout guidance. Lifecycle recovery mutations are also unavailable with the switch off, while authorized read-only status remains accessible. `.env.local` was not changed, and no enabled setting was added to a production configuration.

This build-time switch is only presentation and never authorization. The backend still requires current ADMIN/campaign/epoch authorization, owned identities, versions, confirmations, verified coverage and guarded transactions. Its `LIFECYCLE_ACTIONS_ENABLED: false` and `LIFECYCLE_REVISION_MODE: DISABLED` settings are unchanged. A frontend-enabled build against a disabled backend receives unavailable messaging and retains its submission draft.

The isolated browser harness defines the frontend switch as true only in its dedicated Vite test configuration and supplies synthetic fetch responses. Production source does not recognize harness query parameters or any runtime bypass. No live AWS or identity operation was performed.

## Responsive and accessibility verification

Real headless Chrome completed **145 checks** at **375, 390, 640, 768, 1024, 1280, 1440 and 1920 pixels**. Checks cover centre/shelter/volunteer details and manager rows; the operation lookup; activation, deactivation and combined dialogs; long names and addresses; all 16 blockers; pending/success/retry/review/loading/error panels; existing navigation; and a combined 202 submission that remains pending rather than claiming success.

All checks found no horizontal document/dialog overflow, no map elements, no page runtime exceptions and no external page requests. Keyboard checks exercised native modal tab containment, Escape dismissal and focus restoration to the launcher. Submission locks prevent dismissing an in-flight dialog. Long confirmation labels wrap inside shrinking flex items; modal content scrolls vertically on small screens. Mobile confirmation and desktop recovery screenshots were visually inspected.

Screenshots and detailed results are in [browser evidence](lifecycle-frontend/browser/). Representative captures:

- [375px combined confirmation](lifecycle-frontend/browser/375-combined-confirmation.png)
- [1440px combined confirmation](lifecycle-frontend/browser/1440-combined-confirmation.png)
- [375px blocker panel](lifecycle-frontend/browser/375-blocked.png)
- [1440px provider recovery](lifecycle-frontend/browser/1440-retry.png)
- [375px operator review](lifecycle-frontend/browser/375-review.png)

Chrome initially found missing focus restoration when an unmounted dialog closed and overflow in a long mobile confirmation label. Both were repaired locally in the new lifecycle controls and the final checks pass. The existing shared dialog and unrelated workflows were preserved. Earlier failure evidence is retained separately from final results.

## Verification results

Evidence: [lifecycle-frontend](lifecycle-frontend/).

| Check | Result |
| --- | --- |
| Frontend typecheck | Passed, including test types. |
| Focused lifecycle and existing management tests | **64/64 passed**: 44 new lifecycle cases and all 20 existing management cases. |
| Full frontend regression | **393/405 passed** in the single requested full-suite run: the same 11 baseline failures plus the previously documented allocation keyboard-tabs test's five-second timeout. All 44 new lifecycle cases passed. See frontend-comparison.json. |
| Full frontend lint | Exactly the two baseline `react-refresh/only-export-components` errors in RecordDetails.tsx:3 and DeliverySummary.tsx:13. |
| Targeted lint | All 12 affected/new TypeScript/TSX/browser-script files passed. |
| Production build | Passed, exit 0; existing large-chunk warning remains. PowerShell's stderr wrapper does not change the successful native exit code. |
| Real Chrome | 145 checks passed; zero runtime errors/external page requests. |
| Backend | No files changed. Prior backend baseline remains 752/752; this frontend phase does not claim a new backend test run. |
| Whitespace and preservation | Git diff whitespace and all 15 affected/new source, harness and document checks passed. All 1,665 initially present files remain; only the six intended frontend files and TODO changed. Backend, dependencies, prior reports and unrelated local changes are preserved. |

Focused cases cover both organization types, all three managed roles, both action directions, combined selection/confirmations/versions, all blocker codes, reason validation, stale versions, unknown-result/recovery keys, duplicate dispatch, requested-provider review, lower-version responses, default-off behavior, backend-unavailable drafts, focus restoration and existing provisioning response compatibility. No existing test assertion or timeout was weakened. The initial new test setup needed a jsdom-only modal-method shim; real keyboard behavior was verified separately in Chrome.

The additional full-run failure is `admin allocation workspace preserves preview, reference drafts, applied filters, pagination and selection across keyboard tabs without new writes`, which exceeded its existing 5,000ms timeout. The same intermittent allocation timeout is documented in the prior recovery and administrator frontend reports. Its source and timeout are byte-for-byte unchanged. A targeted investigation passed the unchanged case in **3.14 seconds**; the other 28 cases in that file were skipped by the explicit name filter, not counted as passes. The exact cause of the full-run timing failure is not certified. The full suite was run once as requested and its **12 failures remain recorded**; an exact 11-failure full-run baseline was not achieved in this session. The isolated pass does not replace that full-run result.

## Limitations and approval gates

These checks validate local frontend contracts, rendering and mocked interactions, not live Cognito/DynamoDB integration, backend IAM certification, invitation delivery or deployed enforcement. All organization eligibility and operational safety remain authoritative backend decisions; presenting an action is not proof that it will succeed.

Drafts and retry keys survive failed requests within the mounted workflow. They are not stored across a browser reload/session. Retain accepted references through their links/bookmarks; lifecycle operations are not discoverable through the provisioning-only list. An unknown submission without a returned reference must be retried unchanged to recover its durable accepted reference, rather than replaced with a new action. Operator resolution of ambiguous provider outcomes remains unavailable.

Before any rollout, separately approve and complete directory/identity reconciliation, guard/coverage bootstrap, exclusion or upgrade of old/operator writers and real-service integration certification. Deploy compatible readers/writers under the reviewed protocol, enable backend enforcement only after bootstrap, enable backend actions only when safe, and coordinate the frontend build-time switch last. Do not interpret this implementation or local harness as permission to enable any of them. No rollout/integration work or Milestone 13.3 was begun.

No live AWS operation, production guard initialization, user reconciliation, backend/business transaction change, map/geocoding work, deployment, commit or push. Stop for administrator review.
