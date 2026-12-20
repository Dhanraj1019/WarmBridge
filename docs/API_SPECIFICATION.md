# WarmBridge — HTTP API Specification & Integration Contract

### Milestone 13.2.1 — administrator location selection (local, provider disabled)

Existing organization routes and resource identities remain unchanged. `GET /locations/config` (ADMIN) returns `{ enabled: boolean }` in the existing success envelope. Enabled requires server-owned provider/billing flags and separate configured server/signing credentials. It does not authorize provider use by itself; account, storage and billing review precede operator enablement.

`POST /locations/suggestions` accepts `{ context, query }`; `POST /locations/preview-reverse` accepts `{ context, point: { latitude, longitude } }`. Context is `{ type: CENTRE|SHELTER, locationPrivacy: PUBLIC, confirmPublicDisclosure: true, organizationId?, expectedVersion? }`, with the last two paired for existing organizations. Existing targets must be inactive, current-version, same-campaign and already reviewed PUBLIC. Requests cannot override protected, unreviewed or demonstration classifications. Queries have 3–256 characters, at most 20 words, no control characters or semicolon. Responses contain at most ten temporary `{ address, latitude, longitude, featureId, method: SEARCH|MAP_MARKER, ticket }` selections; reverse preview returns at most one. Responses are `no-store`. Preview payloads and tickets are not persisted in DynamoDB or audit logs.

Existing `POST /organizations` and `PATCH /organizations/{id}` additionally accept `location: { mode: MAPBOX, ticket, confirmed: true }`. All other existing organization/review/version/idempotency fields remain required as applicable. No client address, coordinates or permanent-rights assertion is accepted in this mode. Backend permanent resolution runs only inside final organization submission, using the ticket-bound selected feature or marker point. Server-validated permanent results and provenance are committed with the existing organization, audit and idempotency transaction. The original MANUAL mode remains backward compatible; protected and demonstration locations retain that reviewed internal workflow. Active locations cannot move.

No standalone permanent-resolution endpoint exists. Preview operations never invoke permanent geocoding. Durable GEO dispatch/resolution records prevent duplicate paid dispatch across unchanged submissions, including different request keys. Uncertain dispatch returns an unavailable/conflict response and requires operator review rather than automatic paid retry. Resolved permanent data may be reused safely after a local commit failure. Existing manager creation remains a separate Cognito operation; accepting it does not mean provisioning completed or email arrived. `locationSource` in administrative organization DTOs now also accepts MAPBOX. All lifecycle flags remain disabled.

**Version:** 1.1 (modular documentation)  
**Date:** 17 December 2026 (IST)  
**Project:** WarmBridge — Blanket Run (PS-05), WeMakeDevs × AWS Winter Hacks  
**Scope:** Authoritative REST-style routes, authentication, authorization, validation, request/response DTOs, frontend integration and error conventions.  
**Status:** Implementation specification; no infrastructure or endpoints have been deployed or tested by these documents.

This document is part of a four-file technical specification, split from the original backend v1.0. The approved AWS serverless decisions and four-day MVP remain unchanged. Each document owns its stated scope; update the corresponding authoritative specification and linked consumers together when a contract changes.

### Milestone 13.2 administrator invitation contract (local implementation)

Both routes use the existing JWT authorizer and require a currently active ADMIN profile in the configured campaign. They reuse AdminManagementFunction and its existing pool-scoped AdminGetUser/AdminCreateUser permissions.

| Route | Contract |
| --- | --- |
| GET /users/{id}/invitation | Returns the standard success envelope with `{ eligible: boolean, reason: string, operationId?: UUID }`. This is a read-only presentation hint. Ineligible/incomplete/disabled/confirmed accounts never imply a send or activation. |
| POST /users/{id}/invitation | Strict JSON `{ expectedVersion: positiveSafeInteger, confirm: true }`; required existing Idempotency-Key header. Returns HTTP 202 with `{ operationId: UUID }` in the standard success envelope. Acceptance does not confirm provider acceptance or email delivery. Unknown body/query fields are rejected. |

The backend independently validates exact PROFILE/MEMBER consistency, role/campaign/organization, expected version, canonical subject/username ownership from original READY provisioning or reviewed legacy identity, active application account/organization, enabled Cognito FORCE_CHANGE_PASSWORD state and incompatible bindings. No account is adopted by email. Confirmed, disabled or ambiguous accounts require review; an inactive organization prevents manager invitations.

New management operations have `kind: RESEND_INVITATION`. Existing GET /management-operations, GET /management-operations/{id} and POST /management-operations/{id}/retry remain compatible with original provisioning. Resend DTOs use the existing sanitized provisioning DTO plus that kind; username, email and credentials are not returned. Stages are RESERVED, INVITE_REQUESTED, READY and REQUIRES_REVIEW. Only RESERVED permits explicit expected-version/idempotent retry; all dispatched uncertainties require reviewed operator recovery. GET never advances work. READY means Cognito accepted the request, not that email arrived. First-login password change remains mandatory.

Reservation, target exclusion, audit and persistent idempotency are atomic. Enforced user/organization guard binding/advancement/release shares those transactions; guards are mandatory in ENFORCED mode. Existing bindings are respected even during a dark rollout. MEMBER retains the latest invitation operation reference; unknown outcomes never expire into eligibility. The provider uses AdminCreateUser MessageAction RESEND with SDK retries disabled, without an application-supplied password. [AWS contract](https://docs.aws.amazon.com/cognito-user-identity-pools/latest/APIReference/API_AdminCreateUser.html).

HTTP 400 covers request validation, 403 current actor/campaign denial, 409 stale/conflicting/ineligible state; existing safe database/provider error responses apply. An error after durable acceptance can leave an inspectable pending operation. Replaying the same accepted request returns its reference without another invitation. The frontend retains uncertain submission keys in session storage scoped to actor/campaign/target/version and tracks results through the existing operation page. Lifecycle flags remain disabled.

### Companion documents

- [BACKEND_TECH_STACK.md](BACKEND_TECH_STACK.md) — Backend tooling, project organization, AWS infrastructure, security implementation, development, deployment, tests and cost governance.
- [SYSTEM_ARCHITECTURE.md](SYSTEM_ARCHITECTURE.md) — Product scope, cloud architecture, domain lifecycle, matching policy, dynamic requirement behavior and cross-service responsibilities.
- [DATABASE_SCHEMA.md](DATABASE_SCHEMA.md) — Authoritative physical keys, logical fields, data invariants, transactional mutations, idempotency, query patterns and audit.
- [FRONTEND_TECH_STACK.md](FRONTEND_TECH_STACK.md) — React/Vite stack, RTK Query and frontend development.
- [WarmBridge_UI_UX_Guidelines.md](WarmBridge_UI_UX_Guidelines.md) — Approved visual and interaction design.

---

## 1. Authentication, authorization and permissions

Use one Cognito user pool and one browser app client per environment, without a client secret. Authentication uses email and password; prefer Amplify Auth direct sign-in for the agreed custom React login, email verification and password recovery. No paid SMS delivery or advanced risk features for the MVP. Use provisioned test users with unique passwords; never publish passwords in the repository.

### Authoritative profile

Use JWT `sub` as immutable user ID. Maintain server-controlled profiles in DynamoDB:

- `userId` (Cognito sub), `campaignId`, `role`, `organizationId` where applicable, `active`, displayName, timestamps.
- Roles: `DONOR`, `CENTRE_MANAGER`, `SHELTER_MANAGER`, `VOLUNTEER`, `ADMIN`.
- A centre manager is bound to one collection centre; a shelter manager to one shelter; admin to one campaign.
- Volunteer membership must be operator-approved; a donor must not be able to approve themselves.
- Use the stored profile as authority for role/scope and disabling. Cognito groups may mirror roles for navigation, but claims/UI alone do not authorize operations.
- If public self-registration is added, confirmed accounts may create only their own DONOR profile; do not accept role, campaign or organization from the browser.
- Seed privileged users and organizations with a restricted administrator script (separate operator credentials), not a public endpoint.

### Permission matrix

| Operation | Donor | Centre | Shelter | Volunteer | Admin |
|---|---|---|---|---|---|
| View own profile | Yes | Yes | Yes | Yes | Yes |
| Create pledge | Own | — | — | — | — |
| Read pledge | Own | Own centre | — | — | Campaign |
| Cancel unreceived pledge | Own, PLEDGED only | — | — | — | — |
| Accept pledged donation / walk-in | — | Own centre | — | — | Read only |
| Read stock | — | Own centre | — | — | Campaign |
| Create/update requirement | — | — | Own shelter | — | Read only |
| Read requirements | — | — | Own shelter | — | Campaign |
| Preview/confirm/cancel unclaimed allocation | — | — | — | — | Campaign |
| View available task | — | Own centre | Own shelter (incoming) | Campaign, minimized | Campaign |
| Claim/release task | — | — | — | Self | — |
| Confirm pickup | — | Own centre | — | — | — |
| Mark arrival | — | — | — | Assigned only | — |
| Verify receipt | — | — | Own shelter | — | — |
| Dashboard | Own donation history | Own centre | Own shelter | Own tasks | Campaign |

Admin monitoring is not permission to impersonate a shelter or falsely verify a delivery. Milestone 12.1 adds explicit administrator write-off review after independent shelter receipt; recovery, returns and penalties remain outside scope.

### Gateway and Lambda enforcement

1. Configure HTTP API JWT issuer: `https://cognito-idp.<region>.amazonaws.com/<userPoolId>`.
2. Audience is the configured Cognito app client ID (API Gateway handles the relevant audience/client-id claim).
3. React sends the Cognito access token as `Authorization: Bearer <token>`.
4. Gateway verifies token; Lambda asserts `token_use === 'access'` and extracts `sub` from `event.requestContext.authorizer.jwt.claims`. Reject ID tokens or missing identity. With direct Cognito sign-in, do not require custom OAuth scopes that the flow cannot issue. If switching to managed login/OAuth PKCE, configure actual issued API scopes deliberately.
5. Load the active profile with consistent read and enforce role, campaign and organization/ownership on every resource operation. Use scoped IDs from the profile, not client declarations.
6. For state-changing transactions where profile disabling must be immediate, include a condition on the active profile/role; reject suspended users. Do not create unauthenticated Lambda Function URLs.
7. Frontend route guards are UX only. A valid JWT is not authorization to arbitrary resources.

Return 401 for invalid or missing authentication, 403 for forbidden operations, and 404 for inaccessible resource IDs where disclosure would be unsafe. Never log tokens or passwords.

## 2. HTTP conventions and endpoint contract

Use API Gateway HTTP API payload v2.0 and unversioned paths matching the frontend specification initially. Keep response shape and routes documented; add /v1 only by coordinated frontend change. All protected routes use JWT auth. Public health and collection-centre directory return minimal information; no beneficiary records.

### Endpoint catalogue

| Method | Path | Role / ownership | Result |
|---|---|---|---|
| GET | /health | Public | 200 simple service health; no internal details |
| GET | /me | Authenticated | 200 actor profile and permitted role |
| GET | /collection-centres | Public | 200 active public drop-off information; no staff personal data |
| GET | /organizations | Admin | 200 authorized campaign directory |
| GET | /donations | Donor, centre, admin | 200 scoped list, filters and cursor |
| POST | /donations | Donor | 201 pledge |
| GET | /donations/{id} | Own donor/centre, admin | 200 scoped details |
| POST | /donations/{id}/receive | Owning centre | 200 receipt confirmation |
| POST | /donations/{id}/cancel | Own donor, PLEDGED only | 200 cancellation |
| POST | /donations/walk-in | Centre manager | 201 receipt and stock |
| GET | /inventory | Own centre, admin | 200 inventory counters |
| GET | /requirements | Own shelter, admin | 200 requirement list and derived counts |
| POST | /requirements | Shelter manager | 201 requirement |
| GET | /requirements/{id} | Own shelter, admin | 200 requirement |
| PATCH | /requirements/{id} | Own shelter | 200 new target/urgency with expectedVersion |
| POST | /allocations/generate | Admin | 200 read-only proposals |
| POST | /allocations/confirm | Admin | 201 allocation/task reserved |
| GET | /allocations | Admin | 200 allocation/task list |
| GET | /deliveries/available | Volunteer | 200 available tasks, minimal details |
| GET | /deliveries | Centre/shelter/volunteer/admin | 200 scoped list; volunteer sees own assigned/history |
| GET | /deliveries/{id} | Authorized actors | 200 detail (available tasks minimized for volunteers) |
| POST | /deliveries/{id}/claim | Volunteer | 200 assignment |
| POST | /deliveries/{id}/release | Assigned volunteer | 200 available task |
| POST | /deliveries/{id}/cancel | Admin, AVAILABLE only | 200 cancellation and stock released |
| POST | /deliveries/{id}/pickup | Owning centre | 200 in transit |
| POST | /deliveries/{id}/arrive | Assigned volunteer | 200 arrival |
| POST | /deliveries/{id}/verify | Owning shelter | 200 actual verified receipt, including partial/zero |
| POST | /deliveries/{id}/resolve-discrepancy | Active ADMIN | 200 explicit unrecoverable discrepancy resolution |
| GET | /analytics/overview | Current active campaign ADMIN | 200 validated administrator campaign/current analytics; optional period=campaign,7d,30d for dated activity only |
| GET | /audit | Admin | 200 paginated safe audit events |
| POST | /deliveries/{id}/proof-upload | Assigned volunteer or own shelter, P1 | 200 restricted upload policy |
| POST | /deliveries/{id}/proof-confirm | Same authorized uploader, P1 | 200 validated metadata |
| GET | /deliveries/{id}/proof | Authorized delivery actors, P1 | 200 short-lived private read URL |

Actions use named endpoints rather than a generic arbitrary status setter. Do not allow DELETE on stock/verified records. User provisioning remains a restricted seed/ops process in P0. Add all API Gateway routes explicitly; avoid a public wildcard route.

### API examples

Pledge:

```http
POST /donations
Authorization: Bearer <Cognito access token>
Content-Type: application/json
Idempotency-Key: <UUID>
```

```json
{
  "centreId": "centre-a",
  "category": "BLANKET",
  "quantity": 10,
  "condition": "GOOD"
}
```

```json
{
  "success": true,
  "data": {
    "id": "generated-id",
    "category": "BLANKET",
    "pledgedQty": 10,
    "receivedQty": 0,
    "status": "PLEDGED",
    "version": 1
  },
  "requestId": "api-request-id"
}
```

Request update:

```json
{
  "requestedQty": 70,
  "urgency": "CRITICAL",
  "expectedVersion": 4
}
```

Allocation confirmation:

```json
{
  "centreId": "centre-a",
  "requirementId": "req-123",
  "quantity": 20,
  "expectedInventoryVersion": 3,
  "expectedRequirementVersion": 5
}
```

Receive: expectedVersion and actualQuantity; walk-in: category, condition and quantity; create requirement: category, requestedQty, urgency and optional reason. Claim/release/arrival/cancel: expectedVersion. Pickup: expectedVersion and exact actualQuantity. Verify: expectedVersion, actualQuantity (0..dispatched) and discrepancyReason when short. Actor identities and organization scopes come from server profiles. For every mutation header, use a fresh idempotency key representing the original action.

Success list envelope:

```json
{
  "success": true,
  "data": [],
  "meta": { "nextCursor": null },
  "requestId": "api-request-id"
}
```

Failure (already claimed):

```json
{
  "success": false,
  "error": {
    "code": "DELIVERY_ALREADY_CLAIMED",
    "message": "This delivery has already been claimed. Choose another available task."
  },
  "requestId": "api-request-id"
}
```

### Status codes

| HTTP | Meaning |
|---|---|
| 200 | Read or confirmed update |
| 201 | New resource created |
| 400 | Invalid JSON or Zod validation, invalid cursor |
| 401 | Missing/expired/invalid access token |
| 403 | Actor not permitted |
| 404 | Resource missing or outside permitted scope |
| 409 | Claim conflict, insufficient stock, stale version, invalid transition, quantity mismatch, idempotency conflict |
| 413 | App request too large |
| 429 | Throttle / rate limit |
| 500 | Unexpected error; no implementation details |
| 503 | Temporary backend dependency issue |

Zod validation error may include safe per-field issues. Gateway-generated authorization/throttle errors may use different envelopes; RTK Query must normalize both. Expose requestId where possible; never show raw stack traces.

### Validation and pagination

Strict request schemas reject unknown fields (no mass assignment). Quantity integer 1–1000 per pledge/request/confirmation (requirement updates permit 0), condition and category enumerations, urgency enum, text length limits (reason max 500 chars), UUID/seed ID format, coordinates finite and bounded. Max application JSON payload 32 KiB; file data bypasses API. Validate Content-Type, handle body decoding, malformed JSON, empty bodies. No arbitrary filters, expressions or table identifiers from caller. Encode cursor as opaque authenticated or strictly validated token scoped to entity/filter/campaign; rerun role filtering after decoding. Use default page size 25, max 50 evaluated items, and return cursor if more records exist, including filtered-empty pages. Never leak internal PKs or cursors crossing campaigns.

## 3. Request DTO reference

All body schemas are strict; unknown fields are rejected. The Zod request validators must match this contract. Request-created references are server IDs; seed IDs allowed for synthetic demo. Expected version is a positive integer. Header `Idempotency-Key` is required for state-changing POST/PATCH requests (reused for uncertain retries), not GET or read-only preview. Omitted body fields are never implicitly role/campaign/organization assignments.

| Method and path | Body | Notes |
|---|---|---|
| POST /donations | centreId, category, quantity, condition | Donor from actor profile; initial PLEDGED |
| POST /donations/{id}/receive | expectedVersion, actualQuantity | Only owning centre, count ≤ pledge and at least 1 |
| POST /donations/{id}/cancel | expectedVersion | Owner, only PLEDGED |
| POST /donations/walk-in | category, quantity, condition | Centre ID from profile; direct RECEIVED |
| POST /requirements | category, requestedQty, urgency, optional reason | Own shelter; requestedQty 1–1000 initially |
| PATCH /requirements/{id} | expectedVersion, requestedQty and/or urgency and/or reason | At least one editable attribute; quantity 0–1000, preserve commitments |
| POST /allocations/generate | optional category | Read-only; admin campaign proposals, no mutation |
| POST /allocations/confirm | centreId, requirementId, quantity, expectedInventoryVersion, expectedRequirementVersion | Verify current category/availability/target, new delivery AVAILABLE |
| POST /deliveries/{id}/claim | expectedVersion | Identity from authenticated volunteer |
| POST /deliveries/{id}/release | expectedVersion | Assigned volunteer only |
| POST /deliveries/{id}/cancel | expectedVersion | Admin only, AVAILABLE only |
| POST /deliveries/{id}/pickup | expectedVersion, actualQuantity | Owning centre, exact reserved quantity |
| POST /deliveries/{id}/arrive | expectedVersion | Assigned volunteer |
| POST /deliveries/{id}/verify | expectedVersion, actualQuantity, discrepancyReason? | Owning shelter; integer 0..dispatched; meaningful reason required for shortage |
| POST /deliveries/{id}/resolve-discrepancy | expectedVersion, confirmWriteOff:true, resolutionNotes | Active ADMIN; pending verified discrepancy; complete unrecoverable write-off |
| POST /deliveries/{id}/proof-upload (P1) | contentType, sizeBytes | Validate owner/state, create short-lived policy and opaque uploadId |
| POST /deliveries/{id}/proof-confirm (P1) | uploadId, expectedVersion | Validate same recorded uploader, object metadata and delivery scope |

GET lists accept `limit` (default 25, max 50) and optional opaque `cursor`. Only relevant documented filters are accepted: category and status for donations/requirements; category and centreId for admin inventory; category and state for delivery/allocation lists, centreId/shelterId for admin scope; filter available deliveries to AVAILABLE server-side. Other list parameters rejected. Centre/shelter filters cannot broaden actor scope. Use `status` for donation/requirement filters and `state` for delivery/allocation filters. For public collection-centre directory, return active public locations only. GET /health has no auth; all other routes private except directory.

For PATCH reason clearing allow an explicit empty string if needed; limit reason to 500 chars. Never allow direct changes to quantity already reserved or delivered. Server constructs response fields from committed state. If a client loses a response, use the same idempotency key and body or refresh the resource; never automatically resubmit with a new key.

## 4. Response DTO reference and typed client contracts

Use success/error envelopes from Section 2. The following are recommended contract fields and must be implemented consistently. ISO dates are UTC. Omit unauthorized fields instead of exposing internal DynamoDB keys, profile emails, raw audit records or signed tokens.

| DTO | Required fields | Notes |
|---|---|---|
| Me | userId, displayName, role, campaignId, active | organizationId only where assigned; no JWT in DTO |
| PublicCentre | id, name, publicAddress, optional latitude/longitude | no private staff information |
| Organization (admin) | id, type, name, publicAddress, active, version | coordinates if present |
| Donation | id, centreId, category, unit, pledgedQty, receivedQty, condition, status, version, createdAt, updatedAt | donorId only if appropriate for authorized actor; receivedAt when received; origin PLEDGE/WALK_IN |
| Inventory | centreId, category, unit, receivedTotal, available, reserved, inTransit, deliveredTotal, unaccountedQty, writtenOffTotal, version, updatedAt | all quantities per category, no conflation |
| Requirement | id, shelterId, category, unit, urgency, requestedQty, activeAllocatedQty, deliveredQty, remainingToDeliver, unallocatedNeed, overcommittedQty, status, version, updatedAt | reason only for authorized operations users |
| Proposal | centreId, shelterId, requirementId, category, unit, quantity, urgency, distanceKm (nullable), reason, expectedInventoryVersion, expectedRequirementVersion | snapshot, not a committed task; re-preview between shared-row confirmations |
| Delivery | id, centreId, shelterId, requirementId, category, unit, quantity, state, version, createdAt, updatedAt | volunteerId and authorized operational details only to participants/admin; timeline timestamps where applicable |
| AvailableDelivery | id, centreId, shelterId, category, unit, quantity, state, urgency (derived from requirement), version | minimal pickup/destination information suitable for volunteer decision; no beneficiary info |
| AnalyticsOverview | campaignId, generatedAt, period, organizations, donations, inventory, requirements, deliveries, volunteers, breakdowns, activity, trends, attention, quality | Administrator-only Milestone 14 contract; full fields and metric scopes are defined in the Milestone 14 section and shared strict Zod schema. No manager analytics endpoint is enabled. |
| AuditEvent | id, action, entityId, actorId, actorRole, occurredAt, requestId | safe delta/state transition only; admin |
| ProofUpload (P1) | uploadId, url, fields, expiresAt | short-lived direct S3 POST; do not log or cache |
| ProofRead (P1) | url, expiresAt | short-lived authorized GET |

`GET /health` returns success with `data: { "status": "ok" }` and requestId, no account/region secrets. Allocation preview success data can use `{ "proposals": [...], "generatedAt": "...", "remainingUnallocated": [...] }` with remaining quantities grouped by requirement; use explicit proposal version fields. Lists return a data array plus meta.nextCursor. All errors follow Section 2; frontend must tolerate API Gateway's own error body. For optional proof-upload retries, return the same uploadId with a newly short-lived policy only while the existing authorization remains valid and unconfirmed; never cache signed links.

Delivery detail reads project authorized operational locations as `centre` and `shelter`, each containing `id`, `name`, `publicAddress` and an optional latitude/longitude pair. These fields are returned only to the assigned volunteer, owning centre/shelter managers and campaign admin. Unclaimed-task volunteer reads retain the minimized AvailableDelivery DTO. Locations are read from existing organization records, never duplicated into the delivery record. Lists and mutation responses retain their existing DTO fields; verification actor identity is recorded in the immutable audit event.

Use 409 reason codes consistently: DELIVERY_ALREADY_CLAIMED, STALE_VERSION, INSUFFICIENT_STOCK, REQUIREMENT_CHANGED, INVALID_TRANSITION, QUANTITY_MISMATCH, IDEMPOTENCY_KEY_REUSED. Map malformed values to VALIDATION_ERROR, forbidden to FORBIDDEN, absent/out-of-scope ID to NOT_FOUND, unsupported or too-large body to appropriate 400/413, and transient throttling to RATE_LIMITED. Gateway can produce a distinct body for 401/429; normalize in client.

The mathematical quantities and physical fields are defined in [DATABASE_SCHEMA.md](DATABASE_SCHEMA.md); the allowed state changes are in [SYSTEM_ARCHITECTURE.md](SYSTEM_ARCHITECTURE.md).

## 5. Frontend integration contract

Frontend already uses Redux Toolkit / RTK Query, React Hook Form, Zod and Amplify Auth. Configure a single base API slice with fetchBaseQuery, fresh access token from fetchAuthSession, feature endpoints with typed DTOs and cache tags.

- Invalidate inventory, requirements, deliveries and analytics after confirmed mutations that change them.
- Use refetchOnFocus/refetchOnReconnect and manual refresh; limit polling (e.g. 30–60 seconds only on visible task views if needed). Avoid aggressive polling, background refresh storms and direct optimistic stock updates.
- For duplicate claim 409, show friendly conflict, refresh available tasks and current delivery state.
- For stale requirement/allocation version, refresh data and prompt review; never silently overwrite.
- A 401 triggers safe session recovery/sign-in. A 403 must not retry as login failure. Avoid infinite retries.
- Generate one idempotency key per original user action; preserve key and payload for retry after uncertain response.
- Clear user-specific RTK Query data on sign-out/account switch. Do not persist access tokens in Redux or manually copy them to localStorage. Use Amplify's supported session management and secure browser configuration.
- PWA service worker must not cache protected API responses or proof URLs. No offline stock/claim mutations.
- Use HTTPS deployed origin, explicit API Gateway CORS origins (dev and actual Amplify preview/production domain), methods GET/POST/PATCH/OPTIONS and headers Authorization, Content-Type, Idempotency-Key. CORS does not replace auth. For Bearer-token API avoid credentials-enabled wildcard CORS.
- Frontend can use mock fixtures to begin UI work, but label as demo; replace important workflows with deployed API and real database state for submission.

The frontend sees only normal JSON HTTP responses; implementation never depends on EC2, Express or database credentials.

## 6. API integration tests and boundaries

Test every route with its allowed actor and a wrong-role/wrong-organization actor. Require actual access tokens for deployed tests and verify expired/ID tokens are rejected. Test stale versions, concurrent claim responses, idempotency key conflicts, invalid count, insufficient stock, changed requirements, pagination through filtered-empty pages and frontend cache invalidation. Test P1 presigned proof routes only if deployed; ensure no sensitive URLs in logs and no public object access. API documentation is a contract, not evidence of implementation.

Official references: [API Gateway HTTP JWT authorization](https://docs.aws.amazon.com/apigateway/latest/developerguide/http-api-jwt-authorizer.html), [SAM JWT authorizer example](https://docs.aws.amazon.com/serverless-application-model/latest/developerguide/serverless-controlling-access-to-apis-oauth2-authorizer.html), [Cognito pricing](https://aws.amazon.com/cognito/pricing/).

## Milestone 12.1 delivery discrepancies

This section supersedes the former exact-count shelter verification rule only; collection-centre pickup remains exact. Cognito JWT, active profile, campaign/organization scope, strict bodies, HTTP envelopes, expected versions and persistent Idempotency-Key semantics remain. No automatic replacement allocations or volunteer penalties.

| Route | Authorization / contract | Response |
| --- | --- | --- |
| POST /deliveries/{id}/verify | Owning active shelter manager, active centre/shelter, awaiting verification. `{expectedVersion,actualQuantity,discrepancyReason?}`; actualQuantity integer 0..dispatched quantity. Trimmed reason 5..1000 chars required if short. | 200 Delivery DTO with actualReceipt fields below |
| GET /deliveries | Existing scopes; optional ADMIN-only `discrepancyStatus=PENDING_REVIEW` or `RESOLVED`, existing category/state/centre/shelter/limit/cursor. | Existing bounded list envelope; default 25/max 50 evaluated rows, possibly empty with continuation |
| GET /allocations | ADMIN; same discrepancyStatus filter supported for existing workspace. | Existing bounded delivery list envelope |
| POST /deliveries/{id}/resolve-discrepancy | Active ADMIN; `{expectedVersion,confirmWriteOff:true,resolutionNotes}`; trimmed notes 5..2000 chars. Pending verified discrepancy only, entire authoritative missing quantity. | 200 Delivery DTO with ADMIN resolution fields |

Delivery DTO retains quantity as original allocation, and gains optional dispatchedQty, actualReceivedQty, missingQty, discrepancyReason, discrepancyStatus (NONE/PENDING_REVIEW/RESOLVED), verifiedBy, resolvedAt. ADMIN-only fields: resolutionNotes, resolvedBy. Existing timeline, version and location projections remain. Available volunteer task DTO is unchanged and minimized. Inventory DTO adds unaccountedQty and writtenOffTotal; valid legacy absence means zero. See DATABASE_SCHEMA.md for field conservation and safe arithmetic.

New verification responses always include dispatchedQty, actualReceivedQty, missingQty, discrepancyStatus and verifiedBy. Historical exact VERIFIED read projections derive quantity as actual receipt; legacy saved idempotency responses remain valid without new attributes. No actual-receipt fallback is permitted for unverified records. Full/partial/zero receipt all result in VERIFIED; requirement fulfillment uses actualReceivedQty exclusively.

Example: `{expectedVersion:4,actualQuantity:46,discrepancyReason:"Counted 46 jackets in the handover"}` for 50 dispatched records missingQty=4/PENDING_REVIEW. With target 60 and no other commitments, deliveredQty=46, activeAllocatedQty=0 and remainingToDeliver=unallocatedNeed=14. Server derives every inventory/requirement identity and missing quantity. Extra client-derived quantity/campaign/actor fields fail strict validation.

Invalid count/reason/notes/confirmation returns 400 VALIDATION_ERROR. Unauthenticated requests follow existing 401; wrong-role/campaign/inactive actor 403, inaccessible manager delivery 404. Stale versions, repeated transition or concurrent inventory/delivery changes return 409 with existing conventions; changed idempotent payload is 409 IDEMPOTENCY_KEY_REUSED. Transactional failures leave no partial audit, stock, fulfillment or response records. Unknown outcomes retain body/key for same-submission retry. No raw reasons/notes are logged.

Write-off transfers only unaccountedQty to writtenOffTotal. It leaves receivedTotal, available, reserved, inTransit, deliveredTotal and requirement deliveredQty unchanged. Cases may remain pending indefinitely; there is no auto-resolution, partial resolution, recovery, return, compensation or penalty endpoint.

## Milestone 14 analytics

`GET /analytics/overview?period=campaign|7d|30d` uses the existing Operations Lambda and JWT authorizer. Default: `campaign`. Only a current active campaign ADMIN may read it; authorization is rechecked after source retrieval. Unknown or duplicate query parameters return 400. No caller-supplied campaign selector is supported.

Response: existing `{ success: true, data, requestId }` envelope. The shared strict Zod contract is `Backend/src/schemas/analytics.ts`. Data contains campaignId, generatedAt, period, organizations, donations, donationCategories, inventory, inventoryCategories, requirements, requirementCategories, priorities, deliveries, volunteers, centres, shelters, volunteerContributions, activity, trends, attention and quality.

The period selects UTC receipt/verification activity and daily trends only. Current inventory/status/requirements and lifetime campaign totals remain explicitly campaign-wide. `7d` and `30d` include today and the preceding 6 or 29 UTC calendar days. Verified fulfillment uses actual shelter receipts, including zero and partial receipts. Current-request fulfillment is quantity-weighted and capped per requirement; withdrawn contributions are retained separately. Missing denominator/duration/date-supported metrics return null rather than invented zero values.

Sources: strongly consistent, bounded campaign partition Queries for ORG, DONATION, INV, REQ, DEL and MEMBER; no Scan, Cognito queries, new indexes or writes. Each partition is limited to 2,000 records/100 pages with repeated-cursor detection and a bounded request budget. Retrieval or validation failure returns a sanitized error, never partial campaign totals. Inventory conservation differences appear in quality warnings without modifying counters. Cross-partition differences are near-current observations, not conclusive corruption. No location fields, Cognito identifiers, credentials or tokens appear in the response.

IAM addition: OperationsFunction Query only on the existing table, restricted to exact campaign DONATION and MEMBER leading keys; existing read permissions cover the other partitions. Existing resource logical IDs and lifecycle flags are unchanged. See [Milestone 14 implementation and verification](MILESTONE_14_ANALYTICS_REPORT.md).

## Milestone 13 location contracts

| Route | Addition | Authorization/result |
| --- | --- | --- |
| GET /organizations | Existing documented route now implemented; limit/cursor | Active campaign ADMIN; active organizations; 25 default/50 max evaluated rows |
| GET /deliveries and /allocations | Optional query includeLocations=true | Existing authorized scopes; read-time centre/shelter projections using one bounded BatchGet |
| GET /deliveries/available | No location extension | Location mode rejected; minimized volunteer DTO unchanged |
| POST /allocations/generate | Optional JSON includeLocations:true | ADMIN; locations from existing planner organization snapshot; former shape by default |

Organization DTO: strictly id/name/publicAddress/type(CENTRE or SHELTER)/active/version/updatedAt and optional paired latitude/longitude. Location projection: id/name/publicAddress/optional coordinates; endpoint IDs match centreId/shelterId. Coordinate values are finite and within geographic bounds, zero valid. No storage keys/private profiles. PublicCentre access/fields remain active public centres only.

Location-mode cursors are separately scoped; ordinary legacy cursor hashes are preserved. Assigned volunteers/owning managers receive endpoints only for authorized deliveries. Release removes previous exact-location caches before refetch. Strict frontend Zod validators accept the new optional projections and reject incomplete pairs. Existing mutation/confirmation DTOs, response envelopes, errors, JWT/CORS and persistent responses are unchanged. No public geocoding or organization-editing endpoint. See [MAPS_LOCATION_MILESTONE.md](MAPS_LOCATION_MILESTONE.md).
