# WarmBridge — Frontend Technology Stack

> Current rendering status: map rendering has been removed for the cleanup milestone. The Mapbox package remains installed but unused. See [MAP_REMOVAL_MILESTONE.md](MAP_REMOVAL_MILESTONE.md); prior mapping sections below are historical context.


**Version:** 1.0 | **Project:** Blanket Run (PS-05), WeMakeDevs × AWS Winter Hackathon

## 1. Objectives

Build a responsive, installable React web application for donors, collection centre managers, shelter managers, volunteers and administrators. Deliver the complete donation-to-verified-delivery workflow within four days. Use a single codebase and AWS serverless backend. Prefer familiar tools and simple solutions.

## 2. Technology decisions

| Technology / package | Responsibility | Priority |
|---|---|---|
| React / react-dom | Component rendering | Core |
| TypeScript | Static typing | Core |
| Vite | Development server and production build | Core |
| tailwindcss / @tailwindcss/vite | Styling and design tokens | Core |
| shadcn/ui | Source-owned accessible UI primitives | Core |
| lucide-react | Consistent outline icons | Core |
| react-router-dom | Routing and role-aware navigation | Core |
| @reduxjs/toolkit / react-redux | Shared state and RTK Query API cache | Core |
| react-hook-form | Form state and submission | Core |
| zod / @hookform/resolvers | Schema validation | Core |
| aws-amplify | Cognito authentication client | Core |
| sonner | Toast notifications | Recommended |
| clsx / tailwind-merge | Conditional styling; shadcn utility | Recommended |
| date-fns | Date formatting | Recommended |
| recharts | Operational dashboard charts | Optional |
| mapbox-gl | Explicitly opened, privacy-approved street maps and GeoJSON delivery connections | 3.37.0 (M13.2A) |
| @types/geojson | Typed provider-independent delivery connection GeoJSON | 7946.0.16 dev dependency |
| motion | Restrained UI transitions | Optional |
| vite-plugin-pwa | Manifest and service worker | Recommended after core workflow |
| ESLint | Linting, TypeScript and React Hooks rules | Core dev tool |
| Prettier | Consistent formatting | Recommended dev tool |
| Vitest / Testing Library | Unit and component tests | Recommended dev tools |

Use compatible package versions resolved for the existing scaffold. Do not copy version numbers from an unrelated project. Commit package-lock.json; use npm ci for reproducible installs. Verify peer dependencies and Node engine requirements. Prefer a supported Node LTS release compatible with Vite and Amplify hosting.

## 3. Installation sequence

Run from the frontend directory. React, Vite, TypeScript and ESLint should already exist in the selected scaffold. Do not recreate the project if it is initialized.

```bash
npm install tailwindcss @tailwindcss/vite lucide-react react-router-dom @reduxjs/toolkit react-redux react-hook-form zod @hookform/resolvers aws-amplify
npm install sonner date-fns clsx tailwind-merge
```

Configure Tailwind v4 and aliases before initializing shadcn:

```bash
npx shadcn@latest init
npx shadcn@latest add button card input label select dialog sheet table badge tabs dropdown-menu skeleton separator avatar tooltip progress textarea
```

Install enhancements only when required:

```bash
npm install motion recharts
npm install --save-exact mapbox-gl@3.37.0
npm install -D --save-exact @types/geojson@7946.0.16
npm install -D vite-plugin-pwa
npm install -D prettier vitest @testing-library/react @testing-library/jest-dom @testing-library/user-event jsdom
```

Do not use --force or --legacy-peer-deps to hide incompatible packages. Resolve conflicts explicitly. shadcn may install additional primitive dependencies; retain its generated dependencies.

## 4. Vite and Tailwind configuration

Merge these settings with the existing vite.config.ts; retain the scaffold's React plugin (including SWC if selected).

```ts
import { defineConfig } from 'vite'
import react from '@vitejs/plugin-react'
import tailwindcss from '@tailwindcss/vite'
import { fileURLToPath, URL } from 'node:url'

export default defineConfig({
  plugins: [react(), tailwindcss()],
  resolve: { alias: { '@': fileURLToPath(new URL('./src', import.meta.url)) } },
})
```

Configure `baseUrl` and `paths: { "@/*": ["./src/*"] }` in the applicable TypeScript configs (including tsconfig.app.json when present). Install @types/node if required. In the main CSS file use `@import "tailwindcss";`. Retain shadcn-generated imports and token mappings. Tailwind v4 does not require a legacy tailwind.config.js for basic setup.

## 5. UI design contract

Follow the existing WarmBridge UI/UX guidelines as the visual source of truth. Theme: **Warmth in Winter**. Inter typography (400, 500, 600, 700), light mode first, solid colors, subtle borders, minimal shadows. No gradients, glassmorphism, decorative snowfall or excessive animations.

| Token | Value |
|---|---|
| Midnight navy | #172B3A |
| Warm amber | #C58B39 |
| Glacier blue | #527A94 |
| Winter white | #F8FAFC |
| Frost blue | #E8EFF5 |
| Snow white | #FFFFFF |
| Success | #15803D |
| Warning | #D97706 |
| Critical | #DC2626 |
| In transit | #2563EB |

Use the approved amber heart-handshake symbol with Warm in amber and Bridge in navy (white on navy surfaces). Use a darker amber for small text when needed for contrast. Keep status labels alongside colors. Use shared shadcn components and semantic CSS variables; avoid arbitrary per-page styles. Use Inter via a licensed local asset or font package; provide system sans-serif fallback. Aim for WCAG 2.2 AA, keyboard navigation, visible focus and 44px mobile touch targets.

## 6. Suggested folder structure

```text
frontend/
  public/                 # logo, icons, manifest assets
  src/
    app/                  # store, providers, router
    assets/               # brand assets
    components/
      ui/                 # shadcn components
      shared/             # reusable domain-independent components
    layouts/              # public, dashboard, mobile layouts
    features/
      auth/
      donations/
      inventory/
      requirements/
      allocations/
      deliveries/
      analytics/
    pages/                # route-level screens
    services/             # base API and auth configuration
    hooks/
    lib/                  # cn utility and shared helpers
    types/
    styles/               # global theme and tokens
    main.tsx
  .env.example
  vite.config.ts
  package.json
  package-lock.json
```

Keep feature-specific components, schemas, API endpoints and tests inside their feature. Avoid excessive abstractions or empty folders.

## 7. Routing and roles

Use React Router with nested layouts, lazy-loaded heavy pages where useful, loading states, a 404 page and an error boundary. Suggested routes:

| Route | Audience |
|---|---|
| / | Public landing |
| /login | Authentication |
| /donor/donations | Donor pledges and history |
| /centre/inventory | Collection centre inventory |
| /shelter/requirements | Shelter requests and fulfillment |
| /volunteer/tasks | Available and claimed deliveries |
| /volunteer/deliveries/:id | Delivery workflow |
| /admin | Operational overview |
| /admin/allocations | Matching and allocation review |

Route guards improve UX only. Backend must enforce every role, organization and resource permission. Do not allow self-assignment of privileged roles.

## 8. State and API strategy

Use Redux Toolkit for shared UI state and minimal user profile information. Use RTK Query for server data; do not duplicate query data into slices. React Hook Form manages form state; useState manages local UI state. DynamoDB is the source of truth for inventory, requirements and assignments.

Use one base API slice for the API Gateway URL and inject feature endpoints. Attach a current Cognito token using Amplify Auth fetchAuthSession and the configured API authorizer's token requirements. Do not store raw tokens in Redux or manually persist them in localStorage. Use tag invalidation after successful mutations and refetch relevant data on focus or reconnect. Use polling selectively if needed; no WebSocket requirement for MVP.

Handle 401 (session), 403 (permission), 409 (claim conflict), 400 (validation), network errors and 5xx errors. Avoid optimistic updates for stock allocation and volunteer claims. Show success only after server confirmation. Disable duplicate submissions while pending; backend must still enforce concurrency and idempotency.

## 9. AWS integration

| AWS service | Frontend interaction |
|---|---|
| Cognito | Sign in, sign out, session retrieval through aws-amplify |
| API Gateway | HTTPS API requests via RTK Query |
| Lambda | Business operations through API Gateway only |
| DynamoDB | Indirect access via backend; no direct database credentials |
| S3 | Optional proof uploads via backend-authorized presigned URLs |
| Amplify Hosting | Deploy Vite dist output over HTTPS |
| CloudWatch | Backend monitoring; no direct browser access |

Configure Amplify Auth once at application startup. Cognito app client for browser use must not require a client secret. Match the API authorizer's issuer, audience/client ID and token type. Clear user-specific cached data on logout or account switch.

Example .env.example (public configuration only):

```dotenv
VITE_API_BASE_URL=
VITE_COGNITO_USER_POOL_ID=
VITE_COGNITO_USER_POOL_CLIENT_ID=
VITE_AWS_REGION=ap-south-1
```

All VITE_ variables are exposed to browser users. Never include AWS secret keys, passwords or client secrets. Keep environment-specific settings outside source code. Configure CORS in API Gateway for approved frontend origins and methods. Backend must enforce authorization regardless of CORS.

## 10. Forms and domain UX

Use Zod schemas with React Hook Form and zodResolver. Validate required fields, positive integer quantities, accepted categories and permitted statuses. Display inline errors and preserve entered data on recoverable failures. Server validation is mandatory too.

Donation pledges are not available inventory until received. Allocations reserve stock; claiming assigns a volunteer; pickup and verified receipt are separate operations. Show remaining unmet demand, partial fulfillment and delivery history. On a duplicate claim, show a clear message and refresh available tasks. Protect active deliveries when requirements change.

## 11. Maps, analytics and motion

Mapbox GL JS 3.37.0 renders street maps only after explicit opening and approval by the existing public-directory or exact Jaipur policy. The SDK/CSS are lazy-loaded behind that policy. Protected, unknown and mixed scopes use a local SVG schematic without loading the SDK or contacting any map provider. Use only the existing public VITE_MAPBOX_ACCESS_TOKEN; reject secret tokens and fall back safely on missing/invalid configuration. Preserve required Mapbox/OpenStreetMap attribution, authorized address lists and explicit Google navigation. Do not add offline provider caching, device geolocation, geocoding or directions APIs.

Use Recharts for a small number of useful operational charts, with accessible labels and tabular alternatives. Derive counts from backend data; label demo data clearly. Motion is optional: use short transitions (150–250 ms), respect prefers-reduced-motion, and never delay critical actions.

## 12. PWA and performance

Add vite-plugin-pwa after core flows work. Manifest: name WarmBridge, short_name WarmBridge, display standalone, theme_color #172B3A, background_color #F8FAFC, suitable 192px and 512px icons plus maskable icon. HTTPS is required for production service workers.

Cache static assets and the application shell only for MVP. Do not cache authenticated API responses or sensitive data. Offline inventory mutations and delivery claims are out of scope; show offline state and require connectivity. Provide a safe update/reload prompt. Test installation on supported browsers; installation behavior varies by platform.

Optimize logo and images, lazy-load optional maps/charts, avoid 3D libraries and unnecessary animation bundles. Test narrow mobile screens and slow networks.

## 13. Code quality and testing

Use ESLint with TypeScript and React Hooks rules; Vite DevTools is not required. Use Prettier consistently if adopted. Keep strict TypeScript settings; avoid any and unsafe casts. Use descriptive component and domain names. Do not log tokens or sensitive personal data.

Suggested checks: npm run lint, npm run build, npx tsc --noEmit -p tsconfig.app.json (adjust config name to scaffold), npx vitest run if tests configured.

Test role-specific navigation, form validation, partial fulfillment, loading/empty/error states, logout cache clearing, concurrent claim conflict, delivery verification and mobile layout. Test backend authorization separately. Run a real two-session claim test against deployed backend.

## 14. Deployment

Use Amplify Hosting connected to GitHub. Build from the frontend directory with npm ci and npm run build; publish dist. Configure SPA fallback rewrites for client routes without rewriting static assets. Set public build environment variables and approved Cognito callback/logout URLs if using hosted login. Test direct route refresh and production authentication. Commit the lockfile; never commit secrets.

## 15. Dependencies intentionally excluded

- MUI and MUI icons: use shadcn/ui and Lucide instead of mixing UI systems.
- React Three Fiber and Drei: no 3D requirement.
- Supabase: AWS provides core backend services.
- Express and cors: not frontend dependencies; native Lambda handlers and API Gateway CORS are sufficient for proposed backend.
- RSS parser: unrelated.
- Axios and TanStack Query: RTK Query already covers API fetching/caching.
- Vite DevTools: optional, not required.

## 16. Four-day delivery plan

Day 1: scaffold, theme, shared components, routing, auth integration and deploy a basic shell.
Day 2: donation, inventory, requirements and allocation screens integrated with APIs.
Day 3: volunteer claim, pickup, verified delivery, conflict handling and end-to-end tests.
Day 4: mobile polish, accessibility, production verification, PWA if stable, documentation and demo. Maps, charts and animation are cut first if time is short.

## 17. Acceptance checklist

- [ ] Production build and lint pass; dependencies locked.
- [ ] Consistent approved winter theme and logo.
- [ ] All five roles have usable, responsive workflows.
- [ ] API calls are authenticated; backend permissions verified.
- [ ] No browser secrets or sensitive offline caches.
- [ ] Inventory and delivery statuses reflect confirmed server data.
- [ ] Duplicate claims fail gracefully.
- [ ] Loading, empty, error and offline states are clear.
- [ ] Keyboard access, contrast and mobile touch targets tested.
- [ ] Amplify deployment and direct route refresh work.
- [ ] Optional enhancements do not block core workflow.

## 18. Decisions and limitations

TypeScript, shadcn/ui, RTK Query and native Lambda integration are proposed defaults based on prior project discussion. Existing scaffold and actual package versions have not been inspected; compatibility must be checked locally. Routes and environment variable names are proposed contracts to coordinate with the backend team. AWS permissions, credits eligibility, Cognito setup and PWA support must be verified during implementation. This is a frontend engineering reference, not a claim that the application has been implemented or tested.

## Milestone 12.1 integration

Existing React/TypeScript/Tailwind/shared primitives and single RTK Query API remain. Shelter delivery details accept explicit integers 0..dispatched with valueAsNumber (empty is NaN, not zero), show shortage and require a trimmed factual reason for partial/zero receipt. Review snapshots state dispatched, actual and missing quantities; zero receipt has an explicit warning. The existing physical-count checkbox and locked same-key retry protect duplicate and uncertain submissions. Successful verification invalidates Deliveries/Allocations/Inventory/Requirements and derives fulfillment from the authoritative response/refetch.

Administrator allocation history has pending/resolved discrepancy filters, actual/missing counts and review links. Delivery details expose notes and explicit reviewed write-off confirmation only to ADMIN. Resolution invalidates Deliveries/Allocations/Inventory; fulfillment is unchanged. Seven inventory counters remain distinct. Strict Zod schemas accept valid legacy inventory defaults/verified delivery DTOs while checking new conservation and receipt relationships. Logout/session isolation, imports, routing and API error handling remain. See DELIVERY_DISCREPANCY_MILESTONE.md for verification evidence and rollout.

## Historical Milestone 13 maps (renderer superseded by M13.2A)

Approved pinned dependencies: Leaflet 1.9.4, React Leaflet 5.0.0, @types/leaflet 1.9.21. Existing RTK Query/role architecture remains. Shared source-owned maps provide lazy CSS/JS, explicit dimensions, C/S DivIcons, paired validation, bounds/refit on resize, disposed listeners, error/loading states and complete lists. Selection keeps each delivery identity even when endpoints overlap. Public runtime configuration is public/map-config.json, with no provider secrets or offline tile cache. Public centre maps retain tiles. Operational maps default to private vectors, with an exact campaign/ID/type/coordinate allowlist for the two approved Jaipur demo points. Provider responses are scoped, aborted requests ignored, and the canvas is replaced on scope changes before fitting a private viewport. Responsive viewport-based heights and a wider delivery-detail column use dashboard space without changing action forms.

Existing cache invalidation/focus/manual refresh remains authoritative; confirmed release also removes exact-location caches immediately. No GPS, instant cross-user sync or road routing. Explicit Google links suppress synthetic destinations. Separate tests/browser fixtures substitute only local synthetic API/auth on an isolated server; production does not import them. See [MAPS_LOCATION_MILESTONE.md](MAPS_LOCATION_MILESTONE.md) for policies, evidence and rollout.

## Milestone 13.2A Mapbox architecture

The current renderer replaces all Leaflet/React Leaflet code and direct OSM tile requests. MapPanel keeps scope, opening, selection and address-list composition; MapCanvas chooses local SVG or a lazy MapboxCanvas. MapboxCanvas owns one map per open approved panel, C/S DOM markers, text-only popups, state/selection GeoJSON line layers, viewport fitting, resize listeners and cleanup. Ordinary selection/data updates reuse the instance. Changing privacy scope removes the old map before private coordinates are rendered. Hidden browser tabs dispose provider instances; reopening/revisiting can incur another map load.

Coordinates remain authoritative DynamoDB/API fields. The existing latitude/longitude validator, Haversine calculations, deterministic sorting, DTOs and mutations are unchanged. Mapbox conversion is explicitly [longitude, latitude]; valid polar coordinates outside the street projection use a local schematic. Missing physical quantities and distances are not invented. Existing Google destination links retain their authorization and synthetic-location restrictions.

Frontend/.env.local remains ignored and unchanged. Frontend/.env.example contains only an empty public-token placeholder. The old public/map-config.json has been removed. Mapbox uses the fixed light-v11 style; no runtime geocoder, address autocomplete, backend token or extra React wrapper was introduced. The PWA plugin remains unconfigured, so no custom provider-resource caching was added. Mapbox billing is separate from AWS and is not guaranteed free; explicit lazy opening limits usage but repeated loads can be billable.

See [MAPBOX_MIGRATION_MILESTONE.md](MAPBOX_MIGRATION_MILESTONE.md) for route audit, evidence, limitations and the manual checklist. The historical M13 sections above describe the earlier implementation only.

## Map removal cleanup: current frontend architecture

The frontend currently renders no interactive map, provider canvas, schematic, markers or connection polylines. The deleted src/features/maps directory remains absent. There are no runtime SDK, tile, style, glyph, sprite or geocoding requests. mapbox-gl 3.37.0 is intentionally retained as an unused dependency for a separate future milestone; its public-token environment configuration is ignored and unchanged.

Provider-independent coordinate validation, DTO location schemas, straight-line distance formatting, organization fetching and explicit Google Maps destination links live in src/features/locations. Their authorized input contracts and synthetic-location restrictions are preserved. Allocations, delivery records and all role pages use compact textual locations; no coordinate or Haversine allocation logic changed. The new location browser harness blocks every external request and checks all five roles. Backend operator-only Nominatim provisioning tools and historical map reports are retained unchanged.
