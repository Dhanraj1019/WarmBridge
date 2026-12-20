# Lifecycle operator tooling

Local implementation only. **No command below authorizes service access, apply, integration testing or deployment.** Follow `docs/MILESTONE_13_2_ROLLOUT_PLAN.md`; obtain target-specific operational approval before using any service-backed command. All current lifecycle flags remain off. No resources, users, tokens or passwords are created by this tooling.

Run from Backend with the existing `tsx` dependency. No new dependency installation is needed. `npm.cmd exec -- tsx scripts/lifecycle-tool.ts --help` is local help. With no command, help is displayed. Unknown switches/commands fail closed; no implicit apply exists.

## Commands and effects

| Command | Effect |
| --- | --- |
| `plan --snapshot FILE --review FILE --out FILE` | Offline default dry-run. Validate complete synthetic/previously collected inventory and review; write a new immutable manifest and print its digest/counts. No SDK request. |
| `collect --target FILE --out FILE --allow-service-reads` | Future explicitly authorized read-only account/stack/table/pool inspection, bounded consistent table scan, fully paginated pool listing and canonical AdminGetUser observations. Private snapshot output. |
| `apply --manifest FILE --approval FILE` | Future approved conditional directory/guard bootstrap, durable checkpoints/audit and final coverage certification. Interactive exact target/manifest/digest confirmation required. No Cognito mutation. |
| `recover-plan --target FILE --operation UUID --evidence FILE --out FILE --allow-service-reads` | Future read-only lifecycle recovery planning for unknown requested enable/disable/global-signout stages. |
| `recover-apply --manifest FILE --approval FILE` | Future guarded lifecycle checkpoint recovery. Preserves inactive profiles, epochs/cutoffs and operation bindings. Never completes activation or dispatches a Cognito command. |
| `provisioning-recover-plan --target FILE --operation UUID --evidence FILE --out FILE --allow-service-reads` | Future read-only, externally receipt-backed recovery planning for original suppressed create or invitation resend. |
| `provisioning-recover-apply --manifest FILE --approval FILE` | Future conditional operation-stage recovery only. Does not adopt an existing application profile, create a profile, change access or send an invitation. |
| `integration-prepare --input FILE --out FILE` | Offline target-bound isolated scenario/budget plan. No real-service execution command is enabled. |

Output files must have an existing private parent **outside the workspace**, are created exclusively (no overwrite), and request mode 0600. On Windows the operator must also restrict the parent directory's NTFS ACL; a mode argument alone does not enforce a private Windows ACL. Symlink-resolved parent paths are checked. Inputs/outputs contain identity linkage and possibly private addresses/emails; do not commit them or paste them into tickets. CLI success output contains only mode, digests, counts and approved target/operator context. Raw provider/Zod errors are suppressed.

## Target, collection and review

The target JSON uses the strict `targetSchema` in contracts.ts:

```json
{
  "accountId": "123456789012",
  "region": "ap-south-1",
  "campaignId": "winter-demo-2026",
  "stackName": "warmbridge-dev",
  "stackArn": "arn:aws:cloudformation:ap-south-1:123456789012:stack/warmbridge-dev/REVIEWED-STACK-ID",
  "tableName": "warmbridge-dev-data",
  "tableArn": "arn:aws:dynamodb:ap-south-1:123456789012:table/warmbridge-dev-data",
  "poolId": "ap-south-1_REVIEWED"
}
```

These are illustrative values, not a verified or authorized target. Region/campaign stay pinned to the actual repository contracts. An isolated stack, if separately approved, must already exist and have a matching processed template/campaign and outputs. Custom AWS endpoint environment overrides are rejected and SDK-configured endpoints are ignored. Standard short-lived AWS_PROFILE credentials are used only by explicitly service-backed commands.

Collection verifies STS account/operator, exact stable stack ARN and outputs, actual table/pool ARNs, a stable stack status and consistent processed-template writer modes with backend actions false. It never changes a flag. It scans at most 10,000 evaluated table rows/500 pages, continuing through empty pages and rejecting repeated/malformed cursors. It retains profiles independently of MEMBER and configured campaign records. Pool listing is bounded to 400 pages/10,000 accounts and each canonical identity is observed with AdminGetUser; repeated tokens/incomplete inventory fail closed. SDK automatic retries are off and request timeouts are bounded. Reported scan consumption is paced at approximately 25 read units/second; provider observations are spaced by 200ms. Concurrent operators still need a shared maintenance/capacity budget.

Snapshots attest that all pages were exhausted; they are not an atomic multi-service snapshot. Apply recollects and compares authoritative relevant records and identities under the operator-approved writer/provider freeze. Pool listing consistency and out-of-band writer exclusion still need real-service certification. AdminGetUser may incur Cognito MAU cost. Do not mark missing accounts as successfully reconciled.

Review file:

```json
{
  "bindings": [
    {
      "sub": "EXACT-EXISTING-SUB",
      "username": "EXACT-CANONICAL-USERNAME",
      "userPoolId": "ap-south-1_REVIEWED",
      "reviewReference": "00000000-0000-4000-8000-000000000001"
    }
  ],
  "exclusions": []
}
```

Every manager/volunteer, active or inactive, requires its own independently reviewed binding. No email lookup/adoption. Existing donor/admin profiles are outside managed directory scope; otherwise unlinked provider subjects require explicit reviewed exclusions `{sub, reason}`. A managed profile cannot be excluded, duplicate/unused review entries fail, and neither an exclusion nor a binding changes a Cognito account/application role. An active application profile with a disabled provider account needs review first.

Bootstrap validates strict PROFILE/MEMBER/current associations, genuine READY provisioning provenance, organization/location compatibility, all delivery assignees, domain references and accounting. It reuses the lifecycle service's read-only accounting inspector, including actual partial/zero receipts and all categories. Available stock/open obligations are preserved; they are not themselves directory-bootstrap blockers. Inconsistencies, pending provisioning/lifecycle work, bound/malformed/exhausted/orphan guards and domain inventories exceeding the runtime's 2,000-row bounds stop certification. Plan after uncertain operations are resolved to normal application completion; merely changing them to a retryable stage does not certify readiness.

Missing legacy MEMBER rows are created with reviewed provenance and exact identity proof; an existing genuine READY operation is retained as provisioned provenance. A reviewed legacy MEMBER lacking internal identity proof can be enriched only when its existing profile/provenance is consistent and its independently reviewed binding agrees. Original profile/status/version/cutoff/epoch, organization coordinates (including zero), source records and historical associations are not rewritten.

## Approval and apply

The approval file is strict `evidenceSchema`:

```json
{
  "reference": "00000000-0000-4000-8000-000000000002",
  "operatorArn": "EXACT-STS-CALLER-ARN",
  "target": {"accountId":"123456789012","region":"ap-south-1","campaignId":"winter-demo-2026","stackName":"warmbridge-dev","stackArn":"arn:aws:cloudformation:ap-south-1:123456789012:stack/warmbridge-dev/REVIEWED-STACK-ID","tableName":"warmbridge-dev-data","tableArn":"arn:aws:dynamodb:ap-south-1:123456789012:table/warmbridge-dev-data","poolId":"ap-south-1_REVIEWED"},
  "manifestHash": "64-LOWERCASE-HEX-CHARACTERS",
  "templateHash": "64-LOWERCASE-HEX-CHARACTERS",
  "revisionMode": "DISABLED",
  "reviewedAt": "2026-12-20T09:00:00.000Z",
  "expiresAt": "2026-12-20T09:30:00.000Z",
  "runtimeWritersStopped": true,
  "operatorWritersExcluded": true,
  "providerRequestsDrained": true
}
```

The placeholder hashes intentionally do not validate. The collection command prints the canonical processed-template hash and current caller context. Manifest hash is printed by offline plan; recovery manifest digest is `hash(manifest)` from contracts.ts, using sorted canonical JSON. Approval must identify the exact manifest, caller and existing target; the window is at most one hour and is rechecked with target/template inspection before each bootstrap batch. STS session changes require renewed approval. Bootstrap requires DISABLED writer mode under maintenance; lifecycle recovery requires ENFORCED writers and verified coverage; provisioning recovery supports the pre-bootstrap dark phase, but requires every scope guard when mode is ENFORCED. Backend actions must be off in either mode.

The freeze/drain/exclusion fields are **operator attestations**, not a mechanism that stops Lambda, revokes operator privileges or proves no late provider request. The processed-template check does not detect every actual Lambda code/environment drift. Collect the live version/concurrency/IAM/provider evidence required by the rollout plan before signing them. This tool does not establish maintenance or deploy releases.

Each bootstrap scope is one small conditional transaction, with source profile/organization and coverage conditions, directory/guard changes, an immutable operator audit and a same-table checkpoint in `CAMP#<campaign>#OPS`. Checkpoints bind manifest hash/ID/step. Coverage is initially absent or REQUIRES_REVIEW, and only changes to VERIFIED after full read-back of every directory entry and guard, source re-inventory and final coverage CAS. Existing revisions are never reset; no binding is cleared. Profile MEMBER and guard rows share transactions where relevant. Bootstrap steps are not a campaign-wide transaction barrier.

Re-run the **same immutable manifest** after interruption, with still-valid or renewed approval for that exact digest. Completed batches/checkpoints are inspected without duplicate changes/audits. Lost acknowledgments are reconciled using strongly consistent checkpoint reads. Native transaction tokens are stable per manifest/step/operator; durable conditional checkpoints remain authoritative beyond the native token window. Runtime/provider state changes require a new inventory and review, not editing the old manifest. A removed/corrupt completed row is not silently reconstructed around an existing checkpoint.

Audit timestamps and record timestamps are fixed at the reviewed manifest's planning time so retry request bytes remain stable; preserve the approved manifest, approval and service commit/CloudTrail evidence to distinguish review time from execution time. Audit/checkpoint metadata stores references/digests/step, not raw identity proofs, emails, credentials or reasons.

## Recovery evidence and limits

For lifecycle recovery, `--evidence` uses:

```json
{"reference":"00000000-0000-4000-8000-000000000003","reason":"Reviewed original provider dispatch and quiescence","outcome":"CONFIRM_OBSERVED_STATE","receiptHash":"64-LOWERCASE-HEX-CHARACTERS"}
```

Outcomes:

- `CONFIRM_OBSERVED_STATE`: only enable/disable REQUESTED stages, and the exact owned provider identity must show the desired Enabled state. Advances to the matching CONFIRMED checkpoint as RETRYABLE; does not activate a profile or release bindings.
- `CONFIRM_SIGNOUT_RECEIPT`: only SIGNOUT_REQUESTED, backed by independently reviewed proof of the original dispatch's success. GetUser cannot prove global sign-out.
- `PROVE_NOT_EXECUTED`: reviewed proof that the original dispatch did not execute; returns to the prior safe checkpoint for a later explicit application retry. Never infer nonexecution from a timeout or an unchanged Enabled value.

For provisioning recovery, use `provisioningProofSchema`: reference, reason, receiptHash, outcome, exact operationId/poolId, original AWS requestId and requestHash; confirmed outcomes also require exact canonical username/sub. RequestHash is `dispatchHash(target, operation)` from provisioning-recovery.ts, binding the operation, pool, validated intent and CREATE_SUPPRESSED/RESEND phase. It is an integrity/correlation value, **not evidence that AWS executed the request**.

`CREATE_CONFIRMED` requires independently reviewed proof that the original suppressed-create dispatch created the exact identity, a current enabled FORCE_CHANGE_PASSWORD account and absence of an existing PROFILE/MEMBER. It records IDENTITY_RECORDED only. `CREATE_NOT_EXECUTED` returns to RESERVED only with proof. `INVITE_CONFIRMED` requires the operation's exact existing inactive owned profile/member and FORCE_CHANGE_PASSWORD identity; records INVITE_QUEUED, never email delivery. `INVITE_NOT_EXECUTED` returns to PROFILE_CREATED. These stages still need current-authorized administrator retry. There is no automatic provider command, activation or password change.

Receipt hashes identify private externally reviewed evidence; the tool cannot authenticate or manufacture CloudTrail/support/provider receipts. Absence of causal original-dispatch proof means **remain quarantined**. Matching email, an unlinked account or a GetUser result alone does not authorize creation recovery. Profile/member/organization/guard/operation changes race through CAS and abort atomically. Separate lifecycle operation bindings remain held; provisioning recovery refuses a conflicting bound scope. Neither flow deletes a user or clears historical data.

## Remaining administrator completion: executable modes

Run from Backend. The following commands are implemented; these examples are instructions for future approved operator work, not evidence of service execution:

```powershell
npm.cmd run lifecycle
npm.cmd run lifecycle:plan -- --snapshot PRIVATE_SNAPSHOT --review PRIVATE_REVIEW --out PRIVATE_MANIFEST
npm.cmd run lifecycle:validate -- --manifest PRIVATE_MANIFEST
npm.cmd run lifecycle:apply -- --manifest PRIVATE_MANIFEST --approval PRIVATE_APPROVAL
npm.cmd run lifecycle:verify -- --manifest PRIVATE_MANIFEST --allow-service-reads
npm.cmd run lifecycle -- provisioning-recover-plan --target PRIVATE_TARGET --operation OPERATION_UUID --evidence PRIVATE_RECEIPT --out PRIVATE_RECOVERY --allow-service-reads
npm.cmd run lifecycle -- provisioning-recover-apply --manifest PRIVATE_RECOVERY --approval PRIVATE_APPROVAL
npm.cmd run lifecycle:integration-local
```

Help, plan, validate, integration preparation and integration-local make no AWS requests. Apply resumes the **same** manifest and checkpoints; do not generate a replacement manifest to bypass a conflict. Verify is service-read-only, requires separately approved service access, checks every batch checkpoint, exact members/guards/source and existing certificate, and never issues a repair or certification write. There is no implicit apply mode.

New manifests contain explicit plannedChanges with exact physical keys and resulting records: ALREADY_COMPATIBLE, MISSING_MEMBER_REVIEWED_LEGACY, RESTORE_PROVISIONED_MEMBER, REVIEWED_LEGACY_LINK, INITIALIZE_GUARD and PRESERVE_GUARD. Validation recomputes that plan. Existing manifests without that optional addition retain compatibility; their complete source/review still derives the exact plan and approval digest. Invalid inventories stop with specific review codes rather than a partial compatible certificate.

Managed resend operations use the same provisioning recovery commands and INVITE_CONFIRMED / INVITE_NOT_EXECUTED receipt outcomes. The original READY provisioning source or reviewed legacy proof, exact active PROFILE/MEMBER/version, invitationOperationId, organization, provider identity and any bound guards are checked. A confirmed receipt advances to READY and releases only that operation's guards; independently proved non-dispatch returns to RESERVED and retains its bindings for an explicit administrator retry. Neither transition changes profile active state, authorization epoch or cutoffs. Existing initial-provisioning recovery remains unchanged. A matching provider status alone never proves that an invitation was dispatched. A changed profile, already-confirmed account or missing independently verifiable receipt remains quarantined for separate review.

Pending/resolved invitation references are preserved in MEMBER. Bootstrap rejects dangling invitation references and unresolved resend operations; a resend can never become original provisioning provenance.

## Integration preparation and future operator permissions

`integration-prepare` input contains target, isolated:true, approvalReference, releaseHash, budgets (`maxWrites <= 1000`, `maxProviderMutations <= 30`, `maxSeconds <= 1800`) and retentionOwner. It emits 17 required scenarios with a unique `it-<UUID>-` fixture prefix and review-required cleanup. The transport-injected `runPreparedIntegration` harness validates target, exact scenario coverage, reported budgets and case results with synthetic executors in unit tests. Reported accounting is not a production budget enforcement mechanism; the future real transport must enforce spend limits before effects.

`npm.cmd run lifecycle:integration-local` is an executable local runner. It builds deterministic synthetic centre, shelter and three-role profile/identity/reconciliation fixtures, validates their five required scopes with the production planner, and serially executes the real mocked management, lifecycle foundation, lifecycle backend and operational suites. The subprocess has a maximum 300-second deadline, bounded captured output, one test file at a time and no inherited AWS credential/profile variables. Its default all-zero-account target is synthetic. With a prepared manifest, both --manifest and --target are required and must match exactly. Output is counts/digests and explicitly NOT_AWS_CERTIFIED; test failures/deadline fail the command. The current four suites exercise conditional rollback, interruption/replay, conflicts, partial/zero verification, identity recovery and strict coverage; they do not certify actual cloud IAM or distributed service behavior.

No service-backed scenario executor or `integration-run` CLI is enabled. Future real-service execution requires separate approval of an actually isolated account/stack/table/pool, reviewed release hash, actual identities/JWT acquisition, an effective IAM and route review, pre-effect cost/deadline gates, fixture ownership and explicit cleanup approval. Neither an environment name nor isolated:true is authorization. No cloud fixtures are created by preparation or local execution. Preparation artifacts are not an assertion that a target is isolated or that IAM/transaction/provider behavior is certified.

Future operator permissions, separately reviewed and scoped to the exact existing resources:

- STS caller identity; CloudFormation DescribeStacks/GetTemplate on the approved stack.
- DynamoDB DescribeTable/Scan/GetItem on the approved table for private inventory; transactional Put only for configured MEMBER/LIFECYCLE/MGMT/OPS/AUDIT rows, ConditionCheck for source PROFILE/ORG/MEMBER/MGMT/LIFECYCLE, with EnclosingOperation and campaign constraints where supported. No DeleteItem, unrestricted BatchWrite or runtime Scan grant.
- Cognito DescribeUserPool/ListUsers/AdminGetUser on the existing pool. **No operator provider mutation permission is needed by this tool.**

No runtime IAM/SAM resources or capacity limits were changed. Review effective IAM and all direct writers during real-service certification. The shared table remains capped at 100 read/50 write request units. Repeated full inventories before batches favor safety over speed; benchmark maintenance duration/cost and stop rather than bypassing a bound. Do not enable actions/enforcement, restore traffic between inventory and enforced handoff, or start Milestone 13.3 using these scripts.
