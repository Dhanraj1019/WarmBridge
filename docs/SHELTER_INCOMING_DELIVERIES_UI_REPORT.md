# Shelter incoming delivery card refinement

Completed locally on 20 December 2026. The existing **Incoming deliveries** screen is registered at `/shelter/deliveries`; `/shelter/incoming` is not registered in the current router. This refinement targets the existing listing and leaves routing unchanged.

## Components and layout

- New `Frontend/src/features/shelter/IncomingDeliveryCard.tsx` provides the compact listing presentation. `ShelterDeliveries.tsx` changes only its card import/render and a scoped style class/import; fetching, filters, tabs, cursor handling, selected-delivery state and event handlers remain intact.
- New `incoming-deliveries.css` applies only beneath `.shelter-incoming-listing`. Cards use one column below 640px, two from 640px, and three from 1440px, with natural row heights, wrapping names/references and accessible 44px actions. No fixed/minimum card height, chart, gradient or heavy shadow was added.
- Each card has three sections: category/icon, allocated quantity/unit and a single status badge; a compact two-column fact list; and timestamp/location-selection/detail actions. Available/cancelled states are neutral, assigned blue, in transit glacier blue, awaiting verification amber, and verified green.
- The fact list shows the authorized centre name or reference, shortened volunteer reference when provided, actual dispatched quantity when provided, actual verified receipt including zero, and positive missing quantities. Unknown optional values are omitted rather than inferred from allocation. Positive missing quantities retain a compact pending/resolved discrepancy indicator without its full explanation.
- Listing-only removal: repeated state guidance, physical-count explanations, zero-receipt explanatory text, expanded discrepancy descriptions, and the extra visible delivery reference line. These cards do not render addresses, requirement progress, timelines or reference details. Detailed information remains on the existing detail page. The existing separate selected-location section remains unchanged.
- All listing detail links now say **View delivery**, including awaiting-verification records, and retain their original `/shelter/deliveries/:id` destination. The overview retains its existing **Review delivery** links and original card. Selection retains its callback, accessible pressed state and cancelled-record restriction.

At 375px, the first collapsed awaiting-verification card decreased from about **465px to 296px** with the same fixture records. Wide screens now accommodate three cards. Names wrap rather than truncate; volunteer identities remain shortened references because the DTO does not provide names.

## Detail-page preservation

`ShelterDeliveryCard.tsx`, `ShelterOverview.tsx`, `DeliveryDetailPage.tsx`, shared delivery summaries/timeline, requirement presentation, API contracts and location/privacy helpers are unchanged. SHA-256 comparison confirms **85 protected files unchanged**, including all backend source, router and these shared/detail/overview modules. See [preservation evidence](shelter-incoming-browser/preservation-after.json).

Browser navigation through the new View action confirms that the existing detail page still shows authorized pickup/destination addresses, requirement quantities, next authorized action, recorded timeline and reference details. The focused tests retain existing verification, partial/zero receipt, discrepancy, authorization and overview checks. No detail-page redesign or business mutation was performed.

## Verification

- **62/62 focused tests passed:** 21 new compact-card cases and all 41 existing shelter workspace cases. Coverage includes every delivery state, partial and zero receipt, unresolved/resolved discrepancies, full receipt, legacy missing fields, correct units, shortened references, location-selection callback/pressed state and detail destinations. The existing incoming-list navigation assertion was updated from Review to View while retaining its exact destination assertion; overview assertions remain intact.
- Frontend typecheck passed.
- Targeted lint passed. Full frontend lint reports exactly the two established `react-refresh/only-export-components` errors in `RecordDetails.tsx:3` and `DeliverySummary.tsx:13`; neither file changed.
- Production build passed. The existing bundle-size advisory remains (main JavaScript 1,060.54 kB minified / 305.04 kB gzip).
- **21 browser checks passed:** populated and long-name layouts at **375, 390, 640, 768, 1024, 1280, 1440 and 1920px**; missing-location/optional-data, empty, loading and error states; all six delivery states, partial/zero receipt, all tabs, selection synchronization, detail navigation, pagination, category/state filters and refresh. Checked column counts, visible badges/actions, no horizontal overflow, no addresses in listing cards and unchanged direction restrictions. Browser runtime errors and external requests: zero.
- Browser uses the actual router, RTK Query and shared shell with synthetic responses. No AWS/live-record verification or write operation was needed. The unrelated full frontend regression suite was not repeated.
- Git diff and new-file whitespace checks passed. Existing global regression/lint issues remain separately documented; no focused regression remains.

## Before and after screenshots

| View | Before | After |
| --- | --- | --- |
| Desktop, 1440px | [Before](shelter-incoming-browser/before-1440.png) | [After](shelter-incoming-browser/after-1440.png) |
| Mobile, 375px | [Before](shelter-incoming-browser/before-375.png) | [After](shelter-incoming-browser/after-375.png) |
| All states, 1440px | — | [After](shelter-incoming-browser/after-1440-all-states.png) |

Screenshots use the same fixture records; desktop and mobile images were visually inspected. [Test evidence](shelter-incoming-browser/tests.json) · [Browser evidence](shelter-incoming-browser/after-results.json).

Remaining issues: the pre-existing route-name mismatch, two global lint errors and build-size advisory above. No backend, AWS, DynamoDB, deployment, commit or push. Stopped for review.
