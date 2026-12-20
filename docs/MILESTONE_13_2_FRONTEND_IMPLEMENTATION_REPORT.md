# Milestone 13.2 administrator frontend - 20 December 2026

The administrator management frontend is implemented against the existing backend APIs and RTK Query integrations. Existing pages were extended; backend handlers, contracts, infrastructure, dependencies, authentication and the administrator dashboard shell were preserved.

## Implemented behavior

- Collection centres and shelters: listing, creation, details, permitted edits, manual address/paired coordinate entry, manager invitations and links to durable provisioning status. Desktop tables become labelled mobile rows. Cursor pagination preserves server continuation even on filtered-empty pages.
- Location handling: protected defaults for new organizations, explicit public-disclosure consent, reviewed classification selection for legacy unreviewed locations, zero coordinates, and paired clearing. Name-only edits preserve location data. Active organization location fields remain read-only. The long-address overflow found in Chrome was fixed with an explicit single-column grid at mobile sizes.
- Volunteers: directory, account creation, details, permitted name editing, confirmed save feedback and embedded provisioning status/recovery. Pending profiles explain why access and name editing are unavailable.
- Provisioning: accepted requests lead to status inspection. Only confirmed READY shows invitation queued; email delivery is never claimed. Safe resume requires the backend's retry permission and a supported stage. Review-required or failed status reads expose no resume action. Operation references and confirmed update times support operator review.
- Reliability: failed requests retain drafts and submission keys. In-flight submissions are guarded; returning to an earlier unchanged failed draft retains its original key. Loading, empty, error, confirmed-success and pending states use the existing shared controls. No credentials are rendered.

The existing administrator navigation was inspected at all requested widths, including opening/closing the mobile menu and navigating to Volunteers. No dashboard redesign or unrelated route changes were made.

## Verification

| Check | Result |
| --- | --- |
| Frontend typecheck | Passed. |
| Frontend lint | Only the two baseline `react-refresh/only-export-components` errors in RecordDetails.tsx and DeliverySummary.tsx. |
| Focused management tests | 18/18 passed, including the original nine assertions/tests and nine additional workflow cases. |
| Full frontend regression | **348/359 passing; exactly the 11 recovery baseline failures; no new failures.** Nine additional management tests pass beyond the recovery baseline of 339 passing. |
| Production build | Passed with Vite's large-chunk warning. |
| Git whitespace check | Passed. |
| Real Chrome rendering | 167 checks passed; zero page runtime errors and zero external page requests. |

Chrome checked **375, 390, 640, 768, 1024, 1280, 1440 and 1920 pixels** across all management routes. Checks include list/create/detail/edit pages, navigation, long names/addresses, loading/empty/error states, zero-coordinate submission, active organization name-only edits and provisioning READY/retry/review states. Mobile and desktop screenshots were also visually inspected. The initial overflow failure and before screenshot are retained as evidence, followed by passing checks.

Browser verification uses synthetic responses matching the existing APIs and blocks external page requests. It certifies local rendering and interactions, not live AWS integration or email delivery. Results, screenshots, build output, baseline comparison and preservation hashes are in [frontend evidence](admin-organization-frontend/).

## Boundaries and backend limitations

The managed-user directory covers accounts created through this management flow; existing accounts were not backfilled or adopted. The UI states this limitation. Explicit invitation resend, operator resolution of uncertain identity ownership, activation/deactivation and reassociation APIs remain unsupported and have no invented frontend actions. Pending or unchanged provisioning operations direct the administrator to an operator rather than implying automatic completion.

New organizations remain inactive. Protected/unreviewed shelter locations stay within authorized application views and are not sent to a location provider. No Mapbox rendering, geocoding, transaction barrier, unsafe deactivation, live AWS mutation, deployment, commit or push was performed. `mapbox-gl@3.37.0` and environment configuration remain unchanged.

Phase 4 can be reviewed independently of the remaining backend/lifecycle work. Implementation stops for review here; this report does not approve deployment or the concurrency design.

## Final regression comparison

The full suite completed with **348 passing and 11 failing out of 359 tests**. Exact failure names match all eleven recovery baseline failures; there are no new or hidden failures. The previously intermittent allocation test also passed with its original timeout. See `admin-organization-frontend/frontend-comparison.json` and `frontend-regression.json`. No existing assertions or timeouts were relaxed.
