# Reviewed deployment change set

Latest status: executed after explicit owner approval. Stack reached **UPDATE_COMPLETE**. All 18 management routes are deployed with JWT authentication; existing table/pool/client/API identities are preserved; lifecycle flags remain disabled. Cognito trigger wiring, scoped invocation permission and active/successful Lambda configuration are verified without a test signup. Centre/shelter/volunteer listing requests now return the expected anonymous 401 with localhost CORS, not 404. No legacy reconciliation was performed. See [deployment-result.json](deployment-result.json). The preparation snapshot below records the state before execution approval.

Stack: warmbridge-dev, ap-south-1, account 206617159410.

Change set: samcli-deploy1797734754.

ARN: `arn:aws:cloudformation:ap-south-1:206617159410:changeSet/samcli-deploy1797734754/70ce4647-0254-41ac-8c8e-63448b8c1395`.

Status: CREATE_COMPLETE / AVAILABLE. **Not executed.** Existing S3 artifact bucket and prepared samconfig.admin-connectivity.toml were used. Only artifact uploads and change-set preparation occurred; stack resources, records and accounts were not modified.

| Proposed action | Summary |
| --- | --- |
| Add: 21 resources | Administrator Lambda, IAM role, log group and 18 API invocation permissions. All 18 management routes are present in the transformed existing API definition and require authentication. |
| Modify: 14 reported resources | Seven existing Lambda functions, four IAM roles, the existing API, plus two dependency-related entries described below. |
| Remove | None. |
| Persistent resource replacement | None proposed for DynamoDB table, Cognito pool/client or API Gateway API. |

The resolved processed templates confirm the DynamoDB table and Cognito client are unchanged. All protected logical IDs are retained. API modification has Replacement False. The ordinary change-set view also lists the Cognito pool (Replacement False) and PostConfirmationInvokePermission (Replacement Conditional) because their dependencies refer to the updated post-confirmation function. Comparing resolved templates shows **no Cognito pool property changes**. DescribeChangeSet with IncludePropertyValues returns 33 effective changes and omits those two entries; the ordinary SAM summary contains 35. Treat the invocation-permission conditional replacement as a disclosed rollout consideration, not a pool/account replacement.

All eight proposed Lambda environments have LIFECYCLE_REVISION_MODE=DISABLED. AdminManagementFunction has LIFECYCLE_ACTIONS_ENABLED=false. JWT authorizer definitions are unchanged. Frontend lifecycle defaults were not changed.

This is the existing full backend release, including shared runtime/IAM changes, not a route-only patch. No tests or completed audits were repeated. Reviewed legacy MEMBER reconciliation is a separate approved operation and has not been applied; this deployment by itself will not populate the currently empty managed-user directory.

Evidence: [changeset-review.json](changeset-review.json), [changeset-details.json](changeset-details.json), [changeset-preparation.log](changeset-preparation.log). Execution requires the owner's next explicit approval.
