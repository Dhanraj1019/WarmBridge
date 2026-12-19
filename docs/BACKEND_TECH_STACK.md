# WarmBridge — Backend Technology Stack & Development Guide

**Version:** 1.1 (modular documentation)  
**Date:** 17 December 2026 (IST)  
**Project:** WarmBridge — Blanket Run (PS-05), WeMakeDevs × AWS Winter Hacks  
**Scope:** Backend tooling, project organization, AWS infrastructure, security implementation, development, deployment, tests and cost governance.  
**Status:** Implementation specification; no infrastructure or endpoints have been deployed or tested by these documents.

This document is part of a four-file technical specification, split from the original backend v1.0. The approved AWS serverless decisions and four-day MVP remain unchanged. Each document owns its stated scope; update the corresponding authoritative specification and linked consumers together when a contract changes.

### Companion documents

- [SYSTEM_ARCHITECTURE.md](SYSTEM_ARCHITECTURE.md) — Product scope, cloud architecture, domain lifecycle, matching policy, dynamic requirement behavior and cross-service responsibilities.
- [DATABASE_SCHEMA.md](DATABASE_SCHEMA.md) — Authoritative physical keys, logical fields, data invariants, transactional mutations, idempotency, query patterns and audit.
- [API_SPECIFICATION.md](API_SPECIFICATION.md) — Authoritative REST-style routes, authentication, authorization, validation, request/response DTOs, frontend integration and error conventions.
- [FRONTEND_TECH_STACK.md](FRONTEND_TECH_STACK.md) — React/Vite stack, RTK Query and frontend development.
- [WarmBridge_UI_UX_Guidelines.md](WarmBridge_UI_UX_Guidelines.md) — Approved visual and interaction design.

---

## 1. Project and document responsibilities

WarmBridge is a four-day serverless humanitarian logistics MVP. Core journey: physically received donations → available stock → shelter needs → explainable allocation and reservation → one volunteer claim → pickup → arrival → shelter verification. No separate EC2 server or Express middleware is needed.

This is the engineering setup, not the complete domain contract:
- [SYSTEM_ARCHITECTURE.md](SYSTEM_ARCHITECTURE.md): feature scope, architecture, allocation algorithm, state machines and dynamic demand handling.
- [DATABASE_SCHEMA.md](DATABASE_SCHEMA.md): physical keys, entity attributes, invariants, transactions, idempotency, audit and query patterns.
- [API_SPECIFICATION.md](API_SPECIFICATION.md): endpoints, permission matrix, auth, request/response contracts and frontend integration.

Use one single-region AWS deployment and retain the $10 gross usage target from the previous budget analysis. See the cost section for account-specific constraints. Before implementation read all four technical documents and both frontend design references. Avoid overengineering.

## 2. Final backend technology decisions

| Layer | Selected technology | Priority / rationale |
|---|---|---|
| Runtime | AWS Lambda Node.js 22.x, Amazon Linux 2023 | P0; agreed runtime; still supported as of this specification |
| Language | TypeScript, strict mode | P0; shared domain types with React, compile before deploy |
| HTTP routing | Amazon API Gateway HTTP API (payload format 2.0) | P0; managed REST-style routes, CORS and JWT authorization |
| Backend framework | Native Lambda handlers | P0; no Express adapter or continuously running server |
| Data access | AWS SDK for JavaScript v3, DynamoDB DocumentClient | P0; explicit queries, conditions, transactions |
| Database | DynamoDB Standard table, on-demand capacity | P0; request-driven, transactional consistency |
| Authentication | Amazon Cognito User Pool, Essentials tier | P0; email/password, browser app client without secret |
| Authorization | API Gateway JWT authorizer + backend RBAC and resource ownership | P0; identity and application permissions are separate |
| Validation | Zod | P0; strict request schemas and domain checks |
| Infrastructure | AWS SAM + CloudFormation | P0; reproducible deployments, no click-only drift |
| IAM | Separate least-privilege Lambda execution roles | P0; no permanent AWS keys in app |
| Monitoring | CloudWatch structured logs, basic metrics | P0; 7-day log retention, limited logging |
| Budget | AWS Budgets, throttles and service limits | P0; usage target and cost visibility |
| Frontend hosting | AWS Amplify Hosting, static Vite build | P0; independent of SAM backend |
| File storage | Private S3 Standard bucket | P1; optional upload proof, not needed to verify core workflow |
| Testing | Vitest, integration tests, deployed smoke/concurrency tests | P0 |
| Local development | SAM CLI + Docker, DynamoDB Local or isolated dev table | P0 where available |
| Code quality | ESLint, TypeScript, Prettier, npm lockfile | P0 |
| Region | ap-south-1 (Mumbai) | Proposed; confirm account access, prices and quotas |

Node.js 22 is retained to match our agreed stack; AWS documents its support and a planned deprecation date of 30 May 2027. Before longer-lived production deployment, plan an upgrade to a supported newer runtime. Verify runtime and SAM build support in the chosen region. Do not copy package versions from a previous unrelated project.

## 3. Backend project layout, dependencies and code conventions

```text
WarmBridge/
  frontend/                         # Existing React app
  backend/
    src/
      config/
        env.ts                     # Runtime configuration validation
        dynamodb.ts                # SDK client; initialize once per environment
      handlers/
        public.ts                  # /health, public directory
        identity.ts                # /me
        donations.ts               # pledges and receipt routes
        requirements.ts            # shelter actions
        operations.ts              # inventory, matching, analytics, audit
        deliveries.ts              # claim, release, pickup, arrival, verify
        proof.ts                   # Optional P1 S3 endpoints
      services/
        donation.service.ts
        inventory.service.ts
        requirement.service.ts
        allocation.service.ts
        delivery.service.ts
        analytics.service.ts
      repositories/
        profile.repository.ts
        organization.repository.ts
        donation.repository.ts
        inventory.repository.ts
        requirement.repository.ts
        delivery.repository.ts
        audit.repository.ts
        idempotency.repository.ts
        transaction.ts
      algorithms/
        allocation.ts
        distance.ts
      schemas/                     # Zod DTO validation
      types/                       # Actor, enums, DTOs, domain entities
      middleware/                  # Function wrappers, no Express
        auth.ts
        validate.ts
        error.ts
      utils/
        response.ts
        cursor.ts
        logger.ts
        ids.ts
    tests/
      unit/
      integration/
      e2e/
    scripts/
      seed-demo.ts
      verify-invariants.ts
    template.yaml                  # SAM source of infrastructure
    samconfig.toml                 # Non-secret deployment parameters only
    package.json
    package-lock.json
    tsconfig.json
    eslint.config.js
    .env.example
    README.md
  docs/
    WarmBridge_UI_UX_Guidelines.md
    FRONTEND_TECH_STACK.md
    BACKEND_TECH_STACK.md
    SYSTEM_ARCHITECTURE.md
    DATABASE_SCHEMA.md
    API_SPECIFICATION.md
```

Use 6 domain-grouped Lambda functions plus optional proof function for the four-day scope. Map explicit API Gateway route keys to these handlers; each handler dispatches a small typed route switch within its domain. This avoids one massive catch-all Lambda or dozens of separate deployable artifacts. Keep business logic in pure services; repositories own SDK commands; handler validates/authenticates and formats response. Do not import AWS credentials into React. Keep one SAM stack root at backend/ (do not duplicate infrastructure in another folder).

### Dependency installation

Run from `backend/`, after checking existing scaffold:

```bash
npm init -y
npm install @aws-sdk/client-dynamodb @aws-sdk/lib-dynamodb zod
npm install -D typescript esbuild @types/node @types/aws-lambda vitest eslint typescript-eslint prettier tsx
# Optional S3 proof support, only if implemented:
npm install @aws-sdk/client-s3 @aws-sdk/s3-presigned-post @aws-sdk/s3-request-presigner
# Operator-only Cognito seeding if using a Node script:
npm install --save-dev @aws-sdk/client-cognito-identity-provider
```

Use Node 22 LTS locally for compatibility; check package engine and peer requirements. Commit lockfile; install reproducibly with npm ci. No Express, cors, serverless-http, axios, Prisma, Mongoose, Supabase, Redis or ORM. Native fetch for test clients if needed.

Suggested package scripts:

```json
{
  "scripts": {
    "typecheck": "tsc --noEmit",
    "lint": "eslint .",
    "format:check": "prettier --check .",
    "test": "vitest run",
    "test:watch": "vitest",
    "validate:infra": "sam validate --lint",
    "build": "npm run typecheck && sam build",
    "dev": "sam local start-api --port 3000",
    "seed:demo": "tsx scripts/seed-demo.ts"
  }
}
```

Scripts are proposed and require their respective configured files. Use a strict TypeScript config (ES2022 target or compatible, strict, noUncheckedIndexedAccess where practical, noEmit for checks); SAM esbuild bundles TS for Lambda. Keep SDK dependencies bundled and pinned rather than relying on the varying runtime-included SDK.

### Lambda handler conventions

Use `APIGatewayProxyHandlerV2WithJWTAuthorizer` for protected handlers and v2 handler type for public ones. Shared wrappers parse body, scope actor, validate Zod, route domain requests, map known errors, include requestId and structured log context. Initialize clients outside handler for reuse; no request-scoped or mutable global variables containing user data. Do not assume containers persist.

Public HTTP method examples and handlers are architectural snippets, not complete implementation. No handler may report success before database commit.

## 4. AWS SAM infrastructure and configuration

Create resources declaratively with SAM / CloudFormation:

- AWS::Serverless::HttpApi: explicit routes, payload 2.0, JWT authorizer and CORS.
- AWS::Serverless::Function: runtime nodejs22.x, x86_64 initially, memory 256 MB, timeout 10s, per-domain execution role, esbuild TS bundling.
- AWS::DynamoDB::Table: Standard class, PAY_PER_REQUEST, PK and SK String; TTL attribute expiresAt for idempotency. Encryption at rest (AWS-owned default). Maximum on-demand throughput where supported; no global tables, reserved capacity, Streams, DAX or paid backup features by default.
- AWS::Cognito::UserPool and AWS::Cognito::UserPoolClient: Essentials tier, email sign-in and verification, good password policy, no browser client secret, explicit permissions. Use no public admin/self-assignment attributes.
- AWS::Logs::LogGroup: explicitly name function and API logs, 7-day retention. Do not log body or tokens.
- Optional private S3 bucket with public access block, SSE-S3, lifecycle; provision only if proof feature is approved.
- IAM policies: scoped resource ARNs/actions for each Lambda; API Gateway invocation permissions generated by SAM.
- Stack outputs: API base URL, user pool ID, browser client ID, region. No secrets. Use Project=WarmBridge, Environment=dev or demo tags and consistent resource prefixes.

Sample SAM conventions (fragment only; it deliberately does not deploy as a complete template):

```yaml
Transform: AWS::Serverless-2016-10-31
Globals:
  Function:
    Runtime: nodejs22.x
    Architectures: [x86_64]
    MemorySize: 256
    Timeout: 10
    Environment:
      Variables:
        TABLE_NAME: !Ref WarmBridgeTable
Resources:
  WarmBridgeTable:
    Type: AWS::DynamoDB::Table
    Properties:
      BillingMode: PAY_PER_REQUEST
      TableClass: STANDARD
      AttributeDefinitions:
        - AttributeName: PK
          AttributeType: S
        - AttributeName: SK
          AttributeType: S
      KeySchema:
        - AttributeName: PK
          KeyType: HASH
        - AttributeName: SK
          KeyType: RANGE
      TimeToLiveSpecification:
        AttributeName: expiresAt
        Enabled: true
  # Add HttpApi, Cognito, explicit route mappings, log groups, least-privilege
  # roles, throughput limits, parameters and outputs during implementation.
```

For TS handler builds, set each AWS::Serverless::Function Metadata BuildMethod: esbuild and explicit EntryPoints; validate emitted Handler path against bundled output. Set HTTP API route keys, default JWT authorizer (except declared public paths), v2 integration, CORS and stage access logs. Validate SAM against installed SAM version and CloudFormation schema. Review deployment changesets: no unintended paid resources.

### IAM permissions

Use application IAM roles with only necessary actions on actual table and bucket ARNs.

| Function | Data permissions |
|---|---|
| Public/identity | GetItem, Query on needed profiles/organizations; read-only |
| Donations | GetItem, Query, transaction writes needed for receipt and audit |
| Requirements | GetItem, Query, transaction writes for requests |
| Operations | GetItem, Query, transaction writes for reservations/cancellations |
| Deliveries | GetItem, Query, transaction writes for delivery lifecycle |
| Proof (optional) | Scoped S3 PutObject/GetObject via signed requests, relevant table metadata access |

DynamoDB transaction authorization uses underlying item actions (GetItem/PutItem/UpdateItem/DeleteItem/ConditionCheckItem as applicable); validate least-privilege with actual transaction operations and avoid wildcard administrative access. Table-level IAM is not per-user authorization: enforce subject/campaign scope in Lambda. If greater isolation is required later, split tables/roles. Use no wildcard full DynamoDB/S3/Cognito admin policy on runtime. Grant minimal logs permissions. Separate deployment/operator credentials from runtime roles. Seed script uses operator profile via AWS CLI SSO or short-lived credentials.

### Environment variables

Backend:
```dotenv
TABLE_NAME=
CAMPAIGN_ID=winter-demo-2026
APP_ENV=local
LOG_LEVEL=info
FRONTEND_ORIGINS=http://localhost:5173
# AWS_REGION is set by Lambda runtime; do not override reserved variables.
# Optional local testing only:
DYNAMODB_ENDPOINT=
# Optional approved proof feature:
PROOF_BUCKET=
```

Frontend (public settings, synchronized with FRONTEND_TECH_STACK.md):
```dotenv
VITE_API_BASE_URL=http://localhost:3000
VITE_COGNITO_USER_POOL_ID=
VITE_COGNITO_USER_POOL_CLIENT_ID=
VITE_AWS_REGION=ap-south-1
```

Use deployed stack outputs for production values. No secret key, password, signing secret, private token or IAM credentials in VITE_ variables. Keep .env.local, deployment credentials and seed passwords out of Git. Local credentials may be resolved from approved AWS profiles, not hard-coded.

## 5. Optional private S3 proof implementation

Core verification is a shelter manager confirming exact count; photos are optional and must not block MVP. If implemented:

1. Authorized actor requests upload for an eligible delivery they participate in.
2. Backend generates its own random object key under proofs/<campaign>/<deliveryId>/<uuid>, never accepts arbitrary key.
3. Prefer presigned POST policy with content-length-range 1 to 2 MiB, exact key, short expiry (5 minutes), and allowed MIME (image/jpeg, image/png, image/webp). Frontend compresses file. A simple presigned PUT alone is not a reliable strict size cap.
4. Browser uploads directly to private bucket with applicable CORS; API Gateway never transports image bytes.
5. Confirmation endpoint verifies object key belonged to recorded authorized upload, head metadata length/type, expiry and delivery scope; do not trust metadata as proof of safe actual content. For real-world deployment validate file signature/scan and consider quarantine; avoid untrusted image downloads in MVP.
6. Store only metadata/object key, not base64 or permanent public URL, in delivery record (condition on version/state as appropriate).
7. Authorized reads issue short-lived presigned GET; URLs are bearer credentials, do not log/cache them.
8. Public access block, bucket-owner enforced ownership, default SSE-S3, HTTPS-only bucket policy, no ACL grants, no public listing. Restrictive IAM key prefixes. No cross-region replication, Transfer Acceleration or KMS customer-managed key solely for demo.
9. Do not photograph identifiable vulnerable beneficiaries; use non-identifying delivery bundles and consented images. Optional 30-day demo-object lifecycle only after agreeing on retention; remove orphan uploads through cleanup policy/process. Avoid retaining sensitive or real beneficiary images in demo data.

If time runs short, omit S3 deployment and show verified status and timestamps only.

## 6. Security, reliability and privacy checklist

- Authenticate every private route and validate actor active status, role, campaign, ownership and organization.
- Use exact API routes, strict schemas and minimum-size response projections. Reject invalid IDs, quantities, unauthorized fields and arbitrary record status changes.
- Prevent IDOR: donor A cannot read donor B; centre A cannot receive centre B pledge; volunteer cannot update another active delivery; shelter A cannot verify shelter B.
- No admin credentials or public AWS permissions in frontend; no public S3 access, no generic admin self-signup.
- Use conditional state transitions, idempotency, scoped transactions and server timestamps.
- Consistent error response; never leak AWS exception, stack, key or query internals.
- Minimize personal info. No beneficiary names, residential addresses, IDs or sensitive vulnerability details in dataset. Show authorized operational shelter/centre addresses as needed; no private contact data on public lists. Do not use real people's data for synthetic demo.
- Protect server access with HTTPS, least privilege, credential hygiene and budget throttles. No VPC needed; no NAT or database credentials.
- Maintain basic API access logs (requestId, routeKey, status, latency) and Lambda structured logs (action, result, safe request context). Never record full event, token, raw body, signed URLs or passwords.
- Seven-day demo logs; agree before longer retention. Avoid paid trace sampling, detailed metrics and large Logs Insights scans.
- Track Lambda errors, duration, throttles, API 4xx/5xx, DynamoDB throttled requests, and 409 claim/business conflicts via logs. Do not count anticipated 409 as unexpected 500.
- Distinguish network uncertainty from failed mutation. Return authoritative data on next read.
- For actual live humanitarian use, conduct a separate privacy, operational safety, backup, disaster recovery and load review; this hackathon MVP is not certified for production.

## 7. Development and local API execution

Install Node.js 22, npm, Git, AWS CLI v2, AWS SAM CLI and Docker (for SAM local container emulation); verify exact versions against AWS documentation. Use one isolated development stack per team rather than conflicting personal production resources, plus local fixtures for pure service tests.

```bash
node --version
npm --version
aws --version
sam --version
docker --version
aws sts get-caller-identity --profile warmbridge-dev
# Confirm returned account/role safely; do not expose credential output.
```

From backend/:

```bash
npm ci
npm run typecheck
npm run lint
npm test
sam validate --lint
sam build
sam local start-api --port 3000 --env-vars env.local.json --profile warmbridge-dev
```

Use .env.example for naming; SAM local environment override file uses function logical IDs/Parameters as supported by SAM (not dotenv automatically). Keep env.local.json ignored; use a DynamoDB Local endpoint reachable from Docker (host address or Docker network), or a specifically isolated dev table with explicit table name and approved AWS profile. Never point local tests to demo/production data by accident. SAM local simulates handler/API integration but does not automatically emulate Cognito, IAM policies or exact managed API Gateway JWT enforcement. Test auth wrapper with synthetic claims only in local test events, and run real token/authorization tests against deployed Dev API. Never deploy a local auth bypass.

Health request after configuring route:
```bash
curl -i http://localhost:3000/health
```

Protected calls require auth where enforced; do not assume local JWT behavior matches production. On Windows, run equivalent commands in PowerShell/WSL and confirm Docker is running.

## 8. Testing strategy and release criteria

### Unit tests (Vitest)

- Planner prioritizes CRITICAL before HIGH/NORMAL; tie-break stable; partial supply, multiple centres/categories, zero stock, missing coordinates, distance validity, target decrease/excess, no over-allocation.
- Quantity validation rejects zero where prohibited, negative, fraction, strings and unexpected fields.
- Requirement derived counters and reopening/withdrawal; stock reconciliation math.
- Every legal and illegal state transition, role check and expected version handling.
- Idempotency canonical payload hash and error mapping.

### Integration tests

Use isolated DynamoDB Local or dedicated development table; if local transaction support differs, repeat against AWS. Seed same synthetic entities, reset only test environment. Validate conditions, transaction atomicity, stock/requirements and audit/idempotency records. Use injected client/config for tests; fixtures never become production bypasses.

### Mandatory deployed concurrency tests

| Test | Expected |
|---|---|
| Two different volunteers claim one AVAILABLE task concurrently | One 200, one 409; one assignee, reservation unchanged |
| Same claim with same idempotency key retried | Stable original result; one audit/business transition |
| Two admins attempt to reserve same final stock | At most available amount committed; loser 409 or safe refreshed retry |
| Duplicate receipt call | Stock increases once |
| Volunteer tries to pick up/arrive another task | Denied; no mutation |
| Repeated verification / network timeout replay | Delivered increments once |
| Demand increases mid-route | Existing task stays; new unmet demand obvious |
| Demand drops below committed mid-route | Existing shipment preserved; overcommit visible |
| Admin cancels AVAILABLE while volunteer claims | One wins; stock and assignment reconcile |
| Stale admin confirms after target change | 409; no unexpected reservation |
| Cross-centre/shelter access | 403/404; no sensitive fields or changes |
| Invalid/expired/ID token | Rejected |
| Missing/wrong idempotency key | 400 or 409 as appropriate |
| Receipt count mismatch at verify | 409; state and counters unchanged |
| Pagination/filter empty intermediate page | Cursor works; no leaked data |
| Refresh production SPA route | Amplify fallback works; frontend auth and API operate |

Use two actual Cognito volunteer accounts and issue both requests in parallel (e.g., Promise.allSettled against deployed test API; separate tokens/keys). Record request IDs, actual outcomes, and post-test state. This is the demo's technical highlight, not an assumed guarantee based solely on UI.

### Invariant tests

After every domain transition, test inventory conservation and requirement active/delivered totals. Verify audit event counts and actor permissions. Build and lint must pass. Confirm no test fixture or compromised credentials are deployed. Benchmark representative API latency; cold starts may affect first request. Do not claim latency, throughput or cost achievement without measurements.

## 9. Deployment plan

1. Confirm official development window, AWS account/credit eligibility and region. Configure budget alerts before deployment.
2. Verify deploy permissions, IAM/SAM/CloudFormation access, account limits and Lambda Node.js runtime.
3. Review SAM template (one region, no surprise networking/paid add-ons). Build and test locally.
4. Initial deploy to a single dev stack:

```bash
sam build
sam deploy --guided --stack-name warmbridge-dev --region ap-south-1 --profile warmbridge-dev
```

Review IAM capabilities and resource change set; approve only intended actions. Subsequent deployments use reviewed samconfig settings and appropriate profile. SAM may create a managed deployment artifact bucket; keep build artifacts limited, track it for cleanup. Do not commit secrets.

5. Read real API URL and Cognito outputs. Configure frontend VITE_ values and exact CORS origin. Add actual Cognito callback/logout URLs only if OAuth hosted flow used. Verify token type and issuer.
6. Seed demo centres, shelters, zero inventory rows and separate users/roles with restricted script. Start with a fresh dataset; synthetic quantities clearly labelled. Seed by named domain events where possible, or ensure consistent counters/audit. No real beneficiary data.
7. Run smoke test: public health, /me with each token, role access; pledge, receipt, request, allocation, claim conflict, pickup, arrival, verification.
8. Connect Amplify Hosting to GitHub; set frontend app root, npm ci, npm run build, artifact dir dist. Configure SPA fallback for routes without rewriting assets. Select Basic plan if offered; no managed backend creation or duplicate API/database. Budget-conscious builds (main branch only), disable unnecessary preview builds.
9. Run full production-origin end-to-end demo, mobile UI and two-user concurrency. Freeze features, record a reproducible demo, capture actual AWS logs/transactions/screenshots without credentials.
10. Document resource cleanup and ownership; maintain demo only as long as judging requires. Never auto-delete demonstration or user data while review is pending.

## 10. AWS budget and cost verification

The user reports $100 in AWS credits. Our engineering target is at most $10 gross usage during four-day development/demo, with $90 credit reserve **not a promised invoice**. Credit type, expiration, eligible services, account plan and existing account usage have not been inspected. Confirm in Billing before deploying.

### Verified public pricing facts (17 Dec 2026)

| Service | Verified model / allowance | WarmBridge choice |
|---|---|---|
| Lambda | Request + compute duration, with published monthly free allowance of 1M requests and 400k GB-seconds | On-demand, 256 MB start, no provisioned concurrency |
| API Gateway | HTTP API charge per request and data transfer; free offers depend on account eligibility | HTTP API, not higher-feature REST API product |
| DynamoDB | On-demand charges actual read/write units and storage; transactional operations consume more units; provisioned free capacity is not the same as free on-demand requests | Standard on-demand, small items, bounded queries |
| Cognito | Essentials pricing based on MAUs; eligible direct/social sign-in free allowance first 10k MAUs (shared per account/org) | One pool, email login, no premium/SMS |
| S3 | Storage, requests and data transfer; other features separately metered | Optional private Standard bucket, small proof photos |
| Amplify | Public pricing lists Basic $0 plan, 5 vCPU-hours, 400 GB-hours, 1M CDN requests and 100 GB transfer allowance shared as specified; pauses at limits; other AWS services separately billed | Basic static hosting if offered; verify active account's hosting tariff |
| CloudWatch | Published 5 GB logs allowance across listed log activities, eligibility/shared usage matters | Short log retention, basic metrics |
| AWS SAM / CloudFormation | Deployment tooling; underlying created resources billed normally | No standalone paid infrastructure platform |
| AWS Budgets | Monitoring/notifications free; optional action-enabled budget/reporting terms differ | Alerts only initially |

Public pricing is not an exact regional/account quote. AWS changed new-account Free Tier in 2025: free and paid plans and credit eligibility differ. Verify actual plan and specific promotional-credit terms; free accounts may have feature/credit restrictions and service availability limitations. Do not assume every recurring allowance applies or that promotional credits cover taxes/fees. Paid accounts can incur out-of-pocket charges beyond credits. Consult official AWS Pricing Calculator for Mumbai and exact account console before enabling anything.

### Illustrative workload (conservative planning)

- 100–500 demo users / active Cognito users; 100,000 HTTP requests and Lambda invocations across development, tests, demo.
- Lambda: 256 MB (0.25 GB) × 0.5 seconds average × 100,000 = 12,500 GB-seconds; free allowance may cover if available. Actual duration, billed requests and memory dependent.
- DynamoDB: budget for 500,000 billed read units and 100,000 billed write units, including transactional multiplier and item sizes, not API call count. More traffic, larger pages and transactions increase cost. Confirm measured units from metrics.
- Database storage ~100 MB, proof storage up to 1 GB only if enabled, frontend transfer ~5 GB, up to 30 builds (measure vCPU hours and memory).
- CloudWatch ~0.5 GB logs; avoid verbose logging during polling. Usage is illustrative, not measured.

| Internal allocation | USD |
|---|---:|
| Lambda | 1.00 |
| HTTP API | 1.00 |
| DynamoDB | 1.00 |
| Cognito | 0.50 |
| Optional S3 | 1.00 |
| Amplify hosting | 3.00 |
| CloudWatch | 0.50 |
| Transfers/artifacts and other eligible usage contingency | 2.00 |
| **Planning target** | **10.00** |

These are spending allocations (not computed regional rates or actual invoices). Under this light workload, the stack is expected to fit comfortably within $100, but exact costs depend on actual region, account, free allowances, traffic, builds, logs, taxes and credits. Recalculate actual regional estimates if traffic grows, and keep contingency. Do not enable Pro/Pro Plus hosting or paid managed backend without explicit budget review.

### Mandatory cost guardrails

- AWS Budgets monthly gross-cost target $10, thresholds actual $1/$5/$8/$10, plus forecast alerts as useful; email owner. Exclude credits/refunds from usage tracking where supported so credits do not mask gross consumption. Use account-level budget if tagged cost allocation is delayed; review other projects' costs separately.
- Budget alerts are delayed notifications, not a hard cap. Set service-specific throttling, limit usage and inspect Billing daily.
- API Gateway stage rate limit initially 10 requests/sec, burst 20 (adjust after testing). Limits are best-effort not guaranteed spend caps. Restrict protected routes to authenticated users; monitor anonymous health/directory.
- Lambda reserved concurrency initially 2–5 per domain function, subject to account quotas and leaving required unreserved capacity; if unavailable, use API throttling and account quota monitoring. Set 10-second timeout, 256 MB memory; test before increasing.
- DynamoDB max on-demand throughput where supported (e.g. 100 read/50 write request units per sec initially; tune for transaction tests), not a hard spend cap. No scans, no runaway batch jobs, no required GSI, no aggressive polling.
- S3 max image size enforced in signed upload policy, private keys, short presign TTL; enforce domain upload rate/authorization. Optional feature entirely off until core works.
- CloudWatch 7-day retention, minimal structured logs, basic metrics; avoid paid enhanced observability, trace sampling or expensive repeated Logs Insights queries.
- One AWS region and few stacks. No NAT Gateway, VPC endpoints, load balancers, idle EC2, RDS, EKS, Redis, Bedrock, OpenSearch, WAF add-ons, global tables, paid SMS, custom domain/Route 53 fees, provisioned concurrency or marketplace services unless explicitly approved.
- Amplify Basic or applicable low-cost usage pricing, static site, minimize build count; don't enable SSR or extra preview branches; monitor allowance so the demo doesn't pause.
- Track costs in AWS Billing/Cost Explorer where available; verify credits and expiry; do not assume $100 resets monthly. Billing delays mean review can lag reality.
- Stop nonessential test workloads if unexplained costs appear. Keep user informed; do not proceed with paid plan upgrade or account changes without approval.

### Cleanup after judging

Export non-sensitive demo artifacts and retain only what is necessary per event requirements. Confirm with owner before destructive cleanup. Delete obsolete dev stack (SAM delete with exact stack/region/profile), clean optional S3 objects and artifact buckets if dedicated, remove unused Amplify builds/app if approved, remove intentionally retained tables/logs only after confirming data ownership, and check residual CloudFormation resources, snapshots, billing usage and credits. Do not delete shared/unknown resources.

## 11. Four-day implementation roadmap

| Day (IST) | Backend deliverables | Exit gate |
|---|---|---|
| 1 — 17 Dec | SAM foundation, budget, DynamoDB model, Cognito + role seed, public/identity routes, frontend auth integration, shared validation/errors | Deployed /health and /me; role-scoped test users |
| 2 — 18 Dec | Donation receipts, stock, shelter requests, pure allocation algorithm, preview and atomic confirmation, unit/integration tests | Real pledge→receipt→request→reserved task; no negative stock |
| 3 — 19 Dec | Claims, releases, pickup, arrival, verification, demand change/overcommit, audit, analytics, concurrency and integration tests | Complete verified delivery; duplicate claim race passes |
| 4 — 20 Dec | Security review, real production-origin test, responsive integration, budget/cleanup docs, demo video under official time limit; optional proof only if stable | Stable deployed demo, lint/build/test pass, no unexplained charges, submission ready |

Parallel work by existing team if available: API/infra/auth; transaction/domain logic; frontend integration; testing/demo documentation. Keep one shared contract. Cut S3, public self-registration, advanced analytics, admin UI, detailed maps and notifications first. Never cut concurrency protection, role boundaries or stock/receipt invariants.

### Three-minute demo storyline

- Show a centre receiving 100 blankets and shelters requesting 60 critical, 30 high, 40 normal.
- Preview/confirm allocations (60/30/10), expose shortage 30.
- Show two volunteers racing to claim one task; exactly one assignment, clear conflict response, reservation unchanged.
- Change shelter demand while an active delivery is in transit; show new unmet need or overcommit, protected delivery and replan unclaimed reservations.
- Centre pickup, volunteer arrival, shelter receipt verification; stock and verified fulfillment update.
- Briefly explain AWS-native architecture, transactions and actual budget/monitoring with measured or clearly illustrative figures.

## 12. Backend acceptance checklist

- [ ] Official event constraints reviewed, development within permitted window.
- [ ] Account, credit eligibility/expiry and Mumbai pricing confirmed; budget alerts and limits configured.
- [ ] SAM reproducible and reviewed; native Lambda/HTTP API, no EC2/Express or unapproved paid services.
- [ ] Node/TypeScript build, lint, unit and integration tests pass; lockfile committed.
- [ ] Cognito access token validated; active profile and ownership enforced for every private endpoint.
- [ ] Five demo roles initialized without credential disclosure or privilege self-assignment.
- [ ] Pledge and actual receipt clearly separated; receive is idempotent.
- [ ] Inventory conservation and requirement counter invariants tested.
- [ ] Admin preview is read-only; confirmation is conditional and atomic.
- [ ] Real parallel claim test demonstrates exactly one winner and no duplicate stock reduction.
- [ ] Reservation cancellation and claim race handled safely.
- [ ] Changing shelter requirement never silently disrupts assigned/in-transit delivery; overcommit/unallocated demand exposed.
- [ ] Pickup/arrival/shelter verification roles distinct; no double verification.
- [ ] Error messages and RTK Query cache invalidation work; gateway errors normalized.
- [ ] Lists scoped and paginated; no hidden data leakage or misleading aggregate truncation.
- [ ] Optional proof uploads private, size-limited and only if implemented/tested.
- [ ] Audit, log retention, provider metrics and billing visibility reviewed.
- [ ] Production Amplify origin, CORS, SPA fallback and authentication validated.
- [ ] Synthetic demo data marked; no unsupported real-world claims.
- [ ] Cleanup and resource ownership documented; demo kept available as required by organizers.

## 13. Official references

Reviewed relevant event/AWS public documentation on 17 Dec 2026. These are primary references for implementation and cost confirmation; check current versions and actual account configuration on deployment.

| Topic | Official documentation |
|---|---|
| Hackathon and Blanket Run brief | https://www.wemakedevs.org/aws/winter |
| Lambda Node.js runtime/support | https://docs.aws.amazon.com/lambda/latest/dg/lambda-nodejs.html |
| Lambda TypeScript | https://docs.aws.amazon.com/lambda/latest/dg/lambda-typescript.html |
| Lambda pricing | https://aws.amazon.com/lambda/pricing/ |
| API Gateway HTTP API JWT authorizer | https://docs.aws.amazon.com/apigateway/latest/developerguide/http-api-jwt-authorizer.html |
| API Gateway pricing | https://aws.amazon.com/api-gateway/pricing/ |
| DynamoDB transaction API | https://docs.aws.amazon.com/amazondynamodb/latest/APIReference/API_TransactWriteItems.html |
| DynamoDB pricing | https://aws.amazon.com/dynamodb/pricing/ |
| DynamoDB throughput guardrails | https://docs.aws.amazon.com/amazondynamodb/latest/developerguide/on-demand-capacity-mode-max-throughput.html |
| DynamoDB transaction IAM permissions | https://docs.aws.amazon.com/amazondynamodb/latest/developerguide/transaction-apis-iam.html |
| Cognito pricing | https://aws.amazon.com/cognito/pricing/ |
| Cognito FAQ | https://aws.amazon.com/cognito/faqs/ |
| S3 pricing | https://aws.amazon.com/s3/pricing/ |
| CloudWatch pricing | https://aws.amazon.com/cloudwatch/pricing/ |
| AWS SAM local API | https://docs.aws.amazon.com/serverless-application-model/latest/developerguide/using-sam-cli-local-start-api.html |
| SAM JWT authorizer example | https://docs.aws.amazon.com/serverless-application-model/latest/developerguide/serverless-controlling-access-to-apis-oauth2-authorizer.html |
| AWS SAM FAQ | https://aws.amazon.com/serverless/sam/faqs/ |
| Amplify pricing | https://aws.amazon.com/amplify/pricing/ |
| AWS Budgets pricing | https://aws.amazon.com/aws-cost-management/aws-budgets/pricing/ |
| AWS Free Tier | https://aws.amazon.com/free/ |
| AWS credit terms | https://aws.amazon.com/awscredits/ |
| AWS regional cost calculator | https://calculator.aws/ |

## 14. Implementation handoff and decisions

The original backend v1.0 has been reorganized into this version and three companion documents; detailed domain logic and contracts were moved, not discarded. The existing agreed technology choices remain unchanged: Node.js 22 + TypeScript, Lambda + API Gateway HTTP API, Cognito Essentials, DynamoDB on-demand, SAM, CloudWatch, Amplify, Mumbai preference, optional S3 proof. No Express, EC2, ORM or unnecessary paid services.

Architecture owner: SYSTEM_ARCHITECTURE.md. Data/transaction owner: DATABASE_SCHEMA.md. Client contract and RBAC owner: API_SPECIFICATION.md. Backend implementation, deployment and cost owner: this document. All four should be reviewed together before building. Never change a quantity/state contract in isolation.

Modularization also makes explicit the original walk-in origin distinction, common logical fields, request schema and response DTO conventions. These are implementation defaults to confirm with the team, not new mandatory features. Exact package compatibility, AWS account/credit eligibility, regional rates, IAM permissions, actual deployments and all tests remain unverified. Code excerpts are examples, not a completed server. Run real concurrency and role-scope tests; keep the app within the four-day scope and $10 planning target.

## Milestone 12.1 infrastructure and release

Delivery discrepancy review reuses DeliveriesFunction, HTTP API JWT authorization, existing scoped DynamoDB reads/queries and transaction-only writes. Add only POST /deliveries/{id}/resolve-discrepancy and its SAM-generated Lambda invoke permission. Preserve all existing logical IDs, IAM policies, CORS/public OPTIONS, runtime Node.js 22, budgets, throttling and logs. No table/index/function/service is added. Deploy all inventory-aware backend functions before enabling the frontend; the seven-counter invariant makes old backend rollback unsafe after discrepancies are recorded. Details and manual-only deployment/live checks are in DELIVERY_DISCREPANCY_MILESTONE.md.

## Milestone 13 map reads and operators

The documented ADMIN-only GET /organizations is implemented in OperationsFunction. Optional delivery map projections use one bounded strongly consistent BatchGet of organization endpoints after existing role/resource filtering. OperationsFunctionRole and DeliveriesFunctionRole gain only table-scoped BatchGetItem on CAMP#*#ORG. No new service/table/index/function or runtime organization-write grant. Existing IDs, JWT, CORS, writes, budgets and Node.js 22 configuration remain. Backend redeployment is required before frontend publication.

Operator configure-location.ts reuses seed target checks and defaults to dry-run. Explicit campaign/organization/version, displayed proposal and typed apply confirmation precede a conditional coordinates-only update plus immutable OPERATOR audit. Optional Nominatim suggestions require genuine approved public input and one designated workstation/account with lock/cache. No runtime geocoding or public editing endpoint. See [MAPS_LOCATION_MILESTONE.md](MAPS_LOCATION_MILESTONE.md) for exact IAM, validation, provider restrictions and manual commands.
