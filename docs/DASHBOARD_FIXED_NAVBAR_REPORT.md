# Fixed dashboard navbar

Completed locally on 20 December 2026 for all five roles. The only production file changed for this correction is `Frontend/src/layouts/DashboardLayout.tsx`. Existing uncommitted work was preserved.

## Correction

The shared workspace navbar previously participated in document flow and scrolled offscreen. It now uses fixed positioning with its original opaque background, border, padding, name, role and clickable avatar. Desktop positioning starts after the existing 240px sidebar. On mobile, the existing brand/menu row stays at the viewport top and the workspace/profile row stays directly below it.

The content column reserves 64px on desktop and 128px on mobile, preserving the initial heading position. Main retains document scrolling; no content scroll container or body scroll lock was introduced. The main anchor also has the corresponding scroll margin. Long workspace titles truncate within their existing space and retain their complete text in a title attribute, without squeezing out the avatar.

The sidebar remains fixed. Its logo and sign-out area do not scroll; the existing navigation remains the independently scrolling flex child. When expanded, mobile navigation is fixed below both header rows, with the existing toggle and close-on-navigation behavior. Layering keeps the mobile brand/menu above the workspace header, the menu below those headers, and the desktop sidebar beside the workspace navbar.

No page-specific layouts, role links, profile destinations, authentication/logout handlers, business workflows, backend or AWS resources were changed. SHA-256 comparison confirms **200 other production source, manifest and infrastructure files unchanged**: [preservation evidence](dashboard-navbar-browser/preservation-after.json).

## Verification

- **54/54 relevant tests passed:** 17 shared-layout cases and all 37 existing authentication cases. Existing navigation/profile/mobile-toggle assertions remain intact; the existing logout test now covers all five roles and confirms the Cognito sign-out call, cleared profile/cache and login navigation.
- **100 browser checks passed:** normal and very long title/name cases for all five roles at **375, 390, 640, 768, 1024, 1280, 1440 and 1920px**; additional 400px-height mobile/desktop sidebar checks; and profile/sign-out navigation after scrolling on mobile/desktop for every role.
- Measured navbar placement before and after a 1,000px document scroll. The administrator desktop header moved to `top=-1000px` before this fix and remains at `top=0px` afterward. Mobile workspace headers remain at `top=64px`, below the fixed brand/menu row. Verified content movement, initial heading clearance, stationary sidebar/logo/sign-out, independent navigation scroll, profile hit-testing, correct widths/layering, long-title containment, no horizontal overflow and no new nested content scroller. Browser runtime errors and external requests: zero.
- Browser uses the actual shared layout, authentication guard and profile page with synthetic content and mocked authentication. No live Cognito/AWS operation was performed.
- Frontend typecheck and targeted lint passed. Full lint reports only the two established `react-refresh/only-export-components` errors in `RecordDetails.tsx:3` and `DeliverySummary.tsx:13`; neither file changed.
- Production build passed. The existing chunk-size advisory remains (main JavaScript 1,060.70 kB minified / 305.11 kB gzip).
- Diff/new-file whitespace checks passed. The unrelated full frontend regression suite was not repeated for this shared positioning correction.

## Before and after screenshots

These comparisons show the viewport **after scrolling**, using the same synthetic role content. Top-of-page screenshots are also retained beside them with the `-top.png` suffix.

| Role | Mobile, 375px | Desktop, 1440px |
| --- | --- | --- |
| Administrator | [Before](dashboard-navbar-browser/before-ADMIN-375-scrolled.png) · [After](dashboard-navbar-browser/after-ADMIN-375-scrolled.png) | [Before](dashboard-navbar-browser/before-ADMIN-1440-scrolled.png) · [After](dashboard-navbar-browser/after-ADMIN-1440-scrolled.png) |
| Donor | [Before](dashboard-navbar-browser/before-DONOR-375-scrolled.png) · [After](dashboard-navbar-browser/after-DONOR-375-scrolled.png) | [Before](dashboard-navbar-browser/before-DONOR-1440-scrolled.png) · [After](dashboard-navbar-browser/after-DONOR-1440-scrolled.png) |
| Collection centre | [Before](dashboard-navbar-browser/before-CENTRE_MANAGER-375-scrolled.png) · [After](dashboard-navbar-browser/after-CENTRE_MANAGER-375-scrolled.png) | [Before](dashboard-navbar-browser/before-CENTRE_MANAGER-1440-scrolled.png) · [After](dashboard-navbar-browser/after-CENTRE_MANAGER-1440-scrolled.png) |
| Shelter | [Before](dashboard-navbar-browser/before-SHELTER_MANAGER-375-scrolled.png) · [After](dashboard-navbar-browser/after-SHELTER_MANAGER-375-scrolled.png) | [Before](dashboard-navbar-browser/before-SHELTER_MANAGER-1440-scrolled.png) · [After](dashboard-navbar-browser/after-SHELTER_MANAGER-1440-scrolled.png) |
| Volunteer | [Before](dashboard-navbar-browser/before-VOLUNTEER-375-scrolled.png) · [After](dashboard-navbar-browser/after-VOLUNTEER-375-scrolled.png) | [Before](dashboard-navbar-browser/before-VOLUNTEER-1440-scrolled.png) · [After](dashboard-navbar-browser/after-VOLUNTEER-1440-scrolled.png) |

Desktop/mobile screenshots were visually inspected. [Tests](dashboard-navbar-browser/tests.json) · [Browser results](dashboard-navbar-browser/after-results.json).

Remaining issues are the existing global lint errors and build-size advisory above. No deployment, commit or push. Stopped for review.
