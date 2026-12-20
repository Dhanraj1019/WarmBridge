# Milestone 14 — Analytics and Reporting

Local implementation complete: 20 December 2026. Deployment is not authorized or performed by this milestone. All pre-existing local work is retained. Existing frontend baseline failures and a combined-run allocation timeout remain explicit verification qualifications below.

## Implemented functionality

- Administrator-only `/admin/analytics` route and Analytics and Reports sidebar entry inside the existing dashboard shell. Existing Overview and operational routes are preserved.
- JWT-protected `GET /analytics/overview` on the existing OperationsFunction. Current active ADMIN/campaign authorization is checked before and after source retrieval. The existing response/error envelopes and RTK Query authentication/session handling are reused.
- Strict shared response contract in `Backend/src/schemas/analytics.ts`; browser validation uses that same schema. Reporting controls support campaign, 7-day and 30-day activity, refresh, category/organization breakdown filters, name/quantity sorting and reset.
- Eight impact cards; operational attention links; actual receipt and verified distribution trend chart; inventory and delivery status charts; category fulfillment and priority analysis; donation collection summary; centre, shelter and volunteer comparisons/tables; data-quality notices.
- Lightweight accessible SVG/CSS charts with exact labels, an expandable daily data table, table captions/row headings, keyboard-focusable table overflow regions and mobile navigation. No charting package or other dependency was installed.
- Six client-side UTF-8 CSV reports: campaign summary, centres, shelters, volunteers, inventory categories and delivery performance. Exports include generation date, campaign, scope, units, period and quality notices. Text cells escape quotes/commas/line breaks and neutralize formula prefixes, including whitespace/tab/newline variants. No location or Cognito identity data is exported.
- Loading, empty, error, unavailable-history and failed-refresh states. No synthetic production values, optimistic report totals, mutations or fabricated beneficiary counts. Refresh/export controls lock during retrieval. Failed refresh retains a clearly labeled prior successful snapshot and pauses export.

## Metric definitions

All quantities represent clothing units; socks are pairs, not individual socks. Record counts, percentages and minutes remain separate.

| Metric | Authoritative calculation |
| --- | --- |
| Actual received | Sum donation `receivedQty` from validated receipt records; pending and cancelled pledges contribute zero. Walk-ins appear once. Inventory `receivedTotal` is independently shown and compared, never added to donation receipts. |
| Pledged / pending | Original `pledgedQty`, including original cancelled pledges, versus only currently PLEDGED quantities. Walk-ins have zero pledged quantity. |
| Verified delivered | Sum actual shelter-verified receipt quantities on VERIFIED deliveries. Existing legacy exact VERIFIED semantics are reused from `deliveryReceiptFields`; partial/zero receipts retain their actual quantities. |
| Inventory | Existing receivedTotal, available, reserved, inTransit, deliveredTotal, unaccountedQty and writtenOffTotal counters. Conservation is checked using BigInt: received = all six disposition buckets. An imbalance is reported without correction or weakened business validation. |
| Requested and outstanding | Current requestedQty; unmet = max(requestedQty − deliveredQty, 0). Committed activeAllocatedQty and overcommitments remain separate. Withdrawn/zero-request records retain historical delivered contributions and outstanding commitments. |
| Weighted fulfillment | Sum(min(requestedQty, deliveredQty)) / sum(requestedQty) × 100. Null for zero denominator. Actual historical fulfilled quantities remain separately available, including withdrawn contributions. |
| Open requirements | Remaining-to-deliver > 0 OR active commitments > 0. Thus zero requested does not imply settled commitments. Status-based fulfilled/withdrawn counts are separate and are not exclusive of outstanding-commitment counts. |
| Deliveries | The existing combined allocation/delivery records, not duplicate entities. Actual AVAILABLE, ASSIGNED, IN_TRANSIT, AWAITING_VERIFICATION, VERIFIED and CANCELLED states are retained. Awaiting pickup groups AVAILABLE + ASSIGNED. Ongoing excludes VERIFIED/CANCELLED. |
| Confirmed allocation / dispatch | Allocation quantities exclude cancelled records. Dispatch uses stored dispatch/pickup evidence on dispatched states; unavailable where reliable evidence is missing. Verified legacy exact receipts use existing compatibility semantics. |
| Completion rate | VERIFIED record count / all non-cancelled delivery records. A verified zero receipt is still a completed verification record, with zero delivered impact. |
| Discrepancies | Missing units remain distinct from current unresolved missing units and explicitly RESOLVED write-offs. No resolution is performed by analytics. |
| Delivery duration | Creation→verification, pickup→arrival and arrival→verification on verified records with ordered, non-future timestamps. Minutes, valid sample size and unavailable sample count are exposed; no valid samples means null. |
| Volunteers | Current managed MEMBER profiles with VOLUNTEER role, including reviewed legacy provenance. Managers and Cognito pool counts are excluded. Historical contributions use the delivery's current authoritative volunteer association once; inactive contributions remain included. Unresolved historical associations retain campaign totals and an attribution notice. |
| Organizations | Current organization active status plus historical accounting, including inactive organizations. Unresolved references retain quantities under an explicitly unresolved label. Location fields are never projected. |

## Reporting periods and scope

All dates use UTC. Campaign is the default. Last 7/30 days means today plus the preceding 6/29 UTC calendar days, through report generation time. These controls affect receipt/verification activity and daily trends only. Current inventory, active organizations/users, current requirement targets and lifetime totals stay campaign/current scoped and are labeled accordingly. Category/centre/shelter selectors affect the corresponding breakdowns only; CSV reports retain their declared campaign/current scope.

Receipt history uses `receivedAt`, never pledge creation dates or inventory snapshots. Pledged series uses creation dates and is separate. Delivery history uses `verifiedAt`; if any verified delivery has no usable verification date, dated verified activity is null and the comparison series unavailable. Campaign verified quantities remain accurate. Averages expose sample coverage. Past requirement targets and historical inventory snapshots are not reconstructed.

## Query strategy, integrity and privacy

Six campaign-only partition Queries: ORG, DONATION, INV, REQ, DEL and MEMBER. Each uses consistent reads, pages up to 50, at most 2,000 records and 100 pages, unique-record/cursor validation, and a bounded execution/abort budget. Sequential partition loading limits read bursts and reuses each result throughout the report. There are no runtime scans, N+1 lookups, Cognito calls, new tables/indexes or stored analytics counters. Authorization profile Gets use existing middleware/repository safeguards.

Failure, overflow, malformed records, pagination exhaustion, throttling or deadline expiry produce a sanitized error instead of partial campaign totals. `quality.complete` certifies source-page retrieval only, not perfect historical attribution or lifecycle coverage. Independent strongly consistent partition reads are a near-current view, not an atomic snapshot. Temporary cross-source differences are notices to refresh/investigate rather than definitive corruption. Existing PAY_PER_REQUEST billing/capacity settings are unchanged; large partitions/concurrent refreshes consume additional read request units and may throttle or exceed the request budget. An ordinary single-page report requires six partition Queries plus existing authentication/profile authorization Gets; larger partitions add bounded pages. No DynamoDB write or transaction demand is added. This deliberately bounded approach suits the small deployment and is not an unlimited analytics warehouse.

Volunteer counts cover the managed directory. Undiscovered/unreconciled PROFILE records cannot be enumerated without a scan/index; this endpoint neither backfills nor certifies the directory. No protected shelter address/coordinates, profile credentials, canonical Cognito usernames, tokens or unrelated campaign data are returned.

## Verification

| Check | Actual result |
| --- | --- |
| Backend typecheck | Passed, including new fixtures/tests. |
| Backend focused analytics | 28/28 passed. |
| Full backend regression | 857/857 passed across 17 files, including existing business regressions. This includes the 28 analytics tests and existing tests added after the historical 828 baseline. |
| Backend targeted lint | Passed using the existing frontend flat ESLint configuration. Backend's package-level lint still has no standalone flat config; no new lint configuration/dependency was introduced. |
| SAM production build | Passed through npm with required local filesystem access and telemetry disabled; all eight existing function artifacts and built template prepared. |
| SAM validation | `sam validate --lint` passed, exit 0. |
| Frontend typecheck | Passed, including test and browser-harness TypeScript. |
| Focused frontend administrator suites | Initial analytics/management/lifecycle run: 99/99. Final analytics-only run, including actual CSV download interaction: 25/25. |
| Allocation regression follow-up | 29/29 passed in isolation, including the exact combined-run timeout case. No timeout/assertion changes. |
| Frontend targeted lint | Passed for new analytics files/tests and modified router/navigation. |
| Full frontend lint | Exactly two established react-refresh errors: RecordDetails.tsx:3 and DeliverySummary.tsx:13. New chart helper export violations were fixed. |
| Frontend production build | Passed. Existing large-bundle advisory remains; no new dependency was installed. Latest main bundle is approximately 1,037 kB / 300 kB gzip. |
| Consolidated frontend regression, two workers | 429/441 passed; the exact 11 established failures plus one 5-second allocation timeout. All 25 analytics tests pass. The allocation file subsequently passes 29/29 in isolation. This is not a claim of an all-green full run. |
| Responsive browser | Eight widths plus four additional states passed; no page overflow/runtime errors. |
| Whitespace | `git diff --check` passed for tracked edits; explicit trailing-whitespace check passed across all 17 new implementation/test/report paths checked. |
| Dependencies and preservation | No packages installed and no manifests/lockfiles edited by Milestone 14. Their pre-existing local diffs, all unrelated files and existing completed work remain. No reset/delete/commit/push. |

Browser checks passed at 375, 390, 640, 768, 1024, 1280, 1440 and 1920 pixels with long organization names, plus empty, missing-history, error and loading states. No horizontal page overflow or runtime errors remained after fixing the initial mobile grid issue. Checks cover navigation, keyboard focus, charts, tables and export availability, using actual application routing/RTK Query with synthetic local responses and external requests blocked. This is not live authenticated AWS validation.

Evidence: [browser results](milestone-14-browser/results.json), [375px screenshot](milestone-14-browser/analytics-375.png), [1440px screenshot](milestone-14-browser/analytics-1440.png), [frontend regression JSON](milestone-14-browser/frontend-regression.json), [exact baseline comparison](milestone-14-browser/frontend-comparison.json). Mobile screenshot visually reviewed; screenshots were regenerated after the final stacked inventory chart change.

The initial unrestricted full frontend run, overlapping local SAM work, returned 410 passing/31 failing out of 441, with numerous 5-second timeouts beyond the eleven known baseline failures. The two-worker rerun reduced this to the eleven exact known failures plus the allocation timeout; the entire allocation file then passed in isolation with its original limits. The known baseline remains separately documented in `admin-organization-frontend/frontend-comparison.json`. The current suite includes tests added after the historical 398/409 frontend baseline; compare exact failure names rather than assuming that historical denominator is current. Full frontend reproducibility under concurrent load remains a limitation for Milestone 15; the 11 established failures and two lint errors are not represented as repaired.

## Deployment preparation and approval gate

- Existing OperationsFunction gains the new GET route and analytics code. Its existing IAM policy is extended with Query only for the exact campaign DONATION and MEMBER leading keys on the existing table. Other source partition reads and USER authorization Gets reuse existing permissions. No new Lambda, database, index, Cognito pool or other service is introduced. Existing logical IDs are unchanged.
- Local SAM artifacts are prepared at `Backend/.aws-sam/build`; template validation is required before any separately approved change set. Backend build initially encountered sandbox metadata/directory access errors; retry through npm with required local access and telemetry disabled succeeded.
- Frontend deployment uses the updated `Frontend/dist`, preserving the current API base URL, Cognito pool/client settings and CORS origin. No new environment variable is needed. Backend should be deployed before publishing the dashboard so the new route does not return 404.
- Keep `LIFECYCLE_REVISION_MODE=DISABLED`, `LIFECYCLE_ACTIONS_ENABLED=false`, and the frontend lifecycle feature flag false/default-disabled. No guard or coverage initialization is part of this release. Existing Mapbox version/configuration and deferred milestone remain untouched.

After separate approval, prepare (do not automatically execute) an existing-stack change set from Backend:

```powershell
$env:SAM_CLI_TELEMETRY = '0'
npm.cmd run build
npm.cmd run validate
sam deploy --config-file samconfig.admin-connectivity.toml --config-env review --template-file .aws-sam/build/template.yaml --no-execute-changeset
```

This reuses `warmbridge-dev`, `ap-south-1`, CAPABILITY_IAM and the existing artifact bucket from the existing review configuration. Change-set preparation uploads artifacts and changes live CloudFormation state, so it is not executed by this task. Review the diff for the Operations role/code/route and preservation of existing physical resources and disabled lifecycle settings before separately authorizing execution. Deploy the built frontend using the project's existing approved hosting workflow afterward. There is no new hosting or provisioning command in this milestone.

Post-deployment acceptance: authenticated ADMIN GET for all three periods; reject non-admin/invalid periods; confirm no location/credential fields; compare actual known receipt/verification totals; open `/admin/analytics`, refresh, filter and export each CSV. Anonymous calls should receive 401 rather than route 404. Roll back the analytics frontend/code/route policy using a separately reviewed existing-stack update if needed; analytics has no database writes to reverse.

No live AWS calls, records, account changes, deployments, change sets, commits or pushes were made for Milestone 14.
