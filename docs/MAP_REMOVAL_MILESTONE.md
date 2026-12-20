# Map removal cleanup milestone

## Initial repository audit

The initial working tree contained exactly the user's 18 unstaged deletions in Frontend/src/features/maps. Those deletions were preserved; the directory was never recreated. Git status, source hashes and environment-file hash were captured before implementation in [initial status](../Frontend/docs/map-removal/initial-status.txt) and [baseline hashes](../Frontend/docs/map-removal/baseline-hashes.json). No other user edits were present.

The deleted directory contained the previous Mapbox migration as well as provider-independent location schemas, organization API access and navigation utilities. Therefore its removal broke imports in allocation/donation/delivery contracts, all map-bearing role compositions, the public centre directory and renderer tests. The complete frontend source, role pages, styles, tests, assets, package manifest and lockfile were audited. Leaflet, React Leaflet, their core and Leaflet typings were already absent. mapbox-gl 3.37.0 was installed. No active frontend Nominatim integration was found.

## Files removed and modified

The user's 18 directory deletions remain. Additional production removals: CentreConnectionMap.tsx, ShelterConnectionMap.tsx and VolunteerConnectionMap.tsx. Renderer-only unit tests, provider-specific browser helpers/fixtures, old map checks and obsolete map CSS were removed or replaced. Historical reports/screenshots remain unchanged.

Modified production files are the five role map consumers, allocation history/planner, public/donor collection-centre pages, shared dashboard/delivery compositions, contract import paths, role/shared CSS, Vite configuration, Vitest environment and dependency manifests. New provider-independent files live under features/locations (location.ts, api.ts, Directions.tsx, LocationDetails.tsx, OrganizationDirectory.tsx), features/deliveries (DeliveryLocations.tsx, RoleDeliveryOverview.tsx), allocations/ProposalLocations.tsx and the three role DeliveryLocations.tsx components.

The environment loader now reads only the three existing active API/Cognito settings, retaining identical validation while excluding the unused public map token from emitted assets. No environment-file value changed. [Exact file inventory](../Frontend/docs/map-removal/files-changed.json) lists all deletions, modifications and new test/browser files.

## Dependencies and environment

No Leaflet packages needed uninstalling because they were already absent. Removed the now-unused direct development dependency @types/geojson 7946.0.16 with npm uninstall --save-dev --offline --ignore-scripts --no-audit --no-fund; the manifest and lockfile changed consistently. mapbox-gl remains pinned to 3.37.0, intentionally unused and excluded from production output. No mapping package was installed.

The existing .env.local and VITE_MAPBOX_ACCESS_TOKEN were preserved byte for byte. Git still ignores .env.local. The token is not read by production map code, printed, committed or included in this report. The obsolete map-specific Vite token-loading guard and fake Vitest map token were removed with the renderer integration; fresh Mapbox configuration/validation will belong to the separate approved implementation.

## Preserved business functionality and Haversine verification

Allocation preview/confirmation, accounting, delivery transitions, receipt/discrepancy handling, donation links, inventory, requirements, filtering, pagination and existing routes remain. Role location selectors now select structured text details and retain their existing delivery ordering; card buttons say Select for locations. No obsolete map-only event handler or viewport remains. Administrator history retains its accounting/location/volunteer details and cancellation/review actions. Public and donor centre directories retain addresses, pagination and donation navigation. Overview summary fetches and organization-name queries remain.

The provider-independent location schema, paired coordinate checks, inclusive latitude/longitude validation, finite/zero handling, Google destination construction and distance formatting were moved to features/locations. The only removed type was the renderer-only MapLocation discriminator. DTO fields and validation behavior are unchanged; imports now target locations/location. Organization fetching keeps its endpoint, validation, tags, cache lifetime and request bounds; the internal injected API variable was renamed from mapsApi to organizationsApi.

Backend source, organization records, authoritative coordinates, provisioning scripts, contracts, Haversine implementation and allocation algorithm were not changed. Existing geographical tests were executed to verify zero/unknown distance, nearest known preference, stable ID ordering and unchanged location accounting. **46/46 existing geographical business tests passed**: allocation-planner.test.ts and maps-location.test.ts. [Results](../Frontend/docs/map-removal/geographical-business-tests.json) and [unchanged-backend/environment verification](../Frontend/docs/map-removal/scope-verification.json).

## Location privacy and external navigation

Text components consume only snapshots returned by the existing authorized DTOs. No new endpoint or disclosure rule was introduced. Missing unauthorized snapshots produce references or an unavailable-details message rather than a lookup for hidden addresses. The available-task DTO remains minimized. Existing release/cache invalidation coverage verifies restricted details disappear after release. Backend authorization and campaign isolation remain unchanged.

Google Maps destinations remain explicit external links, using validated coordinates or an explicitly public centre address. The original synthetic/demo detection and overlong URL rejection remain; no automatic navigation or paid Google API was added. Synthetic locations show a warning and no directions link. No frontend SDK, provider, geocoder or map tile request replaces the removed maps. Old external-basemap permission code was deleted because there is no provider renderer; its negative disclosure checks are replaced with source, browser and authorization checks. Backend privacy and operator-only Nominatim tools are unchanged.

## Tests and build

| Verification | Result |
| --- | --- |
| Full frontend tests | **327 passed / 11 failed / 338 total**. All 11 failures also occur in the previous completed migration baseline; no new failure names. |
| All four refined role suites plus retained location contracts/new rendering tests | **137/137 passed** in the full run. The five roles are additionally exercised by authorization tests and browser checks. |
| New provider-free rendering tests | **8/8 passed**. |
| Frontend typecheck | Passed. |
| Frontend lint | Two unchanged react-refresh/only-export-components errors in RecordDetails.tsx:3 and DeliverySummary.tsx:13. |
| Frontend production build | Passed; existing main-bundle size warning remains. No map renderer chunk, map styles or marker assets in output. |
| Existing backend geography tests | **46/46 passed**; no backend file changed. |
| git diff --check | Passed. |

Commands: npm.cmd run typecheck; npm.cmd run lint; npm.cmd run test -- --maxWorkers=1; npm.cmd run build; git diff --check. npm scripts ran in Frontend; geography tests used the existing Backend test script with the two named files. Full-suite test-count changes reflect intentional renderer-test removal, not deleted business regression suites. [Exact baseline comparison](../Frontend/docs/map-removal/test-comparison.json) and [artifact audit](../Frontend/docs/map-removal/artifact-audit.json).

Renderer-only configuration, styles, GeoJSON, SDK lifecycle and basemap initialization suites were removed with the intentionally removed implementation. Coordinate, DTO, navigation and real delivery disclosure/cache tests were preserved in location-contracts.test.tsx. Existing role selection/privacy cases were rewritten to verify text locations and absence of provider elements; donation, inventory, allocation, quantity, receipt, authorization and delivery regression cases were retained. New location-rendering tests cover zero coordinates, missing coordinates/authorized snapshots, public address directions, synthetic restrictions, read-only distance display and absent renderer imports/containers.

## Actual browser verification

**109 actual Chrome checks passed** at widths 375, 390, 640, 768, 1024, 1280, 1440 and 1920px: centre 23, shelter 23, volunteer 23, donor 16 and administrator allocations 24. They cover overview/delivery pages, donor centre/donation pages, all three allocation tabs, missing/private/mixed/long/empty/error/loading cases. Assertions verify accessibility of page headings, no horizontal overflow, no canvas/map containers or map controls, no empty sections, no synthetic directions and **zero external requests**.

[Browser evidence and screenshots](../Frontend/docs/map-removal/screenshots.md). Mobile centre deliveries and desktop administrator confirmed allocations were also visually inspected. The existing donor navigation harness confirms selected-centre details reach the donation form; its pre-existing visible-select reset reproduces in both directory-navigation and unchanged-form-baseline modes.

Read-only synthetic fixtures exercise the real application pages with mock authentication/API responses. HTTPS interception blocks and records any external request; screenshots and reports contain no token values. Former map renderer/hit-test/style-observer/browser helpers and obsolete before-capture scripts were removed. The existing five role entry scripts now use provider-free responsive checks. Donation-navigation checks remain separate. Historical screenshot/test reports from earlier milestones are preserved.

## Known limitations and readiness

The repository is **not globally green**: the 11 prior frontend failures cover two receipt workflows, discrepancy filtering, available-task/admin history presentation, public-directory labels, pledge review, detail retry, inventory styling and two shelter requirement workflows. Exact names are recorded in the comparison. The two pre-existing lint export errors remain outside this cleanup. No business assertions were relaxed to hide them.

Browser checks use Chrome viewport emulation and read-only fixtures, not physical-device certification, live AWS end-to-end writes or every detail route in a browser. Existing unit/integration tests cover delivery transitions, receipt accounting, role authorization and release/cache invalidation. Initial cleanup runs exposed obsolete map assertions and shared CSS; these were corrected and the final checks rerun. The new baseline contains fewer tests because renderer-specific tests were removed as explicitly requested. The old basemap policy no longer has a renderer to govern; protected/no-provider behavior is instead verified directly.

This milestone intentionally provides text locations only. No Mapbox renderer, map configuration, marker, line, geocoding, autocomplete or new navigation service was implemented. The preserved package, coordinates, schemas and API data are available for a fresh, separately approved Mapbox milestone. No backend redeployment is required. No AWS resources/records were modified, and nothing was deployed, committed or pushed.

[Mandatory checklist](MAP_REMOVAL_TODO.md) - [machine-readable verification](../Frontend/docs/map-removal/verification.json).
