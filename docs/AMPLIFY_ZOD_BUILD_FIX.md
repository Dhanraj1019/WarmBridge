# WarmBridge: Amplify Zod build fix

Date: 2026-12-20 (Asia/Calcutta). Scope: repository preparation and local verification only. The owner deleted the previous Amplify app and will create/configure the replacement manually. No AWS resources were created or changed.

## Root cause

The failed build installed only Frontend dependencies, then compiled Frontend. `Frontend/src/features/analytics/api.ts` imports the runtime schema from `Backend/src/schemas/analytics.ts`. That file imports Zod. Module resolution starts from the importing Backend file and searches ancestor dependency directories; it does not search the sibling `Frontend/node_modules` directory. Thus Frontend's Zod installation cannot satisfy the Backend file's import. The reported initial TS2307 is the primary failure; the other Analytics typing errors follow missing schema type information. They are not a reason to change Analytics calculations or weaken its types.

Both package manifests already declare `zod: ^4.6.7`, and both version-3 lockfiles resolve 4.6.7. Neither project uses npm workspaces or lockfile links. The project directories are ordinary directories, not symlinks; there is no root package.json or project npm configuration that hoists these dependencies. Frontend uses TypeScript bundler module resolution. The fix is to install both existing projects before checking/building Frontend, from the working directory assumed by the command.

The supplied failed job log shows `npm ci` then `npm run build`, rather than the root YAML's prefixed installs. The current master commit `b391b4e` already contained that YAML. The earlier job's exact effective Console configuration was not accessible, so its selection mechanism remains unproven. The described Root directory / Install command / Build command / Output directory fields match the newer Amplify interface; that is a likely explanation for YAML not taking effect, not a confirmed identification of the now-deleted app. See the workflow-specific instructions below.

## Changes and dependency structure

- `amplify.yml`: preserve both independent installs and root-relative build paths; add `npm --prefix Backend ls zod` before compilation so remote logs verify the prerequisite explicitly.
- `Frontend/package.json`: add the separate `validate:release-env` command. `build` remains `tsc -b && vite build`; `typecheck` remains independent of production environment validation.
- `.gitignore`: ignore `.npm/`; keep generated docs ignored at every project depth, with exceptions for the requested reports. Environment-file ignore rules are preserved.
- `docs/AMPLIFY_ZOD_BUILD_FIX.md`: this report.

No dependencies, lockfiles, shared schemas, Analytics source, API contracts, allocation logic, AWS templates, or environment files were modified. Both clean installs and subsequent compilation succeeded, so shared-package restructuring is unnecessary. There are two existing physical Zod installations, one for each independent project; no arbitrary root copy, alias, extra dependency, or alternate package manager was added. This does not assert that the bundler emits only one Zod instance.

At the start of resumed verification, the owner had restored 20 files under Backend/tests as untracked changes and restored Frontend/docs artifacts. These were preserved, not created or edited by this fix. Earlier Git inspection established that commit `55b407f` deleted the 20 Backend test files. That explains the previous run's missing-tests result; the restored suite is now included in verification. No branch switch, reset, commit, or push was performed.

## Final Amplify Hosting build specification

```yaml
version: 1
applications:
  - appRoot: Frontend
    frontend:
      buildPath: /
      phases:
        preBuild:
          commands:
            - nvm use 22
            # Shared contracts resolve their own package dependencies from Backend.
            - npm --prefix Backend ci --ignore-scripts --cache .npm --prefer-offline
            - npm --prefix Frontend ci --cache .npm --prefer-offline
            - npm --prefix Backend ls zod
            - node Frontend/scripts/validate-release-env.mjs
            - npm --prefix Frontend run typecheck
        build:
          commands:
            - npm --prefix Frontend run build
      artifacts:
        baseDirectory: Frontend/dist
        files:
          - '**/*'
      cache:
        paths:
          - .npm/**/*
```

The YAML was parsed locally and its paths checked. AWS documents `appRoot` matching `AMPLIFY_MONOREPO_APP_ROOT`, `buildPath: /` selecting the repository root, and artifact paths relative to the build path: [Amplify Hosting monorepos](https://docs.aws.amazon.com/amplify/hosting/userguide/monorepo-configuration.html). This validates the specification's intended workflow; it does not show a remote app consumed it.

Backend has no project installation lifecycle script. Ignoring dependency scripts is sufficient for Frontend's schema/Zod dependency installation and is retained as requested. Backend's esbuild installation/build behavior is checked separately by the backend/SAM commands; ignoring scripts is not the reason Zod resolution is fixed.

## Release environment

Required public production names:

- `VITE_API_BASE_URL`: the existing correct HTTPS API base URL.
- `VITE_COGNITO_USER_POOL_ID`: the existing pool ID.
- `VITE_COGNITO_USER_POOL_CLIENT_ID`: the existing public client ID.

`VITE_MAPBOX_ACCESS_TOKEN` is neither required nor referenced by the application's environment module. The release validator rejects it when populated because it is unused. Remove it from hosting configuration; do not add backend secrets to any VITE-prefixed variable.

Run release validation explicitly with `npm --prefix Frontend run validate:release-env` from the root, or `npm run validate:release-env` from Frontend. The validator checks the process environment; it does not automatically load `.env.local`. Amplify must provide production variables to the build process. Local Vite builds may read existing local environment files; a successful compilation does not establish that a production API/Cognito configuration is present or points to the correct live resources.

The user's `.env.local` is preserved. Local validation checks missing public variables separately from actual local variables, and models removal of the unused token through a child-process-only override. No actual environment values are printed. Plain typecheck/build commands remain independent of the explicit release gate.

## Verification results

Tooling: Windows PowerShell, Node v22.18.0, npm 11.12.1, AWS SAM CLI 1.175.0. Installs use the existing npm cache for downloads but recreate node_modules with npm ci; they do not rely on previously installed packages. Log files and the local verification helper are ignored under docs.

| Check | Result |
| --- | --- |
| Clean Backend npm ci --ignore-scripts | PASS; 168 installed packages; zero audit vulnerabilities reported |
| Clean Frontend npm ci | PASS after resolving a Windows file lock; 364 installed packages; zero audit vulnerabilities reported |
| Backend npm ls zod | PASS; 4.6.7 |
| Frontend npm ls zod | PASS; 4.6.7, existing downstream consumers deduped within Frontend |
| Both projects npm ls --depth=0 | PASS; no missing/invalid declared dependencies reported |
| Schema-anchored Node resolution | PASS; Backend/node_modules/zod/index.cjs |
| Schema-anchored TypeScript resolution | PASS; Backend/node_modules/zod/index.d.cts |
| Frontend-only resolution simulation | Fails to resolve as expected; proves the sibling Frontend install is insufficient |
| Frontend typecheck | PASS; application, node, and test TypeScript configurations |
| Frontend production build | PASS; TypeScript and Vite build, with the existing >500 kB chunk-size warning |
| Frontend lint | PASS |
| Frontend tests | PASS; 25 files, 619 tests, 181.29 seconds; requested baseline preserved |
| Backend typecheck | PASS |
| Backend lint | PASS |
| Backend tests | PASS; 17 files, 901 tests, 15.24 seconds; requested baseline preserved |
| SAM validate --lint --region ap-south-1 | PASS |
| Backend npm run build | PASS; SAM build |
| SAM build --no-cached | PASS; Backend/.aws-sam/build and generated template available |
| Explicit release validation with public variables absent | Expected FAIL; required variable names reported without values |
| Explicit release validation using unchanged local environment | Expected FAIL; unused VITE_MAPBOX_ACCESS_TOKEN is populated |
| Explicit release validation with only unused token cleared in child environment | PASS; local API/Cognito settings retained, environment file unchanged |
| Production output inspection | PASS for the checks described below |

The TypeScript simulation uses the real filesystem with only Backend/node_modules hidden from the resolver host; it does not rename/delete dependency folders. With the real host, the exact same Zod import resolves. Node createRequire is anchored at Backend/src/schemas/analytics.ts, so this verifies the importing schema's resolution context rather than resolution from a shell's working directory. No fresh Backend install with scripts enabled intervened between the successful Backend --ignore-scripts install and Frontend typechecking; the intended schema-install approach was verified directly.

From the Frontend working directory, `npm --prefix ../Backend prefix` returned the actual WarmBridge/Backend directory. This verifies the sibling-relative prefix used in the alternative Console commands below. Frontend typechecking includes the cross-project schemas/types and Analytics imports; the full test suite checks their existing behavior rather than replacing contracts.

Both SAM builds ran with Backend/node_modules/.bin prepended to the process PATH for Windows esbuild discovery, and SAM telemetry disabled. No normal Backend reinstall was required after its --ignore-scripts install. SAM's printed suggestions to deploy or sync were not executed.

The Frontend test suite includes Analytics charts/export behavior, authentication/registration, the public homepage, admin/centre/donor/shelter/volunteer workspaces, manager organization/management flows, volunteer navigation, allocations, donations, receipts, deliveries, requirements, lifecycle, locations, and routing. No assertions were weakened or tests deleted. These are local Vitest/JSDOM checks rather than deployed browser smoke tests.

Frontend/dist contains 75 production files. All `/assets/` references in index.html resolve to generated files. Emitted text files contain neither the actual local Mapbox token nor matches for the checked Mapbox-token, private-key, and AWS access-key patterns. This is a bounded scan of available values/patterns, not an assertion that every possible secret has been excluded. No backend secrets were introduced into Vite configuration. The build emits the existing large-chunk warning; it does not fail compilation.

Reproducible evidence is in ignored local files under docs: zod-backend-clean-install.log, zod-frontend-clean-install.log, zod-frontend-typecheck.log, zod-frontend-build.log, zod-frontend-lint.log, zod-frontend-test.log, zod-backend-typecheck.log, zod-backend-lint.log, zod-backend-test.log, zod-backend-build.log, zod-sam-validate.log, zod-sam-build.log, and zod-frontend-results.json. The previous interrupted clean-install attempt is not represented as a successful run; the successful Frontend installation followed the scoped dev-server restart.

## Manual creation and configuration: Amplify Hosting with Node 22

These are instructions for the owner to execute after review. The agent has not created an app or deployed anything.

1. Open **Amplify Hosting**, the workflow supporting repository-root `amplify.yml`, in the intended AWS account/region. Start the frontend hosting app setup, select GitHub, and select `Dhanraj1019/WarmBridge`. Authorize the repository connection through the Console if required. Do not select a backend-creation workflow.
2. Select production branch `master`. After approved local changes are manually committed/pushed, verify that the selected revision includes the final root YAML and Frontend script change. Do not build an older revision and assume it contains new settings.
3. Mark/configure this repository as a monorepo and set application root exactly `Frontend`. Ensure the full repository is checked out because Frontend imports Backend source files. Verify `AMPLIFY_MONOREPO_APP_ROOT=Frontend`, including any production-branch overrides.
4. Review the build settings and ensure the root YAML above is selected. Keep `buildPath: /` and artifacts `baseDirectory: Frontend/dist`. Do not replace this with a Frontend-only `npm ci`. The configured app root does not change the YAML's root build path.
5. Use a build image with Node 22 available. The `nvm use 22` command must select Node 22.18.0 or newer in the 22.x line, as required for the TypeScript-importing release validator. Inspect the remote runtime version; the local Node version is not evidence of the remote image.
6. Set the three existing public API/Cognito variables above; preserve their intended values and remove the unused Mapbox variable. For this Hosting workflow, preserve the monorepo variable from step 3. No Cognito, API Gateway, DynamoDB, or backend CORS change is needed for the dependency fix.
7. Configure SPA deep-link handling under **Hosting → Rewrites and redirects**. Use AWS's asset-excluding SPA rule below, targeting `/index.html` with status `200`. Preserve any separately required existing domain/security rules.

```json
[
  {
    "source": "</^[^.]+$|\\.(?!(css|gif|ico|jpg|js|png|txt|svg|woff|woff2|ttf|map|json|webp)$)([^.]+$)/>",
    "target": "/index.html",
    "status": "200",
    "condition": null
  }
]
```

Source: [AWS SPA rewrite example](https://docs.aws.amazon.com/amplify/hosting/userguide/redirect-rewrite-examples.html). This prevents client routes from returning 404 on reload while preserving real static assets.

8. Manually start the frontend deployment after approval. Verify the log shows both installs, Backend Zod 4.6.7, release validation, Frontend typecheck and production build, then artifact collection from Frontend/dist. Confirm public homepage, login, Analytics, all role workspaces, manager organization overview, volunteer navigation, and a deep-link reload on the deployed site. Local checks do not replace these remote checks.

## If choosing the newer Amplify / Gen 3 interface instead

Do not assume amplify.yml controls this product. AWS distinguishes its Console commands/amplify.jsonc configuration from Amplify Hosting's YAML and documents a managed Node 24 runtime: [workflow comparison](https://docs.aws.amazon.com/amplify/latest/userguide/amplify-gen3-vs-amplify-hosting.html). If Node 22 is a requirement, use the Hosting workflow above. Do not claim this Windows/Node 22 verification proves Node 24 compatibility.

In the owner-created app's **Settings → Build settings → Source configuration**, select the same GitHub repository and master branch. With Root directory `Frontend`, each command below starts in Frontend:

Install command:

```sh
npm --prefix ../Backend ci --ignore-scripts --cache ../.npm --prefer-offline && npm ci --cache ../.npm --prefer-offline && npm --prefix ../Backend ls zod
```

Build command:

```sh
npm run validate:release-env && npm run typecheck && npm run build
```

Set Output directory to `dist`, relative to Frontend. Its physical repository path is Frontend/dist. Do not enter Frontend/dist in a field already relative to Frontend, and do not copy these `../Backend` commands into a repository-root build. The sibling Backend checkout must be available. Verify its existence before installing; a missing checkout is not fixed by adding arbitrary dependencies.

The newer workflow's root setting replaces the older monorepo variable; `AMPLIFY_MONOREPO_APP_ROOT` does not make it consume amplify.yml. Keep the three public production variables in the intended environment and omit the unused Mapbox token. If using amplify.jsonc, its deploy settings can override Console commands. Set top-level `"spa_fallback": "/index.html"` there for browser routing, rather than rewriting every asset request. No amplify.jsonc was added by this task because the intended verified build specification is the Node 22 Hosting YAML.

Sources: [Console build settings](https://docs.aws.amazon.com/amplify/latest/userguide/build-settings.html), [Gen 3 configuration](https://docs.aws.amazon.com/amplify/latest/userguide/yml-specification-syntax.html), [Gen 3 SPA fallback](https://docs.aws.amazon.com/amplify/latest/userguide/redirects.html).

## Remaining limits

This is native Windows verification, not execution inside Amplify's Linux build image. A locked Vite native CSS dependency initially blocked clean installation; that is a Windows dev-process lock, not a Zod dependency-layout failure. The identified Vite server was stopped for installation and restarted successfully at http://localhost:5173/ afterward. A cached npm download still qualifies as a clean install: npm ci recreates the dependency tree from the lockfile, including TypeScript's node_modules-based incremental files.

Remote job selection, actual environment values, AWS resource correctness, remote Node behavior, deployment success, and post-deployment browser smoke tests remain owner responsibilities. No remote deployment success is claimed. Stop after local checks and report review; no commit, push, branch switch, reset, SAM deploy, or cloud writes.
