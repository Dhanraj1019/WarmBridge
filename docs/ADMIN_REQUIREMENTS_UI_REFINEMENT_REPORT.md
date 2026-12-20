# Administrator Requirements page refinement

Local frontend-only refinement of `/admin/requirements`, 20 December 2026. Existing uncommitted work was preserved. No backend, AWS, accounting, allocation, authorization or lifecycle change.

## Implementation

- Added an administrator-listing-only compact card. The shared `RequirementSummary` remains unchanged for shelter listings, creation previews and detail/edit screens.
- Headers combine category, shelter name and semantic priority/status badges. The existing requirement DTO contains only `shelterId`; the card reuses the authorized organization-detail endpoint for the name. RTK Query deduplicates reads for repeated shelter IDs: at most one lookup per distinct shelter in the bounded 25-record page, with reference fallback if unavailable or not a matching shelter. No directory scans, new endpoint, automatic page traversal or address display was added.
- Three tinted metric columns show target, active allocation and actual verified delivery, with the existing item unit and Indian number formatting. Remaining-to-deliver and unallocated need remain separate, directly rendered DTO values.
- Added verified-only progress. Zero fulfillment is neutral, partial fulfillment blue, and fulfilled progress green (`#27845A`). Active allocations do not contribute. Display percentages are truncated to one decimal place using integer arithmetic so an incomplete target cannot round up to 100%. For overdelivery, actual quantities and percentages remain uncapped, while the visual bar is explicitly capped at 100%. A zero current target shows unavailable progress and retains historical verified quantities.
- Overcommitment remains an explicit warning using the authoritative DTO count. Actual status values and labels are preserved. There is no invented `REOPENED` status; reopening continues to use the backend's existing derived status.
- Compact footers retain the IST timestamp, record version, collapsible full references and original detail navigation. Controls remain accessible without a large gap before the action.
- The administrator listing uses two columns from 1280px and one column below that, with three metric columns on mobile, wrapping badges/names, naturally sized rows and aligned footers. There is no fixed/minimum card height. Compared with the same synthetic records, the first collapsed card decreased from **483px to about 444px at 375px**, and from **371px to about 353px at 1440px**, despite adding progress and names. Two columns further reduce desktop page height.
- Category/status handlers, query parameters, cursor stacks, `limit=25`, refresh, loading/error/empty states and detail links remain unchanged. Styles are scoped under `.admin-requirements-page`.

Production files: `Frontend/src/pages/RequirementsPage.tsx`, new `Frontend/src/features/requirements/AdminRequirementCard.tsx` and `admin-requirements.css`.

## Verification

- **12/12 new administrator card tests pass.** Coverage includes named rendering, quantities/units, all priority and status badges, verified-only partial/zero/full progress, avoiding rounded-up completion, overdelivery/overcommitment, zero-target withdrawal, optional/missing names, quantity formatting, full references/version/timestamps, navigation and filter/cursor/refresh preservation.
- **Relevant requirement suite: 42/44 pass, with zero new failures.** The existing 32-case suite has 30 passes and its two previously documented failures: `shelter requirement creation offers existing shelter navigation and assigned shelter without organization selection` and `shelter requirement creation requires review, creates strict payload and displays only confirmed server values`. Their assertions remain unchanged. The existing mock gained a valid response for the reused organization-name endpoint. See [baseline comparison](admin-requirements-browser/test-comparison.json).
- Frontend typecheck and targeted lint passed.
- Production build passed. The existing bundle-size advisory remains (main JavaScript 1,057.87 kB minified / 304.43 kB gzip).
- Git diff and new-file whitespace checks passed. No full unrelated regression suite was repeated for this scoped task; the previously documented global test/lint issues remain separate.

Browser checks pass for populated and long-name pages at **375, 390, 640, 768, 1024, 1280, 1440 and 1920px**, plus loading/error/empty/missing-name states and reference expansion, detail navigation, filters, cursor navigation and refresh: **21 checks**, with no horizontal overflow, clipped badges/metric panels, browser runtime errors or external requests. Desktop row alignment and measured card-size reductions were checked. Browser uses synthetic responses through the actual router, shared shell and RTK Query; these are not live AWS checks.

SHA-256 comparison confirms **79 protected files unchanged**, including all backend source, requirement API/contracts/shared summary/detail/form, management API/contracts, routing and approved Analytics components/styles. See [preservation evidence](admin-requirements-browser/preservation-after.json).

## Before and after

| View | Before | After |
| --- | --- | --- |
| Desktop, 1440px | [Before](admin-requirements-browser/before-1440.png) | [After](admin-requirements-browser/after-1440.png) |
| Mobile, 375px | [Before](admin-requirements-browser/before-375.png) | [After](admin-requirements-browser/after-375.png) |

Screenshots were captured before editing and after verification using the same fixture records. Desktop/mobile images were visually inspected. [Browser results](admin-requirements-browser/after-results.json) · [Requirement tests](admin-requirements-browser/tests.json).

No deployment, commit or push. Implementation and verification are complete locally; stopped for review.
