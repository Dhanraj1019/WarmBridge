# Administrator API connectivity: confirmed cause and approval steps

20 December 2026. Read-only diagnostics against the verified existing AWS environment. No deployed resource/record/user was changed. No deployment, invitation, commit or push was performed.

## Confirmed causes

1. **The management backend is not deployed.** API Gateway has none of the 18 routes declared by the local AdminManagementFunction; that Lambda is also absent. The configured deployed API, pool and client exactly match the stack outputs and authorizer. Existing health returns 200; protected /me returns the expected 401 without a token. This is not an incorrect base URL, demo/mock build or campaign-filter failure.
2. **Missing-route 404 responses have no CORS header.** From the actual browser origin http://localhost:5173, all three listing paths return HTTP 404 with sanitized body `{"message":"Not Found"}` and no Access-Control-Allow-Origin. An isolated real Chrome reproduction reports TypeError / net::ERR_FAILED / MissingAllowOriginHeader for each. Existing health and /me include the correct localhost CORS origin. Missing routes prevent invocation of any management Lambda, so a management Lambda exception or response-schema failure cannot explain these current failures. The browser reproduction used no saved user session or JWT; no token was collected or logged.
3. **Legacy directory reconciliation has not run.** The existing table contains two valid organizations (one centre, one shelter), six valid PROFILE records and zero MEMBER records. Three profiles have managed roles: one centre manager, one shelter manager, one volunteer. All three reference the correct campaign/organization and match existing pool subjects. No schema validation or association errors were found. Deployment alone should expose both organizations; manager/volunteer directories will remain empty until reviewed PROFILE-to-MEMBER reconciliation. Matching subjects observed read-only does not itself create reviewed provenance or authorize apply.

## Verified target

| Setting | Existing value |
| --- | --- |
| Account | 206617159410 |
| Region / stack | ap-south-1 / warmbridge-dev |
| Stack ARN | arn:aws:cloudformation:ap-south-1:206617159410:stack/warmbridge-dev/6fef3380-f9ff-11f1-8a69-06fff67c2acf |
| API | https://unqtngbkf4.execute-api.ap-south-1.amazonaws.com |
| Table / campaign | warmbridge-dev-data / winter-demo-2026 |
| Cognito pool | ap-south-1_EeiRH04xP |
| Browser client | 2tsqkj0k1fatcl8qjclvf1lgnq |
| Existing artifact bucket | aws-sam-cli-managed-default-samclisourcebucket-cat9zgd3fvjv |

CloudFormation is UPDATE_COMPLETE. The deployed organizations handler is operations.lambdaHandler with the exact table/campaign above; it has no lifecycle revision environment setting. Its existing GET /organizations contract serves existing workflows and is not a substitute for administrator management DTOs. The new frontend correctly calls /management/organizations rather than silently falling back to that different contract or a public-only directory.

## Exact missing routes

The three failing requests are GET /management/organizations?type=CENTRE, GET /management/organizations?type=SHELTER and GET /users?role=VOLUNTEER. API Gateway route matching excludes query strings.

```text
GET /management/organizations
GET /organizations/{id}
POST /organizations
PATCH /organizations/{id}
GET /users
GET /users/{id}
POST /users
PATCH /users/{id}
GET /users/{id}/invitation
POST /users/{id}/invitation
GET /management-operations
GET /management-operations/{id}
POST /management-operations/{id}/retry
POST /organizations/{id}/activate
POST /organizations/{id}/deactivate
POST /organizations/{id}/deactivate-with-last-manager
POST /users/{id}/activate
POST /users/{id}/deactivate
```

The five lifecycle routes must remain unavailable at runtime through DISABLED revision mode and false action flags. Frontend lifecycle presentation remains default-off. No flag change is part of this fix.

## Local corrections and focused verification

- Directory errors now distinguish a reachable missing management API, CORS/network failure and incompatible API response, instead of reducing every case to the generic details error. Original retry behavior and authentication handling remain intact. No insecure API fallback, Scan-based runtime directory or manufactured legacy provenance was introduced.
- Manager/volunteer descriptions now include provisioned **and reviewed legacy** accounts, accurately explaining the reconciliation prerequisite.
- Frontend management suite: **31/31 passed**, including each of the three routes under direct 404 and CORS-masked network failure, plus legacy directory guidance.
- Backend management suite: **67/67 passed**, including collection centre/shelter readers and all three reviewed legacy roles through the correct filtered administrator readers, with zero provider calls or transactions in the new read-only test.
- Frontend typecheck, targeted frontend lint and Git whitespace checks passed. Full regressions/builds/operational-tooling suites were not repeated. Earlier baseline failures/lint issues remain separately documented.

Evidence: [browser-network.json](admin-api-connectivity/browser-network.json), [diagnostics.json](admin-api-connectivity/diagnostics.json), [missing-routes.json](admin-api-connectivity/missing-routes.json).

## Minimum safe next steps: approval required

The local backend and SAM build already contain the missing function, existing-resource IAM integration and routes. A deployment is needed; a frontend-only change cannot create them. The concrete deploy configuration is [samconfig.admin-connectivity.toml](../Backend/samconfig.admin-connectivity.toml), which explicitly uses the verified existing stack, region and existing artifact bucket; it disables automatic artifact-bucket creation. The prepared release remains the existing current SAM implementation, not a claim that its complete change set affects only these three GET routes. Review shared-runtime and existing-function code updates for compatibility before executing it.

**Do not run the following cloud-writing commands until approved.** Creating a non-executed change set still uploads artifacts and changes AWS state.

From Backend, after approval to prepare the change set:

```powershell
aws sts get-caller-identity --query '{Account:Account,Arn:Arn}' --output json
sam deploy --config-file samconfig.admin-connectivity.toml --config-env review --template-file .aws-sam/build/template.yaml --no-execute-changeset
```

Record the returned change-set ARN. Review it before approval to execute:

```powershell
aws cloudformation describe-change-set --stack-name warmbridge-dev --change-set-name $approvedChangeSetArn --region ap-south-1 --output json
```

Require existing WarmBridgeApi/Table/UserPool/Client logical IDs and identities to be preserved; reject replacement/deletion, new tables/indexes/pools, unexpected unrelated resources or flag enablement. The required additions are AdminManagementFunction, its narrow role/logging, and API Gateway integrations/routes/invoke permissions. Existing business function code updates in the full SAM release need explicit review; do not blindly execute a broad working-tree deployment. No live deployment command or change-set creation was executed for this diagnosis.

Only after execution approval:

```powershell
aws cloudformation execute-change-set --stack-name warmbridge-dev --change-set-name $approvedChangeSetArn --region ap-south-1
aws cloudformation wait stack-update-complete --stack-name warmbridge-dev --region ap-south-1
```

Then verify with the existing signed-in administrator browser (never paste JWTs into logs): both organization listing calls return 200 and the correct existing centre/shelter; user listing initially returns 200 with an empty directory if reconciliation is still pending. Anonymous access to management routes must return 401 with correct localhost CORS headers. Confirm no protected API is public and no lifecycle action is available.

Next, use the **existing** reviewed reconciliation/bootstrap workflow; do not create replacement accounts. A fresh private complete inventory, exact canonical username/sub/pool bindings, immutable reviewed manifest, maintenance/writer exclusion/provider drain evidence and explicit apply approval are required. Add the three compatible legacy MEMBER records via its conditional transactions, preserve the original PROFILE versions/roles/associations/cutoffs/epochs and existing Cognito identities, and follow its scope guard/coverage checks. Do not hand-write three records to bypass the workflow or enable lifecycle after bootstrap. No new tooling implementation is needed.

After approved reconciliation, verify authenticated GET /users?role=VOLUNTEER returns the existing volunteer, GET /users?organizationId=<existing-centre-id> returns its manager and the equivalent shelter query returns its manager; details routes and the three browser pages must show those same original identities. Verify all pages and anonymous/role/campaign rejection, retaining sanitized counts and request IDs only. These post-deployment/API checks are **pending**, not claimed complete by local tests or read-only diagnostics.
