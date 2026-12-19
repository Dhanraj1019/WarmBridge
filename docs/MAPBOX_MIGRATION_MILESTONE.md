# Milestone 13.2A - Mapbox migration

## Status and scope

The shared map renderer has been migrated across every existing map-bearing workspace. Mapbox GL JS replaces the Leaflet/React Leaflet renderer and direct OpenStreetMap tile configuration. Protected scopes use a local SVG schematic. No business endpoint, contract, stored coordinate, backend source, infrastructure, authentication rule or role-page implementation was changed.

Implementation checklist: [MAPBOX_MIGRATION_TODO.md](MAPBOX_MIGRATION_TODO.md). Machine-readable results and baseline comparisons: [verification evidence](../Frontend/docs/mapbox-migration/verification.json). No deployment, commit, push, live AWS write or Milestone 13.2B work was performed.

Implementation and scoped map verification are complete. The repository-wide green acceptance gate is **not met**: the full frontend run retains 11 baseline test failures, and lint retains two pre-existing errors. There are no new frontend test failures. Backend tests, both typechecks, production build and map browser checks pass.

## Architecture and decisions

```mermaid
flowchart TD
  A[Existing authorized DTOs and role layouts] --> B[MapPanel: explicit opening and raw-snapshot policy]
  B -->|Closed or no valid coordinates| C[No provider initialization; authorized details remain]
  B -->|Protected, unknown or mixed| D[Local SVG schematic and existing address lists]
  B -->|Approved public directory or exact Jaipur scope| E[Validate public browser configuration]
  E -->|Missing or invalid| D
  E -->|Valid| F[Lazy MapboxCanvas: markers and GeoJSON connections]
  F -->|Provider or WebGL failure| D
```

- MapPanel retains opening, scope, selected information, addresses, actions, lists and error composition. MapCanvas gates the provider import; initially protected scopes never import the SDK or its stylesheet.
- MapboxCanvas owns one map per open approved panel. It uses the fixed light-v11 style, C circles/S squares, accessible DOM marker buttons and text-only popup DOM. It never inserts user-controlled HTML.
- GeoJSON LineString features retain delivery IDs, supported states and selection. Separate normal/selected state layers preserve colors, dashes and selected emphasis. Pixel offsets and hit testing allow overlapping deliveries to remain independently selectable. Existing record/marker selectors stay synchronized.
- Every raw location snapshot and connection endpoint is checked before marker deduplication. A keyed permission/geography boundary removes an external instance before protected data can reach its viewport. Late events are ignored and listeners, markers, observers, scheduled frames and the map are disposed.
- After permission checks, the geographical key ignores repeated approved snapshots and ordinary delivery/selection changes. New records at existing endpoints update GeoJSON instead of starting another billable map instance. Browser-tab hiding disposes provider instances; returning can create another load. Application-panel resizing skips hidden ancestors and refits on restoration.
- Responsive map viewports are 320px below 640px and 400px above. Closed maps initialize no provider and reserve no canvas or empty map column. Existing authorized information/list fallbacks remain available. Maps stay secondary to operational workflows.
- The private SVG is explicitly schematic. Its relative display positions are never stored, used as geographic coordinates, passed to a provider, used for distance or sent to navigation. Coincident points and overlapping connections remain selectable. Selectors sit below the diagram so they cannot cover markers.

## Coordinates and preserved behavior

DynamoDB/API coordinates remain authoritative and unchanged. The existing paired-coordinate validator still treats finite latitude -90..90 and longitude -180..180 as valid, including zero. Mapbox conversion is explicitly [longitude, latitude]. Invalid/missing pairs do not become invented points. Valid polar latitudes outside the street projection use a local schematic.

Haversine distance, null unknown distances, deterministic matching, all accounting and all lifecycle transitions are unchanged. VERIFIED still records actual receipt, including partial and zero receipt; discrepancy status is separate. No Mapbox geocoding, autocomplete, directions, matrix, tracking, GPS, routing, WebSockets or organization/user management was added. The volunteer overview history section remains absent.

## Configuration and token handling

The existing ignored Frontend/.env.local is reused without modification. VITE_MAPBOX_ACCESS_TOKEN contains the configured public browser token; no token value is included here. Frontend/.env.example contains only an empty placeholder. The isolated local browser-profile directory is ignored and removed after verification.

The client accepts only public pk. token syntax; missing/malformed configuration falls back locally. Vite rejects secret sk. configuration before it can be inlined into browser assets, with a generic error that does not echo the value. An actual negative build-configuration check confirms that rejection. Provider HTTP/style errors and unsupported/failed WebGL use a generic message, schematic and authorized details; provider URLs/errors are not exposed in the UI.

The token is public browser configuration, not a backend credential. Changing it requires restarting Vite or rebuilding the frontend. No backend Mapbox token or endpoint is needed. The obsolete public/map-config.json is removed; no alternate external basemap provider remains.

## Privacy model

| Scope/state | Rendering and provider behavior |
| --- | --- |
| Closed map | No SDK initialization, map resources or reserved viewport. |
| No valid coordinates | Authorized address/details fallback; no manufactured coordinates. |
| Protected, unknown, mixed or contradictory repeated snapshots | Local SVG/address view; no Mapbox instance, styles, tiles, sprites, glyphs or telemetry initialization. |
| Existing explicit public-centre directory | Mapbox only after opening and valid public configuration; shelters/connections cannot inherit that opt-in. |
| Exact approved Jaipur demonstration | Mapbox only for the existing winter-demo-2026 campaign, approved organization IDs/types and exact coordinates, with every connection endpoint validated. |
| Approved-to-protected transition | Old instance is removed; protected coordinates are rendered locally and never applied to the old provider. |
| Approved provider failure | Local fallback and existing actions remain available. |

The exact policy remains unchanged in basemap-policy.ts. It approves centre-a/CENTRE at 26.9124,75.7873 and shelter-a/SHELTER at 26.9304,75.8073 only in winter-demo-2026. Names, valid coordinates, public tokens and administrator roles do not independently grant approval. Existing server authorization remains authoritative.

Google Maps links remain explicit user actions for eligible authorized real destinations. Synthetic directions remain disabled. No shelter visibility was added to donor or unclaimed volunteer DTOs. Mapbox branding and required OpenStreetMap data attribution remain visible on provider maps.

## Routes audited and migrated

| Workspace | Existing map-bearing routes/compositions | Status |
| --- | --- | --- |
| Administrator | /admin/allocations organization map, proposal review and confirmed connections; /admin/deliveries/:id | Migrated through the shared renderer; planner, confirmation and supply/demand layouts retained. |
| Donor | /donor/collection-centres; public /collection-centres | Migrated; public centres only, existing selection/donation/directions remain. |
| Collection centre | /centre, /centre/deliveries, /centre/deliveries/:id | Migrated; scoped outgoing/pickup behavior unchanged. |
| Shelter | /shelter, /shelter/deliveries, /shelter/deliveries/:id | Migrated; verification, partial/zero receipt and discrepancy presentation unchanged. |
| Volunteer | /volunteer, /volunteer/deliveries, authorized /volunteer/deliveries/:id | Migrated; claims/releases/arrival navigation unchanged. Available tasks stay minimized and have no destination map. |

Router inspection confirmed /shelter/incoming and /donor/collection-centers are not configured; the existing canonical routes above remain. /admin and /donor currently have no map; none was added. No aliases or global navigation changes were introduced.

## Dependencies and files

Added mapbox-gl **3.37.0** and development-only @types/geojson **7946.0.16**. Removed leaflet **1.9.4**, react-leaflet **5.0.0**, @types/leaflet **1.9.21** and the unused React Leaflet core dependency from the lockfile. No extra React map wrapper was added.

Production changes:

- Frontend/src/features/maps/MapCanvas.tsx: lazy provider/schematic and visibility boundary.
- New MapboxCanvas.tsx: SDK lifecycle, markers, safe popups and GeoJSON layers.
- New PrivateLocationView.tsx and geometry.ts: local schematic and coordinate/feature helpers.
- MapPanel.tsx, config.ts, map.css and styles.ts: privacy/configuration composition and provider-specific styling.
- Frontend/src/features/allocations/allocations.css: map viewport height only, matching the compact responsive dimensions.
- Frontend/vite.config.ts: pre-bundle secret-token rejection.
- Frontend/package.json/package-lock.json, .env.example and .gitignore.
- Removed Frontend/public/map-config.json.

Verification changes include new tests/mapbox.test.tsx; updated maps and existing role workspace tests; vitest.config.ts with a fake token; browser harnesses/configuration, token-redacting Mapbox interception, actual SDK observation, responsive/selection/live checks; and evidence in Frontend/docs/mapbox-migration. Current responsive scripts use Mapbox; historical before-capture scripts retain their earlier selectors solely as capture provenance.

Documentation updated: FRONTEND_TECH_STACK.md, SYSTEM_ARCHITECTURE.md, the current Jaipur operator guide and a supersession pointer in MAPS_LOCATION_MILESTONE.md. Historical milestone records remain intact. [Source comparison](../Frontend/docs/mapbox-migration/scope-verification.json) records unchanged backend, API/contracts, Haversine/location/privacy helpers, role pages, router and .env.local. Existing unrelated staged work was preserved.

## Automated verification

| Check | Final result |
| --- | --- |
| Full frontend suite | **421 passed / 11 failed / 432 total**; every remaining failure existed in the fresh baseline. |
| New Mapbox suite | **63/63 passed** in the final full run. |
| Mapbox, shared maps and policy suites combined | **108/108 passed**. |
| Existing centre, shelter, donor, volunteer and allocation suites | All passed in the final full run. |
| Backend baseline and final suites | **605/605 passed** in each run. |
| Frontend and backend typechecks | Passed. |
| Frontend production build | Passed; existing large-chunk warning remains, including the lazy SDK chunk (approximately 537 kB gzip). |
| Frontend lint | Two pre-existing react-refresh/only-export-components errors: RecordDetails.tsx:3 and DeliverySummary.tsx:13. No new lint errors. |
| Secret-token configuration rejection | Passed: fake secret configuration rejected before bundling; normal public-token build succeeds. |
| Runtime artifact/dependency audit | Passed: no old map-config.json, Leaflet packages or browser-harness code in production assets. |
| Token hygiene and scope checks | Passed: existing .env.local unchanged; no configured token in source, tests, documentation or UTF-8/UTF-16 evidence logs. |

[Exact baseline/final failure comparison](../Frontend/docs/mapbox-migration/test-comparison.json), [production artifact audit](../Frontend/docs/mapbox-migration/artifact-audit.json), [token hygiene](../Frontend/docs/mapbox-migration/token-hygiene.json). Sixteen baseline failures now pass; fifteen were obsolete map integration assertions, while one unchanged centre reference-lookup test also passed in the final run. No unrelated production behavior was changed to improve these counts.

The full frontend baseline was captured before replacement: **342 passed, 27 failed, 369 total**. All remaining failures must be compared by exact test name with that fresh baseline; none may be silently called a migration success. Raw results, focused checks and failure comparisons are retained in the evidence directory.

Commands used are the existing package scripts: frontend npm test -- --maxWorkers=1, npm run typecheck, npm run lint, npm run build; backend npm test -- --maxWorkers=1 and npm run typecheck. Git diff/whitespace and runtime dependency audits are separate evidence. The expected secret-token guard failure is a deliberate negative configuration test, not a failed normal production build.

## Browser verification and screenshots

**554 fixture-backed browser/layout checks passed**: 166 primary matrix checks, 22 focused privacy checks, 44 centre, 44 shelter, 24 donor, 72 volunteer and 182 allocation checks. Additional focused interaction evidence verifies real canvas clicks, overlapping connection selection, marker/list synchronization, application-tab reuse, cleanup/reopening and responsive heights. Protected-scope checks recorded zero provider requests.

Two separate live-provider smoke tests also passed using the existing public token: one synthetic public donor centre and one authorized synthetic Jaipur volunteer connection. Both rendered actual street maps and attribution without reported runtime/provider failures. These two smoke tests made normal Mapbox requests; they did not call AWS or mutate records. See [donor live results](../Frontend/docs/mapbox-migration/live-smoke-donor.json), [volunteer live results](../Frontend/docs/mapbox-migration/live-smoke-volunteer.json) and [interaction results](../Frontend/docs/mapbox-migration/selection/results.json).

The main matrix uses real Chrome, the production role pages, real Mapbox GL JS/WebGL and a visibly labelled local style fixture. Synthetic auth/API responses are read-only. Every HTTPS request is intercepted; no paid provider or AWS call is needed for automated checks. A test-only observer records actual SDK instances/features and is absent from production output. Production uses the default SDK entrypoint; the live smoke tests additionally verify that entrypoint with the configured token.

The checks cover all eight requested widths: **375, 390, 640, 768, 1024, 1280, 1440 and 1920px**. They inspect maps closed/open, public and all five role views, lists/details, proposals, history/partial/zero receipt, multiple/overlapping connections, selection, missing/zero/identical coordinates, private/mixed/wrong-campaign scopes, provider failure and privacy transitions. Actual canvas clicks verify line-to-record selection; existing controls verify record-to-line and marker selection. Before capture provenance is explained separately because the initial administrator open action targeted an inactive tab; existing approved proposal-map screenshots supply the visible pre-migration administrator reference.

[Before/after screenshot index](../Frontend/docs/mapbox-migration/screenshots.md). Live street-map evidence: [desktop](../Frontend/docs/mapbox-migration/live-mapbox-volunteer-1440.png) and [mobile](../Frontend/docs/mapbox-migration/live-mapbox-volunteer-375.png). No tokens appear in screenshots or reports.

## Usage, costs and retained operator tooling

Mapbox billing is separate from AWS credits. Lazy opening and instance reuse reduce loads; they do not guarantee zero cost. Closing/reopening or returning from a hidden browser tab can start another map load. Optional performance metrics are disabled; ordinary required SDK session/billing requests remain for approved maps. Protected scopes never initialize that SDK activity.

The installed PWA plugin is still unconfigured. No custom offline cache, prefetch or permanent caching of provider styles/tiles/glyphs was added; normal SDK/browser behavior is retained. The old direct OSM runtime tile configuration is gone.

The existing Backend/scripts/location-geocoding.ts Nominatim suggestion workflow remains intentionally unchanged. It is operator-only, requires explicit genuine public-address approval and review, and is not used by the frontend. Manual coordinate configuration and DynamoDB records were not altered or exercised. Future organization management, address autocomplete and permanent geocoding require a separate approved milestone and privacy/terms review; no such feature was started here.

## Remaining limitations and acceptance gate

The full frontend suite still fails on 11 previously failing cases: shelter actual-receipt flows (two), administrator discrepancy filtering, detail retry, inventory presentation, pledge review, public-directory labels, administrator history, volunteer available tasks and shelter requirement flows (two). Exact names are retained in the baseline comparison. Lint remains blocked by the two unchanged shared-component export errors listed above. These failures prevent claiming the requested global all-green acceptance criterion; fixing their unrelated workflows is outside this map migration.

The large SDK bundle remains lazy-loaded and is not fetched for initially protected scopes. An existing asynchronous donor-form selected-value reset was reproduced in both baseline and migration browser harnesses; selected centre details remain present, and donor form production code was not changed.

Browser evidence is Chrome viewport emulation, not physical-device certification or a live AWS end-to-end mutation test. Missing legacy quantities and distances remain unavailable instead of inferred. Coincident organizations can occupy the same geographic point; the existing named selectors remain the independent accessible alternative. Private schematics intentionally do not depict streets, travel times or live positions.

## Manual verification checklist

- [ ] Open each canonical role map route listed above; verify existing scope, quantities, volunteer references, statuses and details actions.
- [ ] Confirm a closed map leaves no viewport or provider network requests. Open only an approved synthetic/public scope and check Mapbox streets, C/S markers, zoom, attribution and branding.
- [ ] Test marker/list selection, overlapping deliveries, selected line emphasis, resizing and application tabs without duplicate instances or lost selection.
- [ ] Check the private/unknown/mixed and approved-to-private cases in DevTools: no protected Mapbox instance, style/tile/glyph/sprite/session request or viewport disclosure.
- [ ] Confirm missing/invalid/polar coordinates use the appropriate fallback, and zero/single/identical points remain valid.
- [ ] Exercise missing/malformed public configuration, provider 401/network/style failure and unsupported WebGL locally; details and operational actions must remain accessible. A secret token must be rejected before bundling; never paste a real secret into this browser setup.
- [ ] Confirm synthetic directions are disabled and eligible real directions still open only after an explicit click.
- [ ] Check allocation preview/confirmation, donation navigation, claim/release, pickup, arrival, shelter actual receipt and discrepancy review using the existing approved workflows; do not mutate live records merely for this visual check.
- [ ] Inspect partial and zero receipts without treating missing items as fulfilled. Confirm volunteer overview history remains removed.
- [ ] Review all eight widths, long labels, closed-map spacing and failure states on target browsers/devices.
- [ ] Review the documented pre-existing test/lint failures before declaring the repository globally green.

**Backend redeployment is not required.** This milestone changes frontend rendering/configuration only. Frontend publication remains a separate manual decision; nothing was deployed.

## Official implementation references

[Mapbox GL JS guide](https://docs.mapbox.com/mapbox-gl-js/), [Map lifecycle/options](https://docs.mapbox.com/mapbox-gl-js/api/map/), [markers and safe popup DOM](https://docs.mapbox.com/mapbox-gl-js/api/markers/), [GeoJSON sources and line layers](https://docs.mapbox.com/mapbox-gl-js/guides/styles/work-with-layers/). No road-routing or geocoding API is used.
