# Analytics and Reports UI enhancement

Frontend-only refinement of `/admin/analytics`, completed locally on 20 December 2026. The existing section order, data, controls and reporting behavior are preserved. No dependency installation, backend change, AWS operation, deployment, commit or push.

## Visual changes

- Eight KPI cards now use Lucide icons, subtle semantic tint/accent borders, larger tabular values and consistent spacing/heights. Critical and discrepancy cards become neutral when their issue counts are zero.
- Operational attention links retain their destinations and now distinguish critical, pending, informational and healthy states with icons, readable counts and concise supporting labels. No operational actions were added.
- Existing SVG trend chart gains responsive, readable axes, grid lines, thicker amber/green series, visible points and explicit legends. Mouse, touch activation and keyboard focus reveal a contained HTML tooltip with the actual event date, both quantities, UTC and clothing-unit semantics. Escape dismisses it. Only existing API event points are plotted; connecting segments remain explicitly visual guides.
- Six-state inventory stack retains exact accounting quantities, with clearer segment separation, color-matched legends and native hover descriptions. Zero inventory retains its honest empty state.
- Delivery states use consistent semantic colors. Completion/pickup headline figures, quantity accounting, discrepancy counts and sampled durations have distinct visual groupings inside the existing section. Allocated, dispatched and verified values retain their separate meanings.
- Requirement category cards show target and verified progress, requested/actual verified/outstanding/committed quantities, and explicit overcommitment information. The bar uses the API's current-target percentage/credited quantity; actual verified totals remain uncapped and visible, including values above the current target. Priority indicators distinguish critical/high/normal needs and become neutral for zero outstanding need.
- Tables have aligned numeric columns, clearer headers, subtle row hover/category accents, accessible active/inactive status text and shelter progress indicators. On narrow screens, existing rows become labeled vertical records while retaining table/row-header semantics, avoiding unnecessary sideways scrolling. Organization links and historical volunteer contributions remain.
- Data-quality presentation separates complete source retrieval, unavailable historical dates and retained warnings. Retrieval failures continue to show the existing error state rather than zero or partial totals. CSV selection/download controls are more prominent; contents and authorization are unchanged.

## Components changed

| File | Purpose |
| --- | --- |
| [AnalyticsPage.tsx](../Frontend/src/pages/AnalyticsPage.tsx) | Integrate visual components without changing metric expressions, filters, periods, refresh or export calls |
| [Charts.tsx](../Frontend/src/features/analytics/Charts.tsx) | Existing trend/inventory/comparison charts, tooltip behavior and table presentation |
| [AnalyticsVisuals.tsx](../Frontend/src/features/analytics/AnalyticsVisuals.tsx) | KPI/attention/status/priority/progress components and grouped delivery figures |
| [visuals.ts](../Frontend/src/features/analytics/visuals.ts) | Typed presentation tones and delivery-state mapping |
| [analytics.css](../Frontend/src/features/analytics/analytics.css) | Styling scoped to analytics classes; existing global shell remains unchanged |
| [analytics.test.tsx](../Frontend/tests/analytics.test.tsx) | Retain all 25 original tests/assertions and add 10 focused presentation/accessibility cases |
| [check-analytics-ui.mjs](../Frontend/tests/browser/check-analytics-ui.mjs) | Dedicated before/after browser runner using the existing synthetic harness |

## Color system

| Meaning | Treatment |
| --- | --- |
| Brand/background | Midnight Navy `#172B3A`, Warm Amber `#C58B39`, Winter White `#F8FAFC`, Frost Blue `#E8EFF5`, Glacier Blue `#527A94` |
| Actual receipts / targets / assigned work | Warm Amber accents; dark amber text `#80531E` |
| Verified / completed / healthy | Success green `#287448`, with dark readable text `#166534` |
| Delivered inventory | Dark green `#14532D` |
| Pending verification | Dark amber `#9A651E` |
| Critical outstanding issues | Red `#B91C1C`, only where relevant |
| Unaccounted stock | Muted red `#A94D4D` |
| Inactive, written-off, unavailable | Neutral grey `#64748B` and readable muted text |

Charts use a consistent contrast-adjusted amber derived from 90% brand amber and 10% brand navy, preserving the amber identity while improving graphical contrast on white/frost tracks. Text uses darker semantic ink rather than low-contrast amber. Subtle tints, borders and icons supplement explicit labels; color is not the only indicator. No gradients or decorative animations were introduced.

## Verification

- **48/48 focused tests passed:** 35 analytics cases plus 13 existing shared-layout cases. The 25 original analytics tests, including API rendering/period/refresh states and all six CSV types/formula escaping/download behavior, remain intact. Added cases cover semantic KPI/attention tones, zero-issue neutrality, legends/tooltips, inventory, delivery states, uncapped/overcommitted requirements, priorities, table links/status/mobile labels and data-quality distinctions.
- Frontend typecheck and targeted lint passed. The full suite was intentionally not repeated for this focused UI task; its latest separately recorded baseline is 443/454 with 11 established failures. The two established global lint errors are unchanged, not claimed repaired.
- Production build passed; existing large-bundle advisory remains. Final color-only build and browser results are retained in the completion evidence.
- Browser checks cover **375, 390, 640, 768, 1024, 1280, 1440 and 1920px**: unchanged section order, eight KPI cards, six delivery states, distinct primary/verified comparison colors, keyboard tooltip activation/dismissal and containment, mobile table labels, long organization names and no horizontal page overflow. Empty, unavailable-history, error and loading states are checked at 375px. No runtime browser errors were observed.
- Browser uses existing synthetic fixtures through the actual router, RTK Query and shared shell, with external requests blocked. These results do not claim live AWS verification.
- SHA-256 preservation checks passed for **78 protected files**: backend source/infrastructure/manifests, frontend API/CSV/formatting modules, package manifests/lockfiles, routing and shared layout/overview. No protected file changed. See [preservation evidence](analytics-ui-browser/preservation-after.json).

## Before and after

The pasted request contained no image attachments. Existing repository screenshots were reviewed, and fresh comparisons were captured before changing this page. The sidebar/header are identical between the fresh comparisons.

| View | Before | After |
| --- | --- | --- |
| Desktop header/KPIs, 1440px | [Before](analytics-ui-browser/before-1440-header.png) | [After](analytics-ui-browser/after-1440-header.png) |
| Desktop full report, 1440px | [Before](analytics-ui-browser/before-1440.png) | [After](analytics-ui-browser/after-1440.png) |
| Mobile header/KPIs, 375px | [Before](analytics-ui-browser/before-375-header.png) | [After](analytics-ui-browser/after-375-header.png) |
| Mobile full report, 375px | [Before](analytics-ui-browser/before-375.png) | [After](analytics-ui-browser/after-375.png) |
| Tooltip | — | [375px](analytics-ui-browser/after-375-tooltip.png), [1440px](analytics-ui-browser/after-1440-tooltip.png) |

[Before checks](analytics-ui-browser/before-results.json) · [After checks](analytics-ui-browser/after-results.json). Desktop KPI/attention and mobile tooltip screenshots were visually inspected.

## Preservation and remaining issues

Analytics calculations, inventory conservation, fulfillment semantics, delivery/volunteer attribution, reporting periods, API contracts and CSV generation are unchanged. No records were edited. Existing warnings and unavailable metrics remain visible. No new UI defect remains in the requested focused checks; historical global test/lint issues and the bundle-size advisory remain outside this refinement. Ready for review; no deployment performed.
