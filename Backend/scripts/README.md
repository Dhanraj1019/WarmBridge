# Synthetic demo provisioning

Public donor signup is now supported alongside this restricted demo workflow.
Its preflight accepts administrator-only signup, or public signup only with the
exact `warmbridge-dev-post-confirmation` ARN in the verified account/region.
Other triggers and MFA changes still stop provisioning. All existing identity,
record, target, password and conditional-write protections remain, including
refusing to promote a verified public donor occupying a privileged demo email.
AdminCreateUser still suppresses invitations; no new runtime administrator
permissions are added. Do not rerun apply merely to test public registration.

Run from `Backend/` in an interactive local terminal. The script targets only
`warmbridge-dev`, `ap-south-1`, and `winter-demo-2026`. Use an operator AWS profile
(SSO or other short-lived credentials) through the standard AWS SDK credential
chain. It never adds permissions to Lambda roles or changes infrastructure.

## Confirmed donor recovery

Cognito confirmation and profile creation are separate operations. A trigger
failure can leave a confirmed user with no DynamoDB profile; it does not imply
that confirmation rolled back. Do not reset a password, delete/recreate the user,
promote a role, reactivate a profile or add a public recovery endpoint.

Use `scripts/recover-donor.ts` only after operator review of the failed confirmation
and current Cognito identity. Its default is a read-only dry-run. It verifies:

- Expected 12-digit account via STS; exact stable `warmbridge-dev` stack ARN in
  `ap-south-1`; pool/table outputs and table ARN in the same account/region.
- The processed deployed IdentityFunction campaign is `winter-demo-2026`.
- AdminGetUser returns an enabled, CONFIRMED account with the exact requested opaque
  sub, a valid email and email_verified true. This is a read, not an admin update.
- A consistent read finds no existing profile of any role or active state.

The display name is validated using the same trigger rules, with the documented
`WarmBridge donor` fallback. Only a DONOR profile can be constructed. Custom
authorization attributes are ignored. The verified identity and missing profile
are reread after typed confirmation, then the same conditional Put prevents
overwriting a concurrent creator. Conflicts stop for review. Existing inactive,
privileged or malformed records are never repaired by this tool.

From `Backend/`, use approved short-lived operator credentials:

```powershell
$env:AWS_PROFILE = 'your-operator-profile'
$expectedAccountId = Read-Host 'Expected 12-digit AWS account ID'
$confirmedSub = Read-Host 'Exact Cognito sub from the reviewed confirmed account'
npm.cmd exec -- tsx scripts/recover-donor.ts --account-id $expectedAccountId --sub $confirmedSub

# Only after reviewing the dry-run, re-run explicitly with --apply.
npm.cmd exec -- tsx scripts/recover-donor.ts --account-id $expectedAccountId --sub $confirmedSub --apply
```

Apply requires typing `RECOVER DONOR warmbridge-dev <account> ap-south-1` in an
interactive terminal. A cancelled prompt, target/identity change, unverified or
disabled account, existing profile or dependency failure stops without an
unconditional write. The command accepts no password, code, role, campaign,
organization or active-status argument. Logs contain no email, name or raw AWS
errors. No Cognito mutation or email-delivery API is called.

The sub is treated as an opaque, non-empty string and preserved exactly. It is
not parsed as an RFC UUID, trimmed or normalized. Both CLI argument validation
and profile creation reuse the corrected Cognito validator. A synthetic non-RFC
Cognito-shaped identifier is covered in dry-run and apply regression tests.
Deploying the trigger fix alone does not backfill an already-confirmed account;
use the reviewed recovery process for its missing profile.

Operator IAM must scope CloudFormation DescribeStacks/GetTemplate to the stack,
Cognito AdminGetUser to the existing pool, and DynamoDB GetItem/PutItem to the
existing table; STS caller identity is used for account verification. These
permissions belong to the operator, never the runtime trigger or frontend.
Use the standard AWS credential chain; custom endpoint/region/campaign overrides
are rejected by the existing operator argument guard.

After a successful recovery, have the owner sign in normally and verify /me
returns DONOR. Do not copy tokens or personal account details into tickets/chat.
No actual recovery run, user modification or email was performed by the agent.

## Demo provisioning commands

```powershell
$env:AWS_PROFILE = 'your-operator-profile'
$expectedAccountId = Read-Host 'Expected 12-digit AWS account ID'
npm.cmd run seed:demo -- --account-id $expectedAccountId
```

The default is read-only dry-run. It reads STS identity, stack outputs and the
processed template, Cognito pool settings/users, and DynamoDB metadata/records.
Resource IDs come from stack outputs, and the deployed IdentityFunction campaign
must match. `TableArn` must also match the described table and target account.
No cloud calls are made by `npm.cmd run seed:demo -- --help`.

After reviewing the complete dry-run plan:

```powershell
npm.cmd run seed:demo -- --account-id $expectedAccountId --apply
```

Apply requires typing the complete displayed target confirmation, followed by a
unique password twice for each new account. Input is hidden, including pasted
text. Passwords must have at least 16 characters (or the deployed pool minimum,
if higher), uppercase, lowercase, digits and symbols, with no whitespace. No
passwords are accepted through arguments, files or environment variables; no
passwords are printed or persisted by the script. Keep the selected passwords in
your operator password manager. All passwords are checked before the first write.
The cloud target and plan are read again after prompting and must still match.

| Synthetic identifier             | Role            | Organization |
| -------------------------------- | --------------- | ------------ |
| donor@warmbridge.example.com     | DONOR           | Omitted      |
| centre@warmbridge.example.com    | CENTRE_MANAGER  | centre-a     |
| shelter@warmbridge.example.com   | SHELTER_MANAGER | shelter-a    |
| volunteer@warmbridge.example.com | VOLUNTEER       | Omitted      |
| admin@warmbridge.example.com     | ADMIN           | Omitted      |

The script creates only these users, their five `PROFILE` records, and two
`ORGANIZATION` records: `centre-a` (`CENTRE`) and `shelter-a` (`SHELTER`). Names
and addresses are explicitly synthetic. `entityType=ORGANIZATION` follows the
existing full-name discriminator convention (`PROFILE`); the specification
defines the field but does not prescribe a literal for organizations.

No messages are sent: `AdminCreateUser` uses `MessageAction: SUPPRESS`, no phone
attributes are provided, and pools with unapproved triggers or MFA are rejected. Passwords
are set permanently only on accounts created by that invocation, addressing them
by their immutable `sub` after rechecking the newly created identity. The synthetic
emails remain unverified and must not be used for recovery. In email-username
pools, use the synthetic email to sign in. In username pools, use the canonical
sign-in username printed after successful provisioning; an unverified email alias
is not a usable sign-in alias. Existing users must be enabled and confirmed.

Profiles use Cognito's actual `sub`: `PK=USER#<sub>`, `SK=PROFILE`. They are checked
against the runtime Zod schema. Initial records have `active=true`, `version=1`,
and UTC timestamps. Writes require both keys to be absent. Manager profile writes
also transactionally condition the current organization's active state, campaign,
type and version. Inventory and all donation/delivery records remain untouched.

## Re-runs and recovery

Matching organizations, accounts and profiles are skipped. Their passwords,
roles, assignments, versions and active states are not updated. An existing
Cognito account without a profile, a disabled/incomplete account, an ambiguous
email match, a conflicting record, or a changed target stops the run. There is no
force, reset, adoption, deletion or automatic cleanup option.

Cognito and DynamoDB cannot be committed atomically. A failed run may leave
organizations, previously completed users, or a Cognito account without a profile.
The error names the synthetic account and failed stage without logging raw AWS
errors. Creation timeouts can have unknown outcomes. Stop, inspect the Console
and run dry-run. Resolve the discrepancy through a separately reviewed operator
recovery procedure before applying again. Do not blindly reset a password or
delete an account. SDK retries are disabled for Cognito provisioning commands.

## Operator permissions

Use an existing approved operator identity with these actions scoped to the
actual development stack, user pool and table where resource scoping applies:

- `sts:GetCallerIdentity`
- `cloudformation:DescribeStacks`, `cloudformation:GetTemplate`
- `cognito-idp:DescribeUserPool`, `cognito-idp:ListUsers`,
  `cognito-idp:AdminGetUser`
- Apply only: `cognito-idp:AdminCreateUser`, `cognito-idp:AdminSetUserPassword`
- `dynamodb:DescribeTable`, `dynamodb:GetItem`
- Apply only: `dynamodb:PutItem`, `dynamodb:ConditionCheckItem` (including the
  underlying actions used by `TransactWriteItems`)

This script does not create or attach an IAM policy. List/read operations are
real AWS requests even in dry-run; `AdminGetUser` can count toward Cognito MAUs.

## Verification

In AWS Console, select Mumbai (`ap-south-1`). In CloudFormation, review
`warmbridge-dev` outputs. In Cognito, inspect the five users' enabled/confirmed
state and actual `sub` attributes; demo email verification should remain false.
In DynamoDB Explore items, use exact keys to inspect the two organization rows
and each `USER#<sub>` / `PROFILE` row. Check role, campaign and organization scope.

CLI, using the same operator profile:

```powershell
$stack = aws cloudformation describe-stacks --stack-name warmbridge-dev --region ap-south-1 --output json | ConvertFrom-Json
$outputs = $stack.Stacks[0].Outputs
$poolId = ($outputs | Where-Object OutputKey -eq 'UserPoolId').OutputValue
$tableName = ($outputs | Where-Object OutputKey -eq 'TableName').OutputValue
aws cognito-idp list-users --user-pool-id $poolId --region ap-south-1 --query 'Users[].{Username:Username,Enabled:Enabled,Status:UserStatus}'
```

Use the canonical username shown for the account, including generated usernames
in email-username pools:

```powershell
$username = Read-Host 'Canonical Cognito username'
$user = aws cognito-idp admin-get-user --user-pool-id $poolId --username $username --region ap-south-1 --output json | ConvertFrom-Json
$sub = ($user.UserAttributes | Where-Object Name -eq 'sub').Value
$profileKey = @{ PK = @{ S = "USER#$sub" }; SK = @{ S = 'PROFILE' } } | ConvertTo-Json -Compress
$organizationKey = @{ PK = @{ S = 'CAMP#winter-demo-2026#ORG' }; SK = @{ S = 'centre-a' } } | ConvertTo-Json -Compress
$profileKeyPath = Join-Path $env:TEMP 'warmbridge-demo-profile-key.json'
$organizationKeyPath = Join-Path $env:TEMP 'warmbridge-demo-organization-key.json'
[System.IO.File]::WriteAllText($profileKeyPath, $profileKey)
[System.IO.File]::WriteAllText($organizationKeyPath, $organizationKey)
aws dynamodb get-item --table-name $tableName --key "file://$profileKeyPath" --consistent-read --region ap-south-1
aws dynamodb get-item --table-name $tableName --key "file://$organizationKeyPath" --consistent-read --region ap-south-1
Remove-Item -LiteralPath $profileKeyPath, $organizationKeyPath
```

Repeat the organization check with `shelter-a`, or rerun dry-run to validate all
seven records together. These temporary key files contain only non-secret lookup
keys, never passwords or tokens. Use the existing authenticated `/me` verification
flow to check each role after provisioning. Nothing needs to be deployed for this
script milestone.

## Milestone 13 organization coordinates

configure-location.ts --help documents the operator-only extension. Default is read-only dry-run. Supply expected account, campaign winter-demo-2026, organization ID, current version and both coordinates. --apply requires the displayed typed phrase, rereads target/record and atomically updates coordinates plus audit. Existing fields and active state remain. No agent-run live changes are authorized.

Optional --geocode --public-address-approved --contact-url HTTPS --output FILE requests genuine public-address suggestions only, from the single designated workstation/account with shared lock/cache. It cannot combine with --apply. Review the file, then --reviewed-result FILE --candidate INDEX starts a separate dry-run/approved save. Synthetic seed or restricted addresses require manually authorized coordinates. See [commands, IAM and provider policies](../../docs/MAPS_LOCATION_MILESTONE.md).
