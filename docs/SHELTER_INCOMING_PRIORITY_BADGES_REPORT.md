# Shelter incoming delivery requirement priority badges

Implemented in the existing incoming-deliveries workspace, currently routed at `/shelter/deliveries`. Routing is unchanged.

## Implementation

- Each compact card header now has separate requirement-priority and delivery-status badges. Critical uses red, High amber, Normal blue, and unavailable priority neutral. Existing delivery status values and semantic colors are preserved.
- Reuses the existing authenticated `GET /requirements/{id}` RTK Query endpoint, using each delivery's exact `requirementId`. No matching by category, shelter, quantity, state or discrepancy.
- Before requesting, the active shelter manager's organization must match the delivery shelter. Before showing priority, the validated response must match the requirement ID, shelter, category and unit. The existing backend additionally authorizes the campaign, active shelter and requirement ownership, returning 404 for another shelter's requirement.
- Missing/blank association, loading, absent/invalid priority, mismatched responses and failed/denied requests display `Priority unavailable`. Previous-association data is not reused. Strict API response validation remains intact.
- Requests are bounded to visible deliveries (existing result limit 25); concurrent shared requirement IDs are deduplicated by RTK Query. No requirement-list scans, new endpoints, API changes or backend changes.
- Card headers use compact columns with stacked badges; no added panels. Filters, tabs, cursors, location selection, navigation, partial/zero receipts and discrepancy handling are preserved.

## Verification

- Frontend typecheck: passed.
- Focused tests: **97 passed, 0 failed** across incoming priority (35), compact incoming cards (21), and shelter workspace (41).
- Coverage includes all three priorities across all six delivery states, exact-ID association for multiple requirements sharing shelter/category, shared-ID deduplication, missing association, missing/invalid priority, mismatched ID/shelter/category, pending lookup, changed association and HTTP 403/404/503. Denied-resource lookup preserves a still-authorized session.
- Existing keyboard-navigation test now permits only the newly required exact-ID requirement reads; its assertions against delivery refetches and writes remain. No unrelated assertions were removed.
- Targeted lint: passed. Full frontend lint: the same two pre-existing `react-refresh/only-export-components` errors in `RecordDetails.tsx:3` and `DeliverySummary.tsx:13`; no new errors.
- Production build: passed, with the existing large-chunk warning.
- Synthetic browser verification: passed at **375, 390, 640, 768, 1024, 1280, 1440 and 1920 px**, plus unavailable-priority rendering. All eleven synthetic cards retain separate badges; no horizontal overflow or clipped badges. Header heights remain 52–71.5 px. Screenshots and results are in `docs/shelter-incoming-priority-browser/`; test results are in `docs/shelter-incoming-priority-tests.json`.
- Whitespace checks: passed for affected tracked and newly created text files.

No deployment, commit, push, live service access or deployed-data changes were performed. Unrelated local work is preserved.
