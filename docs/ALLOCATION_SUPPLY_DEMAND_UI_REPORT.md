# Administrator Supply & Demand tab refinement

Local presentation changes for the **Supply & demand** tab on `/admin/allocations`, 20 December 2026. Existing uncommitted work was preserved. No backend, API contract, authorization, accounting, allocation action, map functionality or cloud resource was changed.

## Implementation

- Replaced plain inventory rows with compact stock cards: category, available quantity and API unit, organization name where available, explicit in-stock/zero-stock badge, and a subtle green availability bar. Records are grouped by centre within the fetched page, retaining separate cards for every category and unit. The bar describes available stock as a share of recorded receipts, not a stock target; zero receipts have an explicit state.
- Requirement cards show critical/red, high/amber and normal/blue priority, prominent unallocated need, and separate requested, verified fulfillment and active commitment values. All values come directly from the existing validated API response. Zero unallocated need explicitly does **not** confirm fulfillment. Missing required API quantities still fail strict response validation and show the existing retry/error flow rather than a fabricated zero.
- Added compact page summaries: distinct centres represented on the inventory page, inventory summed only within matching category/unit groups, distinct shelters represented on the requirements page, and critical requirements with positive unallocated need. Category sums use integer arithmetic to avoid rounding large valid quantities. Scope labels explicitly exclude campaign-wide totals. Fetching/failed pages show unavailable summaries rather than stale totals or zero.
- Inventory and requirement DTOs do not contain organization names. Names are resolved only from the existing current organization page; unmatched IDs retain readable reference labels. No additional requests, joins, automatic page traversal or endpoints were introduced.
- Organization cards remain below the supply/demand panels. They show distinct centre/shelter icons, name, authorized address, coordinate availability, synthetic-location labeling and existing external directions. The shared direction/privacy helpers are unchanged: no coordinate inference, no raw coordinate labels, no synthetic destinations, no address-only directions, and valid zero coordinates remain usable. The organization DTO has no privacy-classification field; the UI does not invent classifications or retrieve additional address/coordinate data. It displays only the existing authorized API projection.
- All three lists retain independent cursor stacks, `limit=25`, previous/next states and filtered-empty continuation. Organization refresh/focus/reconnect behavior remains intact. Category changes reset inventory and demand pages while retaining the organization page. The tab remains mounted across allocation-tab changes, preserving the existing workflow state.
- Scoped CSS uses the approved palette, shared Card/Button components and Lucide icons. Summaries use two columns on mobile and four on large screens. Supply/demand stack below 1280px and form two columns above it, matching the existing split breakpoint. Long names and addresses wrap without horizontal overflow.

Production files changed: `Frontend/src/pages/AllocationsPage.tsx`, new `Frontend/src/features/allocations/SupplyDemandTab.tsx` and `supply-demand.css`. Existing shared organization components, pagination outside this tab, preview, confirmation, cancellation and history remain untouched by this refinement.

## Verification

- **58/58 focused tests pass:** allocation workspace, new supply/demand presentation cases, location contracts and location rendering. The existing single-line rendering assertion was updated to verify the same category and quantity inside the new cards, with explicit request-limit checks. No business assertions or timeouts were relaxed.
- New tests cover available/zero stock, zero receipts, mixed categories/units, compatible totals, all priorities, actual accounting values, zero versus positive unallocated need, missing/malformed data, loading/error/retry/empty states, bounded independent pagination, category reset behavior, stale-page summary suppression, zero coordinates and direction restrictions.
- Frontend typecheck: passed. Focused lint: passed. Full lint: only the two established `react-refresh/only-export-components` errors in `RecordDetails.tsx:3` and `DeliverySummary.tsx:13`.
- **Full frontend regression: 468/479 pass, exactly the 11 previously documented baseline failures; zero new failures.** The baseline failures remain in delivery workspace, receipt/discrepancy, donor directory/pledge and shelter requirement tests. Their exact names are retained in the [baseline comparison](allocation-supply-demand-browser/frontend-comparison.json); no assertions in those tests were changed.
- **Production build passed.** The existing chunk-size advisory remains (main JavaScript bundle 1,052.29 kB minified / 303.43 kB gzip); no dependency or bundling changes were introduced.
- **21 browser checks pass:** populated and unbroken long-name layouts at 375, 390, 640, 768, 1024, 1280, 1440 and 1920px; empty/error/malformed-data/loading states at 375px; independent pagination at 390px. Verified panel stacking/split, locations below panels, disabled cursor states, unchanged request limits, no horizontal overflow and no interactive map containers. Browser runtime errors and external requests: zero.
- Screenshots use synthetic records through the actual router, Redux/RTK Query and shared administrator layout. This is local browser verification, not live AWS verification. Before/after desktop and mobile images, plus mobile demand and location details, were visually inspected.
- SHA-256 comparison confirms **79 protected backend, API, location-helper and shared-layout files unchanged** since this task began. Evidence: [preservation comparison](allocation-supply-demand-browser/preservation-after.json).
- Git diff whitespace checks passed. No deployment, commit or push.

## Before and after screenshots

| View | Before | After |
| --- | --- | --- |
| Desktop tab, 1440px | [Before](allocation-supply-demand-browser/before-1440.png) | [After](allocation-supply-demand-browser/after-1440.png) |
| Desktop panel viewport | [Before](allocation-supply-demand-browser/before-1440-panel.png) | [After](allocation-supply-demand-browser/after-1440-panel.png) |
| Mobile tab, 375px | [Before](allocation-supply-demand-browser/before-375.png) | [After](allocation-supply-demand-browser/after-375.png) |
| Mobile panel viewport | [Before](allocation-supply-demand-browser/before-375-panel.png) | [After](allocation-supply-demand-browser/after-375-panel.png) |
| Mobile details, 390px | — | [Stock](allocation-supply-demand-browser/after-390-stock.png), [demand](allocation-supply-demand-browser/after-390-demand.png), [locations](allocation-supply-demand-browser/after-390-locations.png) |

[Focused test evidence](allocation-supply-demand-browser/focused-tests.json) · [browser evidence](allocation-supply-demand-browser/after-results.json).

## Remaining limitations

Names absent from the current organization page use references, as supported by the existing bounded contracts. Previously documented frontend test/lint failures and the existing production bundle-size advisory remain separate from this UI task. No live records or credentials were accessed. Implementation and verification are complete locally and ready for review; no deployment is included.
