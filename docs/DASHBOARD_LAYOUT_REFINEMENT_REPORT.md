# Shared dashboard sidebar and header refinement

Implemented locally on 20 December 2026. No backend, authentication, Cognito configuration, API, business workflow, deployment, commit or push changes.

## Shared changes

- One shared sidebar serves all five roles. Desktop retains its 240px width, colors, original Brand component, white logo background and logo dimensions/aspect ratio.
- Sidebar is a viewport-height flex column on desktop: non-shrinking branding/role section, flexible `min-height: 0; overflow-y: auto` navigation, and non-shrinking sign-out section. Only navigation scrolls; logo and logout remain stationary without absolute-positioned sections.
- Mobile retains the existing expand/collapse control and in-flow navigation. An expanded panel is bounded to the small viewport height minus the two existing 64px header rows. Its navigation scrolls independently, with logo above and sign-out below; the workspace header/profile control remains reachable. No overlay/drawer architecture was introduced.
- Sidebar profile link and bottom identity block are removed. Existing Avatar now appears once as a 44px keyboard-focusable profile link in the existing 64px workspace header. The adjacent name/role are plain text; long names truncate safely and retain their full title/accessibility text. All existing role-specific profile routes/pages remain.
- Removed only the duplicate profile action from the shared DashboardPage header so the avatar is the sole profile entry point. Profile content, overview task cards and role-specific dashboard components are unchanged.
- Existing Cognito logout dispatch, cache/session clearing, icon and login navigation are preserved verbatim. No confirmation flow existed or was added.
- Main content retains the document's single vertical scrollbar and the header's existing non-sticky behavior. Fixed desktop sidebar and its internal navigation scroll independently; no extra main/dashboard scrollbar is added.

## Files changed

Production:

- [DashboardLayout.tsx](../Frontend/src/layouts/DashboardLayout.tsx): shared sidebar structure, header identity/avatar and profile navigation placement.
- [DashboardPage.tsx](../Frontend/src/pages/DashboardPage.tsx): remove only the duplicate shared overview profile CTA.

Tests/evidence:

- [dashboard-layout.test.tsx](../Frontend/tests/dashboard-layout.test.tsx): 13 new layout/profile/navigation/logout cases.
- [requirements.test.tsx](../Frontend/tests/requirements.test.tsx), [receipts.test.tsx](../Frontend/tests/receipts.test.tsx): replace the obsolete sidebar-profile expectation with explicit absence plus the correct header-avatar destination; preserve all other assertions.
- Browser harness: [layout.html](../Frontend/tests/browser/layout.html), [layout-harness.tsx](../Frontend/tests/browser/layout-harness.tsx), [vite.layout.config.ts](../Frontend/tests/browser/vite.layout.config.ts), [check-layout.mjs](../Frontend/tests/browser/check-layout.mjs).
- This report and [browser evidence](dashboard-layout-browser/). Existing unrelated working-tree changes are retained; no packages, global styling files or route permissions were modified by this refinement.

## Role-by-role verification

| Role | Preserved navigation | Avatar destination | Actual browser checks |
| --- | --- | --- | --- |
| Administrator | Overview, Analytics and Reports, Allocations, Collection centres, Shelters, Volunteers, Inventory, Requirements | `/admin/profile` | Passed at all eight widths; short-height desktop/mobile scrolling and actual existing profile page verified |
| Donor | Overview, Donate, My donations, Collection centres | `/donor/profile` | Passed at all eight widths; short-height desktop/mobile scrolling and actual existing profile page verified |
| Collection centre manager | Overview, Receive donations, Walk-in donation, Inventory, Outgoing deliveries | `/centre/profile` | Passed at all eight widths; short-height desktop/mobile scrolling and actual existing profile page verified |
| Shelter manager | Overview, Requirements, New requirement, Incoming deliveries | `/shelter/profile` | Passed at all eight widths; short-height desktop/mobile scrolling and actual existing profile page verified |
| Volunteer | Overview, Available tasks, My deliveries | `/volunteer/profile` | Passed at all eight widths; short-height desktop/mobile scrolling and actual existing profile page verified |

## Verification results

- Focused layout and existing authentication suites: **50/50 passed** (13 new layout cases plus 37 existing auth cases). Tests cover exact role navigation, active highlighting, header identity, existing profile content/destinations, mobile toggle/close, keyboard activation, long names and the real existing logout thunk using a mocked Cognito SDK.
- Actual Chrome: **50 after-change checks passed**: five roles × eight widths (375, 390, 640, 768, 1024, 1280, 1440, 1920), plus five roles × two 400px-height mobile/desktop scroll checks. Logo/sign-out coordinates remain fixed during navigation scrolling, navigation never overlaps either section, sign-out stays visible, desktop main-content scrolling does not move the sidebar, and no horizontal overflow or browser runtime errors were observed.
- Before-change browser evidence: 10 captures/checks across five roles at 375px and 1440px. After-change screenshots captured at the same widths. Desktop administrator and mobile centre screenshots visually inspected.
- Frontend typecheck: passed.
- Frontend full lint: only the two established `react-refresh/only-export-components` errors in RecordDetails.tsx:3 and DeliverySummary.tsx:13. No new lint errors.
- Frontend production build: passed, with the existing large-chunk advisory.
- Targeted lint: passed for both production files, the new layout suite, both updated navigation test files and the TypeScript browser harness/config.
- Complete frontend regression: **443/454 passed**, with exactly the 11 established failures, all 13 new layout tests passing and **no new failures**. Exact names were compared against the established baseline; no assertions/timeouts were weakened. See [regression JSON](dashboard-layout-browser/frontend-regression.json) and [baseline comparison](dashboard-layout-browser/frontend-comparison.json).
- Whitespace: tracked edits passed `git diff --check`; new implementation/test/report files passed explicit trailing-whitespace checks.

The browser harness uses synthetic identities/content with the production shared layout and real existing profile page component. External requests are blocked. It verifies UI behavior, not live Cognito sessions or AWS deployment.

## Before-and-after screenshots

| Role | 375px before / after | 1440px before / after |
| --- | --- | --- |
| Administrator | [Before](dashboard-layout-browser/before-ADMIN-375.png) / [After](dashboard-layout-browser/after-ADMIN-375.png) | [Before](dashboard-layout-browser/before-ADMIN-1440.png) / [After](dashboard-layout-browser/after-ADMIN-1440.png) |
| Donor | [Before](dashboard-layout-browser/before-DONOR-375.png) / [After](dashboard-layout-browser/after-DONOR-375.png) | [Before](dashboard-layout-browser/before-DONOR-1440.png) / [After](dashboard-layout-browser/after-DONOR-1440.png) |
| Collection centre | [Before](dashboard-layout-browser/before-CENTRE_MANAGER-375.png) / [After](dashboard-layout-browser/after-CENTRE_MANAGER-375.png) | [Before](dashboard-layout-browser/before-CENTRE_MANAGER-1440.png) / [After](dashboard-layout-browser/after-CENTRE_MANAGER-1440.png) |
| Shelter | [Before](dashboard-layout-browser/before-SHELTER_MANAGER-375.png) / [After](dashboard-layout-browser/after-SHELTER_MANAGER-375.png) | [Before](dashboard-layout-browser/before-SHELTER_MANAGER-1440.png) / [After](dashboard-layout-browser/after-SHELTER_MANAGER-1440.png) |
| Volunteer | [Before](dashboard-layout-browser/before-VOLUNTEER-375.png) / [After](dashboard-layout-browser/after-VOLUNTEER-375.png) | [Before](dashboard-layout-browser/before-VOLUNTEER-1440.png) / [After](dashboard-layout-browser/after-VOLUNTEER-1440.png) |

Machine-readable checks: [before](dashboard-layout-browser/before-results.json), [after](dashboard-layout-browser/after-results.json). Implementation is complete locally; no deployment is performed. Remaining issues are the unchanged 11 frontend baseline failures, two baseline lint errors and existing bundle-size advisory. No new layout defect remains from the requested checks. The browser does not authenticate real accounts or verify cloud services; existing authentication is covered locally by the passing tests.
