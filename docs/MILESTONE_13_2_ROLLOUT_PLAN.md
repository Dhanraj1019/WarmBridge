# Milestone 13.2 integration and rollout readiness review

20 December 2026. **Decision: ready for review; not ready for live enablement.** This document proposes future steps and commands. None of its AWS, deployment, reconciliation, bootstrap or integration commands was executed. Approval of the document must identify which subsequent implementation/testing/operational steps are authorized; it is not an instruction to run every command.

The lifecycle frontend/backend and revision/authentication foundation are implemented locally. The remaining work is operational tooling, real-service certification and a separately approved rollout. Existing data, resources, resource logical IDs, capacity limits and unrelated local work must be preserved.

## 1. Current state and release gates

| Gate | Current evidence / exact requirement before proceeding |
| --- | --- |
| Compatible application implementation | Local implementation complete; use the [foundation](MILESTONE_13_2_LIFECYCLE_FOUNDATION_REPORT.md), [backend](MILESTONE_13_2_LIFECYCLE_BACKEND_REPORT.md) and [frontend](MILESTONE_13_2_LIFECYCLE_FRONTEND_REPORT.md) reports. Deployed versions have not been inspected in this review. |
| Guard and directory bootstrap tool | **Missing.** No lifecycle reconciliation/bootstrap script exists in Backend/scripts. A reviewed dry-run/apply tool, manifest format, conditional writes, resumability and operator audit protocol must be implemented under separate approval. |
| Legacy identity/directory coverage | **Not certified.** A complete authoritative profile inventory and explicit ownership/association reconciliation are required. MEMBER cannot certify its own completeness. |
| Ambiguous provider recovery | Safe-stage retry exists; operator resolution of dispatched/unknown provider outcomes remains **unimplemented**. Approve and rehearse a guarded resolution protocol/tool before accepting this operational exposure. Never unlock by TTL or by manually deleting a binding. |
| Real-service integration | **Not performed.** Obtain explicit approval for an isolated AWS target, synthetic identities, invocation permissions, cost ceiling and cleanup/retention policy. Mocked unit results are not certification. |
| Deployed IAM/routes/writer versions | Template exists; actual stack configuration and effective IAM must be checked after read-access approval. No live inspection is claimed here. |
| Regression acceptance | Latest frontend run is 393/405, not green: 11 known failures and one recurring allocation timeout. Resolve them under a separate scoped task, or obtain an explicit, named acceptance with impact/ownership. A timeout increase/assertion weakening is not acceptance. |
| Deployment and maintenance approval | Still required, including target identifiers, immutable release artifacts, operator privileges, duration budget, abort criteria, recovery owner and rollback artifact. |

Current flags remain:

| Setting | Repository state | Later enablement prerequisite |
| --- | --- | --- |
| `LIFECYCLE_REVISION_MODE` | `DISABLED` in SAM Globals; code default also disabled | Complete guards, compatible writers and controlled bootstrap handoff |
| `LIFECYCLE_ACTIONS_ENABLED` | `"false"` on AdminManagementFunction; code default false | Enforced writers, verified coverage, integration/recovery certification and approval |
| `VITE_ADMIN_LIFECYCLE_ENABLED` | Missing/false/invalid means unavailable | Backend readiness and separately approved frontend build/release |

These backend settings are **literal template values, not CloudFormation parameters**. Exporting a local variable or passing invented `--parameter-overrides` will not change them. Future enablement needs a reviewed, versioned template change/release artifact, or separately approved parameterization. No such change is made by this review. Do not use an ad hoc Lambda environment overwrite that erases unrelated variables or creates untracked drift.

## 2. Compatibility and reconciliation inventory

Inspect the existing configured campaign, `winter-demo-2026`, using its existing table and Cognito pool. Repository configuration names `warmbridge-dev` in `ap-south-1`; these are **expected values to verify**, not proof of the live target. samconfig.toml also contains a different global stack name, `Backend`; never rely on implicit SAM defaults.

The approved inventory must cover all pages of ORG, MEMBER, MGMT, DONATION, INV, REQ and DEL; all campaign manager/volunteer PROFILE records; and exact referenced identities/associations. PROFILE keys are per-user (`USER#<sub>/PROFILE`), so a campaign MEMBER query cannot discover missing legacy profiles. A separately approved offline export or bounded, rate-controlled operator scan is needed. No runtime Scan or new index is proposed. Retain private inventory/proofs outside Git, screenshots and ordinary logs; never export passwords, temporary credentials or JWTs.

| Existing record | Required compatible treatment |
| --- | --- |
| Organizations, active and inactive | Preserve identity, type, status, version, address and coordinates. Existing absent privacy/source metadata reads as UNREVIEWED/LEGACY_UNKNOWN in the management DTO; do not store those DTO fallback strings as raw schema values. No automatic privacy classification or coordinate rewrite. |
| Manual location metadata | Paired finite latitude/longitude, valid ranges and zero coordinates remain valid. Unpaired/malformed records require review, not automatic clearing. Organization activation requires reviewed manual location metadata; legacy active organizations are not silently reclassified or toggled. Protected/unreviewed shelter data remains private. |
| Legacy managed PROFILE | Existing optional absence of tokensValidAfter/authorizationEpoch is supported. Do not bulk reset them, add a cutoff or change active/role/organization/version just to backfill a directory. When a real transition occurs, existing service code advances cutoff/epoch monotonically. |
| Managed MEMBER | Must match its current strict PROFILE identity, campaign, role, organization, version and fields. Review both active and inactive accounts. Strict readers reject unsupported extra fields; do not attach arbitrary migration annotations. |
| Provisioned provenance | Preserve original operationId and the actual READY provisioning operation; do not fabricate a completed provisioning operation to explain a legacy account. |
| Reviewed legacy provenance | Add only an explicitly reviewed MEMBER using the supported REVIEWED_LEGACY shape, UUID reconciliationReference and reviewedAt. A successful ownership review may include internal identity `{username, sub, userPoolId}`. Preserve the exact existing subject and canonical username; no email-only adoption. |
| Donors and administrators | Preserve public registration, donor-only post-confirmation/recovery and administrator access. They are not introduced as manager/volunteer directory members. Do not promote an existing donor. |
| Operations and history | Retain all operation/idempotency/audit/delivery/donation/requirement records, profile associations and partial/zero receipts. Block on inconsistent references/accounting instead of cancelling obligations or repairing inventory. |

Reconcile both directions: every relevant PROFILE has its correct MEMBER; every MEMBER points to exactly that PROFILE; every manager references an existing correct-type campaign organization; every delivery assignee/current or historical guard scope is accounted for. Orphan references and ambiguous identities must have an approved resolution before coverage can be certified; never fabricate a profile to hide an orphan.

Before bootstrap, finish or explicitly review outstanding provisioning/provider work. An uncertain AdminCreateUser/enable/disable/sign-out outcome is not drained merely because the Lambda's ten-second timeout elapsed. A safe paused provisioning stage may be retained only when the approved manifest documents how it resumes under enforcement and proves no identity/profile is omitted. Unresolved ambiguous identity ownership is a no-go for a complete coverage assertion.

## 3. Guard initialization and coverage protocol

Use the exact strict schemas in `Backend/src/schemas/lifecycle.ts` and constructors/readers in `Backend/src/repositories/lifecycle.repository.ts`:

```text
PK = CAMP#winter-demo-2026#LIFECYCLE

SK = ORG#<organizationId> or USER#<managedUserId>
entityType = LIFECYCLE_GUARD
campaignId = winter-demo-2026
targetType = ORGANIZATION or USER
targetId = exact organization ID or existing Cognito sub
protocol = 1
revision = 1 for a newly initialized guard
updatedAt = ISO timestamp
pendingOperationId = absent for a new, idle guard

SK = COVERAGE
entityType = LIFECYCLE_COVERAGE
campaignId = winter-demo-2026
protocol = 1
version = positive safe integer, increased on subsequent certificate changes
state = REQUIRES_REVIEW or VERIFIED
reviewedAt = ISO timestamp
reconciliationReference = reviewed manifest reference
```

Initialize organization guards for **all** campaign centres/shelters, including inactive organizations; user guards for every manager/volunteer, including inactive accounts and all assignee scopes used by historical delivery/discrepancy writers. New organizations/users created after enforcement receive guards atomically through the implemented creation paths. Donor-only profile creation is a narrow exception, not a generic profile bootstrap mechanism.

Required future tool/protocol properties:

1. Pin account/region/stack ARN/table ARN/pool/campaign, release checksums, exact key set, complete inventory counts and a reconciliation reference. Dry-run is default and cannot mutate AWS. Explicit apply confirmation identifies the exact reviewed manifest and target.
2. Establish a planned maintenance freeze of relevant runtime, operator and provider writers; drain old invocations and unresolved provider dispatches. Recheck authoritative source versions/associations under that freeze before each apply batch. This is a one-time rollout maintenance window, **not** the rejected campaign-wide transaction barrier.
3. Create missing guards conditionally with `attribute_not_exists(PK) AND attribute_not_exists(SK)`. Existing valid guards are inspected and retained, never reset to revision 1. Malformed, exhausted or unexpectedly bound guards stop the apply for review. Never clear pendingOperationId, lower revisions or overwrite an existing certificate without its expected version.
4. Add legacy MEMBER records conditionally alongside current PROFILE version/identity checks; the bootstrap does not rewrite application profiles or active state. Resolve conflicts by rerunning the inventory/review, not by unconditional Put/BatchWrite. A required new operator audit schema/action must itself be reviewed if current audit contracts cannot express the action; do not disguise it as a lifecycle/provisioning operation.
5. Bound and rate-limit transactions, with unique physical keys, at most 100 items and 4 MB, leaving room for source conditions/audit writes. Keep immutable batch manifests/checkpoints, read-back reconciliation and reviewed operator audit evidence. Retry an identical batch safely after a lost acknowledgment; after its native idempotency window, conditional read-back/manifest reconciliation is mandatory. These AWS limits and token semantics are documented in [TransactWriteItems](https://docs.aws.amazon.com/cli/latest/reference/dynamodb/transact-write-items.html).
6. Keep coverage absent or REQUIRES_REVIEW while any batch is incomplete. Certify VERIFIED **last**, only after all-page read-back proves PROFILE/MEMBER/identity/guard completeness, accounting consistency and writer exclusion. Bind the certificate to the exact reviewed manifest; the coverage row alone cannot prove completeness.
7. Keep the freeze in place through deployment of ENFORCED mode to every relevant writer. Verify code/configuration/physical invocation targets and guard presence before restoring traffic. Resuming DISABLED writers after a snapshot would invalidate that snapshot and require re-inventory/bootstrap before enablement.

Coverage is a rollout/reconciliation certificate, not a per-business-write counter or global lock. Normal scoped writers advance their guards. Target operation bindings serialize conflicting management changes; ordinary business writes may still advance revisions and invalidate an inspection. Never depend on the binding alone to block all business traffic. Missing guards after enforcement fail closed and are not auto-created by generic updates.

For initial certificates, absence/version checks and the verified manifest are required. Re-certification must increment certificate version, preserve evidence and use maintenance/reconciliation rather than changing REQUIRES_REVIEW back to VERIFIED casually. Invalidation blocks final lifecycle transitions but is **not** an emergency acceptance switch: lifecycle reservation/provider stages can already exist. Freeze management mutations and use the action switch/recovery protocol as appropriate.

## 4. Cognito linkage and security acceptance

For provisioned accounts, the lifecycle service requires the original READY operation's exact username, sub, campaign, role and organization. For reviewed legacy accounts, its internal identity proof must name the existing pool and exact sub. AdminGetUser must return the canonical username and subject in that proof; an email alias match is insufficient. Missing accounts, mismatches, unexpected status or conflicting associations remain blocked for review. No deletion/recreation, adoption, permanent-password reset or automatic role reassociation is a reconciliation shortcut.

Real-service acceptance must demonstrate:

- Cognito-generated invitation credentials and mandatory NEW_PASSWORD_REQUIRED challenge; no passwords in DynamoDB/API/logs. FORCE_CHANGE_PASSWORD may allow user activation, but an organization needs an enabled CONFIRMED manager. Preserve public donor signup and existing role flows.
- Deactivation commits local inactive PROFILE/MEMBER, fresh cutoff/epoch and, for the combined action, inactive organization atomically before provider disable. Application APIs stay denied if sign-out or disable fails.
- Global sign-out/disable/enable have persisted intent and confirmed stages. A failed local commit after acknowledged enable keeps the application inactive; a safe retry does not repeat the acknowledged command. GET status has no mutation side effect.
- Existing access tokens are denied while inactive and after reactivation; fresh iat with old auth_time is also denied. Fresh authentication after the monotonic cutoff succeeds; authentication exactly before the next-second cutoff must wait and sign in again. In-flight old-epoch writes fail their transaction condition.
- Unknown dispatched provider outcomes retain binding and review status, with no automatic repeat, opposite action or TTL unlock. Any future operator recovery must prove ownership, no still-running prior invocation, desired state, local denial, guarded/audited updates and cutoff/epoch preservation. CloudFormation rollback cannot undo provider side effects.

AdminGetUser is a read but can contribute to Cognito MAU billing; its inventory volume belongs in the separately approved cost budget. See [AWS AdminGetUser](https://docs.aws.amazon.com/cli/latest/reference/cognito-idp/admin-get-user.html). Restrict proof artifacts to authorized operators.

## 5. IAM, routes and writer verification

Preserve WarmBridgeTable, WarmBridgeUserPool, WarmBridgeUserPoolClient, WarmBridgeApi and existing function logical IDs. Do not recreate resources, add tables/indexes/pools/services or alter the existing read/write caps of 100/50. Actual deployed resource differences must be reviewed; pre-existing local management resource additions are not evidence that they already exist in AWS.

| Component | Required effective configuration |
| --- | --- |
| DonationsFunction, OperationsFunction, DeliveriesFunction, RequirementsFunction | Existing domain rights plus campaign-specific LIFECYCLE GetItem and transactional UpdateItem; every relevant writer runs the guarded release. Both allocation cancellation entry points must be included. |
| AdminManagementFunction | Existing profile/ORG/MEMBER/MGMT/audit/idempotency writes; campaign-specific consistent guard Get/transactional Update/creation Put; coverage ConditionCheckItem; Query on configured ORG/MEMBER/MGMT/DONATION/INV/REQ/DEL partitions. |
| Cognito management role rights | Only AdminCreateUser, AdminGetUser, AdminEnableUser, AdminDisableUser and AdminUserGlobalSignOut on the existing pool ARN. No new ListUsers/DeleteUser/SetUserPassword/pool administration grant to the runtime role. |
| All protected handlers | Compatible current-profile active/campaign/role/cutoff validation; verified Gateway iat/auth_time; actor epoch propagation/transaction checks for writers. |
| Operator | Separately reviewed short-lived target-scoped permissions for inventory/bootstrap/provider observation and approved maintenance. Runtime Lambda credentials are not operator credentials. |

Validate real conditional transaction IAM, including `dynamodb:EnclosingOperation` and leading-key constraints, rather than granting broad access after a failed test. Existing domain statements with CAMP#* or USER#* are not per-target authorization by themselves; server validation remains mandatory. IAM simulation/template lint complements but does not replace real isolated execution.

Five lifecycle POST routes must target the existing management integration with JWT authorization:

```text
/organizations/{id}/activate
/organizations/{id}/deactivate
/organizations/{id}/deactivate-with-last-manager
/users/{id}/activate
/users/{id}/deactivate
```

Also verify GET `/management-operations/{id}` and POST `/management-operations/{id}/retry`; the provisioning-only list remains compatible. Check the existing JWT authorizer's issuer/audience, Lambda invoke permission, route target, stage/deployment configuration, OPTIONS/CORS support for Authorization/Content-Type/Idempotency-Key and deployed domain/base URL. Gateway JWT authentication is not ADMIN authorization: server-side current role/campaign/epoch checks must reject non-admin/stale/inactive actors on every route. Do not weaken authorization to make preflight/browser tests pass.

Writer inventory includes donation create/cancel/receipt/walk-in; requirement create/edit; allocation confirm and both cancellation handlers; claim/release/pickup/arrival/partial-or-zero verification; discrepancy resolution; organization writes; every manager/volunteer provisioning stage; profile editing; lifecycle/recovery transitions. `seed-demo.ts` and `configure-location.ts` bypass the scoped protocol and must be excluded by enforceable operator access controls or separately upgraded. Donor-only post-confirmation/recover-donor exceptions must remain incapable of creating privileged profiles. Exclude old Lambda versions/aliases, direct invocations and privileged scripts, not just the current API route traffic.

## 6. Isolated real-service integration gate

First approve the exact non-production account/region/campaign and existing compatible stack/table/pool, with synthetic fixtures only and a cost/cleanup/retention owner. Do not point the current hard-coded campaign IAM at an arbitrary new campaign, or assume an existing stack is disposable. If no safe isolated target exists, approval for provisioning a test target is a separate infrastructure request; this review creates none and does not authorize production tests.

Required integration runner/tooling is not currently supplied. Unit Vitest suites mock DynamoDB/Cognito; `npm test` is not an AWS integration command. A future runner must enforce target allowlists, synthetic key prefixes, bounded concurrency, complete pagination, safe fault injection and redacted artifact collection. Never use real members or live deliveries as fixtures.

| Scenario | Required observable evidence |
| --- | --- |
| Atomic guard writes and rollback | Every named business writer advances exactly the deduplicated O/U scopes; forced condition failure leaves domain, guard, audit and idempotency writes unchanged. |
| Races / revision mismatch | Real overlapping pledge, receipt/allocation, provisioning, volunteer claim, pickup and shelter verification invalidate stale lifecycle snapshots; include two organizations, assignee guards, create-and-reverse changes and coverage-version races. Exactly one valid outcome; no stranded obligations. |
| Conservative blockers | Every implemented code, all four categories, active managers/last-manager handover, explicit combined idle transition, partial/zero receipts, withdrawn requirements, historical/orphan/inconsistent records. No automatic obligation cleanup. |
| Missing/malformed coverage/guards | Guard absence/wrong protocol/invalid revision and incomplete inventory fail closed. Verified coverage cannot substitute for a missing target guard. |
| Limits/pagination | Empty intermediate pages, later blockers, repeated/malformed continuation, per-domain 2,000 evaluated-row cap, deadline exhaustion and throttling never become zero blockers. |
| Provider failure and recovery | Known rejected dispatch, unknown timeout, late acknowledgment, crash after intent, acknowledged command/confirming-read disagreement, enabled provider/local-commit failure, opposite operation rejection and safe-stage resume. Inject controlled faults in the isolated runner, not production Lambda code. |
| Authentication and authorization | Old JWT/old auth_time/old epoch rejection, fresh login, all five lifecycle routes and retry/status with non-admin/cross-campaign/inactive actors; preserve donor signup/first login. |
| HTTP/browser interoperability | Real API Gateway CORS/header behavior and strict 202/status/retry/provisioning DTOs; frontend disabled against backend-off and enabled only on the isolated certified target. |
| Rollback rehearsal | Disable acceptance, drain/reconcile, retain guards/auth; rollback from enabled to ENFORCED/actions-off artifact without resetting records or provider state. |

Measure actual consumed capacity, conflict/retry counts, query pages and p50/p95/p99 inspection/provider latency. The service permits at most eight seconds within its ten-second Lambda; SDK timeouts do not bound all uncertain remote side effects. Each domain query can inspect up to 2,000 evaluated records, including history, so growth or unrelated malformed rows can make lifecycle unavailable. If workloads cannot finish reliably, stop and separately review design/capacity changes; do not silently remove checks or increase caps/timeouts.

For small guards, budget roughly one consistent read plus two transactional write units per scope advancement, before operation/audit/profile/certificate costs. Typical guard-writing stage counts are two for organizations, five for user enable and seven for user disable; managers/combined operations use two scopes. The existing 50-write cap and shared organization contention can materially reduce throughput. No load result or capacity increase is claimed.

## 7. Deployment, bootstrap and enablement order

| Stage | Flags: revisions / backend actions / frontend | Approval and exit criteria |
| --- | --- | --- |
| A. Compatible dark release | DISABLED / false / off | Approve immutable artifacts and change set; deploy compatible readers, auth, all scoped writers, narrow IAM and routes. Verify deployed versions/routes without lifecycle mutation; no cutoff-ignorant handler may remain before transitions. |
| B. Freeze and reconcile | DISABLED / false / off | Planned maintenance authorization; stop relevant starts, exclude operator writers, drain/review provider operations; approve inventory/identity proofs and manifest. |
| C. Bootstrap under freeze | DISABLED / false / off | Conditional MEMBER/guard initialization, read-back, audit evidence; coverage VERIFIED only at completion. Any failure keeps actions unavailable and requires review/resumable reconciliation. |
| D. Enforced dark release | ENFORCED / false / off | Still frozen: deploy the approved enforcement artifact to all writers, verify effective configuration/physical targets, then restore only previously approved invocation/concurrency settings. Authorize any business smoke writes explicitly. |
| E. Observation | ENFORCED / false / off | Confirm scoped revisions move with ordinary traffic, provisioning creates guards, coverage remains trustworthy and capacity/errors meet the agreed thresholds. No real member deactivation as a smoke test. |
| F. Backend lifecycle enablement | ENFORCED / true / off | Separate go/no-go after integration, recovery and regression disposition. Current ADMIN can call APIs even with frontend off, so this is already a consequential enablement boundary. |
| G. Frontend release | ENFORCED / true / true | Separate coordinated build/release; backend readiness confirmed. Monitor accepted operations through confirmed status; retain kill/rollback artifacts. |

Deployment stages use the same existing resources and explicit reviewed changes. No fixed maintenance duration is promised: measure inventory/apply/deploy/drain in the isolated rehearsal, agree an outage budget before scheduling, and abort if it cannot be met. An ambiguous provider outcome can outlast a normal maintenance window. Reads served by paused writer Lambdas will also be unavailable if concurrency-based freezing is selected; communicate that impact.

## 8. Future commands and their approval boundaries

**Reference only: do not run now.** Use an approved PowerShell terminal and short-lived profile. Replace/verify every target and artifact path first. All AWS reads below still contact live services and need the later read-access approval. Never print a JWT, credentials, entire Lambda environment or private profile inventory into review logs.

### 8.1 Read-only target/configuration preflight

```powershell
$reviewProfile = Read-Host 'Approved short-lived operator profile'
$reviewAccount = Read-Host 'Approved 12-digit AWS account ID'
$reviewRegion = 'ap-south-1'
$reviewStackName = 'warmbridge-dev'
if ($reviewAccount -notmatch '^\d{12}$') { throw 'Invalid approved account ID' }
$caller = aws sts get-caller-identity --profile $reviewProfile --region $reviewRegion --output json | ConvertFrom-Json
if ($LASTEXITCODE -ne 0 -or $caller.Account -ne $reviewAccount) { throw 'Account verification failed' }
$stackResult = aws cloudformation describe-stacks --stack-name $reviewStackName --profile $reviewProfile --region $reviewRegion --output json | ConvertFrom-Json
if ($LASTEXITCODE -ne 0 -or $stackResult.Stacks.Count -ne 1) { throw 'Existing stack not verified' }
$reviewStack = $stackResult.Stacks[0]
$reviewStackArn = $reviewStack.StackId
if ($reviewStackArn -notlike "arn:aws:cloudformation:${reviewRegion}:${reviewAccount}:stack/${reviewStackName}/*") { throw 'Unexpected stack ARN' }
$reviewTable = ($reviewStack.Outputs | Where-Object OutputKey -eq 'TableName').OutputValue
$reviewPool = ($reviewStack.Outputs | Where-Object OutputKey -eq 'UserPoolId').OutputValue
$reviewApiUrl = ($reviewStack.Outputs | Where-Object OutputKey -eq 'ApiBaseUrl').OutputValue
if (!$reviewTable -or !$reviewPool -or !$reviewApiUrl) { throw 'Missing required outputs' }
$reviewApiId = ([uri]$reviewApiUrl).Host.Split('.')[0]

aws cloudformation get-template --stack-name $reviewStackArn --template-stage Processed --profile $reviewProfile --region $reviewRegion --output json
aws cloudformation list-stack-resources --stack-name $reviewStackArn --profile $reviewProfile --region $reviewRegion --output json
aws dynamodb describe-table --table-name $reviewTable --profile $reviewProfile --region $reviewRegion --output json
aws apigatewayv2 get-routes --api-id $reviewApiId --profile $reviewProfile --region $reviewRegion --output json
aws apigatewayv2 get-authorizers --api-id $reviewApiId --profile $reviewProfile --region $reviewRegion --output json
aws apigatewayv2 get-integrations --api-id $reviewApiId --profile $reviewProfile --region $reviewRegion --output json
aws apigatewayv2 get-stages --api-id $reviewApiId --profile $reviewProfile --region $reviewRegion --output json
aws apigatewayv2 get-api --api-id $reviewApiId --profile $reviewProfile --region $reviewRegion --query CorsConfiguration --output json
```

Check exit status and target identity after **each** diagnostic; a partial inventory is not approval. Review stack status/drift, actual table ARN/capacity/protection and pool/client output identities. Capture physical function/role names from that verified stack inventory rather than guessing them. For each approved function/role:

```powershell
aws lambda get-function-configuration --function-name $reviewFunctionName --profile $reviewProfile --region $reviewRegion --query '{FunctionArn:FunctionArn,CodeSha256:CodeSha256,LastUpdateStatus:LastUpdateStatus,Role:Role,Mode:Environment.Variables.LIFECYCLE_REVISION_MODE,Actions:Environment.Variables.LIFECYCLE_ACTIONS_ENABLED}' --output json
aws lambda get-function-concurrency --function-name $reviewFunctionName --profile $reviewProfile --region $reviewRegion --output json
aws lambda list-aliases --function-name $reviewFunctionName --profile $reviewProfile --region $reviewRegion --output json
aws lambda list-versions-by-function --function-name $reviewFunctionName --profile $reviewProfile --region $reviewRegion --query 'Versions[].{Version:Version,CodeSha256:CodeSha256,FunctionArn:FunctionArn}' --output json
aws iam list-role-policies --role-name $reviewRoleName --profile $reviewProfile --output json
aws iam list-attached-role-policies --role-name $reviewRoleName --profile $reviewProfile --output json
aws iam get-role-policy --role-name $reviewRoleName --policy-name $reviewInlinePolicyName --profile $reviewProfile --output json
```

Inspect attached policy documents/versions where present; listing names is not effective-permission certification. Use approved local input JSON files containing exact typed keys/values for private reads; these files must be generated/reviewed first and are not supplied by this plan:

```powershell
aws dynamodb get-item --table-name $reviewTable --key ("file://" + $reviewCoverageKeyPath) --consistent-read --profile $reviewProfile --region $reviewRegion --output json
aws dynamodb query --table-name $reviewTable --key-condition-expression 'PK = :pk' --expression-attribute-values ("file://" + $reviewLifecyclePartitionValuesPath) --consistent-read --return-consumed-capacity TOTAL --profile $reviewProfile --region $reviewRegion --output json
aws cognito-idp admin-get-user --user-pool-id $reviewPool --username $reviewCanonicalUsername --profile $reviewProfile --region $reviewRegion --query '{Username:Username,Enabled:Enabled,UserStatus:UserStatus,Sub:UserAttributes[?Name==`"sub"`].Value|[0]}' --output json
```

The key file contains only typed PK/SK for the COVERAGE row; the partition-values file contains `:pk` as a DynamoDB string equal to the configured LIFECYCLE partition. Preserve CLI pagination or explicitly exhaust every continuation; do not use `--max-items` as a completeness shortcut. Canonical identity linkage must already be independently reviewed before the Cognito read; do not feed a discovered email alias into a legacy adoption flow. [API Gateway route listing](https://docs.aws.amazon.com/cli/latest/reference/apigatewayv2/get-routes.html) is paginated.

### 8.2 Local release commands, only when a new release warrants rerunning checks

No repeated tests/builds were run for this documentation review. From the repository root, later release preparation uses the existing scripts:

```powershell
Push-Location Backend
npm.cmd run typecheck
npm.cmd test
npm.cmd run validate
npm.cmd run build
Pop-Location
Push-Location Frontend
npm.cmd run typecheck
npm.cmd run lint
npm.cmd test
npm.cmd run build
Pop-Location
git diff --check
```

Record exit codes separately; do not let a later command mask failure. No production frontend flag is set by this block. SAM may need approved local metadata/cache access. The existing backend flat ESLint configuration gap remains separate; use the documented targeted configuration until it is deliberately addressed. Re-run checks for changed release artifacts, not to overwrite unfavorable historical evidence.

### 8.3 Change-set preparation is a cloud mutation

Use an approved existing artifact bucket and a separate reviewed SAM configuration, avoiding the current default `resolve_s3 = true` and implicit stack-name differences. The future review configuration must set `resolve_s3 = false` and must not introduce image repositories/new resources. Its path, artifact bucket/prefix, reviewed template and resulting change-set ARN are required release inputs, not files/values created here.

From Backend, **only after change-set preparation approval**:

```powershell
sam deploy --config-file $reviewSamConfigPath --config-env review --template-file .aws-sam/build/template.yaml --stack-name $reviewStackName --region $reviewRegion --profile $reviewProfile --s3-bucket $reviewArtifactBucket --s3-prefix $reviewReleasePrefix --capabilities CAPABILITY_IAM --no-execute-changeset
aws cloudformation describe-change-set --stack-name $reviewStackArn --change-set-name $reviewChangeSetArn --profile $reviewProfile --region $reviewRegion --output json
```

`--no-execute-changeset` still uploads artifacts and creates a CloudFormation change set; it is **not an offline dry-run**. Review all changes, including generated IAM/invoke permissions; reject unexpected replacement/deletion of the table/pool/client/API, capacity changes or unrelated resources. Confirm the specific stage's flag matrix before approval. See [SAM deployment options](https://docs.aws.amazon.com/serverless-application-model/latest/developerguide/sam-cli-command-reference-sam-deploy.html).

Only after approval of that exact immutable change set:

```powershell
aws cloudformation execute-change-set --stack-name $reviewStackArn --change-set-name $reviewChangeSetArn --profile $reviewProfile --region $reviewRegion
aws cloudformation wait stack-update-complete --stack-name $reviewStackArn --profile $reviewProfile --region $reviewRegion
```

Capture events and stop on failure; a waiter failure is not permission to retry deployment or skip reconciliation. Re-read deployed code hashes, flags, routes and maintenance controls after each stage.

### 8.4 Maintenance/bootstrap commands require separate operational approval

There is no existing maintenance feature switch. One simple proposed freeze uses reserved concurrency zero on the **five verified writer function names only** (DonationsFunction, OperationsFunction, DeliveriesFunction, RequirementsFunction, AdminManagementFunction), plus enforceable exclusion of direct/operator writers. It affects their read endpoints too. First save each exact previous reservation, including whether it was absent:

```powershell
aws lambda put-function-concurrency --function-name $reviewWriterFunctionName --reserved-concurrent-executions 0 --profile $reviewProfile --region $reviewRegion
```

Apply individually only to the approved five-function manifest, verify the freeze, then drain existing invocations/provider dispatches. Existing alias/direct-call targets and out-of-band writers must be accounted for. A ten-second sleep is not evidence of provider quiescence. Confirm concurrency controls remain in effect throughout CloudFormation updates; do not assume external configuration survives unchanged.

The reconciliation/bootstrap tool and its dry-run/apply commands **do not exist yet**. Do not substitute seed:demo, configure-location, recover-donor or raw unconditional Put/BatchWrite. A future reviewed tool may submit prevalidated typed conditional transaction manifests using this actual CLI primitive:

```powershell
aws dynamodb transact-write-items --cli-input-json ("file://" + $reviewBootstrapBatchPath) --client-request-token $reviewStableBatchToken --return-consumed-capacity TOTAL --profile $reviewProfile --region $reviewRegion
```

That command is blocked until a complete validated manifest/batch/audit/resumption implementation is approved. It is not a standalone bootstrap procedure. The stable token must be retained for an identical batch and is limited to AWS's ten-minute idempotency window; persistent manifest/read-back reconciliation remains necessary. Never run a coverage-VERIFIED batch before every prerequisite batch/read-back is complete.

After the ENFORCED dark release and explicit traffic-restoration approval, restore each saved reservation exactly; use **one appropriate command**, not both:

```powershell
# When an explicit reservation previously existed:
aws lambda put-function-concurrency --function-name $reviewWriterFunctionName --reserved-concurrent-executions $reviewSavedReservation --profile $reviewProfile --region $reviewRegion
# When no reservation previously existed:
aws lambda delete-function-concurrency --function-name $reviewWriterFunctionName --profile $reviewProfile --region $reviewRegion
```

Do not restore a previously frozen function accidentally or invent a higher reservation. No raw Cognito enable/disable/global-signout command is prescribed for production: lifecycle transitions belong to the guarded application service; ambiguous-state resolution needs the missing reviewed tool. Integration API invocation commands/fixtures must be supplied with that target-approved runner, rather than asking operators to paste credentials/JWTs into shell history.

## 9. Stop, recovery and rollback procedures

| Trigger | Safe response |
| --- | --- |
| Inventory mismatch, bootstrap interruption or source changes | Keep actions/frontend off and maintenance active. Reconcile against batch manifests, preserve existing guards and mark/keep coverage unverified. Do not resume DISABLED writers between inventory and enforcement. Escalate against the agreed outage budget. |
| Enforcement rollout incomplete | Keep writer freeze; do not permit mixed guarded/unguarded traffic. Finish the approved compatible rollout or return to an approved safe pre-transition state under maintenance and renewed inventory review. |
| New acceptance must stop immediately | Freeze AdminManagementFunction starts with the preapproved concurrency control if necessary, accepting temporary loss of management reads/provisioning. Deploy the approved **ENFORCED/actions-false** artifact; then restore access only after reviewing in-flight operations. Frontend-off alone does not block direct API clients. |
| Provider ambiguity, late call or local/provider disagreement | Keep local inactive state/cutoffs/epochs and bindings. No manual unlock, opposite action, recreated user or blind retry. Assign the named recovery owner; GET/approved observations only until guarded resolution is authorized. |
| Missing guard or coverage invalidation | Fail closed, stop lifecycle acceptance, inspect direct/old writers and reconcile under maintenance. Do not add a missing-guard fallback to restore availability. |
| Capacity/deadline failures | Stop or limit lifecycle acceptance through approved controls, preserve durable state and measure. Do not raise the existing capacity limits or inspection bounds without separate review. |
| CloudFormation automatic rollback | Treat code/config rollback and provider/data state separately. Freeze if necessary; inspect actual function modes, versions, epochs, bindings and provider intent before restoring traffic. Automatic rollback does not revert DynamoDB transactions or Cognito side effects. |

Retain three immutable backend artifacts: compatible dark DISABLED/actions-false (pre-bootstrap only), **ENFORCED/actions-false** (safe post-bootstrap shutdown target), and ENFORCED/actions-true. Do not deploy today's default-DISABLED template as an emergency rollback after lifecycle transitions. Never roll back to unguarded writers or cutoff/epoch-unaware authentication, lower a revision/cutoff/epoch, delete MEMBER/guards/history, restore a whole-table backup over newer unrelated records, or flip inactive profiles back on as a recovery shortcut. Prefer a compatible forward fix and a reviewed operator reconciliation.

Frontend rollback can return to an off build while backend protections remain enforced; cached enabled assets may continue to call APIs, so backend-off is still required. A frontend feature switch is never an authorization boundary. Resume pending operations only through the currently authorized safe-stage retry or the separately reviewed operator protocol.

## 10. Outstanding quality issues and approval packet

No completed implementation or verification was repeated for this review. Existing evidence is:

- Backend: 752/752 passing in the backend phase; focused suites 147/147; SAM/typecheck/build passed at that checkpoint.
- Lifecycle frontend: 64/64 focused tests, typecheck/build and 145 eight-width Chrome checks passed; targeted lint passed.
- Single latest full frontend run: **393/405 passing, 12 failing**. All 44 new lifecycle cases passed. Eleven exact baseline failures remain across receipt/discrepancy, donation history/pledge, inventory, directory/navigation, delivery workspaces and shelter requirement cases; names are preserved in [frontend-comparison.json](lifecycle-frontend/frontend-comparison.json).
- The additional allocation keyboard-tabs case timed out at its existing five seconds and passed unchanged in isolation in 3.14 seconds. Prior recovery reports document the recurrence; its cause is not certified. The isolated pass does not make the full run green.
- Full frontend lint retains exactly two `react-refresh/only-export-components` errors: RecordDetails.tsx:3 and DeliverySummary.tsx:13. Existing chunk-size warning remains. No assertion/timeout was weakened.

Before approving operational work, identify an owner and explicit pass/waiver decision for each outstanding test/lint issue, including functional/security impact where applicable. Do not bundle speculative fixes into rollout or describe baseline failures as resolved. Revalidation belongs to the next approved changed-artifact/integration task.

The approval packet must contain: exact target ARNs/account/region/campaign; immutable release/config checksums and change-set review; reconciliation/bootstrap/recovery tooling review; complete private inventory/identity proofs and coverage manifest; real-service test/cost/cleanup results; all-writer and operator-access attestation; maintenance/drain/restore records and outage budget; measured capacity/deadline headroom; named recovery owner and escalation route; regression/lint disposition; and tested ENFORCED/actions-off rollback artifacts.

**Next approval sought:** authorize the missing tooling/protocol implementation and target-specific isolated integration preparation, or return this plan for revision. Deployment, production bootstrap/reconciliation, real Cognito changes and enablement require their own explicit operational authorization. All flags stay disabled in the current repository. No live AWS change, deployment, commit or push is part of this review.
