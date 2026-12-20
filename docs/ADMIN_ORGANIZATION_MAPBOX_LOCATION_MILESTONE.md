# Milestone 13.2.1 — Dual Mapbox organization location selection

Local implementation completed under the revised request allowing a compact administrator form map. **Live provider use and deployment remain disabled and unverified.** The earlier map-free audit is preserved below as historical context.

## Implemented workflows

Extended the existing collection-centre/shelter forms, routes, RTK Query, organization service and same-table records. No competing management system or volunteer redesign. The shared picker lives in `Frontend/src/features/locations/`; `features/maps/` remains absent. Mapbox GL JS stays pinned at 3.37.0, dynamically imported only in an explicitly opened eligible picker. `.env.local` and the browser token are unchanged.

- Search: 450 ms debounce, minimum three characters, India filter, up to ten suggestions, accessible keyboard selection, loading/empty/error/retry, blur dismissal, clear, cancellation and stale-response protection.
- Map: compact 240–280 px preview, navigation/zoom, click selection, draggable marker, keyboard-accessible use-map-centre action, debounced reverse lookup and explicit confirmation. Drag start invalidates confirmation. Mapbox longitude-first values become named WarmBridge latitude/longitude fields; zero remains valid.
- Shared selection: switching methods preserves confirmation; editing the query or marker invalidates pending selection. Temporary preview, confirmed-pending-save and persisted organization are distinct. Only complete organization submission invokes permanent geocoding.
- Persistence: existing POST/PATCH organization APIs, expected-version protection, actor checks, audit/idempotency and scoped guards remain. Name-only edits preserve coordinates/provenance without provider traffic. Active organizations cannot move. Inventory, requirements, allocation/Haversine, deliveries, verification and discrepancies are unchanged.
- Managers: optional name/email fields reuse existing Cognito provisioning after organization creation. A failed/uncertain account request retains drafts and invitation key, locks the already-saved organization fields and permits retry without another organization creation. Accepted requests navigate to existing operation status; completion/email delivery is not claimed. No password handling or identity recreation was added.

## Privacy and authoritative resolution

ADMIN-only, campaign-scoped operations check existing organization type/version and stored PUBLIC classification. Client consent cannot override protected, unreviewed or demonstration records. New public locations require explicit disclosure consent before provider initialization/lookup. Protected and demonstration locations remain manual/internal with zero provider traffic; no automatic reclassification occurs. A private existing organization needs separate explicit manual privacy review before it becomes eligible.

Temporary results and tickets remain ephemeral. HMAC tickets use a separate server key, expire after 30 minutes and bind actor/campaign/organization/version or create context, method, provider feature and marker point. Final submission rejects forged coordinates/provider assertions. Permanent forward lookup verifies the selected feature identity; permanent reverse lookup validates the confirmed point and returned identity. Both compare the permanent address/geometry fingerprint with the reviewed preview, rejecting silent provider changes. Only server-verified permanent data/provenance is stored. Ambiguous/invalid responses fail closed.

Organization schema adds optional MAPBOX source and strict permanent provenance; legacy fields remain valid. Valid provenance is recognized by the reviewed-location lifecycle reader without enabling activation. The legacy coordinate-only operator tool refuses Mapbox-sourced records so it cannot retain false provenance after a rewrite; use the administrator form for those records.

## APIs, quotas and failure recovery

Added JWT/ADMIN routes: `GET /locations/config`, `POST /locations/suggestions`, `POST /locations/preview-reverse`. No standalone permanent-resolution endpoint: final resolution runs inside existing organization submission. Exact contracts are in API_SPECIFICATION.md and DATABASE_SCHEMA.md.

Conditional same-table GEO quota records reserve actor-minute and campaign-day allowances across Lambda invocations: 30 temporary/5 permanent per actor-minute, 100 temporary/10 permanent per campaign-day. Reservation is atomic; contention fails closed. These allowances bound attempts, not invoices; map loads cost separately and cancellation is not a refund.

Permanent dispatch durably records DISPATCHING and audit before one outbound attempt. Crashes, provider timeouts/errors, ambiguous identity or result-persistence failure leave it quarantined; unchanged retries cannot resend. RESOLVED stores validated permanent results and supports retry after local commit failure without provider traffic. COMMITTED consumption is atomic with organization/audit/idempotency writes, preventing duplicate creation even with different request keys. No temporary payloads or tokens enter DynamoDB/audit.

Operator recovery: retain the exact draft/key and inspect the GEO record, matching audit, actor/target/version and billing evidence through separately authorized diagnostics. Never delete/reset DISPATCHING, expire it into retry eligibility or copy temporary data into RESOLVED. Ambiguity requires explicit operator review and spend authorization before a genuinely new attempt. This milestone adds no automatic paid-retry endpoint. RESOLVED can retry unchanged submission; COMMITTED must match its recorded organization/result. No live recovery writes were performed.

## Configuration, IAM and rollout

SAM preserves existing logical resources, table/index/capacity, Cognito/post-confirmation integration and lifecycle flags. Added only same-table campaign-GEO GetItem and transactional PutItem permissions plus the three HTTP routes; no Scan or new AWS service/resource.

Provider parameters default off: `LocationProviderEnabled=false`, `MapboxBillingApproved=false`. Separate NoEcho `MapboxServerToken` and `LocationSelectionSigningKey` parameters populate encrypted Lambda environment configuration. Deployment must inject these through approved existing secret references/secure tooling, never plaintext shell arguments or committed samconfig. Use a strong random signing secret of at least 32 characters. No credentials were printed, stored in DynamoDB or exposed to React/API responses. Account-specific scopes, restrictions and credential delivery remain approval prerequisites.

Official sources rechecked: [Geocoding v6](https://docs.mapbox.com/api/search/geocoding/), [storage guide](https://docs.mapbox.com/help/dive-deeper/understand-temporary-vs-permanent-geocoding/) and [GL markers/controls](https://docs.mapbox.com/mapbox-gl-js/api/markers/). The revised map preview addresses the earlier map-free design conflict. Account eligibility, permanent storage/usage/attribution rights, external-directions rights, billing and spend ceiling still need verification. Permanent geocoding is separately billed from the first request and is outside the temporary free allowance. No live entitlement probe was made.

After explicit approval: deploy compatible backend readers/routes with provider and lifecycle flags off; deploy frontend; verify existing records/privacy; configure approved secrets/account restrictions/budget; separately approve provider enablement and limited public-address/marker integration checks; monitor quotas/errors/costs. Old strict readers must be upgraded before writing MAPBOX records. To roll back, disable provider traffic and preserve compatible readers/provenance/operation records; never reset ambiguous dispatch records or enable lifecycle as a workaround. No deployment commands were executed.

## Verification

| Check | Actual result |
| --- | --- |
| Backend typecheck | Passed. |
| Full backend regression | 897 passed, 0 failed. |
| Frontend typecheck | Passed. |
| Focused frontend | 58 passed, 0 failed (13 new picker tests, existing management and location tests). |
| Targeted lint | Passed. |
| Full frontend lint | Two existing react-refresh/only-export-components errors: RecordDetails.tsx:3 and DeliverySummary.tsx:13; no new warnings/errors. |
| Frontend production build | Passed; large-chunk warnings include the existing main bundle and the new lazily loaded Mapbox chunk. |
| SAM build and validation | Passed locally; telemetry disabled. Initial sandbox metadata access warnings were resolved by running the local checks with the required filesystem access. |
| Whitespace | Git diff and new-file checks passed. |
| Final full frontend regression | 558 passed / 571 total; 13 failures. All management/location tests pass. See qualifications below. |

Evidence: mapbox-location-backend-regression.json, mapbox-location-frontend-focused-final.json and mapbox-location-frontend-regression-complete.json in docs. Tests cover public/manual organization compatibility, permanent forward/reverse submit, concurrent duplicate attempts, recovery after local commit failure, uncertain provider dispatch, quotas, expiry/tampering, unchanged/changed preview identity and geometry, zero/invalid coordinates, role/campaign/privacy isolation, keyboard/debounce/stale responses, method switching and manager partial-success recovery. Fake-clock cleanup flushes pending Redux notifications without relaxing assertions.

Browser evidence: `docs/mapbox-location-browser/` contains 20 checks for both forms at 375, 390, 640, 768, 1024, 1280, 1440 and 1920 px, plus long/empty/error/disabled states. Verified suggestions, confirmation, reverse selection, switching, clearing, protected teardown, compact map height and no horizontal overflow. Screenshots were inspected. Application/provider responses and the SDK boundary were synthetic; zero external requests. These checks do not verify real WebGL/tiles, live token scopes, billing, deployed APIs, DynamoDB or Cognito.


### Full-suite qualifications

The final full run has all eleven exact historical baseline failures, plus two separately recorded failures (see mapbox-location-frontend-comparison.json):

1. deliveries.test.tsx: ?shows the scoped delivery workspace for SHELTER_MANAGER without caller-supplied organization filters? expects the old combined heading ?Blankets / 40 blankets allocated?. The pre-existing compact incoming card now separates the category heading from its quantity; neither that card nor this delivery test was changed by this milestone. This stale expectation remains unresolved.
2. admin-requirements.test.tsx: ?preserves category/status parameters, independent cursor history, refresh and empty continuation? failed to find the Previous requirements button during the full run. The entire unchanged file subsequently passed 12/12 in isolation with its existing assertions/timeouts (mapbox-location-admin-requirements-isolated.json). Full-run reproducibility remains a limitation.

The full suite is not represented as green or as only eleven failures. No unrelated delivery/donor/requirements assertions were weakened or repaired. The new picker tests and the existing management/location tests are all passing. The two historical lint errors remain separately documented above.

Manual approval checklist: verify account entitlement and provider storage/attribution/external-navigation rights; approve actual billing/budget and secure credential injection; verify real WebGL styles, zoom, click/drag and search preview on an eligible public test address; verify no provider traffic for private/demo records; verify final-submit-only permanent calls and same-attempt retry recovery; verify unchanged coordinates/version conflicts; verify provisioning status rather than assuming account completion; review deployment/rollback with all compatible readers and lifecycle flags off. None of these live checks is claimed completed.

## TODO

- [x] Reuse and extend existing organization management and manager provisioning.
- [x] Shared dual picker, normalization, explicit confirmation and manual privacy fallback.
- [x] Temporary previews, final-submit permanent resolution and versioned provenance storage.
- [x] Persistent quotas, durable dispatch/result/consumption and safe uncertain retries.
- [x] Narrow SAM preparation; provider/lifecycle flags remain disabled.
- [x] Backend regression and synthetic responsive checks.
- [x] Record final frontend regression comparison and final checks.
- [ ] Owner account/terms/billing/budget and secret-reference approval.
- [ ] Separately approved live integration verification and deployment.

No deployment, commit, push, live AWS mutation, Cognito user creation or live Mapbox request occurred.

## Historical initial audit — superseded map-free scope

The following records the earlier blocked state, not the current implementation status. Historical gates/checklist below are retained for traceability; the revised implementation and current checklist above take precedence.

Status: **Blocked at the required initial audit. No runtime implementation or deployment performed.**

## Initial repository audit

Inspected the existing dirty working tree and diff statistics, administrator routes/navigation, organization form and management RTK Query integration, organization schemas and service, profile repository, Cognito provisioning/invitation services, management audit/idempotency transaction utilities, SAM IAM configuration, and operator location scripts. Existing changes include the completed management, lifecycle, analytics and UI work and the deliberate map removal. They remain intact.

Specifications consulted: `ADMIN_ORGANIZATION_MANAGEMENT_PLAN.md` (particularly sections 10–12 and its release gates), `DATABASE_SCHEMA.md`, `API_SPECIFICATION.md`, and the current map-removal architecture in `SYSTEM_ARCHITECTURE.md`. The earlier plan's campaign-wide barrier proposal was subsequently rejected; this milestone does not revive it or change the approved scoped lifecycle architecture.

### Existing functionality to reuse

| Area | Current implementation and boundary |
| --- | --- |
| Administrator pages | `Frontend/src/pages/AdminOrganizationsPage.tsx` already implements listing, creation, details and editing for centres and shelters. Actual existing route spelling is `/admin/collection-centres`, plus `/admin/shelters`; preserve both and `/admin/volunteers`. |
| Requests | Existing management queries use `/management/organizations` and `/organizations/{id}`; mutations use `POST /organizations` and `PATCH /organizations/{id}`. No duplicate endpoints are needed for organization CRUD. |
| Forms | Current location input is manual, reviewed and explicitly submitted. Name-only editing preserves location. An active organization's location cannot currently be moved through this form/service. Manager invitation is a separate existing organization-detail workflow, not an atomic organization/account creation operation. |
| Organization storage | `CAMP#<campaign>#ORG / <id>` in the existing table. Strict record schema includes optional `PUBLIC`, `PROTECTED`, `DEMONSTRATION` classification, manual provenance and review metadata. Missing classification/source is exposed administratively as `UNREVIEWED`/`LEGACY_UNKNOWN`. No contact fields are currently supported. |
| Coordinate validation | Paired finite latitude/longitude, valid ranges, valid zero, optional absent coordinates. Expected-version writes, persistent idempotency, actor authorization, audit records and scoped guard integration already exist. |
| Provisioning | Existing Cognito-generated temporary-password invitation, first-login password change, linked profiles, durable provisioning operations and conservative recovery remain the implementation to reuse. No adoption by email or new account creation during this audit. |
| Lifecycle | SAM retains `LIFECYCLE_REVISION_MODE: DISABLED` and `LIFECYCLE_ACTIONS_ENABLED: "false"`. No enabling or bypass of lifecycle rollout prerequisites. |
| Operator tools | `Backend/scripts/configure-location.ts` and `location-geocoding.ts` already support a separate reviewed operator workflow. The latter uses Nominatim, not Mapbox; it is not a suitable replacement for the requested permanent Mapbox workflow and was not run. |

## Mapbox eligibility blockers

Checked current official documentation on 20 December 2026. The [Geocoding API reference](https://docs.mapbox.com/api/search/geocoding/#geocoding-api-pricing) limits response use to conjunction with a Mapbox map. That conflicts with this milestone's map-free UI unless the account has an applicable written exception. The same reference distinguishes ephemeral results from permanent storage and requires `permanent=true` for retained results. Permanent requests have separate billing, no free tier, and 1,000-request billing blocks. A single trial can therefore incur a charge.

The [temporary/permanent guide](https://docs.mapbox.com/help/dive-deeper/understand-temporary-vs-permanent-geocoding/) describes temporary UI use and permanent database use; it does not establish this account's contractual exemption from the API reference's map requirement. The existing architecture plan already records this unresolved release gate.

### Configuration evidence — no credential values displayed

- `Frontend/.env.local` exists; `VITE_MAPBOX_ACCESS_TOKEN` is configured. It was inspected only through a projection of variable name and presence, never printed or modified.
- `mapbox-gl` remains pinned to `3.37.0`.
- `Frontend/src/features/maps/` remains absent.
- No Mapbox/geocoding/permanent-related environment variable names are present in the current process. `Backend/.env` and `Backend/.env.local` are absent.
- Inspected backend environment validation and SAM management configuration contain no configured Mapbox server credential integration. This does **not** prove that no credential exists elsewhere in the account; no live secret store or provider account was queried.
- No evidence supplied or found in the reviewed configuration establishes permanent-geocoding account eligibility, approved billing/spend ceiling, or written rights for map-free use and existing external-directions links. A configured browser token does not establish these rights.

The user's milestone explicitly requires stopping if provider credentials, permanent-geocoding permission or billing are unavailable. Those prerequisites cannot presently be verified. Accordingly, no autocomplete, proxy, permanent-resolution storage, IAM additions or API/schema extensions were implemented. No temporary results were stored and no alternative provider or hidden map was introduced.

## Required information to resume

1. Account-specific written Mapbox clearance for the map-free autocomplete/geocoding UI, permanent coordinate/address storage, required attribution, and any forwarding of provider-derived destinations to existing external navigation. Alternatively, revise the milestone after reviewing the applicable terms.
2. Confirmation of the eligible Mapbox account, permanent-geocoding permissions, billing configuration and an explicitly approved spend ceiling. Do not test entitlement by making an unapproved permanent request.
3. The approved server-side credential configuration/secret reference and applicable token restrictions; supply the reference through the approved secret-management workflow, not a token in chat or frontend configuration. The browser token stays reserved for the future map milestone.
4. Confirm the disclosure policy for newly created public organizations and explicitly approved demonstration locations. The earlier plan keeps demonstration inputs manual, while this request permits search for approved demonstration locations. Synthetic facilities must remain identified as synthetic; their confidential or synthetic addresses must not be sent automatically.

Protected and unreviewed locations remain manual/internal and must generate zero provider traffic. Administrator visibility alone is not external disclosure authorization.

## Implementation TODO — pending prerequisites

- [x] Inspect existing organization management and avoid duplicate routes/components.
- [x] Inspect local credential presence without displaying values or editing `.env.local`.
- [x] Verify official v6 storage, pricing and map-use restrictions.
- [x] Record blockers and preserve existing application/infrastructure.
- [ ] Obtain the account, licensing, billing, credential-reference and privacy evidence above.
- [ ] Reuse the existing location feature directory for an accessible debounced combobox: at least three characters, approximately 500 ms, India filter, five results, stale-response protection, retry/clear/confirmation and no interactive map.
- [ ] Add only necessary administrator-authorized backend suggestion/resolution support after eligibility is established. Use server-owned provider configuration, quotas, sanitized errors and no credential/query leakage.
- [ ] Separate ephemeral suggestions from verified permanent resolution. Bind selection/provenance to actor, campaign, organization/version or create intent; never trust client coordinates or a client assertion of permanent rights.
- [ ] Extend strict compatible contracts/readers only as needed for server-verified permanent provenance. Preserve manual records and all existing coordinates unless explicitly changed.
- [ ] Integrate explicit location confirmation and final organization submission with existing conditional/versioned, audited, idempotent storage. Preserve drafts and uncertain retry identities.
- [ ] Reuse existing manager provisioning and recovery, accurately distinguishing organization creation, accepted provisioning and confirmed completion.
- [ ] Complete security, failure recovery and business regressions, then browser verification at all eight requested widths.
- [ ] Document narrow IAM/configuration changes and deployment requirements for separate approval. No new table, index, pool, API Gateway or map renderer.

## Validation, failure recovery and deployment status

This session made a documentation-only addition. Backend/frontend typechecks, regression suites, builds, SAM validation and browser rendering were **not rerun**: there is no implementation to validate, and their previous results are not being represented as results for this milestone. Documentation whitespace validation was performed. The previously documented frontend regression and lint issues remain separate existing issues; none were repaired or suppressed here.

No Mapbox API/token probe, AWS API operation, Cognito invitation, DynamoDB write, resource provisioning, deployment, commit or push occurred. Existing location privacy, Haversine calculations, business transactions, manager identities, historical records, administrator design and lifecycle flags remain unchanged.

After prerequisites are met, mocked verification must cover debounce/minimum length, five-result and India limits, out-of-order responses, typing after selection, cancellation/clear, keyboard/outside-click behavior, empty/error/timeout/429/401/403 responses, malformed and reversed coordinates, valid zero, temporary/permanent separation, forged/stale/wrong-scope provenance, duplicate and uncertain resolution, protected-location non-disclosure, no token exposure, version conflicts and unchanged-location preservation. Ambiguous provider outcomes must not trigger automatic paid retries. Existing provisioning and lifecycle tests must remain intact.

Manual/live verification and any deployment remain pending separate approval. Verify the eligible account and narrow server credential first, use approved public test inputs within the approved budget, confirm permanent provenance before storing any provider-derived fields, verify protected-location zero traffic and role isolation, and then review a minimal SAM change set preserving existing logical resources. Do not enable lifecycle actions as part of that deployment.
