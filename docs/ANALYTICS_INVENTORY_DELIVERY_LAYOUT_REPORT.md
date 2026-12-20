# Analytics inventory and delivery layout refinement

Completed locally on 20 December 2026. Scope: only **Current inventory distribution** and **Delivery performance** on `/admin/analytics`, with styling scoped to their new shared container.

## Changes

- Replaced the two unequal desktop cards with one full-width card containing two labeled subsections, separated by a restrained divider.
- Inventory now shows received, available and delivered quantities directly from the existing API, followed by the existing full-width stacked visualization and six state indicators. Received is a headline total, not an additional inventory-state segment. Available uses `#27845A`, reserved `#C58B39`, in transit `#527A94`, delivered `#14532D`, unaccounted `#A94D4D` and written off `#64748B`. These overrides are local to this inventory subsection.
- The existing category breakdown table, its data, filtering and collapsed-by-default expansion are preserved.
- Delivery performance now has three equal-width desktop columns: states/completion and awaiting pickup; quantity accounting and discrepancies; verified durations and sample counts. Tablet uses two columns and mobile stacks all three groups. Existing values, labels, completion denominator and delivery-state bar semantics are retained. Discrepancy counts use neutral styling at zero and semantic colors for positive values.
- Duration rows retain valid sample counts, unavailable sample counts, null/unavailable duration values and genuine zero-minute values. Quantities retain the existing Indian number formatting and wrap safely when large.

Production changes are limited to the two sections in `Frontend/src/pages/AnalyticsPage.tsx`, the directly used `DeliveryMetrics` component in `Frontend/src/features/analytics/AnalyticsVisuals.tsx`, and appended rules under `.analytics-inventory-delivery` in `analytics.css`. Other Analytics sections, API contracts, backend, accounting, historical attribution, reporting periods, filters, completeness warnings and CSV exports are unchanged. Existing uncommitted work is preserved.

## Verification

- **42/42 Analytics tests pass**, including the original 35 tests for API rendering, periods/filters, warnings, charts, requirement semantics and CSV exports. Seven additional cases cover the new grouping, direct API totals versus dispatched quantity, expandable categories, empty inventory/no deliveries, zero/nonzero discrepancies, unavailable versus zero-minute duration samples and large quantities. No existing assertions or timeouts were weakened.
- Frontend typecheck passed.
- Targeted lint passed for the modified page, component, tests and browser harness/checker.
- Production build passed. The existing chunk-size advisory remains: main JavaScript approximately 1,053.87 kB minified / 303.65 kB gzip.
- **32 browser cases passed**: populated, empty, missing-duration and large-quantity fixtures at **375, 390, 640, 768, 1024, 1280, 1440 and 1920px**. Verified one/two/three delivery columns at mobile/tablet/desktop, six inventory states and exact semantic colors, category-table expansion without overflow, eight existing KPI cards, unavailable and zero values, and no horizontal page overflow. Zero browser runtime errors and external requests.
- The browser uses the actual router, RTK Query and shared administrator layout with local synthetic API responses. No live backend or AWS operations were performed.
- Whitespace checks passed. The full frontend regression suite was not repeated for this two-section change; its latest recorded result remains 468/479, with 11 established failures. The two previously documented global lint errors remain outside this scope; targeted lint is clean.

## Before and after

| View | Before | After |
| --- | --- | --- |
| Desktop, 1440px | [Before](analytics-layout-browser/before-1440.png) | [After](analytics-layout-browser/after-1440.png) |
| Mobile, 375px | [Before](analytics-layout-browser/before-375.png) | [After](analytics-layout-browser/after-375.png) |

Desktop and mobile screenshots were visually inspected. [Test results](analytics-layout-browser/tests.json) · [Browser results](analytics-layout-browser/after-results.json).

No deployment, commit or push. Ready for review.
