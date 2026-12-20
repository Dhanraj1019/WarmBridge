# Map removal checklist

- [x] Inspect repository and working tree.
- [x] Inspect existing map deletion effects.
- [x] Audit all remaining Leaflet imports.
- [x] Audit React Leaflet imports.
- [x] Audit direct OpenStreetMap requests.
- [x] Audit old Nominatim frontend integrations.
- [x] Remove obsolete dependencies.
- [x] Clean all affected role pages.
- [x] Remove empty map containers.
- [x] Preserve location information.
- [x] Preserve Haversine calculations.
- [x] Preserve external navigation.
- [x] Preserve Mapbox environment configuration.
- [x] Preserve Mapbox package if installed.
- [x] Run all frontend tests.
- [x] Run typecheck and lint.
- [x] Run production build.
- [x] Verify all five role workspaces.
- [x] Update documentation.
- [x] Produce final report.

All listed inspections, implementation steps and command executions are complete. Verification is not globally green: the full frontend suite retains 11 baseline failures, and lint retains two unchanged errors. Both are documented in [the report](MAP_REMOVAL_MILESTONE.md); no new failure names were introduced. Typecheck, build, 46 geographical tests, eight new rendering tests and 109 browser checks pass. The deleted directory stays absent; Mapbox implementation remains deferred.
