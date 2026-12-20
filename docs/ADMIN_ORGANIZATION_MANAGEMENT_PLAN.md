# Milestone 13.2 - Administrator organization and user management plan

Status: **audit and proposed architecture only; approval required before implementation**. Interactive Mapbox rendering remains deferred to 13.3. This audit changes no application source, tests, dependency manifests, application contracts, infrastructure templates, credentials or cloud data.

Management is feasible in the existing single-table architecture. Prerequisites are first-login challenge support, durable provisioning recovery, transaction-level deactivation safeguards and reviewed privacy metadata. **Geocoding has an unresolved licensing gate:** current Mapbox API documentation ties use of geocoding responses to a Mapbox map, conflicting with map-free 13.2. Keep search disabled/manual entry available until the owner resolves that conflict with Mapbox or defers search to 13.3. Payment approval alone does not establish a license exception.

**Confirmed** below identifies repository findings; **Proposed** identifies future designs, routes, schemas and IAM changes. [Audit evidence](admin-organization-audit/verification.json) records validation and source preservation.

## 1. Current repository state

**Confirmed.** The working tree contains uncommitted map-removal work: deleted renderer files, relocated location helpers, changed consumers/tests/configuration and new cleanup reports. PriorityRequirementCard.tsx also has a local modification. All were preserved. [Initial status](admin-organization-audit/initial-status.txt) and [source hashes](admin-organization-audit/initial-source-hashes.json) capture the starting point. No applicable AGENTS.md was found in the workspace or its ancestors.

Read the current API_SPECIFICATION, DATABASE_SCHEMA, SYSTEM_ARCHITECTURE, BACKEND_TECH_STACK, FRONTEND_TECH_STACK, WarmBridge_UI_UX_Guidelines, MAP_REMOVAL_MILESTONE and MAP_REMOVAL_TODO documents. They contain historical descriptions and proposed endpoints as well as implemented behavior; actual source/SAM determine what currently exists. The cleanup notice supersedes old rendering descriptions. Authoritative contracts are not rewritten by this plan.

| Mapping check | Confirmed result |
| --- | --- |
| Frontend/src/features/maps | Absent; not restored. |
| Leaflet/React Leaflet and related packages | Absent from manifest/lockfile. |
| Frontend integrations | No runtime OSM tiles, Nominatim, Leaflet or Mapbox renderer imports. Historical reports and negative tests retain these names. |
| Mapbox dependency | mapbox-gl 3.37.0 installed, unused. |
| Geography | Provider-independent coordinate validation, location details, directions and distance formatting remain under features/locations. Existing Haversine/ordering tests remain. |
| Environment | VITE_MAPBOX_ACCESS_TOKEN exists; its value was not printed. .env.local remains ignored and unchanged. |

Frontend: React 19, TypeScript 6, Vite 8, Tailwind 4, RTK Query, React Hook Form, Zod and Amplify Auth. Backend: native Node.js 22 Lambda, TypeScript 5.9, Zod, SDK v3 and one DynamoDB table. Cognito SDK is currently development-only for operator scripts; runtime provisioning would require moving it to production dependencies. Native fetch can implement the future server proxy without a browser geocoder SDK.

## 2. Existing capabilities and missing functionality

| Area | Confirmed implementation | Missing for 13.2 |
| --- | --- | --- |
| Admin navigation | Overview, Allocations, Inventory, Requirements, My profile. | Organization and volunteer management. Design-document Users navigation is not implemented. |
| Actual routes | /admin, /admin/allocations, /admin/inventory, /admin/requirements and detail, /admin/deliveries/:id, /admin/profile. | Organization/user management pages. |
| GET /organizations | ADMIN only; active campaign organizations, 25 default/50 maximum evaluated items, cursor, addresses/coordinates/version. | Inactive management view, exact detail, creation, edits, lifecycle and manager association. |
| GET /collection-centres | Active CENTRE records, no staff/profile data. | Explicit stored privacy classification. The name publicAddress does not establish third-party disclosure permission. |
| GET /me and authorization | Consistent profile read; verified access-token sub, active profile, server-controlled role/campaign. | Administrative profile directory, writes and Cognito lifecycle APIs. |
| Transactions | Conditional actor/org/entity checks, immutable audit and durable committed-result idempotency. | Cross-service saga, operation records, email reservation and deactivation barrier. |
| Infrastructure | Seven public/identity/domain/registration functions, explicit JWT routes, scoped table policies. | Runtime Cognito administrative grants and secure server-side Mapbox configuration. |

Sources: [router](../Frontend/src/app/router.tsx), [layout](../Frontend/src/layouts/DashboardLayout.tsx), [operations handler](../Backend/src/handlers/operations.ts), [organization reads](../Backend/src/repositories/organization-map.repository.ts), [organization repository](../Backend/src/repositories/organization.repository.ts), [profile repository](../Backend/src/repositories/profile.repository.ts), [authorization](../Backend/src/middleware/auth.ts). Analytics, audit-read and optional proof routes appear in the specification but not the actual SAM route catalogue; do not claim they can be reused as deployed APIs.

**First-login gap:** features/auth/session.ts accepts DONE and CONFIRM_SIGN_UP, signs out for other steps and shows a coordinator message. No confirmSignIn/new-password challenge state exists. An invitation-created account cannot currently finish first login.

**Operator provisioning:** seed-demo.ts uses AdminCreateUser(SUPPRESS), an operator-chosen permanent password and conditional profile writes for a fixed synthetic target. It suppresses invitations and bypasses first-login password change. It must not become the runtime provisioning service. recover-donor.ts is reviewed recovery of a confirmed, verified identity's missing DONOR profile only. Post-confirmation registration is donor-only and must retain that boundary.

**Separate existing limitation:** CentreOverview and ShelterOverview request the ADMIN-only organization list to resolve their names. Real authorization can return 403, leaving existing reference fallbacks. Do not widen that endpoint during this milestone; report or separately approve a minimized own-organization context endpoint if needed.

## 3. Proposed frontend architecture

Preserve the navy/amber/Inter shell, sidebar behavior, shared controls, review dialogs, mobile cards and 44px targets. Add three administrator destinations without redesigning the overview or other role pages.

| Proposed routes | Purpose |
| --- | --- |
| /admin/collection-centres; /new; /:id; /:id/edit | Shared organization list/create/detail/edit with fixed CENTRE type. |
| /admin/shelters; /new; /:id; /:id/edit | Same feature, SHELTER type, protected/manual default. |
| /admin/volunteers; /new; /:userId; /:userId/edit | Volunteer directory, provisioning, permitted edits and lifecycle. |

Suffixes above are relative to each listed base. Manager invitation/association lives inside organization details and reuses a managed-user form. No form can choose ADMIN, promote DONOR or change campaign. Role comes from context and is validated independently by the backend. User IDs remain opaque/URL encoded. Existing ADMIN RoleGuard provides UX; backend authorization remains mandatory.

Proposed files/features:

- features/organizations: contracts.ts, api.ts, OrganizationList.tsx, OrganizationForm.tsx, OrganizationDetails.tsx, OrganizationManagers.tsx, OrganizationLifecycle.tsx.
- features/managed-users: contracts.ts, api.ts, ManagedUserForm.tsx, ManagedUserDetails.tsx, ProvisioningStatus.tsx, InvitationAction.tsx.
- features/locations: retain existing helpers; add LocationInput.tsx, AddressAutocomplete.tsx, geocoding-api.ts and geocoding-contracts.ts.
- pages: AdminOrganizationsPage.tsx, AdminOrganizationPage.tsx, AdminOrganizationFormPage.tsx, AdminVolunteersPage.tsx and AdminVolunteerPage.tsx.

Use existing RTK Query injection for management lists/details and committed-result invalidation. Separate management DTOs/tags preserve strict existing public/delivery/Me responses. Keep query text, temporary suggestions/tickets and passwords in transient component/auth memory, outside persistent Redux, RTK response caching, URLs/history, local/session storage and service-worker caches. Abort stale searches and compare request generations; clear on query/classification/session/scope changes and unmount.

Conservative creation UX: save an inactive manual organization first, explicitly review PUBLIC classification, then enrich the existing record through autocomplete. These are two explicit submissions, not autosave. Unknown/new shelter input is never sent to a provider. A single-form create-with-search would need a separately approved server-owned, privacy-reviewed draft design.

Add first-login support in the existing auth feature: transient newPasswordRequired state, labelled new-password/confirmation form, required attributes and confirmSignIn. Preserve the challenge instead of signing out; credentials/challenge sessions never enter serialized Redux. Only DONE permits /me/profile navigation. Cancel/expiry clears state; reload requires signing in again. Follow deployed password rules, not the operator's permanent-password shortcut. [Amplify multi-step sign-in](https://docs.amplify.aws/react/frontend/auth/multi-step-sign-in/).

## 4. Proposed backend architecture

Keep handler -> service -> repository separation, strict Zod, current response/cursor/idempotency utilities and SDK clients.

- AdminManagementFunction owns organization/user actions and operation status/retry, with scoped Cognito grants and no Mapbox credentials.
- AdminGeocodingFunction, initially disabled and conditional on licensing approval, owns provider traffic. It has no Cognito management grant. This separation limits permission exposure.
- Preserve OperationsFunction's legacy GET /organizations. Its management read mode can reuse that integration; new exact routes use the new management handler. One method/path has one integration.
- Add management, provisioning, operation and deactivation services/repositories. No new table, ORM, VPC, NAT Gateway, Step Functions, queue or daemon is required for this bounded first version.
- A request advances durable work within its deadline; explicit retry resumes it. GET status is read-only. No claim of automatic background progress after a Lambda returns. An unattended reconciler/schedule would need separate approval.

Current idempotency stores committed successful responses, not in-flight locks. Reuse it to atomically persist a minimal accepted 202/operation ID before a Cognito call; keep versioned progress in a separate management-operation record. Do not mutate the saved accepted response as the job advances. Reauthorize replays/retries.

## 5. Exact proposed API contracts

These are proposals only. Protected requests require the existing access-token JWT authorizer and a current active campaign ADMIN. No client campaign/actor/PK/SK/pool/credentials or arbitrary privilege/status assignment. Strict objects reject unknown keys. JSON <=32 KiB; trimmed text rejects control characters; expectedVersion is a positive safe integer. UUID Idempotency-Key is required on persistent mutations/actions, reused with the same body after uncertain responses. IDs for new organizations/operations are server UUIDs; Cognito user IDs remain opaque, not assumed UUIDs.

Lists use limit 25 default/50 maximum evaluated records and actor/campaign/mode/filter-bound cursors. Preserve filtered-empty pages with continuation. Keep existing success/list/error envelopes and requestId, including Gateway error normalization. New DTOs below are management-only.

### Contract notation and validation

- Privacy = PUBLIC | PROTECTED | DEMONSTRATION.
- ManagedRole = CENTRE_MANAGER | SHELTER_MANAGER | VOLUNTEER.
- Pair = {latitude:number,longitude:number}, finite/inclusive [-90,90]/[-180,180]; zero valid.
- ManualLocation = {mode:"MANUAL",publicAddress:string,coordinates:Pair|null}. Null clears both; address 1..500 characters.
- ResolvedLocation = {mode:"MAPBOX_PERMANENT",resolutionId:UUID}. No client address/coordinate override.
- ManagementMutation = {id:string,version:positiveInteger,active:boolean}.
- AcceptedOperation = {operationId:UUID}; replay retains the original 202.
- Name 2..150 characters; displayName reuses existing 2..100 validator; email trimmed/validated <=128. Normalize email for case-insensitive pool/conflict lookup only, never sub. Reason 5..500 characters.

Organization id/type/campaign/createdAt and managed-user sub/role/campaign/email are immutable here. Email changes, existing-account adoption and promotions require a separate verified workflow. PUBLIC classification requires an explicit reviewed reason and confirmPublicDisclosure:true. Synthetic records cannot be relabelled genuine.

### Organization endpoints

| Method/path | Exact allowed request | Result |
| --- | --- | --- |
| GET /organizations | Existing limit/cursor unchanged. Management mode adds view=management, type=CENTRE or SHELTER optional, active=true/false/all (default all). New filters require management mode. | 200 list; unchanged legacy DTO or new management DTO. |
| GET /organizations/{id} | No body. | 200 OrganizationManagementDto. |
| POST /organizations | {type,name,location:ManualLocation,locationPrivacy,privacyReviewReason,confirmPublicDisclosure?} | 201 ManagementMutation; creates inactive. |
| PATCH /organizations/{id} | {expectedVersion,name?,location?:ManualLocation or ResolvedLocation,locationPrivacy?,privacyReviewReason?,confirmPublicDisclosure?}; >=1 editable field. | 200 ManagementMutation. |
| POST /organizations/{id}/activate | {expectedVersion,reason,confirm:true} | 200 ManagementMutation after readiness checks. |
| POST /organizations/{id}/deactivate | {expectedVersion,reason,confirm:true} | 202 AcceptedOperation. |

Location omission preserves address/coordinates. An edit supplies the whole location union; only manual mode allows coordinate clearing. Classification changes require review; becoming PUBLIC is a prior explicit classification action, not permission inferred from typing a search query. Reject location moves during logistics commitments/pending discrepancies because existing deliveries project current organizations, not historical address snapshots. Name-only edits do not move stock.

OrganizationManagementDto is exactly {id,type,name,publicAddress,active,version,createdAt,updatedAt,latitude?,longitude?,locationPrivacy:Privacy|"UNREVIEWED",locationSource:"MANUAL"|"MAPBOX_PERMANENT"|"DEMONSTRATION"|"LEGACY_UNKNOWN",managerCount:nonnegativeInteger,managementOperationId?:UUID}. Coordinate fields occur together. If management-directory coverage is unknown, return 503 MANAGEMENT_DIRECTORY_NOT_READY rather than managerCount:0. Keep new fields out of legacy/public/operational DTOs.

Activation needs reviewed address/classification, no conflicting operation and >=1 correctly bound ready/active manager. Coordinates may remain missing; planner distance remains null. Existing receipt logic conditionally initializes absent inventory, so creating a centre needs no invented stock or mandatory zero-row seeding.

### Users, invitations and recovery

| Method/path | Exact allowed request | Result |
| --- | --- | --- |
| GET /users | role:ManagedRole? (default all three), organizationId?, active=true/false/all (default all), limit/cursor. | 200 ManagedUserDto list, only these three roles. |
| GET /users/{userId} | No body. | 200 ManagedUserDto, campaign scoped. |
| POST /users | {email,displayName,role:"VOLUNTEER"} OR {email,displayName,role:"CENTRE_MANAGER"|"SHELTER_MANAGER",organizationId,expectedOrganizationVersion} | 202 AcceptedOperation; no password input. |
| PATCH /users/{userId} | {expectedVersion,displayName?,organizationId?,expectedOrganizationVersion?}; >=1 edit, organization fields only together for a manager. | 200 ManagementMutation for name-only; 202 AcceptedOperation for reassociation checks. |
| POST /users/{userId}/activate | {expectedVersion,reason,confirm:true} | 202 AcceptedOperation. |
| POST /users/{userId}/deactivate | {expectedVersion,reason,confirm:true} | 202 AcceptedOperation. |
| POST /users/{userId}/invitation | {expectedVersion,confirmResend:true}; only owned FORCE_CHANGE_PASSWORD identity. | 202 AcceptedOperation; explicit resend may rotate temporary credential. |
| GET /management-operations/{operationId} | No body. | 200 ManagementOperationDto; read-only. |
| POST /management-operations/{operationId}/retry | {expectedVersion} plus Idempotency-Key. | 202 for the same recoverable operation, not another identity. |

ManagedUserDto = {userId,displayName,role:ManagedRole,organizationId?,active,version,createdAt,updatedAt,provisioningState:"READY"|"PENDING"|"BLOCKED"|"REQUIRES_REVIEW",cognitoEnabled:boolean|null,invitationState:"NOT_REQUESTED"|"QUEUED"|"FAILED"|"UNKNOWN",operationId?}. Lists omit email. Detail may add email only from a verified admin-managed identity record. Never expose raw attributes, canonical usernames, credentials or storage keys. Null Cognito status means unknown, not disabled. Legacy users without verified correspondence remain REQUIRES_REVIEW.

ManagementOperationDto = {operationId,kind:"PROVISION_USER"|"ACTIVATE_USER"|"DEACTIVATE_USER"|"REASSOCIATE_MANAGER"|"RESEND_INVITATION"|"DEACTIVATE_ORGANIZATION",targetId?,state:"PENDING"|"RUNNING"|"SUCCEEDED"|"BLOCKED"|"RETRYABLE"|"REQUIRES_REVIEW",stage,version,createdAt,updatedAt,retryAllowed:boolean,errorCode?,blockers?:[{code,count}]}. Stage is a server enum defined by kind's sequence in sections 7-9, not a provider message. BLOCKED is terminal business refusal; a new reviewed intent/current version/key is required after blockers change. RETRYABLE resumes incomplete work. REQUIRES_REVIEW cannot be browser-forced. Section 9 defines blocker codes.

A 202 is acceptance, not success; UI waits for SUCCEEDED. No DELETE, arbitrary-role/profile setter, password setter, admin creation, account-adoption or generic Cognito proxy endpoint is proposed.

### Conditional geocoding endpoints

| Method/path | Exact allowed request | Result |
| --- | --- | --- |
| POST /organizations/{id}/address-suggestions | {expectedVersion,query,confirmPublicAddress:true,requestId:UUID}; ephemeral, no durable idempotency response. | 200 {requestId,suggestions:[{label,selectionToken}],expiresAt}; <=5. |
| POST /organizations/{id}/address-resolutions | {expectedVersion,selectionToken} plus Idempotency-Key. | 202 {resolutionId}; stable accepted response committed before provider dispatch. |
| GET /organizations/{id}/address-resolutions/{resolutionId} | No body; same actor/org binding. | 200 {resolutionId,state:"READY",publicAddress,latitude,longitude,expiresAt} from verified permanent response, or {resolutionId,state:"PENDING"|"REQUIRES_REVIEW"}; read-only. |

Resolution is not organization persistence. Its accepted idempotency response stays 202 even if the backend finishes immediately; GET supplies the preview and never retries a provider call. Final PATCH supplies resolutionId; the server copies verified fields. No client permanent:true/proof boolean, provider URL, filter override, feature index or arbitrary coordinates in resolved mode. Manual entry remains available with the service entirely off.

New safe codes: ORGANIZATION_IN_USE, USER_IN_USE, MANAGER_ASSOCIATION_CONFLICT, MANAGEMENT_OPERATION_IN_PROGRESS, MANAGEMENT_DIRECTORY_NOT_READY, IDENTITY_CONFLICT, PROVISIONING_REVIEW_REQUIRED, LOCATION_SEARCH_NOT_ALLOWED, GEOCODING_DISABLED, ADDRESS_SELECTION_EXPIRED, ADDRESS_SELECTION_MISMATCH, ADDRESS_AMBIGUOUS, RESOLUTION_EXPIRED, alongside STALE_VERSION/IDEMPOTENCY_KEY_REUSED. Use 409 for conflicts/expired reviewed intent, 403 for disallowed search, 429 for quotas and safe 503 for unavailable/disabled dependencies or incomplete authoritative checks. No raw AWS/provider errors.

## 6. DynamoDB access patterns and proposed additions

Preserve current keys: Organization CAMP#campaign#ORG / organizationId; Profile USER#sub / PROFILE; Inventory CAMP#campaign#INV / centreId#category; Requirement CAMP#campaign#REQ / requirementId; Delivery CAMP#campaign#DEL / deliveryId; Audit CAMP#campaign#AUDIT / timestamp#uuid; Idempotency IDEMP#sub / routeHash#key. Mutable versions increment; identities/history stay unchanged.

Proposed optional organization fields: locationPrivacy, reviewed metadata and locationSource/provenance. Profile: managementOperationId and tokensValidAfter (epoch seconds). Missing metadata means UNREVIEWED/LEGACY_UNKNOWN and no provider use. Provenance is server-set. Extend all strict readers before writing added fields: additive DynamoDB attributes are not compatible with old strict Zod readers automatically.

| Same-table key | Justification/access |
| --- | --- |
| CAMP#campaign#MEMBER / userId | Queryable directory projection of three managed roles; filter role/org, validate authoritative profile consistently. Update profile/projection in one transaction. |
| CAMP#campaign#MGMT / operationId | Immutable intent, owned target IDs/email when necessary, state/version/stage, owner/epoch/checkpoints and safe errors; never passwords. |
| IDENTITY#poolId / EMAIL#digest(normalizedEmail) | Conditional reservation for provisioning; established hash helper, not raw email key. Pseudonymous PII, never logged/exposed; Cognito remains final authority. |
| CAMP#campaign#CONTROL / MANAGEMENT_FENCE | OPEN/FROZEN, epoch, owner operation, protocol/timestamps. Never TTL-auto-delete/unlock. |
| CAMP#campaign#GEO / resolutionId | Only verified permanent results, actor/org/version binding and consumption metadata. Proposed 15-minute validity/retention; pending records contain no temporary result. |
| CAMP#campaign#RATE / scope#bucket | Atomic distributed quotas with TTL, only IDs/counters, no address/query/results. |

No new table/index is necessary. MEMBER is justified because USER#sub partitions cannot be queried by campaign without Scan/GSI. A transactionally maintained bounded projection avoids an eventually consistent GSI for safety decisions, at the cost of reconciliation. Verify legacy manager/volunteer directory coverage through a separately approved conditional backfill before lifecycle enablement. Enumerate known privileged seed manifest and, if needed, bounded Cognito identities; consistently validate each profile/campaign before writing. Unknown/missing/duplicate coverage must not be treated as zero managers. No runtime table Scan.

Retain the documented bounded MVP (2,000 records/domain, 50 evaluated items/page). Continue filtered-empty pages; safety checks must cover all relevant pages. Deadline/cap means incomplete/review state, never a guessed count. New indexes/counters require a later measured scaling justification.

Reuse audit/idempotency physical keys, adding strict management actions/metadata rather than an arbitrary-object audit schema. Audit IDs/versions/status/changed-field names/blocker counts, not protected addresses, queries, email, tickets or raw responses. Management idempotency saves only minimal resource/operation IDs and versions, not location/invitation content. Actual record migrations need separate approval and must not recalculate stored coordinates.

## 7. Cognito provisioning sequence

Proposed durable saga; Cognito and DynamoDB have no shared transaction:

```mermaid
sequenceDiagram
  participant A as Administrator
  participant S as Management service
  participant D as DynamoDB
  participant C as Cognito
  A->>S: Reviewed user intent and idempotency key
  S->>D: Reserve operation and email; audit and accepted result
  S->>C: AdminCreateUser SUPPRESS
  C-->>S: Canonical identity and immutable sub
  S->>D: Persist identity, then inactive PROFILE and MEMBER
  S->>C: AdminCreateUser RESEND after profile persistence
  C-->>S: Accepted invitation or safe failure classification
  S->>D: Record outcome; activate ready profile conditionally
  S-->>A: Operation status, never a password
```

1. Re-read active ADMIN and derive campaign/pool from server configuration. Validate fixed permitted role, email, displayName, matching manager organization/type/version and no conflicting operation. A manager may be prepared for an inactive organization during bootstrap, without operational permission. Transactionally persist operation, conditional email reservation, organization-linked pending intent, audit and original accepted 202 result before external effects.
2. Reject an existing/ambiguous identity; never promote a donor or attach an account merely because email matches. Do not force an alias. Follow the pool's existing case-insensitive email username rules.
3. AdminCreateUser uses SUPPRESS/EMAIL and Cognito-generated temporary credentials, not administrator/browser passwords. Durably record returned canonical username and immutable sub before profile creation. Never call AdminSetUserPassword(Permanent:true).
4. Transactionally create inactive PROFILE and MEMBER using attribute-not-exists, operation ownership and current actor/org/barrier conditions. Add a separate admin constructor: existing createProfileIfAbsent deliberately accepts active initial profiles for donor recovery and must retain its protections.
5. Only after the profile is durable, issue RESEND for that exact owned FORCE_CHANGE_PASSWORD identity. Cognito generates/sends a fresh temporary credential; the application does not read/store it. Record QUEUED, not DELIVERED. API acceptance cannot prove receipt of the email.
6. With known accepted invitation and correct linkage, conditionally activate profile/MEMBER and mark operation SUCCEEDED/READY. First-login password change is still mandatory. Organization authorization remains separate; inactive organizations cannot perform operational writes. Never mark email_verified true merely because an invitation was requested.
7. Review invitation placeholders and existing seven-day temporary-password expiry, email-only delivery and resend instructions. Review separate email verification/recovery UX before claiming password recovery exists; the current frontend has no complete recovery flow. [Cognito AdminCreateUser](https://docs.aws.amazon.com/cognito-user-identity-pools/latest/APIReference/API_AdminCreateUser.html).

Keep the public PostConfirmation trigger donor-only. Test actual triggerSource sequences so an admin-created password challenge cannot create/overwrite a privileged profile as DONOR. Do not trust clientMetadata or groups for role assignment. Privileged provisioning writes the profile explicitly; no new group-management permission is needed.

Proposed stage enums, persisted and projected by operation kind:

| Kind | Stage values in order / exceptional stages |
| --- | --- |
| PROVISION_USER | RESERVED, CREATE_REQUESTED, IDENTITY_RECORDED, PROFILE_CREATED, INVITE_REQUESTED, INVITE_QUEUED, READY; IDENTITY_UNKNOWN, INVITE_UNKNOWN, REVIEW_REQUIRED. |
| ACTIVATE_USER | RESERVED, IDENTITY_VERIFIED, ENABLE_REQUESTED, ENABLE_CONFIRMED, PROFILE_ACTIVATED; REVIEW_REQUIRED. |
| DEACTIVATE_USER | RESERVED, SAFETY_CHECKING, PROFILE_DISABLED, DISABLE_REQUESTED, DISABLE_CONFIRMED; BLOCKERS_FOUND, REVIEW_REQUIRED. |
| REASSOCIATE_MANAGER | RESERVED, SAFETY_CHECKING, ASSOCIATION_COMMITTED; BLOCKERS_FOUND, REVIEW_REQUIRED. |
| RESEND_INVITATION | RESERVED, IDENTITY_VERIFIED, INVITE_REQUESTED, INVITE_QUEUED; INVITE_UNKNOWN, REVIEW_REQUIRED. |
| DEACTIVATE_ORGANIZATION | RESERVED, SAFETY_CHECKING, ORGANIZATION_DISABLED; BLOCKERS_FOUND, REVIEW_REQUIRED. |

State and stage are distinct: transient network errors can leave a stage RETRYABLE; an ambiguous side effect can make it REQUIRES_REVIEW. Final business blockers are BLOCKED. A confirmed external completion and its next durable stage are conditionally recorded; a missing acknowledgement is never invented.

## 8. Partial failure handling and reconciliation

Each external step records its intention first. Operation version plus lease owner/epoch controls advancement; expiry permits conditional takeover, not blind repetition. Unfinished operations/claims must survive the seven-day response-idempotency TTL. Proposed completed-operation retention: 30 days plus immutable audit, subject to approval; email ownership remains while the managed account exists.

| Failure/race | Proposed response |
| --- | --- |
| Organization creation fails | Its DynamoDB transaction rolls back. Organization creation/user invitation are separate explicit intents; no invitation against a nonexistent org. |
| Cognito known success, profile failure | Retain owned username/sub and inactive/missing profile. Retry conditional profile creation after revalidation, never a second Cognito create. |
| Create timeout before durable identity acknowledgement | AdminGetUser can inspect intended email/username, but existence/email/time alone is not operation-ownership proof. Ambiguous correspondence is REQUIRES_REVIEW, not automatic adoption/promotion. A custom trusted operation attribute could improve automatic recovery but needs separately reviewed pool-schema changes; not assumed here. |
| Profile write timeout | Consistently read profile/MEMBER/operation; accept only exact owned identity/role/campaign/org/version correspondence. Conflict stops, never overwrites. |
| Duplicate email/public-signup race | Conditional reservation admits one admin intent; Cognito remains final authority. Username/alias conflicts become IDENTITY_CONFLICT/review. Never promote an existing public donor. |
| Concurrent admins/reassociation | Target operation binding, expected versions and conditional email/member writes admit one winner. Old-org commitments block moving a manager; new org must match role/type/campaign. |
| Lost HTTP response | Same key/body returns original operation ID. Changed body conflicts. GET status is authoritative. After TTL, durable identity/target/email guards still prevent account adoption; do not promise indefinite original-response replay. |
| Invitation failure/timeout | Keep access inactive until reconciled. Distinguish FAILED/UNKNOWN. Explicit reviewed resend may deliver twice and invalidate an earlier temporary password. Never resend to a confirmed account as an implicit password reset. |
| Known orphaned new identity | Prefer retained disabled identity with operation for recovery. Compensate only when ownership is proven; never delete/disable an ambiguous existing account. |
| Cognito disable fails | Application profile stays inactive; show identity-disable pending and retry exact owned target. Do not reactivate to disguise failure. |
| Activation partial failure | Profile remains inactive until external enable/checks succeed. Version/owner conditions prevent an old enable attempt undoing a newer deactivation. |
| Crash under management fence | FROZEN persists with recoverable operation/epoch. No TTL automatically unlocks business writes or claims completion. |

Retry reauthorizes the current administrator and target scope, and resumes only a server-approved repeatable stage. Never repeat uncertain CreateUser/RESEND just because Lambda retried. Transition/audit writes commit atomically. GET status never changes Cognito or advances work.

Plan a dry-run-first reconciliation report/script for stuck operations, owned identities, profile/member correspondence and leases. Its apply path needs explicit reviewed operator targeting/approval, following existing scripts. No reconciliation/cloud account query was performed in this audit.

## 9. Safe deactivation and concurrency

Normal deactivation is not emergency offboarding. Never delete history, release stock, cancel reservations or change delivery state automatically.

| Target | Proposed blockers |
| --- | --- |
| Centre | Related AVAILABLE/ASSIGNED/IN_TRANSIT/AWAITING_VERIFICATION deliveries; reserved/inTransit/unaccounted stock; pending discrepancies; active/pending manager associations/provisioning. Conservatively also remaining available stock and PLEDGED donations until explicitly resolved. Cumulative delivered/written-off totals do not block. |
| Shelter | Related nonterminal deliveries, activeAllocatedQty, pending discrepancies, active/pending managers. Conservatively open unmet requirements need explicit authorized withdrawal/resolution. Historical fulfilled/cancelled records do not block. |
| Volunteer | Assigned/in-transit/awaiting-verification work and associated unresolved discrepancies, or a conflicting management operation. No automatic release on their behalf. |
| Manager deactivation/reassociation | Relevant org's active logistics, reserved/in-transit stock, pending verification/discrepancy or conflicting operation. For an idle org, warn about removal of its final active manager. Do not invent a replacement or silently deactivate the org. |

Blocker codes: NONTERMINAL_DELIVERIES, RESERVED_STOCK, IN_TRANSIT_STOCK, UNACCOUNTED_STOCK, PENDING_DISCREPANCIES, AVAILABLE_STOCK, PENDING_PLEDGES, OPEN_REQUIREMENTS, ACTIVE_MANAGERS, PENDING_PROVISIONING, DIRECTORY_UNVERIFIED. Counts require complete bounded verification. Reassociation validates both source and destination; immutable historical relationships remain.

Org deactivation requires active managers explicitly reassociated/deactivated first. An idle manager deactivation can leave an explicitly unmanaged active org; warn and provide management actions. A stricter last-manager rule must be designed with combined lifecycle/handover to avoid circular blocking. Donor/admin deactivation, emergency suspension and forced reassignment are outside this milestone.

### Chosen bounded-MVP safeguard: a campaign transaction barrier

Read/check then active=false is unsafe. Existing org version checks alone do not fix it: ordinary reservations/claims do not increment org version, and discrepancy resolution intentionally lacks an org-active condition.

Propose one MANAGEMENT_FENCE item. Every business transaction/management write capable of changing blockers includes ConditionCheck(fence OPEN and supported protocol). Normal writers only read it; they do not update a global version per donation. Deactivation atomically changes it to FROZEN, with current actor/target checks, owner operation, monotonic epoch and audit.

Transactions conflicting with that freeze commit before it or fail their OPEN condition. Query relevant base-table partitions consistently after freeze acquisition. Covered writers cannot add/change blockers during verification. Final target inactive/profile update, MEMBER change, audit, operation result and fence reopening commit atomically, conditioned on the same owner/epoch and versions. With blockers, record BLOCKED/reopen without disabling the target. Failed final commit leaves a recoverable operation, not false success. [DynamoDB isolation](https://docs.aws.amazon.com/amazondynamodb/latest/developerguide/transaction-apis.html).

The trusted management transaction that updates the fence uses its own conditional Update; do not also inject an OPEN ConditionCheck for that same key. DynamoDB forbids two actions on one item in a transaction. Normal writers cannot select a client-controlled bypass. Deduplicate actor/target checks if they reference one physical item, and test transaction shapes/100-item bounds explicitly.

Coverage is mandatory: pledge/receive/cancel/walk-in; requirement create/update; allocation confirm/cancel; claim/release/pickup/arrival/verify; discrepancy resolution; org edits/lifecycle; manager association/provisioning commits; and privileged operator writes. Prefer injecting one check in the shared transaction boundary, auditing direct Put/TransactWrite paths separately. Donor-only profile creation need not affect org safety counts, but cannot create managed-role membership. Seed/configure-location apply tools must cooperate or be prohibited during runtime management. An old writer bypassing the fence invalidates the guarantee.

No Cognito/Mapbox calls while holding this campaign fence. User deactivation completes its local safety check and atomically disables the profile/reopens first; then the durable operation calls Cognito disable. New claims fail current profile conditions. Competing pickup/verification/association writes participate in the barrier, not an assumed-safe check-then-write.

Bound pages/deadlines and checkpoint under an unchanged frozen epoch. Multi-invocation continuation intentionally leaves business writes temporarily blocked with 409 MANAGEMENT_OPERATION_IN_PROGRESS; status is visible and retries explicit. Fencing prevents a delayed prior owner committing after takeover. No automatic TTL unlock. An incomplete query/cap/timeout never means zero blockers. Measure the small campaign and limit work per invocation; maintain a tested recovery path. A brief campaign-wide write pause is the explicit cost of this simple design. Per-org guards/counters are a later scale option, with additional invariants and backfill work.

### User disable/enable and existing JWTs

Disable application profile/MEMBER first, then AdminDisableUser and confirm by AdminGetUser. A failed identity disable leaves local authorization denied. Cognito revocation alone does not make an already-issued token fail a signature/expiry-only verifier; the current profile gate remains essential. [AWS token revocation](https://docs.aws.amazon.com/cognito/latest/developerguide/token-revocation.html).

Activation keeps local profile inactive until exact identity/association verification and Cognito enable succeed. Commit tokensValidAfter with activation; require verified JWT iat at/after the cutoff and a fresh sign-in. Specify conservative second/clock boundaries (next whole-second cutoff, brief wait/re-sign-in guidance); missing/invalid iat is rejected for profiles using this field. This prevents old locally verifiable tokens becoming usable when active turns true again. No need to expose the field in /me. Current actor/version transaction checks still protect in-flight writes. Activation does not bypass first-login password change.

## 10. Conditional Mapbox address autocomplete

This is a disabled technical design, not authorization for provider use. There is no map or paid call in this audit.

1. Require an existing reviewed PUBLIC org, current version, ADMIN/campaign authorization, explicit acknowledgement that the input is a genuine public address, enabled commercial feature gates and quota before outbound traffic. A request classification/consent boolean cannot override a stored protected/unreviewed/demo org.
2. Proposed query policy: >=3 trimmed characters, 500ms debounce, <=256 characters/20 words, no semicolon/control/newline/arbitrary URL. Accessible native combobox, <=5 temporary labels. Use no-store responses; no query/result caching, logs, telemetry, replay recordings or durable ticket storage.
3. Server fixes v6 forward parameters: country=in, worldview=in, language=en, types=address, limit=5, autocomplete=true, permanent=false. No IP/device proximity, GPS, POI API or provider override. [V6 reference](https://docs.mapbox.com/api/search/geocoding/).
4. Return a short-lived authenticated selection ticket from validated results, bound to actor/campaign/org/version/privacy review, request generation, selected mapbox_id and normalized intended-address fingerprint. Use maintained signing primitives/server-managed key, not custom cryptography. Ticket <=120 seconds, only active interaction memory, no save permission for temporary coordinates. Reject tampering/wrong scope/expired tickets.
5. Explicit selection claims a resolution/idempotency/quota record before a permanent request. V6 supports mapbox_id as forward query; query the selected ID with autocomplete=false, permanent=true, same country/worldview/type policy and limit=5. Do not repeat broad text then select features[0].
6. Accept exactly one matching identity, valid paired coordinates, eligible address type and India context. Compare intended-address fingerprint/components to the permanent result. Missing identity, substantial change, contradictory context or ambiguity fails safely and requires refinement/reselection/manual entry. Do not substitute a nearest result or use confidence as authorization. Exact ID still requires the user's review.
7. Persist only a verified permanent response in the resolution record. Display address/coordinates for review; organization remains unchanged. Permanent timeout is unknown billing/outcome: retain PENDING/REQUIRES_REVIEW, do not promise exactly-once provider billing or automatically retry. Do not persist temporary payloads just to recover a crash.
8. Explicit final PATCH sends resolutionId and expectedVersion. Recheck actor/org/current PUBLIC review/version/expiry/unconsumed provenance. Atomically copy server-held fields, increment org version, consume resolution and append audit/idempotency. Same business key replays minimal committed result. Stale classification/version requires new review, never silent overwrite.

V6 is address rather than facility-name/POI search. Ask for street addresses; do not substitute Search Box suggest/retrieve or assume its session/licensing model. Worldview is a regional interpretation, not governmental certification.

Proposed cross-Lambda quotas: 30 temporary requests/minute/admin, five permanent/minute/admin, campaign daily hard allowances of 100 temporary and ten permanent outbound attempts until owner approval of a measured budget. Reserve atomic per-actor/campaign counters before dispatch; no process-memory-only limiter. Gateway 10/sec/burst20 and provider limits are independent, not spend caps. Cancellation after dispatch is not a refund.

Proposed provider deadline two seconds, response <=256KiB, <=5 projected results, no automatic permanent retry, at most one temporary retry only inside remaining request/quota budget. Handle timeout/429/invalid/401/403 with safe errors and manual fallback, never token-bearing URL/exception output. Abort stale responses and also reject old request generations, including a response that arrives after classification/session changes.

## 11. Licensing, account configuration and cost

**Verified public-source findings; account entitlement was not inspected:**

- The [API reference](https://docs.mapbox.com/api/search/geocoding/) prohibits caching temporary results, permits permanent storage and ties response use to a Mapbox map. The [temporary/permanent guide](https://docs.mapbox.com/help/dive-deeper/understand-temporary-vs-permanent-geocoding/) discusses ephemeral UI usage but does not remove that restriction; its example uses older v5 URLs, not the proposed v6 path.
- [Published prices](https://www.mapbox.com/pricing): temporary first 100,000/month free, then first paid band $0.75/1,000; permanent first band $5/1,000 with no free tier. API documentation describes 1,000-request billing blocks. Do not budget one permanent trial as guaranteed $0.005. Taxes/account agreements may differ.
- [Product terms](https://www.mapbox.com/legal/product-terms) and account agreements govern actual rights. A valid GL token does not prove entitlement for permanent storage, map-free UI, public distribution or forwarding provider-derived coordinates to Google navigation.

**Release gate:** get written account/vendor clarification covering the map-free workflow, storage/use/attribution and any provider-derived external directions, or defer geocoding to 13.3. Keep manual entry and GEOCODING_ENABLED=false. Do not add a hidden map to evade the milestone boundary. Approving this architecture does not create a license exception.

Owner approval must cover actual account access/payment, permanent entitlement and pricing, token restrictions and separate spend ceiling. Do not assert an outdated credit-card-only rule as verified current account policy. No authenticated portal, pricing calculator submission, token test or paid request was used here. AWS credits do not pay Mapbox invoices.

Use a separate server credential. Do not copy a browser request token or assume VITE_MAPBOX_ACCESS_TOKEN is the proper backend credential; leave it unchanged for 13.3. Do not invent a geocoding:read scope: verify actual v6 account/token permissions during configuration. Feature/permanent-approval flags are server-owned/off by default.

## 12. Location privacy

Org type, publicAddress and coordinates do not represent PUBLIC/PROTECTED/DEMONSTRATION. Add optional reviewed classification; missing means UNREVIEWED and provider denied. Never infer shelter publicness from admin visibility, a name or valid coordinates.

PROTECTED/unreviewed shelters and DEMONSTRATION use manual address/valid coordinates with zero provider traffic. Preserve synthetic labels and disabled real directions. Known demo IDs are not silently reclassified as genuine. A PUBLIC edit still requires disclosure acknowledgement; selecting a result never grants public classification.

No donor/public shelter directory. Keep assigned-volunteer/owning-manager/admin location rules and minimized available-task DTOs. Newly protected CENTRE records must not enter the public directory. Before enforcing new classification filtering, explicitly review/tag existing public/demo centres in an approved metadata-only migration. Do not automatically promote legacy shelters or rewrite coordinates. Report any effect on legacy centre visibility; unreviewed scope fails closed rather than broadening disclosure.

Keep raw search/tickets/temporary results out of audit, idempotency, traces, analytics, alarms and crash reports. Pending resolution/quota records contain IDs/counters only. Manual mode clears temporary suggestions/derived fields and requires independently supplied data, without automatically copying temporary values into a manual save. Software cannot prove the human origin of every manually typed address; do not claim it can. No client claim of permanent provenance substitutes for a verified server resolution.

## 13. Required IAM and SAM changes

**Confirmed:** existing logical IDs: WarmBridgeTable, WarmBridgeUserPool, WarmBridgeUserPoolClient, WarmBridgeApi; HealthFunction/HealthLogGroup, IdentityFunction/IdentityLogGroup, DonationsFunction/DonationsLogGroup, OperationsFunction/OperationsLogGroup, DeliveriesFunction/DeliveriesLogGroup, RequirementsFunction/RequirementsLogGroup, PostConfirmationFunction, PostConfirmationInvokePermission, PostConfirmationLogGroup. No table index. Table is on-demand, caps100 read/50 write units, expiresAt TTL. HTTP API JWT/CORS already supports GET/POST/PATCH/OPTIONS and Idempotency-Key. Pool uses Essentials, case-insensitive email, public donor signup, PostConfirmation, mixed 12-character password policy, seven-day temporary credentials, SRP/refresh, no browser client secret, and COGNITO_DEFAULT email.

**Proposed least-privilege additions:**

| Role | Grants needed |
| --- | --- |
| AdminManagementFunctionRole | Existing table GetItem/Query and transactional PutItem/UpdateItem/ConditionCheckItem for approved ORG/MEMBER/MGMT/CONTROL/PROFILE/audit/idempotency/email-claim keys. No Scan/DeleteItem. Cognito AdminCreateUser, AdminGetUser, AdminEnableUser, AdminDisableUser on the existing pool ARN. No password setter, deletion, group/pool admin. |
| AdminGeocodingFunctionRole | Read actor/org/control; conditional resolution/rate/operation/audit/idempotency writes only in its scope. SSM GetParameter on two exact approved SecureString parameter ARNs: provider token and selection-signing key. kms:Decrypt only where the selected parameter/key configuration requires it. No Cognito administration. |
| Existing business mutation roles | Table-scoped ConditionCheckItem on CONTROL and only required common-barrier reads. Existing org/profile checks remain. No provider/Cognito grants. |
| OperationsFunctionRole | Management-mode org reads and MEMBER queries for verified manager counts, same table/campaign. Legacy mode unchanged. |
| IdentityFunctionRole | Existing profile read suffices for token cutoff validation; no per-request Cognito API. |
| Reviewed operator role | Narrow separate backfill/reconciliation rights and identity inspection; never inherited by browser/general runtime. |

DynamoDB transaction authorization uses underlying item actions, not a fictional blanket transaction permission. Validate generated policies for transactions containing both USER and campaign keys; IAM table grants do not enforce application ownership. Restrict new leading-key patterns to configured campaign where possible. Keep deployment/operator credentials separate.

Reuse existing pool/table/API logical IDs and physical identities. Add the two justified functions/log groups, explicit JWT route events, bounded timeouts/concurrency and policies. Environment holds pool/table references, flags/quotas and credential parameter names, never values. SecureStrings are owner-provisioned separately, not template defaults/outputs or VITE settings. No extra table/index, public wildcard, VPC/NAT, SES, queue/scheduler or new customer-managed KMS key by default.

Review invitation placeholders without changing username configuration, required pool attributes or client identity. Do not add custom operation attributes by default. If invitation throughput needs SES instead of COGNITO_DEFAULT, require separate approval for verification/sandbox exit/cost/IAM. Current email settings are not proof of reliable invitation delivery.

Changing pool schema/immutable username attributes, key schemas or resource logical IDs can cause replacement or irreversible restrictions. Require actual CloudFormation change-set review before deployment. Adding functions/routes/policies need not replace current identities, but no universal no-replacement promise is possible without the reviewed change set. SAM source is unchanged in this audit.

## 14. Security considerations

- Require current ADMIN/campaign authorization on every management read, write, replay and retry. Client roles/campaign/identities and hidden navigation are not authorization.
- No donor promotion, admin provisioning/deactivation, cross-campaign move, email reassignment, existing-account adoption, force alias, generic status setter or password reset API here. Preserve donor-only signup and operator boundaries.
- Reauthorize before each provisioning stage/privilege commit. An already in-flight external call cannot be atomically recalled when an admin is disabled; fail closed on subsequent application writes and reconcile only proven owned identities.
- Operation IDs replace credentials. Email is restricted detail data; logs/audit are minimized; authenticated/provider responses are no-store. Proposed additional abuse limits: five new-user intents/hour/admin, three resends/hour/target, owner-configurable.
- Fixed Mapbox HTTPS host/path, redirects rejected, bounded validated responses. No arbitrary outbound URL, credential-in-query logging or raw provider exception output.
- Maintain established SDK/auth/signing primitives and key rotation. Signing-key rotation safely invalidates short-lived selection tickets. Backend credentials never enter browser/build output.
- Preserve stock conservation, actual receipt and independent verification. Emergency offboarding with active work needs a separate supervised safety policy, not an undocumented deactivate bypass.

## 15. File-by-file implementation plan

Everything below is a future edit/addition after approval; no empty modules are scaffolded now.

| File/group | Planned change |
| --- | --- |
| Frontend/src/app/router.tsx; layouts/DashboardLayout.tsx | New ADMIN routes/three nav items, existing shell/guards retained. |
| Frontend/src/features/organizations/* and section 3 pages | Shared lists/details/manual form, manager association, reviewed lifecycle actions. |
| Frontend/src/features/managed-users/* | Provisioning/invitation/status/retry UI without credentials. |
| Frontend/src/features/locations/LocationInput.tsx; AddressAutocomplete.tsx; geocoding-api.ts; geocoding-contracts.ts | Manual-first input, transient native combobox and licensed-resolution flow; no renderer SDK. |
| Frontend/src/features/locations/api.ts; services/api.ts | Management-specific contracts/modes/tags, no widened legacy DTOs. |
| Frontend/src/features/auth/session.ts; sessionSlice.ts; pages/LoginPage.tsx; optional NewPasswordPage.tsx | Challenge continuity/confirmSignIn, attributes, cancel/expiry and correct /me timing. |
| Backend/src/handlers/admin-management.ts; admin-geocoding.ts | Exact dispatch, auth/validation/responses, separate IAM responsibilities. |
| Backend/src/schemas/organization.ts; profile.ts; new management.ts/geocoding.ts | Compatible optional readers, strict management requests/operation/provenance schemas. |
| Backend/src/services/organization-management.service.ts; user-provisioning.service.ts; deactivation.service.ts; geocoding.service.ts | Decisions, saga, barrier, verified provider resolution. |
| New repositories: management-operation.repository.ts; member.repository.ts; identity-claim.repository.ts; geocoding.repository.ts | Durable same-table keys, CAS, projection, quotas and consistent reads. |
| Backend/src/repositories/organization.repository.ts; organization-map.repository.ts; profile.repository.ts | Reuse business reads/authorization; management projections and separate inactive admin profile creation. The existing organization-map file is now DTO enrichment, not a reason to remove it. |
| Backend/src/repositories/audit.repository.ts; idempotency.repository.ts; transaction.ts | Strict management audit adapters, accepted-operation responses and shared fence check. |
| Existing donation/receipt/requirement/allocation/delivery/discrepancy services | Audit every mutation path for fence participation, preserving business calculations/state/DTOs. |
| Backend/src/middleware/auth.ts | Profile cutoff/verified-iat validation; no Cognito call per request. |
| Backend/src/config/env.ts; new identity/provider client config | Server references, feature flags, deadlines, safe configuration handling. |
| Backend/template.yaml | Section 13 additions, stable existing logical IDs, reviewed generated IAM/events/logs. |
| Backend/package.json and lockfile | Move Cognito SDK to runtime, add SSM client only if that configuration is approved. No frontend mapping-package addition. |
| Existing seed/configure-location scripts; new management-reconcile.ts/backfill tooling | Compatible strict readers, guarded managed-role writes, dry-run/checkpoint/reviewed apply. Preserve operator Nominatim scope. |
| Frontend tests; Backend/tests/unit and helper/integration fixtures | Section 16 coverage, including genuine conditional transaction/fence semantics. No production test bypass. |
| Authoritative API/database/architecture/frontend/backend docs | Coordinated approved contract/schema/IAM updates during implementation; preserve all historical reports. |

## 16. Testing strategy

Preserve exact baseline failures separately. Do not remove business regressions, alter quantity expectations or suppress lint to claim green.

1. Organization schema/CRUD: immutable keys/type/campaign, strict fields, zero/boundary/incomplete/missing coordinates, null distance, no recalculation, privacy review and version/move conflicts. Existing Haversine/known-distance/stable-ID/accounting tests remain.
2. Authorization: each new endpoint with wrong role/org/campaign/inactive admin, including operation replay/retry and resolution tickets. Verify no shelter details in public/unclaimed volunteer DTOs and no credentials in management output.
3. Cognito mocked integration: stage-by-stage successes/failures, lost-create response, duplicate email/public signup race, conditional inactive profile/member creation, invitation UNKNOWN vs FAILED, no permanent password/force alias/account adoption.
4. Operation/idempotency: same action/key returns same ID; changed body conflicts; competing owners and epoch takeover; old activation cannot undo newer disable; atomic profile/member/audit rollback; resend restricted to first-login status. No assumed atomicity across services or exactly-once email delivery.
5. Deactivation: race freeze against confirm allocation, claim, pickup, arrive, verify, discrepancy resolution, association and provisioning. Either business work wins and blocks deactivation, or freeze/disable wins and blocks competing work. Include blockers on later/filtered-empty pages, caps, timeout/checkpoint recovery, unknown directory coverage and idle-last-manager behavior. Unit memory mocks alone do not certify real DynamoDB isolation; require separately approved isolated integration tests before enabling.
6. Auth: Amplify-shaped new-password challenge, confirmSignIn/attributes/expiry/cancel, no premature /me, cache clearing, no passwords in Redux/storage/history. Verify old pre-cutoff tokens fail after reactivation and fresh tokens pass with defined second/clock boundaries.
7. Geocoder fixtures only until licensing/budget approval: three chars/debounce/max five/India policy, zero traffic for protected/unreviewed/demo/new shelter, tampered/stale/wrong-scope/expired ticket, ambiguity/address changes, malformed/oversized/429/timeout, no temporary persistence/logging. Forged permanent flags/coordinates cannot save resolved mode. Cancellation never implies billing reversal.
8. Browser: all five roles, unchanged non-admin routes, keyboard combobox and review focus/status, 320/375/390/640/768/1024/1280/1440/1920 widths and 200% zoom. Loading/empty/offline/403/409/503/unknown-outcome states, no map/SDK/hidden placeholder or pre-approval search.
9. Infrastructure/artifacts: SAM validate/build; generated IAM and JWT route checks; change set has no unintended pool/table/API replacement; no browser secret/renderer chunk; manual/search-disabled configuration remains usable. Live invitations/provider calls/cloud changes require explicit later approval, not automated baseline setup.

## 17. Proposed implementation phases

| Phase | Work | Exit gate |
| --- | --- | --- |
| A: decisions/contracts | Review this plan, privacy/lifecycle/directory/barrier choices and commercial blocker. | Owner approval before implementation. |
| B: compatibility | Optional-field readers, directory/operation schemas and first-login challenge flow. | Existing business contracts/tests preserved; old strict readers handled. |
| C: manual management | Admin org list/detail/manual create/edit and activation prerequisites. | Scoped DTOs, audit/idempotency, no provider traffic. |
| D: provisioning | Durable saga, invitation UX, directory and reviewed legacy coverage/backfill. | Ownership/fault/retry tests; no email-only account adoption. |
| E: safe lifecycle | Install fence in every writer, token cutoff and recovery, then enable lifecycle/reassociation. | Old writers drained/upgraded, operator protocol compatible, verified coverage and race tests. |
| F: conditional geocoding | Only after licensing/privacy decisions: disabled proxy/component, then explicit enabling decision. | Account/terms/budget clearance plus tests; otherwise defer search to 13.3 and keep manual management. |
| G: review | Baseline comparison, browser/IAM/SAM/change-set review. | Separate manual deployment decision. |

Do not enable lifecycle in a mixed deployment where old writers ignore the fence or old strict readers reject new fields. Initialize protocol/verify directory through a separately approved operator step. Rollback to pre-fence writers while deactivation remains enabled is unsafe; first disable management, reconcile pending work and use a compatible rollout. Future runtime/IAM work needs a backend deployment; this audit needs none.

## 18. Current baseline validation

| Check actually run | Result |
| --- | --- |
| Frontend npm.cmd run test -- --maxWorkers=1 | 338 total: **327 pass / 11 fail**, same exact failures as cleanup; no new failures. |
| Backend npm.cmd run test -- --maxWorkers=1 | **605/605 pass**. |
| Both npm.cmd run typecheck | Pass. |
| Frontend npm.cmd run lint | Same two react-refresh/only-export-components errors: RecordDetails.tsx:3 and DeliverySummary.tsx:13. |
| Frontend npm.cmd run build | Pass; existing main-chunk size warning remains. |
| Backend npm.cmd run build / sam build | Pass after local sandbox metadata permission retry. |
| Backend npm.cmd run validate / sam validate --lint | Pass, SAM CLI 1.175.0. |
| Source/environment preservation and diff whitespace | See final audit evidence; no production change is authorized. |

The cleanup changes and local PriorityRequirementCard edit were present initially. Compare exact test names in [frontend comparison](admin-organization-audit/frontend-comparison.json), not just counts. Raw results/logs are in the same evidence directory. Historical cleanup browser evidence was read; no new production/browser behavior was implemented or certified in this audit.

SAM initially encountered sandbox access denial writing local SAM metadata. Local validation/build were rerun with approved filesystem access and telemetry disabled; final checks pass. This was not deployment or an AWS-resource mutation. No seed, recovery, deploy, sync, Cognito user creation or paid Mapbox call was run.

## 19. Risks and decisions requiring approval

| Decision | Recommended default / consequence |
| --- | --- |
| Map-free geocoding rights | Written vendor/account clearance, or defer to 13.3. Manual/search-off until resolved; no hidden map workaround. |
| Permanent entitlement and cost | Owner verifies payment/account/storage/use/attribution, first billable block and separate budget/quotas. Valid token alone is insufficient. |
| Shelter/legacy privacy | Missing -> UNREVIEWED/manual-only, shelters PROTECTED. Review metadata migration and any public-directory effect; no coordinate rewrite. |
| New-org search UX | Accept two explicit submissions. Single-step create/search needs a separate reviewed draft workflow. |
| Account scope | Only managers and volunteers, not admin creation/donor promotion/email change/cross-campaign transfer. |
| Manager cardinality | Multiple managers permitted by current schema; one org per manager. Warn on idle-last-manager removal; active-work removal blocks. Stricter policy needs coordinated handover/lifecycle. |
| Deactivation policy | Conservative blockers for commitments, discrepancies, managers, available stock, pledges and open needs. No emergency bypass or automatic stock/delivery changes. |
| Concurrency | Approve brief campaign-wide write pause, durable recovery and all-writer rollout; per-org counters are a later scaling option. |
| Directory | Approve same-table MEMBER projection and reviewed coverage/backfill; no runtime Scan/new GSI. |
| Unknown Cognito ownership | Manual reconciliation after ambiguous creation; no automatic adoption/custom pool attribute by default. |
| Invitations | Cognito email only, mandatory password change, QUEUED not delivered. Review limits/templates/email verification/recovery. SES changes separately approved. |
| Configuration/IAM/retention | Approve exact SecureString references, separate roles/runtime SDK dependencies, quotas and completed-operation retention. Change-set review before any deployment. |
| Baseline health | 11 frontend failures and two lint errors remain assigned separately. Repository is not globally green. |

Stop for review of this concrete plan before production implementation. Maps/markers/GeoJSON rendering/GPS/road routing, paid provider requests, Cognito/DynamoDB writes, infrastructure changes, deployment, commit and push are outside this audit.
