# Milestone 13.2: lifecycle concurrency decision

Status: **review only; explicit approval required**. No campaign fence, lifecycle route, Cognito disable/enable permission, background worker or modification to existing business transactions has been implemented. New organizations remain inactive. Existing organizations retain their status and coordinates. Active organization location edits are refused; name edits use optimistic version conditions.

## Why a separate decision is needed

Checking for zero stock or no assigned delivery and then writing `active=false` is unsafe: a concurrent donation, allocation or claim can commit between those steps. The current organization version checks do not solve the absence-check race: normal business transactions check that version but do not advance it. Freezing only the management Lambda leaves existing writers able to commit. A normal consistent query is not a transactional snapshot spanning a paginated partition.

## Existing writers affected by a campaign barrier

| Function / path | Writes and lifecycle interaction |
| --- | --- |
| Donations: pledge, receipt, walk-in, cancellation | Pledges and receipts can change centre obligations and inventory. Historical cancellation must remain possible under an approved drain policy. |
| Requirements: creation and edits | Shelter demand and allocation commitments can change during blocker inspection. |
| Operations: allocation confirmation | Inventory reservations, requirement commitments and new available deliveries cross both organizations. Allocation preview is read-only and would not need blocking. |
| Deliveries: claim, release, pickup, arrival, verification, cancellation | Ownership, transit stock, actual receipts, zero/partial receipts and outstanding obligations change. Release/cancellation deliberately have different active-organization rules from forward transitions. |
| Discrepancy write-off | Historical inventory reconciliation changes unaccounted stock. It currently does not require active organizations; it still matters to lifecycle accounting. |
| New organization/profile management and provisioning checkpoints | New managers or pending jobs must not appear after the final lifecycle inspection. Accepted external Cognito work needs a separate saga policy; a database freeze cannot undo an email. |
| Post-confirmation and operator tools | Donor profile creation is separate from organization stock but matters if a campaign-wide freeze claims to include every profile write. Seed, recovery and location tools must participate or be explicitly excluded and administratively locked out during maintenance. |

No existing writer above has been changed for a barrier. Before implementation, enumerate exact service entry points and every `commitTransaction`, direct Put/Update and operator path again. Add a coverage test that rejects a missing participant. Preserve idempotent replay behavior, cancellation and reconciliation semantics explicitly.

## Campaign-wide option and blocking duration

A proposed campaign control record would have an epoch and OPEN/FROZEN state. Every participating business transaction would condition on the same open epoch. Lifecycle acquisition would CAS OPEN to FROZEN, inspect all blockers consistently while mutations cannot commit, then atomically change the target and reopen with a new epoch. Previously read transactions fail their epoch condition. The freeze owner and operation must be durable; no process-local lock is sufficient.

The blocking interval is **the entire time from successful freeze acquisition until committed reopen**, including all blocker-query pages, retries, final checks and crash recovery. There is no measured production duration. A claim that this will take a few seconds would be unsupported. The current Lambda limit is ten seconds; an unbounded paginated inspection cannot safely be assumed to fit it. Cognito network calls and email must happen outside this global window under a separately defined lifecycle saga.

Before approval, benchmark representative largest campaign partitions in an authorized non-production environment. Measure p50/p95/p99 freeze duration, page count, consumed capacity, transaction conflicts and retry latency. Set an explicit acquisition/inspection deadline and fail without changing target state if the inspection cannot finish safely. No duration target is guaranteed by this local implementation.

## Failure and recovery

| Failure | Required behavior before this option is safe |
| --- | --- |
| Concurrent lifecycle requests | One durable freeze owner wins; the loser returns a conflict without modifying records. |
| Crash after acquisition | Writes stay blocked. A reviewed recovery action inspects the same operation and epoch. TTL must never automatically reopen or delete the control record. |
| Inspection timeout or blocker found | Reopen conditionally for the same owner/epoch with an audit result; do not deactivate. |
| Unknown final transaction result | Read operation, target and control consistently; never infer failure from a timeout or repeat an external action blindly. |
| Old worker resumes after recovery | Epoch fencing prevents its stale final commit. A time-based lease alone is insufficient. |
| Reopen failure | Campaign remains unavailable until a conditional recovery succeeds. This is an operational outage even when no data is corrupted. |
| Cognito action succeeds but profile transition fails | Persist provider ownership/outcome and keep application access closed until recovery; account disable/enable needs its own durable operation. |
| In-flight historical delivery | Block deactivation or use an explicitly approved draining state. Do not strand pickup/receipt/zero verification/release or reconciliation paths. |

## Rollout compatibility

Deploying a control record or new management handler alone is ineffective. Old Lambda code ignores the fence. A safe future rollout requires compatible readers first, then all affected writer versions and IAM, then proof that old versions/in-flight invocations/operator writers can no longer bypass it, then explicit activation of enforcement. Missing control records must have a reviewed bootstrap policy. Rolling back to an unfenced writer after enforcement is enabled would violate safety; recovery must retain compatible writer code or disable lifecycle features first. The current milestone does not enable enforcement or mutate deployed records.

## DynamoDB capacity implications

A small transactional control read adds approximately two read request units per attempt for an item up to 4 KB. Let N be attempted participating transactions: estimate an additional `2 × N` read units before inspection queries, acquisition/reopen writes, audits and retries. Each freeze/reopen transaction adds transactional writes rounded per item size. Canceled attempts and conflict retries also consume capacity. A shared control item increases contention across unrelated organizations and can magnify retries. Actual cost requires regional pricing, request rates, sizes and measured conflicts; no monetary estimate is asserted here. AWS documents transaction capacity and conflict behavior in [DynamoDB transactions](https://docs.aws.amazon.com/amazondynamodb/latest/developerguide/transaction-apis.html).

The existing table has read/write on-demand caps. Review headroom, throttling and monitoring before selecting any added per-write condition. No caps, billing settings or AWS resources were changed locally.

## Organization-scoped alternatives

| Alternative | Benefit | Required changes / limitations |
| --- | --- | --- |
| Per-organization gate and epoch | Only the target organization pauses. An allocation or delivery spanning two organizations checks both gates. | Every obligation-creating writer must participate; deduplicate same-item transaction actions. Historical completion/drain rules still need explicit design. User deactivation also needs an actor/assignee guard. |
| Atomic obligation counters on organization guard records | Final deactivation can condition on zero counters without scanning all campaign history. | Every create/transition/cancel/partial/zero receipt/write-off must maintain counters atomically. Existing records require reconciled, explicitly authorized backfill and invariant tests. Counters cannot be trusted before rollout completes. |
| Versioned organization-scoped drain state | Refuse new work while allowing defined existing deliveries and reconciliation to finish. | Requires a state transition matrix in every writer and a safe final zero-obligation proof. A pre-check by itself remains unsafe. |
| Scheduled maintenance window | Operationally simpler initial freeze and inspection. | Still requires all writers and tools to be stopped or fenced with evidence; a UI banner is not a lock. Broad availability impact remains. |

Recommendation for further design: prefer organization-scoped gates plus explicit draining rules over an always-participating campaign-wide hot key. This is a proposal, not permission to change transactions. User disable/reactivate and reassociation also need reviewed token-validity, assignment and provider-failure policies. No unsafe fallback has been added.

## Approval requested for a later phase

Choose a concurrency strategy, its participating writes, availability budget, rollout/rollback procedure and recovery owner before lifecycle implementation. Phase 5 remains pending. Local phases 1–4 and regression verification can be reviewed independently; deployment requires separate authorization.
