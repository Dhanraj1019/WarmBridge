# Milestone 13.2A implementation checklist

- [x] Review architecture and existing map functionality.
- [x] Audit all Leaflet and OpenStreetMap dependencies.
- [x] Identify every route using maps.
- [x] Capture baseline test results and representative screenshots.
- [x] Review existing location privacy policies.
- [x] Remove legacy Leaflet rendering implementation.
- [x] Configure Mapbox GL JS.
- [x] Implement reusable Mapbox components.
- [x] Implement private schematic map fallback.
- [x] Migrate administrator maps.
- [x] Migrate donor maps.
- [x] Migrate collection centre maps.
- [x] Migrate shelter maps.
- [x] Migrate volunteer maps.
- [x] Verify delivery connection selection.
- [x] Verify map opening and closing.
- [x] Verify missing-coordinate handling.
- [x] Verify synthetic location restrictions.
- [x] Verify external navigation behavior.
- [x] Remove remaining obsolete dependencies and styles.
- [ ] Complete automated regression testing with a globally green result (all commands executed; blocked by 11 baseline frontend failures and two pre-existing lint errors).
- [x] Complete responsive browser testing.
- [x] Update architectural documentation.
- [x] Produce final implementation report.

Evidence and limitations: [milestone report](MAPBOX_MIGRATION_MILESTONE.md).

Verification: 108/108 map/configuration/geometry/privacy integration tests pass, including 63 new Mapbox tests. Full frontend: 421/432 pass, with 11 baseline failures and no new failure names. Backend: 605/605 pass; both typechecks and production build pass. Lint retains two pre-existing errors. All 554 fixture-backed responsive/privacy/layout browser checks and two live-provider smoke tests passed. The report and screenshot index are complete; the repository-wide green gate remains explicitly unmet.
