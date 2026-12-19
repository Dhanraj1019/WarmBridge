# Mapbox migration verification evidence

- [Milestone report](../../../docs/MAPBOX_MIGRATION_MILESTONE.md): implementation, privacy, routes, limitations and manual checks.
- [Verification summary](verification.json): final command outcomes and browser counts.
- [Exact frontend baseline comparison](test-comparison.json): no new failure names; 11 baseline failures remain.
- [Before/after screenshots](screenshots.md): provenance and all requested widths.
- [Primary browser matrix](after/responsive-checks.json) and [privacy checks](privacy-final/responsive-checks.json).
- [Actual canvas/list selection](selection/results.json), [centre interactions](centre-interactions/interaction-results.json), [shelter interactions](shelter-interactions/interaction-results.json) and [donor interactions](donor-map/map-interaction-results.json).
- [Live donor smoke](live-smoke-donor.json) and [live volunteer smoke](live-smoke-volunteer.json): actual provider, approved synthetic locations, redacted request paths.
- [Source scope](scope-verification.json), [artifact audit](artifact-audit.json) and [token hygiene](token-hygiene.json).

Raw test JSON and command logs are retained alongside the summaries. Earlier first/focused/intermediate captures document development; final outcomes are in verification.json and frontend-tests.json. Browser fixture runs use real SDK/WebGL with intercepted local styles; the two live smoke runs use real provider resources. Backend resources were not changed. Repository-wide tests/lint are not all green for the baseline reasons documented in the report.
