# Milestone 13 — Maps, geocoding and delivery connections

> Historical implementation record. Milestone 13.2A replaces the Leaflet renderer and runtime OSM configuration with Mapbox GL JS plus local privacy-safe schematics. Existing backend/location contracts and operator tooling remain. See [the current migration report](MAPBOX_MIGRATION_MILESTONE.md).


## 1. Implementation summary

Added interactive Leaflet maps to the existing collection-centre directory, administrator allocation workspace, volunteer dashboard and authorized delivery details/lists. Maps display authoritative organizations, proposals and individual delivery records. Existing account, allocation, pickup, arrival, receipt, discrepancy, write-off, inventory and requirement transactions remain unchanged. No live organization coordinates were modified, no geocoding request was made, and nothing was deployed, committed or pushed.

Reviewed the six authoritative specifications, all five preceding milestone reports, existing operator provisioning, schemas/repositories, routes, UI, dependencies and regression tests. Measured baseline before implementation: **564 backend tests / 10 files and 198 frontend tests / 7 files**, all passing. The local baseline was clean. A genuine implementation gap was found: `/organizations` was documented but had no handler/route; M13 implements that existing contract rather than introducing a separate map API.

## 2. Final architecture

React Leaflet renders existing organization coordinates and Leaflet Polylines. Public collection-centre maps may request OSM raster tiles after the user opens a map. Operational maps containing shelters default to local markers/connections without external tiles. The approved Jaipur synthetic scope described in section 25 may now request a basemap; all other shelter scopes retain private rendering and full textual alternatives.

Nominatim is restricted to an explicit operator command for occasional genuine public-address suggestions. Operators review suggestions before a separate coordinate-save command. AWS remains the entire application backend. Existing Haversine distances are displayed as straight-line distances; no network calls were introduced into the pure planner. Continuous GPS, moving volunteer markers, tracking histories, WebSockets, Socket.IO, internal routing/ETA and Milestone 13.1 remain deferred.

## 3. Dependencies and production assets

Installed only `leaflet@1.9.4`, `react-leaflet@5.0.0` and development dependency `@types/leaflet@1.9.21`, pinned in the frontend lockfile. The installed React Leaflet peer requirements are React/React DOM `^19.0.0` and Leaflet `^1.9.0`, compatible with the existing React 19.3.1 project. Stable-version and setup references: [Leaflet versions](https://leafletjs.com/reference-versions.html), [React Leaflet installation](https://react-leaflet.js.org/docs/start-installation/).

Leaflet CSS is imported by the lazy MapCanvas component and emitted as a separate production CSS asset. MapCanvas also builds as a separate JavaScript chunk. Markers use source-owned `DivIcon` C circles and S squares, so they require no externally hosted marker PNGs or fragile Vite asset-path patching. They have 44px targets, labels and selection outlines. Map instances remain mounted during normal selection; individual line layers refresh when immutable state/style classes change. ResizeObserver and window-resize listeners refit bounds and are disposed on unmount.

## 4. OpenStreetMap provider configuration

Public map configuration lives in `Frontend/public/map-config.json` and is copied to `dist/map-config.json`. It specifies an HTTPS `{z}/{x}/{y}` tile URL, attribution text and HTTPS attribution link. Operators may replace this static runtime file through the existing hosting process without changing application code. An alternative provider requires a terms/privacy/cost review; no paid provider is enabled. Invalid or unavailable configuration falls back to address/marker information, not another undisclosed provider.

The default is `https://tile.openstreetmap.org/{z}/{x}/{y}.png`, with visible OpenStreetMap attribution. Browser identification uses its normal User-Agent and an origin Referer (`strict-origin-when-cross-origin`). Normal browser HTTP caching is preserved. Hidden/collapsed maps request no tiles; background-tab tile layers are removed. `keepBuffer=0`, idle-only updates and no zoom-animation tile updates limit traffic. No offline cache, prefetch, bulk download or provider cache bypass was added. The installed PWA plugin remains unconfigured; it does not cache map tiles.

The [official tile policy](https://operations.osmfoundation.org/policies/tiles/) permits ordinary modest interactive use subject to attribution, identification and caching restrictions. Service is best-effort and can be blocked; it has no SLA. Public browser tests deliberately block real tiles. Publish an operator contact alongside the deployed site before public use and monitor demonstration traffic.

## 5. Nominatim integration and restrictions

`Backend/scripts/location-geocoding.ts` is used only by the local operator workflow. `NOMINATIM_URL` can select another approved HTTPS endpoint without software changes. Public Nominatim requests require `--geocode --public-address-approved`, a genuine operator contact URL and an output file. The application developer has explicitly selected this limited use; this is not a public geocoding/search proxy.

Use **one designated operator workstation and OS account for the application**. A cross-process lock and persistent request-start timestamp in the OS temporary directory `warmbridge-operator-geocoding` serialize requests across repository clones, at least 1,100ms apart. This is not a distributed rate limiter: do not run geocoding from other accounts/workstations or add runtime geocoding traffic. Reassess the provider before expanding that operating model.

Normalized address/provider results are cached; repeated identical queries do not request the provider again. Suggestions include validated coordinate pairs, display labels, attribution and an address fingerprint. Failures are not automatically retried, redirects are rejected and requests have a timeout/response-size bound. A leftover process lock requires operator review; there is no automatic lock deletion that could permit concurrent requests. Coordinates are never saved to DynamoDB by geocoding itself.

The [official Nominatim policy](https://operations.osmfoundation.org/policies/nominatim/) limits aggregate application traffic to one request per second, requires identification/attribution and prohibits autocomplete and systematic queries. Confidential information must not be submitted. Synthetic/demo/example addresses are rejected before network access. Restricted addresses require manually authorized coordinates; the public-address flag is an operator attestation, not automated proof that an address is public. There is no batch geocoding, reverse geocoding or geocoding on render.

## 6. Coordinate validation

Existing organization storage remains `CAMP#<campaignId>#ORG` / `<organizationId>` with optional latitude/longitude. Existing Zod validation already required a finite pair within latitude −90..90 and longitude −180..180; it is reused. Zero is valid. Missing coordinates stay absent. Frontend public and operational location DTOs now share equivalent strict paired validation. Invalid values never become map markers or fallback zero coordinates.

No location table/entity was added. Organization addresses/coordinates are projected into authorized responses at read time rather than copied into delivery storage. Existing organizations without coordinates remain usable through lists, pledge selection and physical delivery actions.

## 7. Manual demonstration-coordinate setup

The existing seed definitions contain `centre-a` and `shelter-a`, both explicitly synthetic. No `centre-b`/`shelter-b` is created or assumed. No live AWS inspection was performed; inspect actual records through the owner-run dry-run before choosing coordinates. Demo labels remain on names/addresses, markers and location lists. Demo locations never produce Google Maps directions.

From `Backend`, use an approved operator profile and actual current versions:

```powershell
$expectedAccountId = Read-Host 'Expected AWS account ID'
$organizationId = 'centre-a' # repeat separately for shelter-a, or another existing approved organization
$version = Read-Host 'Current organization version'
$latitude = Read-Host 'Reviewed illustrative latitude'
$longitude = Read-Host 'Reviewed illustrative longitude'

# Read-only dry-run: displays current/proposed coordinates and complete target.
npm.cmd exec -- tsx scripts/configure-location.ts --account-id $expectedAccountId --campaign winter-demo-2026 --organization $organizationId --expected-version $version --latitude $latitude --longitude $longitude

# Owner-run only after reviewing the dry-run. Requires the displayed typed phrase.
npm.cmd exec -- tsx scripts/configure-location.ts --account-id $expectedAccountId --campaign winter-demo-2026 --organization $organizationId --expected-version $version --latitude $latitude --longitude $longitude --apply
```

The new command reuses the existing seed workflow's AWS account/stack/region/campaign/table checks and standard credential chain. It checks active organization identity/version, displays the proposal, requires explicit confirmation, rereads target/organization and transactionally updates only latitude/longitude/version/updatedAt plus an immutable audit Put. A stale version or changed record aborts the whole transaction. Existing profiles, active flags, names, addresses, stock and delivery records are preserved.

Operator audits retain the existing AUDIT keys/discriminator and use IAM `actorId`, `actorRole=OPERATOR`, `action=ORGANIZATION_LOCATION_CONFIGURED`, request ID, original version and new coordinates/source metadata. OPERATOR is an audit classification, not a Cognito/application role. Runtime role authorization is unchanged. Existing seed exports were made reusable without changing provisioning behavior.

For a genuine, approved public organization address only:

```powershell
# Replace with an existing genuine PUBLIC organization; never geocode the synthetic seed addresses.
$organizationId = Read-Host 'Existing genuine public organization ID'
$version = Read-Host 'Current organization version'
$contactUrl = Read-Host 'Genuine HTTPS operator contact page'

# Explicit external request; suggestion-only, no AWS writes. Output file must not exist.
npm.cmd exec -- tsx scripts/configure-location.ts --account-id $expectedAccountId --campaign winter-demo-2026 --organization $organizationId --expected-version $version --geocode --public-address-approved --contact-url $contactUrl --output .cache-reviewed-location.json

# Review candidate labels/coordinates and attribution first. Candidate numbering starts at zero.
npm.cmd exec -- tsx scripts/configure-location.ts --account-id $expectedAccountId --campaign winter-demo-2026 --organization $organizationId --expected-version $version --reviewed-result .cache-reviewed-location.json --candidate 0
# Add --apply only after dry-run review; the same typed confirmation remains mandatory.
```

The reviewed result fingerprint must match the current organization address. Keep result files local and outside source control; `.cache-reviewed-location.json` contains approved public suggestion data, not credentials. The operator needs existing seed target-inspection permissions plus transaction-only UpdateItem on ORG and conditional PutItem on AUDIT. No runtime function receives organization-write permission. No command above was executed against AWS or Nominatim during implementation.

## 8. Donor collection-centre discovery

The existing public `/collection-centres` directory still returns only active public centre ID/name/address/optional coordinates. Its paginated donor page now synchronizes map-marker and list selection. Existing Donate here navigation passes the chosen centre to the unchanged pledge form. Maps are optional; missing coordinates preserve list selection. Google directions use validated coordinates or the approved public directory address. Demo locations disable directions and explicitly instruct the donor to confirm a genuine location. No donor device location is requested.

## 9. Administrator organization map

Implemented the documented ADMIN-only `GET /organizations` using OperationsFunction and the existing ORG partition query. It returns active campaign organizations with ID, name, publicAddress, type, active, version, updatedAt and optional paired coordinates. No storage keys, profiles or invented stock/requirement totals are exposed. Default 25/max 50 evaluated records, role/campaign checks and actor-bound opaque pagination remain. The allocation workspace shows page scope, C/S legend, selection, pagination and manual location refresh. Real/unapproved shelter viewports are not sent to third-party tiles; section 25 defines the synthetic demo exception.

## 10. Allocation proposals

`POST /allocations/generate` accepts optional `includeLocations:true`. Existing callers retain the former response shape by default. Explicit map requests decorate the existing pure planner output from its already-loaded authoritative organization snapshot, without additional repository requests or any planner changes. The confirmation DTO remains unchanged.

The proposal review shows source/destination, category/quantity, urgency, explanation and existing straight-line distance. The connection is labelled Proposed allocation connection and explicitly says stock is unreserved and no volunteer is assigned. Proposal maps are read-only; the existing individual confirmation dialog/transaction is the only allocation mutation. Unknown distance remains null/unavailable.

## 11. Confirmed delivery connections

Existing `/deliveries` and `/allocations` lists accept optional `includeLocations=true`. After normal role/campaign/resource filtering, one strongly consistent BatchGet resolves unique endpoints for the evaluated page (≤50 deliveries/≤100 organization keys). Missing/invalid organizations or unprocessed keys fail safely; there are no per-delivery endpoint reads, table scans or automatic unbounded retries. Ordinary list calls keep the old response shape and cursor scope. Location-mode cursors are separately scoped.

Each line retains its own delivery ID, state, quantities and volunteer reference. A synchronized delivery list can select every record, including records with identical endpoints. The selected connection is emphasized and brought to the top; no records/volunteers are merged. Existing state/category/centre/shelter filters and pagination bound the displayed scope. No totals are inferred from a partial page.

## 12. Volunteer maps and navigation

The dashboard shows a bounded page of the volunteer's own deliveries with manual/focus refresh. Assigned detail pages show authorized pickup/destination locations and a straight connection, plus explicit Google Maps directions actions. Unassigned available tasks retain the minimized DTO and expose no exact shelter coordinates/address. Successful release immediately replaces the cached detail with the committed response, removes that record from cached personal lists and invalidates delivery caches; restricted details disappear before refetch completes.

Google URLs use the documented `https://www.google.com/maps/dir/?api=1&destination=...&travelmode=driving` format. They contain only the permitted destination, never JWTs, identities or internal IDs. Navigation opens only on a user click; the adjacent text explains that the destination is shared with Google. Synthetic locations are suppressed. Missing private coordinates do not fall back to sending a restricted address. See [Google Maps URLs](https://developers.google.com/maps/documentation/urls/get-started). WarmBridge does not obtain location or road-routing data from Google.

## 13. Centre and shelter integration

Shared connection components appear on authorized outgoing/incoming pages and details. Existing independent exact pickup and shelter verification forms are preserved. Shelter views retain actual full/partial/zero receipt and discrepancy information. There is no map-derived fulfillment or distance-derived progress percentage. Managers still cannot read unrelated deliveries.

## 14. State behavior

| Existing state/action | Map behavior |
| --- | --- |
| AVAILABLE | Unassigned/dashed relationship only in an authorized scope; no volunteer claimed |
| ASSIGNED | Responsible volunteer reference; pickup pending |
| IN_TRANSIT | Highlighted active relationship and actual dispatched quantity; no position marker |
| AWAITING_VERIFICATION | Arrival submitted/dotted relationship; independent receipt still required |
| VERIFIED | Original dispatch and actual receipt remain distinct, with full/partial/zero and authorized discrepancy status |
| CANCELLED | Excluded from default connection map; available through explicit historical filters/details |
| Volunteer release | Refreshed unassigned state; previous assignment/location caches removed |

The legend states: **Delivery connection — not live tracking or a road route.** C circles and S squares distinguish endpoint types without color alone. State labels and list selection supplement line styles. No lifecycle state was added.

## 15. API/DTO changes

- `GET /organizations`: existing documented read contract now implemented, ADMIN-only, paginated active organization DTOs.
- `GET /deliveries`, `GET /allocations`: optional `includeLocations=true`; optional paired `centre`/`shelter` location DTOs from authoritative organizations, only after normal authorization.
- `GET /deliveries/available`: location mode is rejected; minimized payload remains unchanged.
- `POST /allocations/generate`: optional JSON `includeLocations:true` returns optional proposal locations; old shape by default.
- Authorized delivery detail locations already existed and are reused. Public centres, mutation bodies/results, envelopes, errors, persisted delivery entities and idempotency payloads remain compatible. Frontend strict Zod schemas were extended together, including coordinate pairing and endpoint-ID matching.

## 16. Security and privacy

No public shelter directory, unrestricted geocoding proxy, private profile field or provider secret was added. API Gateway JWT and active profile/campaign/resource authorization remain authoritative. No AWS secret belongs in VITE configuration or the static tile file. Public maps use only public centre locations; operational maps default to vectors, with the exact synthetic demo approval described in section 25. Google navigation is an explicit authorized disclosure, never an automatic request. Cached protected responses clear on logout/account switch using existing conventions.

## 17. Important files

Added `Backend/scripts/{configure-location,location-geocoding}.ts`, `Backend/src/repositories/organization-map.repository.ts`, backend map/operator tests, `Frontend/src/features/maps/`, runtime `public/map-config.json`, map component/integration tests and isolated real-browser fixtures under `Frontend/tests/browser/`. Updated organization/delivery list handling, optional proposal projection, shared DTO/query validation, OperationsFunction route, narrowly scoped IAM reads, audit validation, reusable seed exports, frontend pages/API contracts and dependencies. The pure allocation/distance algorithms, stock/requirement accounting and delivery/discrepancy mutation implementations were not changed.

## 18. Validation results

| Check | Actual result |
| --- | --- |
| Initial baseline | Backend 564 / frontend 198, all passing |
| Backend typecheck/tests | Passed; 605 tests across 12 files |
| SAM validate/build | Passed; existing seven Lambda functions |
| Frontend typecheck/lint/tests/build | Passed; 217 tests across 8 files |
| Real-browser responsive checks | Passed; 12 scenes across five widths, 60 layouts, no JavaScript errors |
| Git whitespace validation | `git diff --check` passed |
| Production map assets | Separate lazy MapCanvas JS/CSS including Leaflet styles; source-owned DivIcon markers |
| Offline SAM/IAM comparison | 54 existing logical IDs retained; 55 total |

Backend tests use mocked AWS clients/atomic memory transactions. Frontend tests mock Leaflet only in the new component tests; separate browser checks use real Leaflet. No live AWS authorization/IAM/concurrency or public tile/geocoding availability was verified. Existing bundle-size warnings remain; no breaking dependency updates or audit-force fixes were applied.

## 19. Responsive and real-browser verification

The isolated browser harness renders actual application pages, real React Leaflet/Leaflet, source CSS/fonts/logo and synthetic read-only API/auth fixtures. External HTTPS is blocked before navigation, including AWS, tiles, geocoding and Google navigation. It checks 12 scenes at **375/640/768/1024/1440px**, including donor discovery, ADMIN organization/proposal/overlapping deliveries, volunteer/centre/shelter detail, partial verification, missing coordinates, tile failure, minimized tasks and the volunteer dashboard. Selection, overlapping identities, release privacy (component/API tests), actual receipt and responsive bounds are checked separately from provider availability.

Screenshots exposed endpoint clipping after viewport changes; resize now invalidates size and refits bounds. The final browser checker verifies marker bounds, map dimensions, horizontal overflow, broken images, JavaScript errors and minimized-task privacy. JSON evidence and 24 PNGs are in `Frontend/docs/maps/`. These checks are real local browser rendering/interactions with mocked business data, not hosted or live-AWS end-to-end proof.

Reproduce locally from Frontend with hidden Chrome exposing local debugging port 9223, `node node_modules/vite/bin/vite.js --config tests/browser/vite.maps.config.ts`, then `node tests/browser/check-maps.mjs`. The fixture configuration substitutes authentication only for this separate local server; production builds do not include or import it. No test authentication path is added to the application.

## 20. Provider limitations

Public OSM/Nominatim capacity and permissions may change. Recheck the linked policies before demonstration/public rollout. Tiles may fail or be blocked; map lists and core donation/delivery actions continue. Public Nominatim use depends on the single-operator model and explicit approved public inputs; expanding usage needs a new provider/rate-limit review. Real/unapproved shelter tiles remain disabled. No live basemap screenshots or geocoding accuracy claims are made.

## 21. AWS resources and cost

Offline transformed SAM comparison preserves all 54 prior logical IDs, previous routes/JWT/CORS, table/Cognito/log/throttling configuration and existing IAM grants. The sole added resource is `OperationsFunctionListOrganizationsPermission` for the documented GET route. Existing OperationsFunctionRole and DeliveriesFunctionRole each gain only BatchGetItem on the existing table with `CAMP#*#ORG` LeadingKeys. No table/index/function/service, Scan/Delete grant, organization runtime write or dependency cycle was introduced. See `docs/maps-infrastructure-review.json`.

Map tiles go directly to the configured provider; the optional batch read adds bounded DynamoDB read cost only when requested. No paid map integration or additional AWS service is enabled. Existing $100 credit-budget guardrails remain; no actual spending measurement or guarantee is claimed.

## 22. Backend deployment requirement

**Backend redeployment is required** for the newly implemented organization route, optional location projections and scoped BatchGet permissions. No database migration, inventory reset or live coordinate change is required. Coordinate configuration is a separate owner-run decision; absent coordinates are fully supported.

## 23. Manual deployment

Run the documented validation commands and review the complete diff/change set. Deploy the complete backend first; older clients keep ordinary list/preview shapes unless they explicitly request locations. Then publish the frontend `dist` through existing hosting. No mutation transaction or inventory invariant migration is involved in this milestone. A frontend rollback should precede removing the new route/query support; an old backend will reject the new opt-in parameters. Retain M12.1 accounting compatibility in any rollback.

From Backend, owner-run only:

```powershell
npm.cmd run typecheck
npm.cmd run test
sam validate --lint
npm.cmd run build
sam deploy --template-file .aws-sam/build/template.yaml --stack-name warmbridge-dev --region ap-south-1 --capabilities CAPABILITY_IAM --resolve-s3 --confirm-changeset
```

From Frontend: `npm.cmd run typecheck`, `npm.cmd run lint`, `npm.cmd run test`, `npm.cmd run build`; publish `dist`, including `map-config.json`. Review the one invoke permission and two scoped batch-read grants. Recheck CORS, JWT, routing and budget monitoring. Nothing above was deployed by the agent.

## 24. Manual live verification checklist

1. Verify deployment/change set, health/public directory, JWT, approved-origin OPTIONS/CORS and ADMIN `/organizations` access. Other roles and cross-campaign users must fail directory access.
2. Inspect actual active organizations and current versions via operator dry-run. Configure only explicitly reviewed demonstration coordinate pairs, preserving demo labels; never geocode synthetic addresses. Try a stale version in an isolated approved environment and confirm no coordinate/audit partial write.
3. Confirm public centre DTOs exclude shelters, inactive centres, keys/profiles/inventory. On a genuine public centre only, manually check modest OSM loading, visible attribution, browser Referer/cache behavior and the provider switch. Never bulk-test or scrape tiles.
4. Check donor marker/card selection, pledge centre selection and missing-coordinate fallback. Demo navigation must stay disabled; genuine approved destinations open Google Maps only on click without internal IDs/tokens.
5. Check ADMIN page-scoped organizations and filtered delivery lists, separate overlapping delivery references, selection and refresh. Generate a map-enabled proposal: quantity/priority/distance match the prior planner and stock remains unreserved until existing explicit confirmation.
6. As volunteer, verify available tasks reveal no restricted exact shelter location. Claim normally, inspect authorized connection and directions, release before pickup and confirm exact location/assignment details disappear from page/cache. Different volunteers cannot inspect the assignment.
7. Centre exact pickup, volunteer arrival and shelter full/partial/zero verification must remain authoritative. Verify actual dispatched/received/missing/status fields and M12.1 write-off behavior remain intact. No line length, map position or external navigation changes fulfillment.
8. Recheck own-scope centre/shelter access, all five responsive widths, keyboard/list selection, map collapse/reopen/resize, tile failure and missing coordinates. Switch accounts/logout and confirm protected caches clear. External state changes appear after refresh/focus, not instant tracking.
9. Only if a genuine public address needs occasional geocoding, use the designated operator workstation/account, explicit public-address approval and contact identification, review/cache the suggestions and perform a separate approved save. Do not send confidential addresses or repeatedly query failures.

Implementation stops at Milestone 13 for owner review. Live tracking, internal road routing and later milestones are not implemented.

## 25. Focused Jaipur demonstration basemap improvement

This frontend-only follow-up supersedes the original blanket operational-tile restriction for two explicitly approved synthetic points, after the owner configured the coordinates:

| Authenticated campaign | Organization | Type | Latitude | Longitude |
| --- | --- | --- | --- | --- |
| winter-demo-2026 | centre-a | CENTRE | 26.9124 | 75.7873 |
| winter-demo-2026 | shelter-a | SHELTER | 26.9304 | 75.8073 |

`basemap-policy.ts` matches exact numeric pairs, IDs, types and campaign. Every input location snapshot must match, including repeated endpoints before marker deduplication. Every connection must resolve a displayed approved CENTRE source and SHELTER destination. Empty, incomplete, unknown, changed, mixed or cross-campaign scopes fail closed. Names/addresses do not grant approval. The existing public centre-directory opt-in remains; it cannot opt a shelter/connection view into tiles.

Organization, proposal and delivery components obtain the campaign from the authenticated active `/me` profile via `useMapCampaign`. No route/query parameter or client-supplied campaign override was added to application flows. Existing backend authorization and minimized available-task data are unchanged. This policy governs external viewport disclosure, not resource access.

`MapPanel` evaluates permission during render, associates provider configuration with the complete coordinate/endpoint/campaign scope, aborts obsolete loads and ignores late responses. Scope changes replace the keyed Leaflet canvas; the old tile layer cannot follow the new private viewport. Selection, state and volunteer changes within an unchanged geographical scope keep the map mounted. Markers, distinct delivery lines, C/S shapes, assignment/state/quantity labels, missing-coordinate fallback and lists remain. Initial bounds are set from displayed coordinates rather than an unrelated default viewport. Approved views retain the explicit Show action, viewport-sharing disclosure, illustrative-location notice and visible OSM attribution.

Maps now use responsive viewport-based heights (`clamp(22rem,60vh,36rem)`, desktop `clamp(28rem,65vh,44rem)`). Delivery details use a two-thirds map/content column and one-third action column on wide screens; smaller widths stack naturally. Existing resize/bounds handling remains.

Provider configuration and restrictions are unchanged: HTTPS OSM URL, visible attribution, browser Referer, ordinary caching, no prefetch/offline cache and no paid services. Tile failures leave the local markers/lines and text intact. See the [official tile policy](https://operations.osmfoundation.org/policies/tiles/). No synthetic geocoding, GPS, routing, WebSockets, business mutation or new dependency was added.

Focused policy/component tests cover approved tuples, role integration, mismatched campaigns/IDs/types/coordinates, missing/reversed endpoints, contradictory repeated snapshots, late responses, synchronous scope revocation, logout and public-flag misuse. Real-browser checks use the production Leaflet components with local API/auth fixtures. Every HTTPS request is intercepted: tile URLs receive a visibly labelled synthetic SVG grid (not OSM imagery), all other external requests fail. Evidence is recorded separately in `Frontend/docs/maps-basemap/`, including responsive dimensions, marker bounds, tile presence/absence and scope transitions. These checks do not claim live provider availability or live AWS verification.

Actual follow-up validation:

| Check | Result |
| --- | --- |
| Frontend typecheck / lint | Passed |
| Frontend tests | 241 passed across 9 files (`npm.cmd run test -- --maxWorkers=2`); 24 additional focused cases |
| Frontend production build | Passed; lazy MapCanvas JS/CSS and runtime provider JSON emitted; existing large-chunk warning remains |
| Production fixture exclusion | No test tile fixture, mock authentication or scope harness included in built assets |
| Backend typecheck / tests | Passed; 605 tests across 12 files; backend source unchanged in this follow-up |
| Real-browser layout checks | 80 passed: 16 scenes at 375/640/768/1024/1440px; no JavaScript errors, broken images, horizontal overflow or clipped markers |
| Real-browser privacy checks | No tile requests for private, mixed, missing, wrong-campaign or minimized-task scopes; approved-to-private-to-approved transition passed |
| Layout evidence | Volunteer map 292 x 487px at 375px viewport; 682 x 585px at 1440px viewport |
| Whitespace validation | `git diff --check` passed |

An initial full frontend run concurrent with browser checks hit the existing 5-second signup-test timeout and a subsequent signup assertion failure after the timed-out typing interaction. After browser shutdown, the complete suite passed with two workers; no signup code, assertions or timeout settings were changed. Browser screenshots intentionally show labelled local tile fixtures, not downloaded OSM street imagery. Live provider availability was not tested.

**Backend redeployment is not required for this improvement**: no backend source, API/DTO, IAM, SAM, database or runtime configuration changed in this follow-up. Only publish the reviewed frontend build through the existing hosting process when approved. The original section 22 applies to the initial M13 backend deployment, which the owner reports is already complete. No deployment, live AWS write, commit or push was performed here.
