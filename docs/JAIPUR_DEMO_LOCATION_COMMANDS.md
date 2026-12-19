# Jaipur illustrative demo coordinates: manual commands

Read-only inspection during this review verified account `206617159410`, region `ap-south-1`, stack `warmbridge-dev` (`UPDATE_COMPLETE`), table `warmbridge-dev-data`, campaign `winter-demo-2026`. A strongly consistent organization-partition Query returned exactly two records. Both are active, version 1, with neither latitude nor longitude present:

| ID | Name | Unchanged publicAddress | Proposed illustrative coordinates |
| --- | --- | --- | --- |
| centre-a | Demo collection centre A | DEMO ONLY - synthetic collection address A; not a real location | 26.9124, 75.7873 |
| shelter-a | Demo shelter A | DEMO ONLY - synthetic shelter address A; not a real location | 26.9304, 75.8073 |

These are manually chosen Jaipur-area demonstration points, not verified facility locations or geocoded addresses. Preserve all existing demo labels. No geocoding was requested. Both existing operator dry-runs below completed successfully, proposed version 2, and reported no AWS writes. Inspection establishes organization state only; inventory, requirements and delivery history were not queried or changed.

## Preferred existing operator workflow

From `Backend`, with the same approved operator credentials (the inspected local profile was `default`):

```powershell
$env:AWS_PROFILE = 'default'
npm.cmd exec -- tsx scripts/configure-location.ts --account-id 206617159410 --campaign winter-demo-2026 --organization centre-a --expected-version 1 --latitude 26.9124 --longitude 75.7873
npm.cmd exec -- tsx scripts/configure-location.ts --account-id 206617159410 --campaign winter-demo-2026 --organization shelter-a --expected-version 1 --latitude 26.9304 --longitude 75.8073
```

Owner-run writes only, after reviewing the dry-runs. **These commands were not executed during this review:**

```powershell
npm.cmd exec -- tsx scripts/configure-location.ts --account-id 206617159410 --campaign winter-demo-2026 --organization centre-a --expected-version 1 --latitude 26.9124 --longitude 75.7873 --apply
npm.cmd exec -- tsx scripts/configure-location.ts --account-id 206617159410 --campaign winter-demo-2026 --organization shelter-a --expected-version 1 --latitude 26.9304 --longitude 75.8073 --apply
```

Required typed confirmations, respectively:

```text
SET LOCATION warmbridge-dev 206617159410 winter-demo-2026 centre-a v1
SET LOCATION warmbridge-dev 206617159410 winter-demo-2026 shelter-a v1
```

The existing workflow verifies account/stack/table/deployed campaign, reads the organization consistently, checks its expected version, prompts, rereads target/organization, and transactionally updates coordinates/version/updatedAt plus an immutable operator audit. It leaves IDs, names, addresses, createdAt, active/type fields and business records intact. A failed/stale version must be inspected, not blindly incremented.

## Direct DynamoDB transaction alternative

Use **either** the operator workflow above **or** this alternative. Do not apply both. Prefer the existing workflow for its fuller target checks. The following is a manual equivalent for this exact inspected snapshot, with stricter missing-coordinate and original-name/timestamp conditions. It atomically updates both organizations and inserts two immutable audits. A plain `update-item` would bypass the workflow's audit, so the actual DynamoDB write command below is `transact-write-items`.

The preparation block performs only identity/stack reads and writes a local JSON file. It has not been executed by the agent. Re-run the preferred dry-runs immediately before preparing it. Select the reviewed operator profile first.

```powershell
$ErrorActionPreference = 'Stop'
$env:AWS_PROFILE = 'default'
$region = 'ap-south-1'
$table = 'warmbridge-dev-data'
$campaign = 'winter-demo-2026'
$identity = aws sts get-caller-identity --region $region --output json | ConvertFrom-Json
if ($LASTEXITCODE -ne 0 -or $identity.Account -ne '206617159410' -or !$identity.Arn) { throw 'Wrong or unavailable AWS identity' }
$stack = aws cloudformation describe-stacks --stack-name warmbridge-dev --region $region --output json | ConvertFrom-Json
if ($LASTEXITCODE -ne 0) { throw 'Cannot inspect stack' }
$expectedStack = 'arn:aws:cloudformation:ap-south-1:206617159410:stack/warmbridge-dev/6fef3380-f9ff-11f1-8a69-06fff67c2acf'
if ($stack.Stacks.Count -ne 1 -or $stack.Stacks[0].StackId -ne $expectedStack -or $stack.Stacks[0].StackStatus -ne 'UPDATE_COMPLETE') { throw 'Stack changed; review again' }
$outputs = $stack.Stacks[0].Outputs
if (($outputs | Where-Object OutputKey -eq 'TableName').OutputValue -ne $table -or ($outputs | Where-Object OutputKey -eq 'TableArn').OutputValue -ne "arn:aws:dynamodb:${region}:206617159410:table/$table") { throw 'Wrong table' }
$now = [DateTime]::UtcNow.ToString('yyyy-MM-ddTHH:mm:ss.fffZ')
$items = @()
$specs = @(
  @{ Id='centre-a'; Type='CENTRE'; Name='Demo collection centre A'; Address='DEMO ONLY - synthetic collection address A; not a real location'; Updated='2026-12-17T17:11:11.776Z'; Lat='26.9124'; Lon='75.7873' },
  @{ Id='shelter-a'; Type='SHELTER'; Name='Demo shelter A'; Address='DEMO ONLY - synthetic shelter address A; not a real location'; Updated='2026-12-17T17:11:11.963Z'; Lat='26.9304'; Lon='75.8073' }
)
foreach ($s in $specs) {
  $auditId = [Guid]::NewGuid().ToString()
  $items += @{ Update = @{
    TableName = $table
    Key = @{ PK=@{S="CAMP#$campaign#ORG"}; SK=@{S=$s.Id} }
    UpdateExpression = 'SET latitude = :lat, longitude = :lon, #v = :next, updatedAt = :now'
    ConditionExpression = '#v = :old AND active = :active AND entityType = :entity AND campaignId = :campaign AND id = :id AND #t = :type AND #n = :name AND publicAddress = :address AND updatedAt = :updated AND attribute_not_exists(latitude) AND attribute_not_exists(longitude)'
    ExpressionAttributeNames = @{ '#v'='version'; '#t'='type'; '#n'='name' }
    ExpressionAttributeValues = @{
      ':old'=@{N='1'}; ':next'=@{N='2'}; ':active'=@{BOOL=$true}
      ':entity'=@{S='ORGANIZATION'}; ':campaign'=@{S=$campaign}; ':id'=@{S=$s.Id}
      ':type'=@{S=$s.Type}; ':name'=@{S=$s.Name}; ':address'=@{S=$s.Address}
      ':updated'=@{S=$s.Updated}; ':lat'=@{N=$s.Lat}; ':lon'=@{N=$s.Lon}; ':now'=@{S=$now}
    }
  } }
  $items += @{ Put = @{
    TableName = $table
    ConditionExpression = 'attribute_not_exists(PK) AND attribute_not_exists(SK)'
    Item = @{
      PK=@{S="CAMP#$campaign#AUDIT"}; SK=@{S="$now#$auditId"}
      entityType=@{S='AUDIT'}; id=@{S=$auditId}; campaignId=@{S=$campaign}
      actorId=@{S=$identity.Arn}; actorRole=@{S='OPERATOR'}
      action=@{S='ORGANIZATION_LOCATION_CONFIGURED'}; entityId=@{S=$s.Id}
      occurredAt=@{S=$now}; requestId=@{S=$auditId}
      metadata=@{M=@{previousVersion=@{N='1'}; latitude=@{N=$s.Lat}; longitude=@{N=$s.Lon}; source=@{S='MANUAL'}}}
    }
  } }
}
$payload = @{ ClientRequestToken=[Guid]::NewGuid().ToString(); TransactItems=$items }
$transactionPath = Join-Path $env:TEMP 'warmbridge-jaipur-demo-location-transaction.json'
if (Test-Path -LiteralPath $transactionPath) { throw 'A prepared transaction already exists; inspect it before preparing another' }
[IO.File]::WriteAllText($transactionPath, ($payload | ConvertTo-Json -Depth 30), [Text.UTF8Encoding]::new($false))
Get-Content -LiteralPath $transactionPath
```

Review the JSON: exactly four actions, two coordinate-only organization updates and two audit inserts, all on the existing table. The next command is the **actual live write**, provided solely for the owner to execute manually. It has not been executed:

```powershell
aws dynamodb transact-write-items --region ap-south-1 --cli-input-json "file://$transactionPath"
```

This command uses the currently selected AWS profile; do not change credentials between preparation and execution. If the outcome is uncertain, retain the original JSON/request token, inspect records/audits, and reconcile before retrying. Do not regenerate payloads or relax conditions to bypass a conflict. A fresh snapshot/preparation is needed if records have changed. Neither variant rewrites inventory, requirements, allocations, deliveries, profiles or histories. The operator requires scoped existing-table UpdateItem/PutItem transaction permissions; no runtime IAM change is needed.

## Read-only verification after owner execution

```powershell
$readValuesPath = Join-Path $env:TEMP 'warmbridge-location-read-values.json'
[IO.File]::WriteAllText($readValuesPath, '{":pk":{"S":"CAMP#winter-demo-2026#ORG"}}')
aws dynamodb query --table-name warmbridge-dev-data --key-condition-expression 'PK = :pk' --expression-attribute-values "file://$readValuesPath" --consistent-read --region ap-south-1 --output json
```

Expect version 2 with paired numeric coordinates and unchanged names/addresses/IDs. Refresh the public directory and authenticated organization/delivery pages; reopen selected details or regenerate a proposal to replace old snapshots. Coordinates are projected from organizations at read time, so delivery history requires no backfill. Existing proposals/distances are not rewritten; illustrative organization coordinates can influence distances and future allocation ordering through the unchanged planner.

## Street basemap recommendation — no change made

`MapPanel.tsx` defaults `publicTiles=false`. The donor centre directory explicitly opts in; organization/proposal/delivery maps do not. Protected scopes use a local schematic even after coordinates are configured; only the existing exact Jaipur allowlist or the explicit public centre-directory policy can enable Mapbox. External map viewports disclose the viewed area; JWT authorization does not prevent that disclosure. Configuring a Mapbox token never grants location approval. The obsolete map-config.json has been removed; stored coordinates and this operator workflow are unchanged. See [Milestone 13.2A](MAPBOX_MIGRATION_MILESTONE.md).

For a future reviewed change, introduce a default-off, campaign-scoped, operator-approved synthetic-basemap policy. Match the authoritative campaign, organization IDs and exact approved coordinate pairs (or immutable approved location revisions), not a name/address regex or a query-string toggle. Keep the policy separate from the provider file. Only enable external tiles after explicit user action/disclosure when every location contributing to the displayed viewport, including connection endpoints, matches that approval. Mixed, missing, changed, unapproved or real protected locations must fail closed to the existing private vector view. Do not include real locations in a synthetic subset's fitBounds.

Unmount/clear any tile layer synchronously when the approved scope changes, before fitting a private viewport, to avoid stale configuration leaking tiles during transitions. Keep existing JWT/role/resource authorization, minimized available-task DTOs, demo labels and disabled synthetic Google directions unchanged. Add tests for approved demo-only views, mixed scopes, changed coordinates, campaign mismatch, invalid/missing endpoints and transition privacy. A global `publicTiles=true` or `isDemoLocation()` bypass would be unsafe. A separate isolated synthetic demonstration dataset/view is another suitable option.

For modest interactive OSM use preserve visible attribution, browser Referer, normal cache headers and no bulk/offline/prefetch traffic. See the [official OSM tile policy](https://operations.osmfoundation.org/policies/tiles/). Do not geocode synthetic addresses through Nominatim. Real protected shelter maps should retain private vector rendering unless an independently reviewed private basemap architecture is approved.

No live writes, geocoding, authorization changes, source-code changes or deployments were performed during this review. This document is the only newly added file for this follow-up.
