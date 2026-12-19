# WarmBridge — UI/UX Design System

**Version:** 1.0 · Hackathon MVP design specification  
**Theme:** Warmth in Winter  
**Platform:** Responsive, mobile-first Progressive Web App  
**Brand promise:** Connecting warmth with those who need it most.

## 1. Design direction

WarmBridge is a humanitarian logistics product, not a festive website. Its visual identity contrasts cool winter surfaces with warm amber accents representing human generosity. Aim for the clarity of an enterprise operations dashboard and the accessibility of a consumer delivery app. Use authentic, dignified winter photography on public pages only. Do not imply that illustrative impact statistics are real.

- No gradients, glassmorphism, neon, decorative snow animations, excessive shadows, emoji navigation or oversized rounded cards.
- Use solid colors, clear hierarchy, restrained borders, generous but purposeful spacing and consistent components.
- Prioritize completing a task over decorating a screen. Use progressive disclosure for advanced details.
- Light mode is the MVP; dark mode is deferred.

## 2. Color tokens

| Token | Hex | Usage |
|---|---|---|
| `background` | `#F8FAFC` | Winter-white application canvas |
| `surface` | `#FFFFFF` | Cards, forms, tables, dialogs |
| `surface-muted` | `#E8EFF5` | Frost-blue secondary surfaces |
| `primary` | `#172B3A` | Midnight navy, primary actions, sidebar |
| `primary-hover` | `#243E50` | Primary hover |
| `primary-active` | `#10212E` | Primary pressed |
| `primary-foreground` | `#FFFFFF` | Text on navy |
| `secondary` | `#527A94` | Glacier-blue decorative accents and charts |
| `accent` | `#C58B39` | Warm amber brand accent |
| `accent-hover` | `#B77D2E` | Amber hover |
| `accent-foreground` | `#172B3A` | Dark text on amber |
| `accent-soft` | `#FBF2E3` | Warm highlights |
| `foreground` | `#172B3A` | Main text |
| `muted-foreground` | `#526474` | Secondary text |
| `border` | `#DCE4EB` | Decorative dividers and card borders |
| `input-border` | `#8798A6` | Visible input boundaries |
| `focus` | `#2563EB` | Keyboard focus ring |
| `disabled-bg` | `#E8EDF1` | Disabled controls |
| `disabled-text` | `#687887` | Disabled labels |

Use roughly 75% neutral surfaces, 20% navy and cool blue, and 5% amber. Amber is not the default text color on white. Glacier blue is primarily decorative; use darker text for small labels. Use navy for operational primary buttons and amber with navy text for the public donation CTA.

### Semantic status colors

| Meaning | Text | Background | Example |
|---|---|---|---|
| Success | `#166534` | `#DCFCE7` | Verified, fulfilled |
| Warning | `#92400E` | `#FEF3C7` | Pending, high urgency |
| Critical/error | `#B91C1C` | `#FEE2E2` | Critical shortage, failed action |
| Information | `#1D4ED8` | `#DBEAFE` | In transit, assigned |
| Neutral | `#475569` | `#F1F5F9` | Draft, available, cancelled |

Always pair color with a text label or icon. Do not use amber brand accents as the sole indication of urgency.

## 3. Typography

Use **Inter** throughout, preferably self-hosted WOFF2, with `system-ui, -apple-system, BlinkMacSystemFont, "Segoe UI", sans-serif` fallbacks. Use weights 400, 500, 600 and 700. No decorative fonts. Use tabular numerals for quantities and metrics.

| Role | Desktop size / line height | Mobile size / line height | Weight |
|---|---|---|---|
| Landing hero | 48/56px | 32/40px | 700 |
| Page title | 30/38px | 24/32px | 600 |
| Section heading | 22/30px | 20/28px | 600 |
| Card heading | 16/24px | 16/24px | 600 |
| Metric value | 32/40px | 28/36px | 600 |
| Body | 14/22px | 16/24px | 400 |
| Button/label | 14/20px | 14/20px | 500–600 |
| Caption/table metadata | 12/18px | 12/18px | 400 |

Use sentence case, concise headings and readable line lengths (approximately 60–75 characters for long prose). Avoid all-caps paragraphs and excessive letter spacing. Never use tiny text for essential instructions.

## 4. Layout and spacing

Use a 4px spacing base: 4, 8, 12, 16, 20, 24, 32, 40, 48, 64, 80px. Default card padding 20–24px desktop, 16px mobile; component gap 8–12px; section gap 24–32px. Radius: 6px controls, 8px cards, 12px dialogs, pill only for compact status badges. Border: 1px. Shadow: `0 1px 2px rgb(23 43 58 / 0.06)` for raised surfaces only.

| Viewport | Layout |
|---|---|
| < 640px | Single column, 16px gutters, mobile navigation |
| 640–1023px | Two-column cards where appropriate, 24px gutters, drawer navigation |
| >= 1024px | 240px sidebar, 64px header, 24–32px content padding |
| >= 1280px | Up to four metric columns; wider tables and split panels |

Public content max width 1200px; operational content max width 1600px. Forms max width 640px. Do not force horizontal scrolling except inside genuinely wide data tables; provide mobile card alternatives for key tasks. Support 320px width and safe-area insets.

## 5. Brand, imagery and icons

Wordmark: WarmBridge, with capital W and B. Proposed mark: simple bridge/heart or helping-hands outline; use a single-color navy or amber mark. Use Lucide icons, 20px navigation, 16px inline, 24px feature icons, consistent 1.75–2px strokes. Label unfamiliar icons; icon-only buttons need accessible names and tooltips.

Public photography: realistic Indian winter environments, volunteers, folded blankets and community collection centres. Respect dignity and privacy; use licensed or consented imagery, descriptive alt text, and avoid identifiable vulnerable beneficiaries without consent. Use no decorative photography in operational tables. Optimize images to WebP/AVIF with responsive sizes.

## 6. Components and interaction rules

| Component | Specification |
|---|---|
| Primary button | Navy fill, white text, 40px desktop / 48px mobile height, 6px radius |
| Secondary button | White fill, visible border, navy text |
| Donation CTA | Amber fill, navy text, clear action verb |
| Destructive button | Red, reserved for explicit destructive actions; confirmation when consequential |
| Text input/select | 44px minimum height, persistent label, visible border, helper/error text |
| Textarea | Minimum 96px height, character guidance where useful |
| Card | White, 1px border, 8px radius, minimal shadow |
| Table | Clear headers, 48–56px rows, sortable labels, filters, pagination, aligned numeric columns |
| Badge | Compact text + semantic background; never clickable unless explicitly a filter |
| Progress | Show numerator/denominator and percent; no color-only meaning |
| Dialog | 480–640px max width, focus trap, Escape, explicit cancel/confirm |
| Toast | Short feedback, polite live region; persistent inline error for failures |
| Skeleton | Match final layout; restrained animation; respect reduced motion |
| Empty state | Explain why empty, provide one relevant next action |
| Map | Muted base map, labeled pins, accessible list alternative, provider attribution |

Every interactive control needs default, hover, focus-visible, pressed, disabled and loading states where applicable. Prevent repeated submissions while pending. Never report success before the backend confirms it. Use confirmation for cancellation and irreversible inventory changes. Prefer inline editing only when the change is safe and obvious.

## 7. Navigation and information architecture

Public header: logo, How it works, Donate, Volunteer, Sign in. Public footer: contact/help, privacy, campaign information. No invented partner endorsements.

Authenticated desktop: navy sidebar, white content header with page title, optional breadcrumb, profile and role. Active nav item uses a lighter navy surface and a visible indicator. Mobile: bottom navigation with up to five destinations for donor/volunteer roles; drawer for complex admin navigation. Keep sign-out and account settings accessible. Role-specific navigation must reflect permissions; hiding a link is not a security boundary.

| Role | Main destinations |
|---|---|
| Admin | Overview, Inventory, Requirements, Allocations, Deliveries, Users |
| Collection centre | Overview, Receive donations, Inventory, Pickups |
| Shelter | Overview, Requirements, Incoming deliveries, History |
| Volunteer | Available tasks, My deliveries, History, Profile |
| Donor | Donate, My donations, Collection centres, Profile |

## 8. Screen specifications

### Public landing page

Header, split hero with authentic winter image, headline “Bring warmth where it is needed most”, primary Donate essentials CTA, secondary Volunteer CTA, three-step explanation, role overview, campaign impact (verified data only), final CTA and footer. Keep hero compact; no gradient or carousel. On mobile stack copy above image.

### Authentication

Centered form, logo, clear sign-in heading, email/password fields, show password, recovery link and submit. Use visible validation and generic authentication failure messages. Role selection is not permission assignment; privileged roles require authorized onboarding.

### Admin overview

Header with campaign context and last updated time. Four metrics: received, available, reserved/in transit, verified delivered. Show critical shortages prominently, requirements fulfillment table, delivery activity and optional map. Avoid vanity charts. Clearly define metric units and distinguish item counts from people served.

### Inventory and donation receipt

Search, centre and category filters, stock table with item category, available, reserved and condition. Receive donation form: reference, category, quantity, condition and confirmation. Pledged items must not appear as available until received. Show transaction errors and refresh stale quantities.

### Shelter requirements

List active requests with item, requested, allocated, delivered, outstanding and urgency. New request form: category, quantity, urgency, reason and destination. Show partial fulfillment and unmet demand separately. Editing a request must explain any effect on unclaimed allocations and protect active deliveries.

### Allocation workspace

Show available inventory and outstanding shelter needs side by side on desktop, stacked on mobile. Display proposed allocations, quantities, urgency and reason (e.g. critical shortage). Provide review and confirm actions; show remaining shortages and stock. Do not imply that the recommendation is AI-generated if it uses deterministic rules.

### Volunteer tasks and delivery

Mobile-first task cards: item count, urgency, pickup, destination, distance if available, claim button. Detail screen includes clear pickup and delivery instructions, contact information only as authorized, and a status timeline. Sticky bottom action for the next valid step. If another volunteer claims the task, explain the conflict and refresh available tasks. Provide external navigation link rather than requiring live tracking. Shelter confirmation completes verification.

### Donor experience

Simple donation form: category, quantity, condition, centre, review and submit. Show reference and drop-off instructions. History uses a timeline with pledged, received, allocated and delivered statuses where traceability exists. Never imply individual item tracking if donations are pooled without provenance records.

### Shared states

Design loading, empty, offline, permission denied, validation error, server error, stale data and success for each key screen. Offline users may view safe cached content only; inventory, claim and delivery mutations require connectivity in the MVP. Show retry and preserve unsent form values where safe.

## 9. User journeys and terminology

Core journey: donor pledges → centre verifies receipt → inventory becomes available → shelter submits need → allocation reserves stock → volunteer claims task → pickup → in transit → shelter verifies receipt → impact updates.

Use separate state labels for donation, allocation, delivery and requirement entities. Do not conflate reserved stock with delivered stock. Suggested delivery statuses: Available task, Assigned, Picked up, In transit, Awaiting verification, Verified, Cancelled. Requirement statuses: Open, Partially fulfilled, Fulfilled, Cancelled. Urgency: Normal, High, Critical.

Use direct microcopy:
- “Claim delivery” rather than “Proceed”.
- “60 of 100 blankets delivered” rather than “60% impact”.
- “This delivery has already been claimed. Choose another available task.”
- “You are offline. Reconnect to confirm pickup.”
- “30 blankets are still needed.”

Use English for MVP; prepare labels for future Hindi localization. Format dates with `en-IN`, use IST where campaign timing requires it, and display quantities with explicit units. Never expose beneficiary personal information in public dashboards.

## 10. Accessibility and motion

Target WCAG 2.2 AA: 4.5:1 normal text contrast, 3:1 large text and meaningful control boundaries. Verify actual rendered combinations. Minimum target 44×44px where practical, 48px for primary mobile actions. Provide keyboard navigation, visible 2px focus ring with offset, skip link, semantic landmarks, associated form labels, accessible errors, table headers, meaningful alt text and screen-reader status announcements. Support 200% zoom. Never rely on color alone.

Motion: 150–200ms transitions for hover, focus and menus; up to 250ms for dialogs. Respect `prefers-reduced-motion`. No parallax, autoplay or animated snow. Do not animate essential quantities in a way that delays comprehension.

## 11. Charts and operational data

Use simple horizontal bars for fulfillment and line charts only for actual time series. Suggested series: navy `#172B3A`, glacier `#527A94`, amber `#C58B39`, slate `#8798A6`. Add direct labels, legends and table alternatives. Red is reserved for genuine critical states. Show zero states honestly; label demo data as sample data. Avoid misleading truncated axes for bar charts and avoid unsupported impact claims.

## 12. Implementation tokens

Use React + TypeScript, Tailwind CSS and customized shadcn/ui components. Keep all colors in shared CSS variables; do not hard-code arbitrary colors in pages. Use a single shared component library.

```css
:root {
  color-scheme: light;
  --background: #F8FAFC;
  --foreground: #172B3A;
  --card: #FFFFFF;
  --card-foreground: #172B3A;
  --popover: #FFFFFF;
  --popover-foreground: #172B3A;
  --primary: #172B3A;
  --primary-foreground: #FFFFFF;
  --primary-hover: #243E50;
  --primary-active: #10212E;
  --secondary: #E8EFF5;
  --secondary-foreground: #172B3A;
  --glacier: #527A94;
  --muted: #E8EFF5;
  --muted-foreground: #526474;
  --accent: #C58B39;
  --accent-foreground: #172B3A;
  --accent-hover: #B77D2E;
  --accent-soft: #FBF2E3;
  --destructive: #B91C1C;
  --destructive-foreground: #FFFFFF;
  --border: #DCE4EB;
  --input: #8798A6;
  --ring: #2563EB;
  --success: #166534;
  --success-bg: #DCFCE7;
  --warning: #92400E;
  --warning-bg: #FEF3C7;
  --error: #B91C1C;
  --error-bg: #FEE2E2;
  --info: #1D4ED8;
  --info-bg: #DBEAFE;
  --neutral: #475569;
  --neutral-bg: #F1F5F9;
  --disabled-bg: #E8EDF1;
  --disabled-text: #687887;
  --radius: 8px;
  --font-sans: Inter, system-ui, -apple-system, BlinkMacSystemFont, "Segoe UI", sans-serif;
  --shadow-sm: 0 1px 2px rgb(23 43 58 / 0.06);
}
body { margin: 0; font-family: var(--font-sans); background: var(--background); color: var(--foreground); }
:focus-visible { outline: 2px solid var(--ring); outline-offset: 2px; }
@media (prefers-reduced-motion: reduce) {
  *, *::before, *::after { animation-duration: 0.01ms !important; transition-duration: 0.01ms !important; scroll-behavior: auto !important; }
}
```

Map these variables to the installed Tailwind/shadcn version; exact configuration syntax depends on version. Use the amber accent selectively rather than applying it to every default component hover.

## 13. PWA and performance

Use manifest name WarmBridge, short name WarmBridge, theme color `#172B3A`, background `#F8FAFC`, standalone display, and 192/512px icons including maskable variants. Provide installation guidance only where supported. Cache static assets, not sensitive authenticated responses by default. Provide offline banner and update notification. Use lazy-loaded routes, optimized images, limited font weights and deferred map loading. Aim for LCP <= 2.5s, INP <= 200ms and CLS <= 0.1 under representative conditions; measure rather than claim achievement.

## 14. Four-day UI delivery priorities

- Day 1: tokens, shared components, responsive shell, authentication and role navigation.
- Day 2: inventory, requirements, allocation and core forms.
- Day 3: volunteer task flow, delivery verification, dashboard integration and responsive states.
- Day 4: accessibility, cross-device testing, PWA polish, landing page refinements and demo.

P0: working role workflows, responsive navigation, status feedback, inventory and allocation screens, conflict handling, delivery verification. P1: polished landing page, donor history where supported, basic impact dashboard, installability. P2: advanced maps, dark mode, multilingual UI, offline synchronization, elaborate analytics and animations. Cut P2 first; do not sacrifice working core flows.

## 15. Acceptance checklist

- [ ] No gradients or decorative winter effects; consistent winter palette and typography.
- [ ] Shared components and tokens used on every page.
- [ ] All key tasks usable at 320, 375, 768, 1024 and 1440px widths.
- [ ] Keyboard, screen reader, contrast and zoom checks completed.
- [ ] Loading, empty, error, offline and success states implemented.
- [ ] Duplicate claim conflict clearly explained; no false success state.
- [ ] Stock, allocation and delivery quantities remain understandable and consistent.
- [ ] Role navigation and authorization tested independently.
- [ ] No fabricated impact metrics or sensitive beneficiary information.
- [ ] Mobile touch targets and safe areas verified.
- [ ] Public and authenticated pages share one coherent brand.
- [ ] Core end-to-end workflow tested before optional visual polish.

## 16. Decisions and assumptions

This is a proposed design specification, not an implemented or accessibility-certified interface. The winter palette, no-gradient direction and PWA approach reflect the agreed project direction. Exact font, component dimensions, logo concept, breakpoints, navigation labels and feature priorities are proposed defaults. Five role experiences describe the product vision; donor accounts, advanced maps and detailed analytics may be reduced to fit the four-day deadline. Validate the final screen scope against the official problem statement and team capacity. Test color contrast, browser support and performance on the actual implementation.

## Milestone 12.1 discrepancy presentation

Keep the navy/amber palette, shared controls, responsive cards and existing modal review. VERIFIED means the shelter recorded actual receipt: visibly distinguish Fully received delivery, Partial verified receipt and Zero verified receipt. Display dispatched and actual quantities separately, factual observation and Pending review/Resolved discrepancy. Do not portray missing items as delivered or accuse volunteers. Inventory shows received/available/reserved/in-transit/delivered/unaccounted/written-off quantities; only available is allocatable. Use correct singular/plural item labels.

Shelter forms require deliberate actual quantity (empty rejected), shortage observation, review and physical-count confirmation. Zero receipt carries a clear warning. Administrator review allows leaving a case pending and requires notes plus explicit confirmation of unrecoverable write-off. Explain the bucket transfer, unchanged availability/fulfillment and retained history before submission. Hide ADMIN notes from other roles. Preserve keyboard modality, accessible labels/errors, duplicate protection, uncertain-outcome retry and non-optimistic stock/fulfillment.

## Milestone 13 map interaction

Keep existing colors, Inter, cards and role layouts. C circles and S squares, labels and complete selectable lists supplement color. Map containers resize/refit endpoints, expose Show/Hide/loading/missing/provider-error states and preserve keyboard/list alternatives. Selected connections are emphasized; overlapping records retain individual IDs. Label lines as delivery connections, not live tracking or road routes, and proposals as unreserved/read-only with straight-line distance/urgency/quantity/explanation.

Show responsible volunteer reference, authoritative state/time and actual verified receipt/discrepancy. No fake movement, ETA or map-derived fulfillment. Attribution stays visible. Private maps do not disclose shelter viewports to tile services. Only the exact approved Jaipur demo scope may opt into an operational street basemap, with an illustrative-location label and provider viewport-sharing disclosure when opened. Mixed or changed scopes remain private. Maps use responsive viewport-based heights and wider detail-page space while retaining mobile lists and actions. External navigation is explicit with destination-sharing text; demo facilities stay illustrative and cannot launch misleading directions. See [MAPS_LOCATION_MILESTONE.md](MAPS_LOCATION_MILESTONE.md).
