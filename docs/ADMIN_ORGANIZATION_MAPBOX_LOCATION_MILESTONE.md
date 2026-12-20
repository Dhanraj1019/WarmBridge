# Milestone 13.2.1 — Administrator organization Mapbox locations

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
