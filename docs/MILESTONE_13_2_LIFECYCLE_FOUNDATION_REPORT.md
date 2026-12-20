# Milestone 13.2 lifecycle foundation

Local foundation implementation, 20 December 2026. Implements the approved scoped revision design in [the architecture review](ADMIN_LIFECYCLE_ARCHITECTURE_REVIEW.md). **Lifecycle endpoints and frontend lifecycle actions remain unavailable. Revision enforcement is DISABLED by default and explicitly DISABLED in SAM.** No deployed records are bootstrapped and no live identities are changed.

## Implementation checkpoints

1. Compatibility: strict lifecycle guard/coverage schemas, optional profile cutoff/epoch fields, managed-directory provenance and a compatible management-operation record union. Legacy records continue to parse without new fields. No record migration is included.
2. Transactions/authentication: explicit scopes at every participating runtime write, atomic guard creation/advancement in the transaction wrapper, physical-key validation, verified-claim cutoff checks and request epoch protection. Tests exercise enforcement with synthetic in-memory records; deployed enforcement remains off.
3. Infrastructure/validation: narrow existing-role IAM additions and local tests/builds. No resource logical IDs, capacity settings, API routes or provider lifecycle grants are added or replaced by this phase. Final verification evidence is recorded below.

## Compatibility and readers

| Area | Result |
| --- | --- |
| Guards | Strict same-table CAMP#campaign#LIFECYCLE / ORG#id or USER#sub records. Identity/key/campaign/protocol, timestamps, safe integer revision and optional pending operation binding are validated. No TTL or reset. |
| Coverage | Strict COVERAGE record and consistent reader; missing, malformed, wrong-campaign or REQUIRES_REVIEW coverage is refused. The future lifecycle service must use this reader; ordinary mutations do not certify directory completeness. |
| Profiles | Optional tokensValidAfter and authorizationEpoch with finite safe-integer/nonnegative validation. Strict role/association validation remains. No existing profile is rewritten. Initial donor registration/recovery cannot introduce or reset lifecycle fields. |
| Directory | Original operationId-backed MEMBER records remain valid. Explicit PROVISIONED provenance must match its operationId. REVIEWED_LEGACY records require a reviewed reconciliation UUID/time and no fabricated provisioning operation. Profile/member keys, campaign and managed roles are checked. |
| Managed-user compatibility | Legacy provenance can be read and name-edited with PROFILE/MEMBER version conditions and guard participation. The frontend accepts that explicit provenance and displays a reviewed-account label instead of linking to an invented invitation. No accounts are imported or adopted. |
| Operations | Original provisioning objects without kind remain valid; optional PROVISION_USER kind and distinct strict lifecycle kinds are supported internally. Kind/stage/combined-target validation rejects invalid objects and unknown fields. |
| Lifecycle availability | Internal stored-operation reader understands the union. Existing public management status/retry behavior remains provisioning-only; lifecycle records cannot be advanced through provisioning retry and are excluded from provisioning listings. No lifecycle controller or route is implemented. |

Primary files: `Backend/src/schemas/lifecycle.ts`, `schemas/profile.ts`, `schemas/management.ts`, `repositories/lifecycle.repository.ts`, `services/provisioning.service.ts`, and the existing frontend management contract/panels.

## Atomic transaction protocol

`commitTransaction` now requires explicit scope metadata. Shared management commits pass it through. Guard scopes are deduplicated by physical key; business items are not silently dropped or merged. Duplicate physical business/guard targets, create/advance ambiguity, empty transactions and more than 100 items are rejected before dispatch. DynamoDB still enforces its payload-size limit.

When ENFORCED, an existing guard is read consistently and validated, then a version-conditional Update advances its revision by one inside the business transaction. New organization/profile guards use conditional creation in that same transaction. A failing actor, domain, audit, idempotency or guard condition rolls back all writes. A new guard is never used as an implicit repair for a missing existing one.

This first implementation deliberately uses a validated **read plus revision CAS**, rather than an unchecked arithmetic increment, so malformed records are refused before mutation. This adds a consistent Get per existing guard and can cause conflicts between unrelated domain mutations at the same organization. The monotonic safety property remains the same. Optimizing that read/CAS would need equivalent strict validation and concurrency tests.

Guard items are appended after existing transaction items. Existing domain cancellation indexes retain their meaning. A failed appended guard condition becomes a retryable transaction conflict instead of an actor/stock/quantity error. Existing bounded retries and persistent submission keys remain in use. No audit/idempotency record is committed independently of its business write. Already committed result replay performs no extra revision advancement, and replay return paths recheck current actor authorization where needed.

Management guard updates also condition an existing pending operation binding: an unrelated management operation cannot advance it. This supplies a future saga interlock; this phase does not acquire lifecycle operation locks or implement the saga. Ordinary business transactions remain permitted during optimistic lifecycle inspection in the approved design.

## Affected writer inventory

O(c)/O(s) are centre/shelter guard scopes; U(v) is the authoritative current or historical assigned volunteer scope. All rows below are wired now but only execute guard reads/writes after the separately approved enforcement rollout.

| Runtime writer | Guard participation |
| --- | --- |
| DonationsFunction: donor pledge | O(c) from validated centre. |
| DonationsFunction: receive, walk-in, donor cancellation | O(c), including cancellation where organization-active checks are intentionally absent. |
| RequirementsFunction: create, edit, withdrawal | O(s); existing target/commitment/fulfillment logic unchanged. |
| OperationsFunction: allocation confirmation | O(c), O(s); existing reservation calculations unchanged. |
| DeliveriesFunction: reservation cancellation | O(c), O(s); existing inactive-organization remediation rule preserved. |
| DeliveriesFunction: claim | O(c), O(s), U(authenticated claimant). |
| DeliveriesFunction: release | O(c), O(s), U(previous assignee), captured before the assignment is removed. |
| DeliveriesFunction: pickup, arrival, verification | O(c), O(s), U(assignee). Centre/shelter actors do not substitute for the volunteer scope. Partial and zero verification arithmetic is unchanged. |
| DeliveriesFunction: discrepancy write-off | O(c), O(s), U(historical assignee) when present. No new organization-active precondition; historical reconciliation remains possible. |
| AdminManagementFunction: create organization | Create its O guard atomically with the inactive organization when enforcement is enabled. |
| AdminManagementFunction: organization edits | Advance O(org); current active-location edit restrictions remain. |
| AdminManagementFunction: manager provisioning | O(org) on reservation and every durable stage, including review-required transitions. Create U(sub) with PROFILE/MEMBER; advance U on subsequent invitation/READY stages. |
| AdminManagementFunction: volunteer provisioning | Create U(sub) with PROFILE/MEMBER, then advance it at subsequent stages. No invented organization scope. |
| AdminManagementFunction: managed-user name edit | U(user), plus O(org) for managers. Original PROFILE/MEMBER provenance is retained. |
| Provisioning retry acceptance | No guard increment for merely recording the same accepted operation response; actual advancement participates through the shared advance function. |

Read-only preview/list/detail/public-directory/profile reads do not change revisions. Direct `createProfileIfAbsent` remains restricted to initial donor registration/recovery and cannot create managed membership or organization obligations. The donor-only post-confirmation trigger and first-login workflow are preserved.

### Operator writers and rollout exclusions

`Backend/scripts/seed-demo.ts` directly creates organizations, synthetic users/profiles and related demo data, including direct Put/TransactWrite and provider/password operations. `configure-location.ts` directly updates organization coordinates and audit. They are **not converted into guarded runtime APIs** here. They must be administratively prohibited during bootstrap/enforced operation unless a later reviewed change makes them protocol participants. A shell environment setting alone does not prevent an old script with broad IAM privileges from bypassing guards.

`recover-donor.ts` uses the initial donor-only profile constructor; it is a narrow exception, not a manager/volunteer recovery tool. Future legacy directory backfill, lifecycle reconciliation and bootstrap tools remain unimplemented and require explicit targeting/review. No operator script was run by this task. All broad privileged writers must be locked out or upgraded before lifecycle enablement.

## Authentication safeguards

Profiles without a cutoff keep legacy access-token behavior. Profiles with tokensValidAfter require both verified Gateway `iat` and `auth_time` at/after the cutoff, safe integer values, authentication time no later than issue time, and no future timestamp. Numeric claim strings are normalized strictly; whitespace, fractional/exponential strings, missing values and invalid types are rejected. Tokens are never decoded from an unverified request header.

This rejects a newly refreshed token with a fresh iat but old auth_time. Inactive profiles remain refused regardless of claims. The future lifecycle writer must raise the cutoff monotonically to the next whole-second boundary and update it atomically with the epoch and PROFILE/MEMBER; this phase does not introduce a status/cutoff setter.

The authenticated epoch is carried in immutable, non-enumerable server-only request context. It does not appear in `/me` JSON. All domain-service and management actor rereads check it, and actor transaction conditions match the stored epoch (or explicit attribute absence for legacy profiles), as well as existing active/role/campaign/organization/version conditions. An in-flight request cannot upgrade itself to a reactivated profile's newer epoch. Public registration and first-login password challenge handling are unchanged.

## Infrastructure preparation and transaction demand

The five existing mutation Lambda roles gain consistent GetItem and transactional UpdateItem access only on the configured campaign LIFECYCLE partition. AdminManagementFunction additionally gains transactional PutItem there for guards accompanying new organizations/profiles. Existing table, pool, client, API, functions and log logical IDs remain intact. No new routes, tables, indexes, services, capacity changes or Cognito lifecycle privileges are introduced. Sort-key ownership still depends on server scope construction; IAM leading-key limits alone do not enforce individual target ownership.

**With DISABLED mode, incremental DynamoDB demand is zero:** no guard Gets, creations or updates, and existing transaction shapes remain intact except for the backward-compatible actor epoch condition. An invalid mode fails closed rather than behaving as disabled.

When later ENFORCED, for each distinct existing guard up to 4 KB read / 1 KB written, budget approximately **one additional strongly consistent read unit plus two transactional write units per attempted mutation**, before retries. Guard creation adds approximately two write units without a prior Get. Lifecycle coverage reads will be additional when its service exists. These small-item estimates use [AWS transaction capacity rules](https://docs.aws.amazon.com/amazondynamodb/latest/developerguide/transaction-apis.html#transaction-capacity-handling), and are not a monetary quote or a measured workload result.

| Mutation | Typical incremental guard demand |
| --- | --- |
| Pledge/receipt/requirement | One guard: +1 read unit, +2 write units. |
| Allocation/reservation cancellation | Two guards: +2 read units, +4 write units. |
| Assigned delivery/verification/discrepancy | Up to three guards: +3 read units, +6 write units. |
| New manager reservation/stages | Organization guard at every stage; profile creation additionally creates user guard; later stages advance both. These are multiple transactions, not one flat provisioning charge. |

Existing eight-item verification becomes eleven items and roughly 16 write units total for small items, including its five original writes. The unchanged 50 write-unit cap could be exhausted near three such successful verifications/second before other traffic or retries; this is arithmetic sizing, not a measured throughput guarantee. Shared organization guard CAS and the campaign guard partition can increase conflicts/throttling. Measure under an authorized isolated workload before enablement; no cap was raised and no paid test was performed.

## Actual verification

Results and raw logs are in [local evidence](lifecycle-foundation/).

| Check run | Actual result |
| --- | --- |
| Backend typecheck | Passed separately. |
| Frontend typecheck | Passed separately, including test types. |
| Backend focused suites | **189/189 passed:** 46 foundation, 45 management, 49 identity, 49 post-confirmation. |
| Full backend regression | **696/696 passed.** |
| Frontend focused suites | **57/57 passed:** 20 management and 37 authentication. |
| Full frontend regression | **350/361 passed; exactly the 11 known failures, no new failures and no baseline failures hidden.** Two new directory-compatibility tests pass beyond the previous 348/359 report. Exact failure-name comparison is in frontend-comparison.json. |
| Targeted backend lint | Passed for all changed backend source and test files using the existing frontend ESLint configuration. The existing missing backend flat configuration is not changed. |
| Full frontend lint | Exactly the two known react-refresh/only-export-components errors: RecordDetails.tsx:3 and DeliverySummary.tsx:13. No new lint errors. |
| SAM validation | Passed: local template valid with cfn-lint. Approved-access retry completed without metadata errors. |
| Backend SAM build | Passed for all eight existing Lambda functions with approved local metadata/cache access. |
| Frontend production build | Passed, exit 0; existing >500 kB chunk warning remains. PowerShell records that stderr warning as NativeCommandError text; the native command succeeded. |
| Whitespace/local links | Git diff check and new source/document whitespace/local-link checks passed. |
| Preservation | 1,614 initially present files checked; no removals, 23 intentional changes only. Dependencies, prior reports, map-removal work and unrelated shelter-card changes are preserved. |
| SAM scope | Existing resource IDs preserved; table/pool/client/API definitions and capacity limits unchanged. The two management logical IDs already present before this task remain the only additions relative to the older tracked template. No lifecycle route exists. |

The initial full backend run was 695/696: the new replay-reauthorization path changed an existing conflict response from 409 to 403. The implementation was corrected without changing that assertion; the final full run is 696/696. Initial failure JSON/logs are retained separately.

Focused cases verify cross-organization/assignee scopes; atomic creation, advancement and rollback; stale inspection revisions and change/reversal detection; duplicate physical keys; missing/malformed/overflow guards; disabled-rollout behavior; management operation conflicts; all provisioning roles/checkpoints; legacy provenance; stale/refreshed JWT rejection; epoch changes and transaction conditions. Existing business service calls execute with enforcement enabled against synthetic records in the new tests. No external DynamoDB/Cognito endpoint is used.

New guard expression attribute names were checked against the [AWS reserved-word list](https://docs.aws.amazon.com/amazondynamodb/latest/developerguide/ReservedWords.html); this does not substitute for isolated integration validation.

SAM initially encountered its existing sandbox denial writing local `%APPDATA%/AWS SAM/metadata.json`. Validation/build retries use explicitly approved local filesystem access, with telemetry disabled; they are local commands, not deployment or cloud mutation. Logs retain the original failure and approved retry separately.

## Remaining readiness gates

The foundation is ready for review before a subsequent local lifecycle-service implementation phase. It is not a completed activation/deactivation feature and is not ready for deployed enforcement. Required next work remains:

- Implement full blocker inspection, coverage-conditioned multi-guard final CAS, conservative policy and explicitly confirmed combined last-manager action.
- Implement owned-identity enable/disable/global-signout saga, operation binding/recovery, cutoff/epoch advancement, confirmed status and operator reconciliation. Provider failure must never reopen inactive local access.
- Design/review and separately authorize legacy directory/identity reconciliation and atomic guard initialization after old writers and provider operations are drained.
- Demonstrate all deployed writer versions and operator privileges obey the protocol; validate actual DynamoDB isolation/IAM/provider ordering in an explicitly authorized non-production environment. Unit memory mocks do not certify those properties.
- Preserve strict-reader compatibility and token-cutoff enforcement during rollout/rollback. Do not roll back to unguarded writers while lifecycle operations may run.

No complete lifecycle API, frontend control, campaign-wide barrier, live backfill/guard creation, real Cognito action, Mapbox work, deployment, commit or push is included. Stop for review of this foundation before starting the lifecycle service phase.
