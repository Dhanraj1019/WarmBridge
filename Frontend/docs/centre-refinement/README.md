# Collection centre UI refinement

This change refines only the existing `/centre` and `/centre/deliveries` routes. There are no router, backend, API-contract, dependency or AWS changes. Previously modified working-tree files were preserved; no deployment, commit or push was performed.

## Improvements and final structures

**Collection centre overview:** authorized centre name/status and Refresh; four operational page-count cards; four compact navigation shortcuts; assigned deliveries awaiting pickup; optional connection map. There is no donation history, inventory table or completed-delivery history on the overview.

The pickup queue retains its existing `state=ASSIGNED`, `limit=10`, `includeLocations=true` request. Awaiting-donation counts use one bounded `status=PLEDGED`, `limit=25` page. In-transit and verified counts use one bounded outgoing page of at most 25 records. Organization details come from the existing authorized organizations response and are matched to the profile's organization ID. Every count identifies its page scope, and loading/errors never appear as zero.

**Outgoing deliveries:** Pending pickup (default), In progress, History and All deliveries tabs; compact category/state filters, result count and Refresh; structured delivery cards; existing continuation-token pagination; optional connection map last. Tabs group the current server page without changing server filtering or cursor semantics, including empty pages with continuation tokens.

Assigned pickups are prioritized over available deliveries. Available deliveries explicitly await a volunteer claim. Cards retain details navigation, volunteer references, destination names, timestamps, distinct allocated/dispatched/verified/missing quantities and discrepancy status. Missing legacy quantities say Not recorded; zero receipt stays zero. No pickup, verification or discrepancy mutation was added to these pages.

The map reuses unchanged MapPanel, Leaflet, Directions and basemap policy code through centre-specific composition. Closed maps show just their header; open maps are 320px on mobile and 400px at larger widths. Authorized addresses, connection selection, missing-coordinate fallback, synthetic notices, attribution and eligible external navigation remain. Exact demo allowlisting and private-map restrictions remain in force. Lines are delivery relationships, not road routes or live tracking.

## Files modified or added

Production:

- `src/pages/DashboardPage.tsx`: import and centre-overview branch only.
- `src/pages/DeliveriesPage.tsx`: import and centre-list branch only.
- New `src/features/centre/CentreOverview.tsx`.
- New `src/features/centre/CentreDeliveries.tsx`.
- New `src/features/centre/CentreDeliveryCard.tsx`.
- New `src/features/centre/CentreConnectionMap.tsx`.
- New `src/features/centre/delivery-view.ts`.
- New `src/features/centre/centre.css` (all selectors scoped).

Tests and verification:

- New `tests/centre-workspace.test.tsx`.
- `tests/deliveries.test.tsx`: affected centre rendering/navigation assertions only.
- New `tests/browser/centre-harness.tsx`, `centre.html`, `check-centre-before.mjs`, `check-centre.mjs`, `check-centre-interactions.mjs`.
- This evidence directory: screenshots, before snapshots, source hashes, checks and logs.

A hash comparison against the task-start snapshot found no edits to any other existing production files. Removing the new centre import/branch from each shared page reproduces its complete task-start contents exactly. Shared components and the administrator, volunteer, donor, shelter and profile branches remain unchanged.

## Browser verification and screenshots

Real headless Chrome rendered AppRoutes, the production dashboard shell, fonts, styles and real Leaflet. API/auth responses and map tiles were isolated local synthetic fixtures. Tiles are explicitly labelled LOCAL TILE FIXTURE, not OSM imagery. No live AWS requests, geocoding, donor/volunteer GPS or business mutations were used.

Both pages were checked at 375, 390, 640, 768, 1024, 1280, 1440 and 1920px. Mobile and desktop evidence includes pending pickups, no assigned pickups, all four list views, partial/zero receipts and discrepancies, empty/loading/error states, long names, missing coordinates, private locations, tile errors and maps opened/closed. No horizontal overflow, broken visible images, out-of-bounds markers or runtime exceptions were recorded.

The browser interaction check also verified card-to-line and line-to-card selection, one selected connection, six separate noncancelled connections with overlapping endpoints, map fitting after 375-to-1440-to-375px resizing, attribution, blocked synthetic directions, compact closure and reopening. Results are in `interaction-results.json`; the screenshot matrix is in `browser-results.json`.

| View | Before | After |
| --- | --- | --- |
| Overview / mobile, closed map | [Before](before-populated-overview-closed-375.png) | [After](after-populated-overview-closed-375.png) |
| Overview / desktop, closed map | [Before](before-populated-overview-closed-1440.png) | [After](after-populated-overview-closed-1440.png) |
| Overview / desktop, open map | [Before](before-populated-overview-open-1440.png) | [After](after-populated-overview-open-1440.png) |
| Outgoing / mobile, closed map | [Before](before-populated-deliveries-closed-375.png) | [After](after-populated-deliveries-closed-375.png) |
| Outgoing / desktop, closed map | [Before](before-populated-deliveries-closed-1440.png) | [After](after-populated-deliveries-closed-1440.png) |
| Outgoing / desktop, open map | [Before](before-populated-deliveries-open-1440.png) | [After](after-populated-deliveries-open-1440.png) |

Additional final evidence:

- [Overview without pending pickups](after-no-pickups-overview-closed-375.png).
- [In progress](after-populated-progress-closed-1440.png).
- [History, including partial and zero receipt](after-populated-history-closed-375.png).
- [All deliveries](after-populated-all-closed-1440.png).
- [Missing coordinates](after-missing-deliveries-closed-375.png).
- [Tile failure](after-tile-failure-deliveries-open-375.png).

## Verification results

Commands and baseline-failure comparison are recorded in `verification.json`. Full test results are in `full-tests.json`; typecheck, lint and production build have corresponding log files. The existing production chunk-size warning remains.

## Limitations

Counts and tabs describe bounded authorized pages, not lifetime totals or complete queues. Other records remain accessible through the existing list filters and continuation tokens. Legacy records without stored dispatched or receipt counts show Not recorded. Browser verification uses synthetic fixtures and does not claim a live operational acceptance test.

## Manual acceptance checklist for review

- [ ] Open `/centre`; check the assigned centre name/status and the scope captions beneath the four counts.
- [ ] Follow Receive donations, Walk-in donation, Inventory and Outgoing deliveries; confirm each opens its existing workflow.
- [ ] Check assigned pickup guidance and View delivery; perform any physical-pickup acceptance only in an approved test environment.
- [ ] Confirm an empty pickup page does not claim that the entire queue is empty.
- [ ] On `/centre/deliveries`, compare Pending pickup, In progress, History and All deliveries; use arrow keys, Home and End.
- [ ] Filter category/state, refresh, and navigate forward/backward, including an empty response page with a continuation token.
- [ ] Inspect partial/zero receipt, missing quantity and pending/resolved discrepancy records; centre managers should have no administrator resolution action.
- [ ] Select a card/connection, open/close/reopen the map and resize; verify addresses, attribution, missing-coordinate fallback and disabled synthetic directions.
- [ ] Compare mobile and desktop screenshot pairs and confirm previously approved role workspaces still look unchanged.

Final results:

- Complete frontend suite: **301/328 passed**; **27 existing baseline failures**, **0 new failures**. The affected centre list assertion now passes.
- New centre suite: **37/37 passed**. Approved regression suites also passed: allocations **29/29**, volunteer **29/29**, donor **16/16**, basemap policy **15/15**.
- TypeScript typecheck and production build: **passed**.
- Frontend lint: two pre-existing Fast Refresh export errors in `RecordDetails.tsx:3` and `DeliverySummary.tsx:13`; no new lint errors.
- Git diff and changed-file whitespace checks: **passed**.
- Browser evidence: **12 before + 88 after screenshots**, no overflow/runtime failures; closed map headers **90/98/138px**, open maps **320/400px**, **0 private tile requests**.
