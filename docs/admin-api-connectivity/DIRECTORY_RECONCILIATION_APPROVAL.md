# Existing managed users — directory reconciliation approval

Status: **approved and applied** at `2026-12-20T03:36:26.637Z`. The proposal below is retained as reviewed. Original read-only inventory captured at `2026-12-20T03:06:26.043Z`.

## Execution result

The owner explicitly approved the exact transaction and confirmed writer exclusion until completion. Fresh checks verified the reviewed hashes, current source records, pending operations, three canonical Cognito identities, unchanged stack/template/operator and disabled runtime flags on all eight Lambda functions. An initial read-only attempt timed out before any write; the subsequent targeted preflight passed. The single approved transaction was acknowledged, and consistent read-back verified all three MEMBER records, the audit and checkpoint, unchanged source profiles/organizations, and absence of all six reviewed lifecycle keys.

Post-write checks using the existing administrator listing service functions against live DynamoDB returned exactly one expected volunteer, one centre manager for `centre-a`, and one shelter manager for `shelter-a`. All returned rows passed the frontend managed-user schema. All three Cognito identities were rechecked and remain enabled and CONFIRMED. This verifies the service/data integration; authenticated API Gateway HTTP and signed-in browser rendering were not tested because no authenticated browser session was available.

No Cognito mutations, profile changes, lifecycle guard initialization, coverage certification, feature enablement, deployment, commit or push occurred. The writer-exclusion window may end after this result is reported. Sanitized evidence: [directory-reconciliation-result.json](directory-reconciliation-result.json). Private execution evidence remains alongside the reviewed manifest.

Target: account `206617159410`, region `ap-south-1`, existing stack `warmbridge-dev`, table `warmbridge-dev-data`, campaign `winter-demo-2026`, Cognito pool `ap-south-1_EeiRH04xP`.

## Verified source records

The existing operational collector completed its table and Cognito inventory. The existing reconciliation inventory validator accepted the records and identity bindings. Canonical Cognito usernames were resolved from the pool and checked with AdminGetUser; identities were linked by exact subject, not email. Other identities are existing ADMIN/DONOR profiles and are explicitly excluded from this managed directory proposal.

| Role | PROFILE userId / Cognito sub / proposed MEMBER SK | Organization | Profile version | Profile active | Cognito |
| --- | --- | --- | --- | --- | --- |
| CENTRE_MANAGER | `91230d3a-a0d1-7001-1f26-b4af2f7c3556` | `centre-a` (CENTRE) | 1 | true | Enabled, CONFIRMED |
| SHELTER_MANAGER | `5173ed8a-30f1-7069-7733-f31c2d7dac71` | `shelter-a` (SHELTER) | 1 | true | Enabled, CONFIRMED |
| VOLUNTEER | `91d30d8a-e041-70cb-8724-a6d0244c8fa1` | None | 1 | true | Enabled, CONFIRMED |

All three profiles and both organizations belong to the target campaign. Both manager associations match the required organization type. There are currently zero MEMBER records in this campaign.

## Exact proposed conditional changes

One atomic DynamoDB transaction has 16 distinct physical keys:

- Three ConditionChecks against `USER#<userId> / PROFILE`, comparing every existing attribute, including version, campaign, role, active state and organization association where present.
- Two ConditionChecks against `CAMP#winter-demo-2026#ORG / centre-a` and `/ shelter-a`, comparing every existing attribute.
- Six absence ConditionChecks in `CAMP#winter-demo-2026#LIFECYCLE`: `ORG#centre-a`, `ORG#shelter-a`, the three `USER#<userId>` keys, and `COVERAGE`.
- Three conditional Puts into `CAMP#winter-demo-2026#MEMBER`, with the SKs above. Each requires `attribute_not_exists(PK)` at that exact composite key. Each row contains the unchanged validated application profile and `REVIEWED_LEGACY` provenance with the canonical pool identity, review timestamp and reconciliation reference `14b93443-5e9c-4e63-bff0-6bae83402716`.
- One conditional Put into `CAMP#winter-demo-2026#OPS`, SK `ce7e2e80-fdb8-4050-8693-a8d2070737ca#DIRECTORY_ONLY`.
- One conditional Put into `CAMP#winter-demo-2026#AUDIT`, SK `2026-12-20T03:06:26.043Z#970d938e-fbdd-4b80-83cd-c2bad38ff199`. It uses the existing operator audit action `LIFECYCLE_BOOTSTRAP_APPLIED` with metadata step `DIRECTORY_ONLY`; it is not a coverage certificate.

Both evidence Puts also require `attribute_not_exists(PK)`. This creates five records in total. It does not update or delete any existing record, write any guard or coverage certificate, or call any Cognito mutation. Transaction size and duplicate-key validation passed using the existing helper.

Full attribute values and canonical usernames are retained outside Git in an operator-only NTFS folder:

`C:\Users\dhanraj\AppData\Local\Temp\warmbridge-member-review-38f66706d51b43c29bdf55cc63c627b8`

- `directory-only-manifest.json`: exact target, identity bindings, source records and proposed MEMBER rows.
- `proposed-transaction.json`: exact conditions, expression names/values, all five Put items and deterministic client request token.
- `verified-managed-identities.json`: exact canonical Cognito usernames, subjects and observed account states.
- `identity-review.json` and `snapshot.json`: binding/exclusion decisions and source inventory evidence.

Manifest ID: `ce7e2e80-fdb8-4050-8693-a8d2070737ca`.

Manifest SHA-256 (existing canonical hash helper): `5efff49cc9c8d854c06bbe83e0449ac9d7d0199b21273acd0600cf24811a6637`.

Transaction envelope SHA-256: `ebaa4824c27774256d00cc0be33d1f62a457b83e98839b920c38ea3acbbd51cc`.

## Execution prerequisite and tooling boundary

The existing CLI has no directory-only apply mode. Its full bootstrap apply initializes guards and ultimately certifies coverage, so that command must not be used for this approval. This proposal reuses its collector, inventory validation, strict record schemas, conditional transaction builders, audit and checkpoint helpers. Approval is requested for executing only the reviewed directory-only transaction through a narrowly scoped operator invocation.

Before execution, establish a brief exclusion window for managed-profile/organization edits, provisioning or Cognito identity changes, other reconciliation/bootstrap operators and deployments. No such window has been established or attested during preparation. Recheck the exact target, manifest/transaction hashes, source records, canonical identities, pending operations and deployed flags inside that window. Abort if they differ. Existing-attribute conditions do not detect arbitrary newly added attributes; writer exclusion is therefore required, even where legacy records have a version.

Ordinary unrelated donation/delivery traffic does not need to stop for this directory-only operation, provided it cannot modify the protected profiles, organizations or directory records. If that exclusion cannot be established, defer application. Do not fabricate the full bootstrap tool's maintenance attestation or bypass it by invoking its apply command.

Keep revision mode `DISABLED` and lifecycle actions false throughout. Verify the operator has only the required access to the reviewed table/keys; no IAM changes are part of this proposal. On ambiguous transaction acknowledgement, read the exact checkpoint, audit and MEMBER keys and compare with the reviewed values before retrying; reuse the deterministic request token and never overwrite conflicting records.

After approval and successful application, verify all three MEMBER records and unchanged source profiles, then confirm the volunteer directory and both organization manager views through authenticated administrator APIs/pages. This UI verification remains pending; no claim is made that the live pages are already repaired.

**Owner approval is required before the first database write.** No live writes, invitations, account changes, deployment, commit or push occurred during this preparation.
