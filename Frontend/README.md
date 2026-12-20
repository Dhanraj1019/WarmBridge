# WarmBridge frontend

Current release configuration is in the root `amplify.yml`, `customHttp.yml` and
[final correction report](../docs/FINAL_PRE_DEPLOYMENT_FIX_REPORT.md). Keep the full
repository checkout and install both package lockfiles for shared backend schemas.
Hosting requires Node.js 22.18+, the three existing public API/Cognito variables and
`AMPLIFY_MONOREPO_APP_ROOT=Frontend`. Do not configure an unused Mapbox token.

## Milestone 12: delivery workspaces

Volunteer tasks/history, centre pickup, shelter physical verification and authorized
delivery timelines use the existing dashboard and RTK Query API. See
[the milestone report](../docs/DELIVERY_LIFECYCLE_MILESTONE.md) and
[responsive evidence](docs/deliveries/responsive-checks.json). No deployment performed.

## Milestone 11: admin allocations

`/admin/allocations` provides bounded supply/demand, deterministic preview, individual
review/confirmation, actual delivery history and cancellation with explicit replanning.
See the [milestone report](../docs/ALLOCATION_MATCHING_MILESTONE.md) and
[responsive evidence](docs/allocations/responsive-checks.json). No deployment performed.

## Milestone 10: shelter requirements

Shelter requirement forms/history/details, withdrawal/reopening, commitment previews
and admin read-only views use the existing shell and RTK Query service. See
[the milestone report](../docs/SHELTER_REQUIREMENTS_MILESTONE.md) and
[responsive evidence](docs/requirements/responsive-checks.json). No deployment was performed.

## Collection centre workspace and inventory

Centre receipt/review, walk-in recording, inventory, admin read-only inventory and
donor cancellation/history are implemented in the existing dashboard and API slice.
See the [milestone report](../docs/CENTRE_RECEIPT_MILESTONE.md) for routes, validation,
retry behavior, file manifest and owner-run verification. Responsive evidence is in
[docs/receipts](docs/receipts/responsive-checks.json). No deployment was performed.

The earlier milestone sections below are retained as implementation history.

## Collection centres and donation pledges

This milestone reuses the existing navigation, winter theme, logo, shared UI,
Motion entrance and single RTK Query API. No dependencies or authentication
configuration changed. The existing role overview/profile pages remain.

- Public `/collection-centres` and donor `/donor/collection-centres`: real API
  data, honest synthetic-location labels, optional supplied coordinates, loading,
  empty, error/retry and cursor navigation. No map library or invented locations.
- `/donor/donate`: React Hook Form/Zod fields for centre, category, whole quantity
  1–1000 and NEW/GOOD condition; review before submit; one UUID/key and frozen
  payload per confirmed action. Pending submission is disabled. Uncertain retries
  retain the same key/body; editing after uncertainty requires an explicit warning
  and another review. No success appears before a committed API response.
- Confirmation shows the returned reference, PLEDGED/awaiting-drop-off status,
  selected public centre and packing/drop-off guidance. It does not claim receipt,
  delivery or inventory availability. Synthetic addresses require coordinator
  confirmation of a real location.
- `/donor/donations`: authenticated history, actual pledged/received quantities,
  centre, category, condition, status and IST date; category/status filters,
  page size, retry/refresh and previous/next cursors, including filtered-empty pages.
- `/donor/donations/:id`: authorized detail and drop-off guidance for PLEDGED only.
  Other roles have no donor UI access; backend independently enforces every scope.

Files added: `src/features/donations/contracts.ts`, `api.ts`, `DonationSummary.tsx`,
`src/pages/{CollectionCentresPage,DonationFormPage,DonationsPage,DonationDetailPage}.tsx`,
`src/components/ui/Select.tsx`, `tests/donations.test.tsx` and `docs/donations/`.
Modified: `src/app/router.tsx`, `src/layouts/DashboardLayout.tsx`,
`src/services/api.ts` (cache tag) and this README. Wire types and category/unit
constants are shared from dependency-free `Backend/src/types/donations.ts`;
build the frontend with the repository layout intact. Browser form/response
validation remains at the client boundary; authoritative checks are server-side.

Feature endpoints inject into the existing API. Public directory requests carry
no token. Protected requests reuse fresh access-token handling, 401/403 behavior,
session epochs and logout/account-switch cache reset. Successful pledge creation
invalidates donation list/detail tags. There are no optimistic stock updates,
additional API slices, manual token persistence or protected PWA caches. No service
worker was introduced. Form retry state is memory-only: after refreshing/leaving
an uncertain attempt, check history before making another pledge.

Local checks: typecheck, ESLint, **73 tests** (15 new plus the existing 58),
production build and diff check. New tests mock all HTTP/auth operations and
cover directory states, strict form input, review/commit, duplicate prevention,
key/body reuse after a lost response, separately reviewed changes, confirmation,
history/detail, cursor continuation and cache invalidation/reset. The existing
non-blocking Vite large-chunk warning remains.

Chrome rendered six actual React states captured from these mocks with production
CSS at 320, 375, 768, 1024 and 1440px: 30 layouts passed overflow, image, labeled
control size and desktop sidebar checks. All network was blocked. These are
layout checks, not live AWS or browser-auth integration tests:
[measured results](docs/donations/responsive-checks.json),
[desktop form](docs/donations/form-1440.png),
[mobile confirmation](docs/donations/confirmation-320.png).

See the [backend milestone report](../Backend/README.md#collection-centres-and-donation-pledges-milestone)
for endpoint/record contracts, transactions, IAM, full file manifest, deployment
command and owner-run live verification. Deploy the reviewed backend before
testing real pledges through this UI. No live records were created or changed by
the agent. Physical receipt, cancellation and inventory management remain outside
this milestone.

Custom Cognito login, public donor signup/email verification, session management,
protected `/me` integration and five role workspaces.

## Donor registration

Public `/signup` creates only DONOR accounts. Full name and email are validated;
password/confirmation follow the existing Cognito policy: 12–256 characters,
uppercase, lowercase, number and supported symbol, with no leading/trailing space.
Existing login keeps required-password validation without creation complexity rules.

The new AuthLayout extracts the existing split-screen design unchanged. Signup,
verification and login reuse Brand, native shared UI primitives, Inter, Tailwind
semantic tokens, Lucide and the existing reduced-motion-aware entrance. No new
dependencies, Cognito pools, Amplify backend, hosted UI or environment variables
were introduced. There is still no generated shadcn component set to initialize
or duplicate.

- Signup uses Amplify `signUp` with standard `email` and `name` attributes only,
  with automatic sign-in disabled. No role, campaign, organization or active flag
  is sent. Pending confirmation navigates to `/verify-email` without authentication.
- Verification uses `confirmSignUp`, shows a masked email hint, and returns to the
  existing `/login` only when confirmation completes. `resendSignUpCode` runs only
  on request, with a 60-second UX cooldown. This client cooldown is not server-side
  abuse protection and can be bypassed; Cognito quotas remain authoritative.
- Only the non-secret email and send time are passed in navigation state, never
  passwords or codes. Direct/refreshed verification also accepts the email again
  if navigation state is unavailable. No custom local/session-storage persistence
  was added. Passwords and confirmation codes are cleared after API attempts.
- Invalid/expired codes, already-confirmed/unavailable accounts, network failures,
  delivery limits and trigger failures have safe messages with no raw AWS details.
  Signup quota errors acknowledge that an unconfirmed account may already exist.
  Incomplete login confirmation redirects here without sending a code automatically.
- Confirmation failure can leave a confirmed Cognito account without a database
  profile. The UI offers sign-in/support; existing `/me` profile validation and
  guards still fail closed. Only the restricted operator recovery documented in
  the backend can create a missing DONOR profile.
- Existing authenticated users are redirected from registration routes to their
  current role workspace. No public volunteer or privileged registration, editing,
  password recovery link or business workflow was added.

Backend deployment and `name` write permission must be applied before live signup
can work. See the [backend implementation, deployment and verification report](../Backend/README.md#public-donor-registration-milestone)
and [restricted recovery runbook](../Backend/scripts/README.md#confirmed-donor-recovery).
The agent did not deploy, create real users, send verification emails, or request
credentials. AWS credentials were unavailable for live configuration inspection.

Local verification: `npm.cmd run typecheck`, `npm.cmd run lint`,
`npm.cmd run test`, `npm.cmd run build` and `git diff --check`.
All passed, including **58 tests**. Vite retains a non-blocking chunk-size warning:
the main bundle is approximately 693 kB (216 kB gzip). No dependencies were added
or upgraded for this milestone.

Registration mocks cover validation, policy length/confirmation, successful and
pending signup, code confirmation, invalid/expired codes, resend/cooldown,
network/service/trigger failures, incomplete login confirmation and the full
signup → confirmation → login → access-token /me → donor redirect. The original
34 authentication/role regression tests remain; the old test prohibiting a signup
link now checks only that password recovery is absent.

Headless Chrome rendered login, signup and verification at 320, 375, 768, 1024 and
1440px. All 15 layouts had intact images, labeled inputs at least 44px tall,
no horizontal overflow and no form/footer overlap; empty-form validation also
passed on all three pages. AWS requests were blocked and no valid signup/code
was submitted. [Measured results](docs/registration/responsive-checks.json),
[desktop signup](docs/registration/signup-1440.png),
[mobile signup](docs/registration/signup-320.png),
[mobile verification](docs/registration/verify-email-375.png).

After a reviewed backend deployment, the owner should use an email they control,
enter a private password only in the browser, verify the actual code, sign in and
check `/donor` and GET /me. Confirm DONOR, active campaign scope and no organization,
then test refresh/logout and the five existing demo accounts. Mocked tests do not
prove actual email delivery, Cognito trigger timing, IAM or deployed behavior.

## Local setup

Use the existing dependencies, or run `npm.cmd ci` from `Frontend/`.
The three Vite values below are public configuration, never credentials.

From a terminal with credentials for the existing development stack:

```powershell
aws cloudformation describe-stacks --stack-name warmbridge-dev --region ap-south-1 --query "Stacks[0].Outputs[?OutputKey=='ApiBaseUrl' || OutputKey=='UserPoolId' || OutputKey=='UserPoolClientId'].[OutputKey,OutputValue]" --output table
```

Copy `.env.example` to `.env.local` only if `.env.local` does not already exist.
Preserve the existing API URL and fill in the pool and client values using the
matching stack outputs:

```dotenv
VITE_API_BASE_URL=<ApiBaseUrl output>
VITE_COGNITO_USER_POOL_ID=<UserPoolId output>
VITE_COGNITO_USER_POOL_CLIENT_ID=<UserPoolClientId output>
```

`.env.local` is already ignored by Git. Never put passwords, AWS keys, client
secrets or JWTs in Vite variables; they are compiled into public browser assets.
Invalid or missing configuration displays a setup message and prevents auth
initialization. Restart Vite after editing configuration.

From the repository root:

```powershell
cd Frontend
npm.cmd run dev -- --host 127.0.0.1
```

Open the URL printed by Vite and visit `/login`. The API's existing CORS allowlist
must allow that origin. No backend or CORS settings were changed here.
For a future production host, serve `index.html` for client-side routes.

## Authentication and API behavior

- `src/lib/env.ts` validates configuration; `src/lib/amplify.ts` configures the
  existing public Cognito client. Password login uses `USER_SRP_AUTH`.
- Login uses React Hook Form and Zod to validate email and a required password
  without password creation rules. Incomplete signup confirmation redirects to
  verification; other Cognito challenges stop with an explanatory message.
  Password recovery and other challenge completion remain outside this milestone.
- `src/features/auth/session.ts` coordinates sign-in, restoration, sign-out and
  cross-tab/focus checks. Access requires a successful, valid, active `/me` response.
  The SDK owns credential persistence and refresh. Redux holds only non-secret
  session metadata and the backend profile; credentials are never action payloads.
- The existing Redux store and RTK Query API are reused. Protected requests retrieve
  the current **access token**, never the ID token. A 401 triggers at most one forced
  refresh/retry; repeated 401 clears access. A 403, malformed/inactive profile or
  profile/subject mismatch blocks access without refresh. Network and server
  failures offer retry without pretending the password was wrong.
- Logout and account changes invalidate a session generation and reset RTK Query
  data. Late responses cannot restore a previous account. Sign-out failures block
  further access until sign-out is retried. HTTP metadata carrying bearer headers
  is excluded from Redux actions. No tokens or passwords are logged.
- `/health` stays public. `/me` is typed and runtime-validated against the existing
  backend DTO. Role, campaign and organization come from that profile. Frontend
  guards control navigation; backend authorization remains authoritative.
- Requests use `cache: no-store`; `/me` has no unused cache lifetime. No PWA service
  worker is configured or registered. Any later PWA implementation must exclude
  authenticated API responses from caching.

## Routes and interface

| Role            | Overview     | Profile              |
| --------------- | ------------ | -------------------- |
| DONOR           | `/donor`     | `/donor/profile`     |
| CENTRE_MANAGER  | `/centre`    | `/centre/profile`    |
| SHELTER_MANAGER | `/shelter`   | `/shelter/profile`   |
| VOLUNTEER       | `/volunteer` | `/volunteer/profile` |
| ADMIN           | `/admin`     | `/admin/profile`     |

`/` and successful `/login` redirect to the authenticated role's overview.
Unauthenticated protected navigation redirects to `/login`; cross-role or unknown
authenticated routes display access denied. Restoration hides protected content.
Each workspace has functional Overview, My profile and Sign out navigation, actual
profile data, a desktop sidebar and expandable mobile navigation. No statistics or
future business actions are fabricated.

The responsive interface uses the approved navy, amber, glacier, white and frost
palette, locally served Inter, visible keyboard focus, labeled fields, error
announcements and the unchanged approved `logo/full_logo.png` copied into
`src/assets/full_logo.png`.

## Validation

Run from `Frontend/`:

```powershell
npm.cmd run typecheck
npm.cmd run lint
npm.cmd run test
npm.cmd run build
git diff --check
```

`tests/auth.test.tsx` mocks Amplify and HTTP; synthetic public configuration is
supplied by `vitest.config.ts`. Tests cover access versus ID tokens, public health,
restoration, bounded refresh, profile failures, error states, cache clearing,
stale responses, account switching, five role redirects, forbidden navigation,
logout/browser back, form labels, keyboard interaction and environment validation.
They neither contact AWS nor use actual demo passwords.

Milestone results: typecheck, lint, all 34 mocked tests, production build and
`git diff --check` passed. Headless Chrome verified the real login render at 1440,
768, 375 and 320px widths, with no horizontal overflow, a loaded logo, validation
that focuses the email field, and a working password toggle. Authenticated shells
and role navigation are covered by mocked tests; live account checks remain manual.
Vite reported a non-blocking 617 kB JavaScript chunk warning (191 kB gzip).

## Changed files

Modified: `README.md`, `index.html`, `package.json`, `src/App.tsx`,
`src/app/router.tsx`, `src/app/store.ts`, `src/index.css`, `src/main.tsx` and
`src/services/api.ts`.

Created:

- `.env.example`, `tsconfig.test.json`, `vitest.config.ts`.
- `src/app/hooks.ts`, `src/assets/full_logo.png`.
- `src/components/shared/Brand.tsx`, `src/components/ui/Button.tsx`.
- `src/lib/env.ts`, `src/lib/amplify.ts`.
- `src/features/auth/profile.ts`, `sessionSlice.ts`, `session.ts`,
  `SessionStatus.tsx` and `guards.tsx`.
- `src/layouts/DashboardLayout.tsx`.
- `src/pages/LoginPage.tsx`, `DashboardPage.tsx` and `AccessDeniedPage.tsx`.
- `tests/setup.ts`, `tests/auth.test.tsx`.

## Manual verification with provisioned accounts

Enter the passwords you already provisioned **only in the local browser**.
Do not paste passwords or tokens into chat, terminal history or bug reports.
Account identifiers match the existing provisioning script:

| Sign-in email                      | Expected role/path          | Organization |
| ---------------------------------- | --------------------------- | ------------ |
| `donor@warmbridge.example.com`     | DONOR, `/donor`             | Omitted      |
| `centre@warmbridge.example.com`    | CENTRE_MANAGER, `/centre`   | `centre-a`   |
| `shelter@warmbridge.example.com`   | SHELTER_MANAGER, `/shelter` | `shelter-a`  |
| `volunteer@warmbridge.example.com` | VOLUNTEER, `/volunteer`     | Omitted      |
| `admin@warmbridge.example.com`     | ADMIN, `/admin`             | Omitted      |

1. Load `/login` without a session. Tab through email, password, visibility toggle
   and Sign in. Submit empty/invalid values and confirm labeled inline errors.
2. Try an incorrect password once; expect a friendly error with no service details.
   Sign in with each account, signing out between accounts. Expect its role path,
   real display name, campaign and organization above where applicable.
3. In browser developer tools, confirm `/me` succeeds after Cognito sign-in and uses
   an access token, without copying or sharing the token. Confirm `/health` needs
   no Authorization header. No protected page should appear before `/me` completes.
4. Refresh an authenticated role URL; expect restoration through `/me`.
   Visit another role's path directly; expect access denied and a link back to the
   current workspace. Verify My profile and Overview links.
5. Sign out, then use browser Back and revisit the role URL. Protected content and
   profile cache must remain absent. Sign in with a different account and confirm
   the previous account never reappears. Repeat sign-out in a second tab and return
   to the first tab to verify it rechecks the session.
6. Use browser offline mode or block `/me` to check the retry screen; restore the
   connection and retry. Missing/inactive profiles, 401 expiry, 403 and server
   failures are covered by mocks; use local response interception for manual checks
   rather than changing deployed profiles or Cognito configuration.
7. Check login and each shell at 1440px, 768px, 375px and 320px widths, keyboard-only
   navigation, password visibility and mobile menu expansion. Expect no horizontal
   overflow or hidden controls in the tab order.

## Specification and verification limits

The authentication milestone reviewed `FRONTEND_TECH_STACK.md`,
`API_SPECIFICATION.md`, `BACKEND_TECH_STACK.md`, `SYSTEM_ARCHITECTURE.md` and
`DATABASE_SCHEMA.md`. The UI guidelines were unavailable then; both frontend
specifications are now present and were read completely for the UI refactor below.
The operator has since confirmed successful sign-in with all five accounts.
The UI refactor does not change environment configuration or repeat live password
authentication. Mocked tests and component screenshots do not claim live AWS checks.

## UI refactoring milestone

This is a presentation-only change. Authentication/session logic, Amplify setup,
Redux behavior, API handling, route contracts and permissions, backend files,
environment files and dependency versions remain unchanged. SHA-256 comparisons
confirmed the protected source files and existing tests match their pre-refactor
versions. `SessionStatus.tsx` changes only its presentation; its state decisions and
retry/sign-out actions are preserved. Nothing was deployed, committed or pushed.

### Initial audit

- `src/index.css` had 734 lines of component/page selectors and overlapping
  responsive overrides. Its small Tailwind theme map omitted card, muted, input,
  focus and semantic status utilities.
- Sidebar width was 250px, the desktop content header was at least 72px, and the
  navigation breakpoint was 850px. Titles, body text, metadata, logo sizes, spacing
  and control heights varied from the approved hierarchy.
- Buttons and access-denied links duplicated visual styles. Inputs, labels,
  cards, avatars, loading and error states lacked shared presentation primitives.
- No authored inline styles were present. The unused Vite stylesheet and starter
  images/SVGs had no imports, dynamic references, route references or test consumers.
- Installed versions: Tailwind and its Vite plugin 4.3.5, Motion 15.0.3, Lucide
  1.94.0. There is no `components.json`, installed shadcn CLI or generated shadcn
  primitive set. The existing native Button was reused; no dependency was added.

### Design system and shared components

`src/index.css` is now 153 lines containing imports, local Inter 400/500/600/700,
shared variables, Tailwind v4 semantic mappings, base/accessibility defaults and
reduced-motion handling. No component or page CSS selectors remain.

All palette, interaction and semantic status tokens match
`docs/WarmBridge_UI_UX_Guidelines.md`, which takes precedence over the differing
status colors in the technology document. shadcn-compatible card, popover, primary,
secondary, muted, accent, destructive, border, input, ring, radius and shadow tokens
are mapped into Tailwind; light mode remains the only theme.

One documented accessibility adjustment: the specified `--input: #8798A6` measures
2.97:1 on white. That token is preserved; the new shared `--control-border` mixes
95% input with 5% foreground for a 3.17:1 boundary. Inputs and secondary buttons
remain 1px bordered. Focus is blue on light surfaces and white on navy navigation.

The existing Button now uses typed shared variants and `cn` (the installed
`clsx`/`tailwind-merge`). Input, Label, Card, Avatar and Separator use native
elements; there were no generated shadcn components to reuse. LoadingIndicator,
FormFeedback, PageHeader and StatePanel unify loading, validation, failure and
permission-denied presentation. No second component framework was introduced.

Layout, spacing, sizing, typography, borders, colors, responsive rules and
interaction states are Tailwind utilities. Remaining custom CSS is limited to
theme variables/mappings, font/base styles, keyboard focus and a reduced-motion
safety net; these are global concerns rather than component-specific styling.
Motion owns its necessary runtime animation styles.

### Visual changes and motion

- Login retains the split navy/white design and existing text, fields, values,
  validation and handlers. It uses a 400px form, compact original logo, restrained
  48/56px story heading, 30/38px desktop and 24/32px mobile form title, 16px mobile
  gutters and naturally flowing footer. Desktop buttons are 40px, mobile buttons
  48px; inputs are 44px desktop and 48px mobile, with 6px control radii.
- All roles share a 240px navy sidebar from 1024px, a 64px content header,
  16/24/32px responsive content padding and a 1600px content limit. Existing
  Overview, My profile and Sign out destinations/actions remain intact.
  Mobile/tablet navigation preserves the existing inline expansion behavior;
  no modal/drawer functionality or new destinations were added.
- Account cards have 8px radii, 16px mobile/24px desktop padding, consistent
  label/value alignment and 16/24px headings. Profile data is unchanged. No
  approved display label for `winter-demo-2026` was found, so the actual ID remains
  visible; organization names were not invented.
- The approved full logo is unchanged and proportional, with a compact white
  backing on navy. The separate `logo/half_logo.png` was inspected and preserved.
- PageEntrance uses the installed Motion React API with a 180ms, 4px entrance on
  login and dashboard/profile content. Lightweight `m` components and lazy
  `domAnimation` features avoid bundling unused drag/layout features into the entry
  chunk. `useReducedMotion` disables the entrance; CSS respects the same preference.
  Inputs and navigation are never blocked while the animation features load.

### Files changed in this UI milestone

Modified:

- `README.md`, `src/index.css`, `src/App.tsx`, `src/main.tsx`.
- `src/components/ui/Button.tsx`, `src/components/shared/Brand.tsx`.
- `src/features/auth/SessionStatus.tsx` (presentation only).
- `src/layouts/DashboardLayout.tsx`.
- `src/pages/LoginPage.tsx`, `DashboardPage.tsx`, `AccessDeniedPage.tsx`.

Created:

- `src/lib/cn.ts`, `src/lib/motionFeatures.ts`.
- `src/components/ui/buttonStyles.ts`, `Input.tsx`, `Label.tsx`, `Card.tsx`,
  `Avatar.tsx`, `Separator.tsx`.
- `src/components/shared/LoadingIndicator.tsx`, `FormFeedback.tsx`,
  `PageHeader.tsx`, `PageEntrance.tsx`, `StatePanel.tsx`.
- `docs/ui-review/`: before/after screenshots and measured visual/accessibility
  check results. Authenticated screenshots use the existing regression test DOMs.

Removed after reference checks:

- `src/App.css`: unused Vite demo selectors.
- `src/assets/hero.png`, `react.svg`, `vite.svg`: unused starter visuals.
- `public/icons.svg`, `public/favicon.svg`: unused starter icons.

Untracked user work, logo originals, authentication code and tests were preserved.
Earlier milestone changes already present in Git status are outside this list.

### Verification and screenshots

The existing 34 tests pass without changes or weakened assertions. They cover
login/access tokens, restoration, bounded refresh, profile failures, all five role
routes, access denial, logout/cache clearing, account switching and form behavior.

Final commands run from `Frontend/`:

| Command                 | Result                             |
| ----------------------- | ---------------------------------- |
| `npm.cmd run typecheck` | Passed                             |
| `npm.cmd run lint`      | Passed                             |
| `npm.cmd run test`      | Passed, 34 tests                   |
| `npm.cmd run build`     | Passed with the size warning below |
| `git diff --check`      | Passed                             |

The main JavaScript chunk is 671.50 kB (210.15 kB gzip), with Motion's animation
features in a separate 75.47 kB lazy chunk (28.09 kB gzip). The pre-refactor entry
was 617 kB; shared class merging and selective animation add client code. Vite's
500 kB warning remains visible and its threshold was not increased. Further
application/auth bundle splitting is outside this UI-only milestone.

Browser checks used installed headless Chrome:

- The running application's login was rendered at 320, 375, 768, 1024 and 1440px.
  Form width, logo loading, validation focus and password visibility passed.
- 65 static component checks rendered the existing test DOMs: each of five role
  dashboards and profiles plus loading, connection-error and access-denied states,
  at all five widths. No horizontal overflow or broken images occurred; desktop
  sidebars measured 240px and content headers measured 64px. Expanded mobile
  navigation was also inspected at 320, 375 and 768px.
- Static component renders reuse the unchanged test suite's existing fixtures;
  they do not add authentication mocks, profile fixtures or preview routes to the
  application. They verify presentation rather than live login or menu interaction.
- Native keyboard order is Skip to content, email, password, visibility toggle,
  Sign in. The visible focus ring measures 2px. Browser accessibility-tree checks
  verify field labels, invalid state, associated descriptions and validation alerts.
- Text/status pairs exceed 4.5:1, the derived control boundary measures 3.17:1 and
  blue focus on white measures 5.17:1. Reduced-motion mode has no running
  animations or entrance transform. This is not an assistive-technology audit.
- A 720x450 CSS viewport at DPR 2 exercised the reflow corresponding to a
  1440x900 window at 200% zoom. A 320x480 short viewport also scrolls naturally
  without horizontal overflow or form/footer overlap.

Representative before/after captures:

| Screen                                    | Before                                         | After                                                        |
| ----------------------------------------- | ---------------------------------------------- | ------------------------------------------------------------ |
| Desktop login                             | [1440px](docs/ui-review/before-login-1440.png) | [1440px](docs/ui-review/after-login-1440.png)                |
| Mobile login                              | [320px](docs/ui-review/before-login-320.png)   | [320px](docs/ui-review/after-login-320.png)                  |
| Admin dashboard, existing test render     | Not captured                                   | [1440px](docs/ui-review/after-dashboard-ADMIN-1440.png)      |
| Centre profile, existing test render      | Not captured                                   | [375px](docs/ui-review/after-profile-CENTRE_MANAGER-375.png) |
| Existing expanded navigation presentation | Not captured                                   | [320px](docs/ui-review/after-navigation-320.png)             |

Measured results: [component checks](docs/ui-review/component-visual-checks.json),
[accessibility checks](docs/ui-review/accessibility-checks.json).

The visual refactor follows the UI guidelines within this milestone's frozen
functional scope. Recovery links, new workflow navigation, drawer behavior and
business screens described by the broader product guidelines were not introduced.
Live sign-in for the five accounts, live authenticated mobile navigation and a
screen-reader session remain operator checks; enter credentials only locally.
No Core Web Vitals or full WCAG certification is claimed.
