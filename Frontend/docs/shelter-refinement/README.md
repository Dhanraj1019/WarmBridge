# Shelter UI refinement

Implemented for `/shelter` and the configured incoming-delivery route, `/shelter/deliveries`. Router inspection confirmed that `/shelter/incoming` does not exist. No route alias or global navigation change was introduced.

## Resulting page structure

**Overview:** authorized shelter name/status, four explicitly page-scoped operational summaries, three quick navigation actions, the verification queue, at most three open requirements ordered Critical/High/Normal, then an optional connection map. There is no completed-history section. Progress uses verified receipt only; all five authoritative requirement quantity fields remain visible. Zero targets and overcommitment are handled without changing accounting.

**Incoming deliveries:** Awaiting verification (default), Incoming, History and All deliveries tabs; compact category/state filters and refresh; delivery records; existing cursor pagination; optional map last. Tabs group the current server page only. Category/state/cursor request semantics and selected-record clearing remain intact.

Review delivery appears only for AWAITING_VERIFICATION and opens the existing detail workflow. Cards distinguish allocated, dispatched, actually received and missing quantities; unknown values remain Not recorded. Partial and zero receipts and pending/resolved discrepancy badges remain visible. No verification or administrative mutation was added.

MapPanel, Leaflet, Directions and the privacy policy are reused unchanged. Closed maps render only the expandable header; open map viewports measure 320px on mobile and 400px on desktop. Raw repeated endpoint snapshots still reach the fail-closed policy. Private scopes request no external tiles, and synthetic locations expose no external directions.

## Files changed by this task

| Files | Purpose |
| --- | --- |
| `src/pages/DashboardPage.tsx` | Shelter-only overview composition branch and import. |
| `src/pages/DeliveriesPage.tsx` | Shelter-only list composition branch and import. |
| `src/features/shelter/ShelterOverview.tsx` | Scoped summary reads, verification queue and priority requirements. |
| `src/features/shelter/ShelterDeliveries.tsx` | Four page-local views, existing filters/cursors/refresh. |
| `src/features/shelter/ShelterDeliveryCard.tsx` | Compact lifecycle and actual-receipt presentation. |
| `src/features/shelter/PriorityRequirementCard.tsx` | Authoritative quantities and verified-only progress. |
| `src/features/shelter/ShelterConnectionMap.tsx` | Route-specific composition of unchanged mapping components. |
| `src/features/shelter/delivery-view.ts` | Existing lifecycle grouping and requirement urgency ordering. |
| `src/features/shelter/shelter.css` | Shelter-scoped responsive styling. |
| `tests/shelter-workspace.test.tsx` | 41 regression tests. |
| `tests/deliveries.test.tsx` | Updated affected shelter list expectation for the default tab and compact card. |
| `tests/browser/shelter-harness.tsx`, `shelter.html` | Synthetic read-only browser fixtures. |
| `tests/browser/check-shelter-before.mjs`, `check-shelter.mjs`, `check-shelter-interactions.mjs` | Reproducible browser capture, layout and interaction checks. |
| `docs/shelter-refinement/` | Before snapshots, verification evidence, logs and screenshots. |

The workspace already contained unrelated changes. [Source comparison](scope-verification.json) confirms that only the two page entry points and the affected delivery test changed among the pre-existing frontend source/test files. Removing the two shelter imports/branches reproduces the exact earlier shared-page contents, preserving every other role and profile branch. No source/test files were deleted. Backend, API contracts, dependencies, router, global navigation, AWS resources, requirement screens and delivery detail workflows were not edited by this task.

## Verification

| Check | Result |
| --- | --- |
| Shelter regression tests | **41/41 passed**. |
| Complete frontend suite | **343 passed, 26 failed, 369 total**; all 26 failures also occur in the saved pre-shelter centre-refinement baseline. No new failure names. One outdated shelter list assertion was updated and now passes. |
| Previously approved suites | Allocations 29/29, volunteer 29/29, donor 16/16, centre 37/37, basemap policy 15/15. |
| Typecheck | Passed: `npm run typecheck`. |
| Lint | Fails on the same two existing `react-refresh/only-export-components` errors in `RecordDetails.tsx:3` and `DeliverySummary.tsx:13`. No shelter errors. |
| Production build | Passed: `npm run build`; existing large-chunk warning remains. |
| Diff/whitespace | `git diff --check` passed; added/changed source and test files have no trailing whitespace. |
| Browser layout | 88 final after captures, no overflow, broken images, escaped markers or runtime errors. |
| Browser interactions | Card/line selection in both directions; six distinct non-cancelled connections; one selected connection; open/close/reopen; resize; attribution; disabled synthetic directions all passed. |
| Privacy | Zero external tile requests for private fixtures. Unit tests also cover unknown, mixed and repeated private snapshots. |

Complete tests ran with `npm test -- --maxWorkers=1 --reporter=json --outputFile=docs/shelter-refinement/full-tests.json`. See [test comparison](test-comparison.json), [full results](full-tests.json), [shelter results](shelter-tests.json), [lint log](lint.log), [typecheck log](typecheck.log), [build log](build.log), [browser results](browser-results.json), and [interaction results](interaction-results.json).

## Browser evidence

Actual Chrome rendering was checked at **375, 390, 640, 768, 1024, 1280, 1440 and 1920px**. The populated pages were captured at every width with maps open and closed. All four tabs, partial/zero receipt records, empty/loading/error states, no verification queue, missing coordinates, long names, private locations and tile failures were additionally captured at mobile and desktop widths. Closed map headers measured 90/98/138px depending on wrapping, with no reserved map viewport.

There are **12 before screenshots and 88 final after screenshots**. [Open the complete screenshot index](screenshots.md).

| Page | Before mobile | After mobile | Before desktop | After desktop |
| --- | --- | --- | --- | --- |
| Overview | [375px](before-populated-overview-closed-375.png) | [375px](after-populated-overview-closed-375.png) | [1440px](before-populated-overview-closed-1440.png) | [1440px](after-populated-overview-closed-1440.png) |
| Incoming | [375px](before-populated-deliveries-closed-375.png) | [375px](after-populated-deliveries-closed-375.png) | [1440px](before-populated-deliveries-closed-1440.png) | [1440px](after-populated-deliveries-closed-1440.png) |

Useful additional evidence: [mobile history with partial and zero receipt](after-populated-history-closed-375.png), [no verification queue](after-no-awaiting-overview-closed-375.png), [mobile open map](after-populated-deliveries-open-375.png), [private desktop map](after-private-deliveries-open-1440.png), [long names](after-long-deliveries-open-375.png), [API failure](after-error-overview-closed-375.png).

Browser checks use local synthetic API and tile fixtures. All business writes and unapproved network requests are blocked by the harness; no live AWS calls or mutations were used. A mobile card direction issue and mobile tab word wrapping were found visually, fixed and recaptured before completion.

## Remaining limitations

- Summaries and tabs describe bounded returned pages, not campaign-wide totals. Priority requirements are selected from the first 25 returned records; the queue uses up to 10 awaiting-verification records. Other pages remain accessible through the existing dedicated screens and continuation tokens.
- Missing legacy physical quantities remain unavailable instead of being inferred from allocated quantity.
- The full suite and lint are not globally green because of the documented existing failures. Their exact baseline comparison is retained above.
- Browser evidence uses synthetic authorized fixtures; live-account acceptance testing was not performed.

## Manual acceptance checklist

- [ ] Sign in as a shelter manager; confirm the assigned shelter name/status and page-scoped summaries at `/shelter`.
- [ ] Open all three quick actions and a priority requirement; confirm existing destinations and unchanged requirement workflows.
- [ ] Confirm 40 verified out of a target of 60 shows 40/60 progress even with 10 actively allocated; check zero target/overcommitment data where available.
- [ ] Open `/shelter/deliveries`; confirm Awaiting verification is initially selected, then inspect Incoming, History and All deliveries using mouse and keyboard.
- [ ] Apply category/state filters, refresh, go forward/back through cursor pages and confirm stale map selections clear.
- [ ] Confirm only awaiting-verification records offer Review delivery and that the existing detail page retains physical-count validation and discrepancy reasons.
- [ ] Inspect partial and zero receipt history: allocated, dispatched, actual receipt, missing quantity and administrative review status must remain distinct.
- [ ] Open/close and resize a map, select cards/lines, check authorized addresses, attribution and the relationship-line disclaimer.
- [ ] Confirm private/unknown/mixed scopes have no external tiles and synthetic locations have no external directions.
- [ ] Check mobile and desktop loading, empty, retry, missing-coordinate and tile-error states, with no horizontal scrolling.
- [ ] Smoke-check existing admin, volunteer, donor, centre and profile pages; this task preserves their branches unchanged.

No deploy, commit, push or AWS modification was performed. Temporary browser/server processes and the task-specific browser profile were removed after capture.
