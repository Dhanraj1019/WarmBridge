# WarmBridge

Humanitarian donation coordination for donors, collection centres, shelters,
volunteers and administrators. React/Vite frontend; Node.js 22 TypeScript Lambda
backend; API Gateway HTTP API, Cognito and a single DynamoDB table defined by SAM.

## Local validation

Use Node.js 22 and the committed lockfiles. Run commands from the indicated folder.

```powershell
# Backend/
npm.cmd ci
npm.cmd run typecheck
npm.cmd run lint
npm.cmd run test
npm.cmd run build
sam validate --lint
sam build --no-cached

# Frontend/
npm.cmd ci
npm.cmd run typecheck
npm.cmd run lint
npm.cmd run test
npm.cmd run build
```

`npm run build` in Backend invokes SAM and exposes the local esbuild executable
through npm's PATH. If direct `sam build --no-cached` cannot find esbuild on Windows,
prepend the existing `Backend/node_modules/.bin` to that shell's PATH. Do not install
an unrelated global esbuild or change application dependency versions for that issue.

Copy `Frontend/.env.example` to a private local environment file and configure the
existing public API URL, Cognito pool ID and browser app-client ID. `VITE_` values
are public build-time configuration. Mapbox is unused and must remain disabled;
no token is required for current functionality. Never put server credentials in
frontend environment variables. See the [frontend history](Frontend/README.md) and
[backend history](Backend/README.md) for prior milestones; their old SAM hello-world
instructions describe the retained starter example, not the current application.

## Deployment review

The existing environment is `warmbridge-dev` in `ap-south-1`, table
`warmbridge-dev-data`, campaign `winter-demo-2026`. Reuse it. The owner handles all
deployments. Do not recreate Cognito, migrate DynamoDB or create another Amplify app.

The SAM `ApiAllowedOrigins` parameter has a development-only localhost default.
Production must explicitly supply the owner's verified HTTPS origin. The previously
documented Amplify hostname has not been verified as an owned hosting target.
Review existing stack parameter overrides because CloudFormation may retain previous
values. This source change has no effect until the owner deploys it.

The root `amplify.yml` prepares an existing Amplify Hosting app with app root
`Frontend` (`AMPLIFY_MONOREPO_APP_ROOT=Frontend`) and build working directory `/`.
It installs both independent lockfiles, typechecks the frontend and builds to
`Frontend/dist`, using Node.js 22.18+ and an npm cache. Full checkout and Backend
dependencies are required: frontend code imports shared types and analytics schemas.
Only the three existing public API/Cognito variables are needed; remove the unused
Mapbox variable from hosting. `customHttp.yml` prepares security headers and a
report-only CSP. The SPA rule and deployment commands are in the
[fix report](docs/FINAL_PRE_DEPLOYMENT_FIX_REPORT.md). Merge the rule after existing
specific redirects; it excludes static assets. No live hosting configuration is implied.

Lifecycle actions and scoped-revision rollout remain disabled pending their separate
approved bootstrap. Mapbox geocoding, permanent storage and dashboard visualization
remain deferred. Do not enable flags as part of routine deployment.

See [the final audit](docs/FINAL_PRE_HACKATHON_AUDIT.md),
[baseline](docs/final-audit/BASELINE.md),
[architecture](docs/SYSTEM_ARCHITECTURE.md),
[API specification](docs/API_SPECIFICATION.md) and
[database invariants](docs/DATABASE_SCHEMA.md) before release.
