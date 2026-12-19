# Donor UI refinement

Only `/donor/donations` and the configured `/donor/collection-centres` route were refined. The router uses British spelling; no route alias or routing change was introduced.

## Final page structures

- My donations: heading and subtitle; three counts for the current filtered page; Donation history toolbar with New donation and Refresh; existing category, status and page-size filters; compact donation records; existing continuation-token pagination.
- Collection centres: heading, subtitle and Refresh; current-page scope and synthetic-location notice; responsive centre cards; pagination; optional map last. Empty or entirely unmapped pages have no map container. Closed maps show only their header.

Donation records separate pledged and physically received quantities, show receipt differences only for received pledges, retain semantic statuses and full references in expandable details, and link to the unchanged detail/cancellation workflow. Pending receipts are not presented as zero. Counts never aggregate unlike items or imply lifetime totals.

Centre cards display only the public directory DTO fields. Donation links pass the original selected centre to the existing form, without a mutation. Marker selection and card selection stay synchronized. The public directory branch and shared map implementation are unchanged.

## Files changed in this task

Production files:

- `src/pages/DonationsPage.tsx`
- `src/pages/CollectionCentresPage.tsx` (donor-specific branch; original public branch retained)
- `src/features/donations/DonorDonationCard.tsx` (new)
- `src/features/donations/DonorCollectionCentres.tsx` (new)
- `src/features/donations/donor.css` (new, scoped styles)

Tests and local verification tools:

- `tests/donor-workspace.test.tsx` (new regression suite)
- `tests/donations.test.tsx` and `tests/receipts.test.tsx` (affected history assertions)
- `tests/browser/donor-harness.tsx`, `donor.html`, `check-donor.mjs`, `check-donor-map.mjs`, `check-donor-navigation.mjs` (new local fixtures/checks)
- This evidence directory contains screenshots, baseline page snapshots and verification reports.

No backend, API, dependency, global navigation, authentication, AWS, other production route or shared-map changes were made in this task. Existing unrelated working-tree changes were preserved. Nothing was deployed, committed or pushed.

## Browser evidence

Actual headless Chrome rendered AppRoutes, the production dashboard shell, fonts, CSS and real Leaflet. Business responses and map tiles were local synthetic fixtures; external HTTPS requests were intercepted. No live AWS, geocoding or device-location calls were used. The tile fixture is explicitly labelled as synthetic and is not OSM imagery.

Both pages were checked at 375, 390, 640, 768, 1024, 1280, 1440 and 1920px. Additional mobile/desktop captures cover empty, loading, error and missing-coordinate states, plus map tile failure. Open maps measure 320px on mobile and 400px on larger screens. Closed headers measure 90-138px with no reserved canvas space. The centre grid uses one, two or three columns according to available width. No horizontal overflow or browser runtime exceptions were recorded. Card/marker synchronization, resize fitting, attribution and selection after reopening were checked separately.

There are 10 before and 46 final screenshots. Updated loading/error captures are supported by `state-browser-results.json`; the complete layout matrix is in `after-browser-results.json`. Interaction checks are in `map-interaction-results.json`.

| Page / viewport | Before | After |
| --- | --- | --- |
| Donations / mobile | [Before](before-populated-donations-closed-375.png) | [After](after-populated-donations-closed-375.png) |
| Donations / desktop | [Before](before-populated-donations-closed-1440.png) | [After](after-populated-donations-closed-1440.png) |
| Centres, closed / mobile | [Before](before-populated-centres-closed-375.png) | [After](after-populated-centres-closed-375.png) |
| Centres, closed / desktop | [Before](before-populated-centres-closed-1440.png) | [After](after-populated-centres-closed-1440.png) |
| Centres, open / mobile | [Before](before-populated-centres-open-375.png) | [After](after-populated-centres-open-375.png) |
| Centres, open / desktop | [Before](before-populated-centres-open-1440.png) | [After](after-populated-centres-open-1440.png) |
| Empty donations / mobile | [Before](before-empty-donations-closed-375.png) | [After](after-empty-donations-closed-375.png) |
| Empty centres / desktop | [Before](before-empty-centres-closed-1440.png) | [After](after-empty-centres-closed-1440.png) |

## Existing form limitation

The unchanged donation form can visually reset its centre select when asynchronous options replace the initial option. Selected-centre navigation state and form details are retained. This was reproduced both by navigating from the directory and by opening the unchanged form directly with the same centre state; see `navigation-browser-results.json`. The form was left untouched to respect the requested route scope.

## Verification

Final command results and comparison with the pre-existing test-failure baseline are recorded in `verification.json`. Full test details are in `full-tests.json`; typecheck, lint and production build output have corresponding log files. The existing production chunk-size warning remains.

- Full frontend suite: 262/291 passed. Failures comprise 28 pre-existing baseline failures and one 5000ms timeout in an unchanged admin allocation test. The donor and allocation suites were rerun separately to check that timeout (results below).
- New donor regression suite: 16/16 passed.
- TypeScript typecheck and production build: passed.
- Lint: two pre-existing Fast Refresh export errors in RecordDetails.tsx and DeliverySummary.tsx.
- Git diff/whitespace check: passed.

- Final isolated donor + allocation rerun: 45/45 passed, including the test that timed out during the full run. No new reproducible failures were found.
- The 28 remaining baseline failures are outside this UI refinement; two outdated donation-history baseline failures now pass after affected assertions were updated.
