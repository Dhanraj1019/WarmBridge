# WarmBridge backend

Current validation/deployment entry instructions are in the [root README](../README.md).
The [final pre-hackathon audit](../docs/FINAL_PRE_HACKATHON_AUDIT.md) supersedes
historical validation counts below. The API specification's final audit addendum
documents the output-only navigation eligibility flag and protected-centre directory
filter. Historical starter/SAM instructions below are preserved as history and are
not the current application entry points.

## Milestone 12: volunteer delivery lifecycle

Scoped delivery reads, volunteer claim/release/arrival, centre pickup and shelter
verification extend the existing combined entity and DeliveriesFunction. See
[the milestone report](../docs/DELIVERY_LIFECYCLE_MILESTONE.md) for exact contracts,
transactions, validation, IAM and owner-run deployment. No deployment performed.

## Milestone 11: allocation and matching

Read-only planning, individual atomic reservations, combined delivery history and
administrative cancellation are implemented. See the
[milestone report](../docs/ALLOCATION_MATCHING_MILESTONE.md) for contracts, concurrency,
IAM review, validation and owner-run deployment/verification. No deployment performed.

## Milestone 10: shelter requirements

Create/list/detail/update requirements, dynamic targets and scoped transactions are
implemented. See [the milestone report](../docs/SHELTER_REQUIREMENTS_MILESTONE.md)
for contracts, invariants, IAM, file changes, validation, deployment commands and
owner-run verification. No deployment or live writes were performed.

## Collection centre receipts and inventory

Receipt, walk-in recording, donor cancellation and scoped inventory are implemented.
See the [milestone report](../docs/CENTRE_RECEIPT_MILESTONE.md) for contracts, atomic
transactions, lazy stock initialization, IAM, file manifest, validation results,
owner-run deployment commands and manual verification. No deployment was performed.

The earlier milestone sections below are retained as implementation history.

## Collection centres and donation pledges milestone

Reviewed all six authoritative project documents: SYSTEM_ARCHITECTURE,
DATABASE_SCHEMA, API_SPECIFICATION, BACKEND_TECH_STACK, FRONTEND_TECH_STACK and
WarmBridge_UI_UX_Guidelines. The existing authentication, registration and role
boundaries remain. This milestone implements directory, pledge creation and
scoped donation reads only. No deployment, live writes, seed run, account change,
commit or push was performed. Existing dirty workspace changes were preserved.

### API contracts

| Method and path         | Authorization                               | Contract                                                                                               |
| ----------------------- | ------------------------------------------- | ------------------------------------------------------------------------------------------------------ |
| GET /health             | Explicit NONE                               | Existing 200 health response; no configuration/database read required                                  |
| GET /collection-centres | Explicit NONE                               | Active CENTRE public fields only; limit/cursor                                                         |
| GET /me                 | Existing JWT/profile                        | Existing read-only actor response                                                                      |
| POST /donations         | JWT + active DONOR profile                  | Strict centreId/category/quantity/condition body; required UUID Idempotency-Key; 201 only after commit |
| GET /donations          | JWT + active DONOR, CENTRE_MANAGER or ADMIN | Own donor / assigned centre / configured campaign; category/status/limit/cursor                        |
| GET /donations/{id}     | Same read roles and scope                   | Donation DTO; same 404 for missing, malformed or inaccessible records                                  |

Lists return `{success:true,data:[],meta:{nextCursor:null},requestId}`. Creation
and detail return `{success:true,data:Donation,requestId}`. Donation DTO fields:
id, centreId, origin, category, unit, pledgedQty, receivedQty, condition, status,
version, createdAt, updatedAt, and receivedAt/cancelledAt only for the corresponding
state. Storage keys, entity discriminators and donor identifiers are omitted.
PublicCentre contains only id, name, publicAddress and available paired coordinates.
Shelters, inactive locations and private staff/contact fields are never returned.

Example pledge body (no caller donor/campaign/status fields accepted):

```json
{
  "centreId": "centre-a",
  "category": "BLANKET",
  "quantity": 10,
  "condition": "GOOD"
}
```

Categories/units, condition/status values and wire types live once in the
dependency-free `src/types/donations.ts`, consumed by backend and frontend.
Backend strict Zod schemas validate requests and stored entities. Quantities are
integers 1–1000; conditions NEW/GOOD. Cognito subjects retain their existing opaque
validation; domain references allow UUIDs and explicit seed IDs. Application JSON
is limited to 32 KiB, with Content-Type, UTF-8/base64 and JSON checks. Unknown body
fields, filters, duplicate query parameters and invalid cursors return 400
VALIDATION_ERROR. Configuration/storage failures remain server errors.

### Records, conditions and idempotency

One existing table, with no inventory writes, Scan, new indexes or new tables:

| Record      | PK                       | SK                     | Important attributes                                                                               |
| ----------- | ------------------------ | ---------------------- | -------------------------------------------------------------------------------------------------- |
| Donation    | CAMP#campaignId#DONATION | server UUID            | DONATION; actor sub donorId; PLEDGE; PLEDGED; receivedQty 0; version 1; UTC timestamps             |
| Audit       | CAMP#campaignId#AUDIT    | occurredAt#server UUID | AUDIT; actorId/role; DONATION_PLEDGED; entityId; requestId; safe centre/category/quantity metadata |
| Idempotency | IDEMP#sub                | routeHash#UUID key     | IDEMPOTENCY; campaignId; routeHash/requestHash; 201 and minimal Donation DTO; createdAt; expiresAt |

The trusted campaign comes from existing configuration. Canonical body hashing
sorts object fields; the SHA-256 route hash includes campaign, HTTP method, route
and optional target. Actor sub scopes the partition. Every idempotency read is
strongly consistent. Matching requests return the original status and DTO (with
the current invocation requestId); mismatched bodies return 409
IDEMPOTENCY_KEY_REUSED. TTL is seven days in epoch seconds. Existing records remain
authoritative even after expiry until DynamoDB actually removes them.

Creation first verifies the current full donor profile and selected organization
with consistent reads. One TransactWriteCommand contains exactly five distinct
items, in order:

1. ConditionCheck current actor active, DONOR, campaign, identity and version.
2. ConditionCheck current centre active, CENTRE, campaign, identity and version.
3. Conditional Put of the new donation.
4. Conditional Put of its audit event.
5. Conditional Put of the committed idempotency response.

All puts require both keys to be absent. The database commits all writes or none.
After a cancelled/uncertain transaction, the service consistently rereads
idempotency before classifying failure. Matching concurrent requests return the
winner's result. Failed actor checks return 403; stale centre/collision conditions
return 409 STALE_VERSION; transient conflicts/throttling return retryable 503;
unexpected dependencies return safe 500. No inventory is touched. Application
retries do not regenerate an action key; SDK transient retries use the existing
bounded SDK retry configuration. No raw body, idempotency key, user data, token,
SDK exception or transaction cancellation payload is logged.

### Pagination and authorization

Each list request evaluates at most one Query page: default 25, maximum 50 items
or DynamoDB's 1 MiB boundary. Filtering happens after evaluation; an empty data
array can still have nextCursor. Clients offer Next on these pages. Every read
uses the configured campaign and rechecks returned record schema/scope. A donor
cannot supply another donorId; a manager cannot broaden their centre scope.

Cursors are canonical base64url strict JSON with version, scope fingerprint and
last sort ID; they never carry caller-selected partitions or expressions. Scope
binds entity/campaign and, for donations, subject/role/organization/category/status.
Malformed or cross-scope tokens are rejected. These are strictly validated,
scope-bound tokens, not signed or encrypted credentials. Even a reconstructed
token cannot bypass the server's mandatory ownership filters. Pagination is not
a cross-page snapshot; record ordering follows the existing sort key (UUID), not
creation time. The approved small-campaign partition limit still applies.

### Infrastructure and IAM

The existing public HealthFunction also serves the directory, with table name
configuration and Query only on organization partitions. Health dispatch returns
before any configuration validation/query. Existing health logical ID and response
are retained. DonationsFunction inherits Node.js 22, x86_64, 256 MB, ten seconds,
JSON logging and esbuild. Its log group retains seven days.

The local SAM transform contains 24 resources, adding only DonationsFunction,
its role/log group, three donation route invocation permissions and the directory
invocation permission. Existing Cognito pool/client, table, identity/confirmation
IAM, JWT authorizer, CORS (including Idempotency-Key), throttling and log groups
are preserved. The dependency graph is acyclic.

All data permissions target WarmBridgeTable ARN. LeadingKeys further restrict:

- Public Query: `CAMP#*#ORG` only.
- Donations GetItem: USER, ORG, DONATION and IDEMP partitions; Query: DONATION only.
- PutItem: DONATION, AUDIT and IDEMP partitions, only within TransactWriteItems.
- ConditionCheckItem: USER and ORG partitions, only within TransactWriteItems.

There are no UpdateItem, DeleteItem, Scan, inventory writes, account-wide data
permissions or Cognito administrator permissions. IAM limits entity partitions;
the service independently enforces the configured campaign and actor scope.
AWS authorizes transaction item actions and partition keys individually:
[transaction IAM](https://docs.aws.amazon.com/amazondynamodb/latest/developerguide/transaction-apis-iam.html),
[LeadingKeys conditions](https://docs.aws.amazon.com/amazondynamodb/latest/developerguide/specifying-conditions.html).

### Files and local validation

Backend created:

- `src/types/donations.ts`, `src/schemas/donation.ts`.
- `src/handlers/donations.ts`, `src/services/donation.service.ts`.
- `src/repositories/organization.repository.ts`, `donation.repository.ts`,
  `idempotency.repository.ts`, `audit.repository.ts`, `transaction.ts`.
- `src/utils/cursor.ts`, `idempotency.ts`, `request.ts`, `database.ts`.
- `tests/unit/donations.test.ts`.

Backend modified: `template.yaml`, `src/handlers/public.ts`,
`src/repositories/profile.repository.ts` (extract shared sanitized SDK error
classification), `src/utils/errors.ts`, `src/utils/response.ts`, and `README.md`.
No authentication handler, registration, seed/recovery script, organization/profile
schema, package, dependency or environment file was changed in this milestone.

Frontend created: donation feature `contracts.ts`, `api.ts`, `DonationSummary.tsx`;
CollectionCentresPage, DonationFormPage, DonationsPage, DonationDetailPage;
shared Select; mocked donation tests; responsive captures/results. Modified:
router, DashboardLayout navigation, existing base API tags and frontend README.
The shared wire contract is backend-owned so SAM can bundle it; it has no Node or
AWS imports and the browser does not import server handlers or dependencies.

Backend: typecheck, **219 tests** (147 existing plus 72 new), SAM lint/build and
diff check. Frontend: typecheck, ESLint, **73 tests** (58 existing plus 15 new),
build and diff check. Chrome checked six rendered states at five widths (30
layouts) with production CSS and all network blocked. Screens are actual React
DOM captured from mocked component tests; interaction tests run separately.
See [frontend results](../Frontend/docs/donations/responsive-checks.json).
The frontend's existing non-blocking large-bundle warning remains.

These local checks do not prove deployed JWT configuration, IAM policy evaluation,
DynamoDB expression/transaction behavior, live email/authentication or performance.
No live AWS test records were created. Run the required commands from each folder:

```powershell
# Backend/
npm.cmd run typecheck
npm.cmd run test
sam validate --lint
npm.cmd run build
git diff --check

# Frontend/
npm.cmd run typecheck
npm.cmd run lint
npm.cmd run test
npm.cmd run build
git diff --check
```

### Deployment and owner-run verification

From Backend/, with approved short-lived operator credentials, review the change
set and reject replacements/deletions of existing resources:

```powershell
sam deploy --template-file .aws-sam/build/template.yaml --stack-name warmbridge-dev --region ap-south-1 --capabilities CAPABILITY_IAM --resolve-s3 --confirm-changeset

$outputs = (aws cloudformation describe-stacks --stack-name warmbridge-dev --region ap-south-1 --query 'Stacks[0].Outputs' --output json) | ConvertFrom-Json
$apiUrl = ($outputs | Where-Object OutputKey -eq 'ApiBaseUrl').OutputValue
Invoke-RestMethod "$apiUrl/health"
Invoke-RestMethod "$apiUrl/collection-centres?limit=25"
```

1. Verify both public routes without a token; inspect route JWT configuration for
   /me and every donation route. Check scoped policies and log retention.
2. Open the existing frontend as a donor. Browse the real directory; centre-a is
   explicitly synthetic, not a real-world drop-off location. Review one pledge,
   confirm, then check 201, donation reference and PLEDGED status. Do not physically
   deliver items to a synthetic address.
3. Inspect the one donation, one audit and one idempotency record using approved
   operator tools. Expect actor sub donorId, configured campaign, zero received,
   version 1 and seven-day TTL; inventory must be unchanged. Never share bearer
   tokens or personal account contents in chat/logs.
4. In an owner-controlled API client, resend that same POST body and original
   Idempotency-Key concurrently. Expect the same committed donation reference and
   no additional audit/donation. Reuse that key with a changed quantity: expect
   409 IDEMPOTENCY_KEY_REUSED. Refresh history before a new action after uncertainty.
5. Using existing accounts, verify another donor cannot read the pledge, a centre
   sees only its assigned centre, and admin sees only its campaign. Wrong roles
   cannot create pledges. Existing receipt/cancel/walk-in routes remain absent.
6. Check filters, cursor continuation (including empty pages), invalid/cross-scope
   cursors, detail refresh, logout/account switching and the five responsive widths.
7. Use an isolated test environment for deliberate actor/centre disabling races,
   service failures and IAM denial tests. Do not disable live demo accounts or
   alter working demo organizations to manufacture failures.

Remaining bounds: one small campaign, no date-sort index, no cross-page snapshot,
no live maps/opening-hours data, no protected service-worker cache. The in-memory
form preserves the original key/body for retries while mounted; after leaving or
refreshing an uncertain submission, inspect history before a new pledge. Creation
deduplication is not guaranteed after DynamoDB physically deletes a TTL record.
No physical receipt, walk-in, cancellation mutation, stock update, requirements,
allocation, delivery or notification workflow is implemented here.

## Donor registration failure fix

The confirmed code defect was strict `z.uuid()` validation of Cognito `sub` in
`src/services/donor-registration.ts`. A valid opaque Cognito identifier such as
the synthetic `00000000-0000-7000-3000-000000000001` was rejected before any
DynamoDB call. The same shared validator prevented operator recovery. Three
regression cases (trigger, recovery dry-run and recovery apply) were run against
the old code and failed. AWS documents that Cognito subjects do not guarantee
an RFC UUID format: [safe claim parsing](https://docs.aws.amazon.com/en_en/cognito/latest/developerguide/user-pool-parse-tokens-safely.html).

The validator now accepts non-empty, non-whitespace strings and preserves the
exact value, with no trimming, coercion or UUID-format rule. The existing profile
schema and `/me` already accept opaque subjects and need no runtime changes.
Unrelated domain identifiers and schemas are unchanged. The original 11ms failure
is consistent with this pre-database validation defect, but the old generic log
cannot establish the exact exception for that live invocation. Read-only AWS
inspection was attempted and returned `NoCredentials`; no live user was inspected
or changed, and no deployment or recovery was performed.

Reviewed the trigger-source guard, exact `email_verified: "true"` requirement,
name validation/fallback, profile schema, conditional write/replay checks, SDK
configuration and SAM properties. `TABLE_NAME` references `WarmBridgeTable`, the
trusted campaign comes from Globals, and trigger IAM permits only table-scoped
PutItem/GetItem plus logging. No infrastructure or frontend changes are required.
DONOR-only creation, privileged/inactive-record protection and `/me` denial for
a missing profile remain covered by tests.

Failures now include a fixed diagnostic `stage` (`configuration`,
`profile_validation`, `deadline_check`, or `profile_creation`) and `errorCode`.
Validation logs contain only allowlisted field identifiers. Database failures
retain only an allowlisted exception/network code and `PutItem`/`GetItem` operation;
unrecognized names become `UNKNOWN_DEPENDENCY_ERROR`. No raw exception, cause,
event, field value or identity is retained in diagnostics. The public support
error remains unchanged. Examples of safe diagnostic fragments:

```json
{"stage":"profile_validation","errorCode":"VALIDATION_FAILED","fields":["sub"]}
{"stage":"profile_creation","errorCode":"AccessDeniedException","operation":"PutItem"}
```

Files changed for this fix:

- `src/services/donor-registration.ts`, `src/handlers/post-confirmation.ts`.
- `src/repositories/profile.repository.ts`, `src/utils/errors.ts`.
- `scripts/recover-donor.ts` (comment; uses the corrected shared validator).
- `tests/unit/post-confirmation.test.ts`, `tests/unit/recover-donor.test.ts`,
  `tests/unit/identity.test.ts`.
- `README.md`, `scripts/README.md`.

Backend typecheck, SAM lint/build and `git diff --check` pass. All **147 tests**
pass, including the reproduced non-RFC
subject cases, exact subject preservation, recovery in both modes, verified-email
checks, safe diagnostic codes/fields and `/me` denial without a profile.
The built SAM template was also reviewed locally. The
deployment and restricted recovery commands are documented below and in the
[recovery runbook](scripts/README.md#confirmed-donor-recovery). Deployment does
not backfill an already-confirmed user: run the recovery dry-run with their exact
existing sub, review it, then explicitly apply. Do not recreate or reconfirm the
account as a repair strategy. After recovery, sign in normally and verify `/me`
returns the active DONOR profile.

## Public donor registration milestone

Read all six project specifications: `WarmBridge_UI_UX_Guidelines.md`,
`FRONTEND_TECH_STACK.md`, `BACKEND_TECH_STACK.md`, `DATABASE_SCHEMA.md`,
`API_SPECIFICATION.md` and `SYSTEM_ARCHITECTURE.md`. This milestone implements only
public DONOR signup and verification; existing role workflows and demo records
are preserved. No deployment, user creation, verification email, commit or push
was performed by the agent.

### Infrastructure and resource preservation

- Existing `WarmBridgeUserPool` enables signup with
  `AllowAdminCreateUserOnly: false` and attaches `PostConfirmationFunction`.
  Email usernames, automatic verified email, confirmation codes, Essentials,
  password policy, recovery, MFA-off and Cognito's default email delivery remain.
- Existing `WarmBridgeUserPoolClient` adds only `name` to its explicit write list
  (`email`, `name`). No authorization attributes are browser-writable. No schema
  attributes were added or made required; standard `name` already exists in Cognito.
  Client ID, secret-free configuration, SRP/refresh flows and token lifetimes are
  preserved by retaining the existing logical resources and unchanged properties.
- The changed pool administration/trigger settings and client write permissions
  are documented as updates without interruption. No replacement-requiring schema
  or sign-in changes were introduced. A live change set must still be reviewed
  for `Replacement: False` before applying it; no live change set was created here.
  See [pool properties](https://docs.aws.amazon.com/AWSCloudFormation/latest/TemplateReference/aws-resource-cognito-userpool.html),
  [client properties](https://docs.aws.amazon.com/AWSCloudFormation/latest/TemplateReference/aws-resource-cognito-userpoolclient.html)
  and [standard attributes](https://docs.aws.amazon.com/cognito/latest/developerguide/user-pool-settings-attributes.html).
- SAM adds one Lambda, its execution role, seven-day log group and explicit
  invocation permission. The role has only `dynamodb:PutItem` and
  `dynamodb:GetItem` on `WarmBridgeTable`, plus SAM's normal basic logging policy.
  It has no Cognito administrator, Scan, Query, DeleteItem or UpdateItem grants.
  IdentityFunction's read-only data permissions are unchanged.
- Invocation requires `cognito-idp.amazonaws.com`, the current account and the
  exact existing pool ARN. The function/role do not reference the pool; only the
  pool references the function. The separate permission references both, avoiding
  a dependency cycle.
- `CAMPAIGN_ID` now has one SAM Globals definition, retaining the existing
  `winter-demo-2026` value. IdentityFunction receives the same effective value;
  the new trigger reads the same validated environment configuration. The public
  health function inherits this non-secret value without database permissions.
- The table, maximum throughput, API, CORS, JWT authorizer and existing resources
  remain. No API routes were added: `/health` has `Authorizer: NONE` and `/me`
  retains `WarmBridgeJwtAuthorizer`.

### Trigger and conditional writes

`src/handlers/post-confirmation.ts` uses the native Cognito trigger type, processes
only `PostConfirmation_ConfirmSignUp`, and returns password-reset events unchanged.
Trusted event attributes must contain a non-empty opaque sub, valid email and
`email_verified === "true"`. A trimmed name of 2–100 characters without control
characters is accepted; missing/invalid names use the non-sensitive
`WarmBridge donor` fallback. Email is validated but is not stored in the profile.
Role, campaign, organization and active fields in attributes or clientMetadata
are ignored.

`donorProfileFromVerifiedAttributes` builds the existing strict profile schema:
`USER#sub / PROFILE`, `entityType: PROFILE`, DONOR, trusted campaign, active,
version 1 and equal server-generated UTC createdAt/updatedAt. No organization is
assigned. Existing schemas/types and the SDK DocumentClient configuration factory
are reused; the normal identity client's defaults and GET /me behavior remain.

`createProfileIfAbsent` uses `PutCommand` with
`attribute_not_exists(PK) AND attribute_not_exists(SK)`. A conditional failure
performs a consistent GetItem and accepts only a matching initial, active profile:
same identity, campaign, role, name and organization, version 1 and unchanged
creation/update timestamps. Retry-generated timestamps are ignored when comparing.
Privileged, inactive, modified, missing or malformed conflicting records fail
safely. There is no overwrite, role change or reactivation path.

Cognito's synchronous trigger deadline is fixed at five seconds; it is separate
from normal HTTP Lambda timeouts. This function uses a four-second Lambda timeout,
one SDK attempt, 250ms connection and 1000ms request/socket timeouts, and a shared
operation abort deadline of at most three seconds (or remaining time minus 500ms).
A conflict normally costs one conditional Put and one consistent Get. Cold starts
and actual service behavior still require deployed verification.
[AWS trigger timing documentation](https://docs.aws.amazon.com/cognito/latest/developerguide/cognito-user-pools-working-with-lambda-triggers.html).

### Partial failures and security

Cognito confirmation and DynamoDB are separate operations. An error can leave a
confirmed Cognito user without a profile. The trigger throws a safe support
message and logs action, result, invocation request ID, fixed reason/stage,
allowlisted validation field identifiers and sanitized dependency codes/operations.
No raw errors, events, sub, email, name, credentials, tokens or codes are logged.
No success is returned when a database operation fails. GET /me remains read-only
and fail-closed; no public recovery endpoint or automatic Cognito deletion exists.

The verification UI explains that confirmation may have completed after a trigger
error and offers the existing sign-in path. Access still requires an active valid
database profile. Use the restricted [operator recovery procedure](scripts/README.md#confirmed-donor-recovery)
for a missing profile; never change a privileged/inactive profile or recreate the
user. Demo provisioning now accepts only the known hybrid trigger configuration
while retaining all identity, target, password, conditional-write and takeover
checks. It still refuses verified public users occupying reserved demo emails.

### Files in this milestone

Backend modified:

- `template.yaml`, `README.md`, `scripts/README.md`, `scripts/seed-demo.ts`.
- `src/config/dynamodb.ts`, `src/repositories/profile.repository.ts`,
  `src/utils/errors.ts`, `tests/unit/seed-demo.test.ts`.

Backend created:

- `src/handlers/post-confirmation.ts`, `src/services/donor-registration.ts`.
- `scripts/recover-donor.ts`.
- `tests/unit/post-confirmation.test.ts`, `tests/unit/recover-donor.test.ts`.

Frontend modified:

- `Frontend/README.md`, `src/app/router.tsx`, `src/features/auth/guards.tsx`,
  `src/features/auth/session.ts`, `src/pages/LoginPage.tsx`.
- `tests/auth.test.tsx`: retains the login assertions and updates the obsolete
  prohibition on a working signup link; password recovery remains prohibited.

Frontend created:

- `src/layouts/AuthLayout.tsx`, `src/components/shared/PasswordInput.tsx`.
- `src/features/auth/registration.ts`.
- `src/pages/SignupPage.tsx`, `src/pages/VerifyEmailPage.tsx`.
- `tests/registration.test.tsx`, `docs/registration/` responsive captures/results.

No dependencies, environment files or existing demo records were changed.

### Validation and local infrastructure review

Final local results: backend typecheck, all **132 tests**, SAM lint, SAM build and
`git diff --check` passed. Frontend typecheck, ESLint, all **58 tests**, Vite build
and `git diff --check` passed. Chrome checks passed for all 15 route/width layouts
and three empty-form submissions. The frontend build retains a non-blocking
chunk-size warning (main bundle approximately 693 kB before gzip).

Run from `Backend/`:

```powershell
npm.cmd run typecheck
npm.cmd run test
sam validate --lint
npm.cmd run build
git diff --check
```

Run from `Frontend/`:

```powershell
npm.cmd run typecheck
npm.cmd run lint
npm.cmd run test
npm.cmd run build
git diff --check
```

Unit coverage includes verified creation, invalid identities, password-reset
no-op, schema validation, metadata manipulation, duplicate and concurrent
confirmation, privileged/inactive/malformed conflict protection, database failure,
restricted recovery and hybrid demo preflight/takeover regression. Frontend tests
cover signup validation/policy/confirmation, verification, invalid/expired codes,
resend/cooldown, network/service/trigger failures and the complete mocked donor
onboarding/login path, while retaining the original 34 auth/role regressions.

The local SAM transform was inspected with synthetic account/S3 placeholders
only, without AWS calls. It contains 17 resources: the existing 13 transformed
resources plus the new function, role, log group and invocation permission.
Assertions verified an acyclic graph, runtime settings, unchanged table throughput,
scoped invocation/data permissions, preserved Cognito schema/flows and public
health/protected identity. The ignored review template is diagnostic only; use
the built SAM template below for deployment.

### Deployment, review and rollback instructions — operator only

AWS credentials were unavailable to the agent; deployed configuration, live
change sets, email delivery and actual Cognito trigger execution were not tested.
Mocked tests and local transformation do not establish deployed behavior.

In an operator terminal with approved short-lived credentials, from `Backend/`:

```powershell
# Capture the current public identifiers before deployment.
$before = (aws cloudformation describe-stacks --stack-name warmbridge-dev --region ap-south-1 --query 'Stacks[0].Outputs' --output json) | ConvertFrom-Json

# Exact SAM deployment command; review and confirm the presented change set.
sam deploy --template-file .aws-sam/build/template.yaml --stack-name warmbridge-dev --region ap-south-1 --capabilities CAPABILITY_IAM --resolve-s3 --confirm-changeset

# Compare existing pool/client identifiers after completion.
$after = (aws cloudformation describe-stacks --stack-name warmbridge-dev --region ap-south-1 --query 'Stacks[0].Outputs' --output json) | ConvertFrom-Json
foreach ($key in 'UserPoolId','UserPoolClientId') {
  if (($before | Where-Object OutputKey -eq $key).OutputValue -ne ($after | Where-Object OutputKey -eq $key).OutputValue) {
    throw "Unexpected Cognito identifier change; stop verification."
  }
}
$poolId = ($after | Where-Object OutputKey -eq 'UserPoolId').OutputValue
$clientId = ($after | Where-Object OutputKey -eq 'UserPoolClientId').OutputValue
$apiUrl = ($after | Where-Object OutputKey -eq 'ApiBaseUrl').OutputValue
aws cognito-idp describe-user-pool --user-pool-id $poolId --region ap-south-1 --query 'UserPool.{AdminCreateUserConfig:AdminCreateUserConfig,LambdaConfig:LambdaConfig,EmailConfiguration:EmailConfiguration,Policies:Policies}'
aws cognito-idp describe-user-pool-client --user-pool-id $poolId --client-id $clientId --region ap-south-1 --query 'UserPoolClient.{WriteAttributes:WriteAttributes,ExplicitAuthFlows:ExplicitAuthFlows,AccessTokenValidity:AccessTokenValidity,RefreshTokenValidity:RefreshTokenValidity}'
aws lambda get-policy --function-name warmbridge-dev-post-confirmation --region ap-south-1
Invoke-RestMethod "$apiUrl/health"
```

Expect only the intended function/role/log/permission additions and in-place
pool/client updates. Reject any pool/client/table replacement or unexpected
resource deletion. For a separate review without executing a change set, use
the same SAM command with `--no-execute-changeset`, inspect its change-set ARN
with `aws cloudformation describe-change-set`, and execute only after review.
The commands above are provided, not executed by the agent.

To disable new public signup, change only
`WarmBridgeUserPool.Properties.AdminCreateUserConfig.AllowAdminCreateUserOnly`
back to `true` in SAM, rerun validation/build and deploy the reviewed change.
Keep the trigger attached for existing pending confirmations and retain all users,
profiles and standard attributes. No destructive rollback or account resets are
needed. The demo script supports this administrator-only state with the approved
trigger still present.

### Owner-run end-to-end verification

1. After the reviewed backend deployment completes, use a real email address you
   control at local `/signup`. Enter a private password in the browser only.
   Confirm there is no role selector and signup does not grant dashboard access.
2. Receive the actual email, test an incorrect code, then confirm the current code.
   Test resend once if needed, allowing for the UX cooldown and Cognito's actual
   email quotas. Do not repeatedly send emails to test throttling.
3. Expect the existing login page after confirmation. Sign in with that account;
   the browser must send an access token to GET /me and reach `/donor` only after
   a valid active profile response. Do not copy tokens into chat or scripts.
4. With restricted operator tools, inspect only the account's `USER#sub / PROFILE`
   record. Expect DONOR, campaign `winter-demo-2026`, active true, version 1,
   UTC timestamps and no organizationId. Check the email is verified in Cognito.
5. Refresh, sign out, use Back and sign in again. Check another role's route is
   denied. Retest the five existing demo accounts with their existing credentials;
   do not rerun provisioning to recreate or reset them.
6. Inspect the scoped function policy and seven-day log retention. Logs must
   contain no codes, full events, emails or credentials. A missing profile must
   remain denied by /me; use reviewed operator recovery rather than manufacturing
   a failure in the deployed environment or removing a working profile.
7. Check the new pages at all five required widths and with keyboard navigation.
   Agent browser checks already exercised these widths locally with AWS requests
   blocked, including labels, control sizes, empty-form errors, no horizontal
   overflow and intact logos.

No SES infrastructure, SMS, public privileged registration, password recovery,
donation or inventory functionality is part of this milestone.

## Original SAM scaffold notes

This project contains source code and supporting files for a serverless application that you can deploy with the SAM CLI. It includes the following files and folders.

- hello-world - Code for the application's Lambda function written in TypeScript.
- events - Invocation events that you can use to invoke the function.
- hello-world/tests - Unit tests for the application code.
- template.yaml - A template that defines the application's AWS resources.

The application uses several AWS resources, including Lambda functions and an API Gateway API. These resources are defined in the `template.yaml` file in this project. You can update the template to add AWS resources through the same deployment process that updates your application code.

If you prefer to use an integrated development environment (IDE) to build and test your application, you can use the AWS Toolkit.  
The AWS Toolkit is an open source plug-in for popular IDEs that uses the SAM CLI to build and deploy serverless applications on AWS. The AWS Toolkit also adds a simplified step-through debugging experience for Lambda function code. See the following links to get started.

- [CLion](https://docs.aws.amazon.com/toolkit-for-jetbrains/latest/userguide/welcome.html)
- [GoLand](https://docs.aws.amazon.com/toolkit-for-jetbrains/latest/userguide/welcome.html)
- [IntelliJ](https://docs.aws.amazon.com/toolkit-for-jetbrains/latest/userguide/welcome.html)
- [WebStorm](https://docs.aws.amazon.com/toolkit-for-jetbrains/latest/userguide/welcome.html)
- [Rider](https://docs.aws.amazon.com/toolkit-for-jetbrains/latest/userguide/welcome.html)
- [PhpStorm](https://docs.aws.amazon.com/toolkit-for-jetbrains/latest/userguide/welcome.html)
- [PyCharm](https://docs.aws.amazon.com/toolkit-for-jetbrains/latest/userguide/welcome.html)
- [RubyMine](https://docs.aws.amazon.com/toolkit-for-jetbrains/latest/userguide/welcome.html)
- [DataGrip](https://docs.aws.amazon.com/toolkit-for-jetbrains/latest/userguide/welcome.html)
- [VS Code](https://docs.aws.amazon.com/toolkit-for-vscode/latest/userguide/welcome.html)
- [Visual Studio](https://docs.aws.amazon.com/toolkit-for-visual-studio/latest/user-guide/welcome.html)

## Deploy the sample application

The Serverless Application Model Command Line Interface (SAM CLI) is an extension of the AWS CLI that adds functionality for building and testing Lambda applications. It uses Docker to run your functions in an Amazon Linux environment that matches Lambda. It can also emulate your application's build environment and API.

To use the SAM CLI, you need the following tools.

- SAM CLI - [Install the SAM CLI](https://docs.aws.amazon.com/serverless-application-model/latest/developerguide/serverless-sam-cli-install.html)
- Node.js - [Install Node.js 22](https://nodejs.org/en/), including the NPM package management tool.
- Docker - [Install Docker community edition](https://hub.docker.com/search/?type=edition&offering=community)

To build and deploy your application for the first time, run the following in your shell:

```bash
sam build
sam deploy --guided
```

The first command will build the source of your application. The second command will package and deploy your application to AWS, with a series of prompts:

- **Stack Name**: The name of the stack to deploy to CloudFormation. This should be unique to your account and region, and a good starting point would be something matching your project name.
- **AWS Region**: The AWS region you want to deploy your app to.
- **Confirm changes before deploy**: If set to yes, any change sets will be shown to you before execution for manual review. If set to no, the AWS SAM CLI will automatically deploy application changes.
- **Allow SAM CLI IAM role creation**: Many AWS SAM templates, including this example, create AWS IAM roles required for the AWS Lambda function(s) included to access AWS services. By default, these are scoped down to minimum required permissions. To deploy an AWS CloudFormation stack which creates or modifies IAM roles, the `CAPABILITY_IAM` value for `capabilities` must be provided. If permission isn't provided through this prompt, to deploy this example you must explicitly pass `--capabilities CAPABILITY_IAM` to the `sam deploy` command.
- **Save arguments to samconfig.toml**: If set to yes, your choices will be saved to a configuration file inside the project, so that in the future you can just re-run `sam deploy` without parameters to deploy changes to your application.

You can find your API Gateway Endpoint URL in the output values displayed after deployment.

## Use the SAM CLI to build and test locally

Build your application with the `sam build` command.

```bash
Backend$ sam build
```

The SAM CLI installs dependencies defined in `hello-world/package.json`, compiles TypeScript with esbuild, creates a deployment package, and saves it in the `.aws-sam/build` folder.

Test a single function by invoking it directly with a test event. An event is a JSON document that represents the input that the function receives from the event source. Test events are included in the `events` folder in this project.

Run functions locally and invoke them with the `sam local invoke` command.

```bash
Backend$ sam local invoke HelloWorldFunction --event events/event.json
```

The SAM CLI can also emulate your application's API. Use the `sam local start-api` to run the API locally on port 3000.

```bash
Backend$ sam local start-api
Backend$ curl http://localhost:3000/
```

The SAM CLI reads the application template to determine the API's routes and the functions that they invoke. The `Events` property on each function's definition includes the route and method for each path.

```yaml
Events:
  HelloWorld:
    Type: Api
    Properties:
      Path: /hello
      Method: get
```

## Add a resource to your application

The application template uses AWS Serverless Application Model (AWS SAM) to define application resources. AWS SAM is an extension of AWS CloudFormation with a simpler syntax for configuring common serverless application resources such as functions, triggers, and APIs. For resources not included in [the SAM specification](https://github.com/awslabs/serverless-application-model/blob/master/versions/2016-10-31.md), you can use standard [AWS CloudFormation](https://docs.aws.amazon.com/AWSCloudFormation/latest/UserGuide/aws-template-resource-type-ref.html) resource types.

## Fetch, tail, and filter Lambda function logs

To simplify troubleshooting, SAM CLI has a command called `sam logs`. `sam logs` lets you fetch logs generated by your deployed Lambda function from the command line. In addition to printing the logs on the terminal, this command has several nifty features to help you quickly find the bug.

`NOTE`: This command works for all AWS Lambda functions; not just the ones you deploy using SAM.

```bash
Backend$ sam logs -n HelloWorldFunction --stack-name Backend --tail
```

You can find more information and examples about filtering Lambda function logs in the [SAM CLI Documentation](https://docs.aws.amazon.com/serverless-application-model/latest/developerguide/serverless-sam-cli-logging.html).

## Unit tests

Tests are defined in the `hello-world/tests` folder in this project. Use NPM to install the [Jest test framework](https://jestjs.io/) and run unit tests.

```bash
Backend$ cd hello-world
hello-world$ npm install
hello-world$ npm run test
```

## Cleanup

To delete the sample application that you created, use the AWS CLI. Assuming you used your project name for the stack name, you can run the following:

```bash
sam delete --stack-name Backend
```

## Resources

See the [AWS SAM developer guide](https://docs.aws.amazon.com/serverless-application-model/latest/developerguide/what-is-sam.html) for an introduction to SAM specification, the SAM CLI, and serverless application concepts.

Next, you can use AWS Serverless Application Repository to deploy ready to use Apps that go beyond hello world samples and learn how authors developed their applications: [AWS Serverless Application Repository main page](https://aws.amazon.com/serverless/serverlessrepo/)
