import assert from "node:assert/strict";
import { fileURLToPath } from "node:url";
import { connectBrowser, mkdir, writeFile } from "./browser-client.mjs";
const phase = process.argv.includes("--before") ? "before" : "after";
const roles = [
  "ADMIN",
  "DONOR",
  "CENTRE_MANAGER",
  "SHELTER_MANAGER",
  "VOLUNTEER",
];
const errors = [],
  results = [];
const { cdp, evaluate, until, ws } = await connectBrowser(
  () => phase,
  () => errors,
);
const out = fileURLToPath(
  new URL("../../../docs/dashboard-layout-browser/", import.meta.url),
);
await mkdir(out, { recursive: true });
async function open(role, width, height = 900) {
  await cdp("Emulation.setDeviceMetricsOverride", {
    width,
    height,
    deviceScaleFactor: 1,
    mobile: false,
  });
  await cdp("Page.navigate", {
    url: `http://127.0.0.1:5181/tests/browser/layout.html?role=${role}`,
  });
  await until(
    "document.querySelector('h1')?.textContent === 'Shared layout fixture'",
  );
  await until(
    "[...document.images].every(i => i.complete && i.naturalWidth > 0)",
  );
}
async function toggle() {
  await evaluate(
    "document.querySelector('button[aria-controls=\"workspace-navigation\"]').click()",
  );
  await new Promise((r) => setTimeout(r, 30));
}
const bounds = `(()=>{const aside=document.querySelector('aside'),nav=document.querySelector('nav'),signout=[...aside.querySelectorAll('button')].find(b=>b.textContent.includes('Sign out')),logo=[...document.querySelectorAll('img[alt="WarmBridge"]')].find(i=>i.getBoundingClientRect().height>0);const rect=e=>{const r=e.getBoundingClientRect();return{top:r.top,bottom:r.bottom,left:r.left,right:r.right,width:r.width,height:r.height}};return{aside:rect(aside),nav:rect(nav),signout:rect(signout),logo:rect(logo),profile:document.querySelector('header a[aria-label="View my profile"]')?rect(document.querySelector('header a[aria-label="View my profile"]')):null,navOverflow:getComputedStyle(nav).overflowY,asideOverflow:getComputedStyle(aside).overflowY,navScroll:nav.scrollTop,navScrollHeight:nav.scrollHeight,navClientHeight:nav.clientHeight,bodyOverflow:document.documentElement.scrollWidth>innerWidth+1,bodyScroll:document.scrollingElement.scrollTop}})()`;
try {
  for (const role of roles)
    for (const width of phase === "before"
      ? [375, 1440]
      : [375, 390, 640, 768, 1024, 1280, 1440, 1920]) {
      await open(role, width);
      if (phase === "after") {
        assert.equal(
          await evaluate(
            "document.querySelectorAll('nav a[href$=\"/profile\"]').length",
          ),
          0,
        );
        assert.equal(
          await evaluate(
            "document.querySelectorAll('header a[aria-label=\"View my profile\"]').length",
          ),
          1,
        );
        assert.equal(
          await evaluate("document.documentElement.scrollWidth>innerWidth+1"),
          false,
          `${role} ${width} overflow`,
        );
        assert.equal(
          await evaluate(
            "document.querySelector('nav a[aria-current=page]')?.textContent.trim()",
          ),
          "Overview",
        );
      }
      if ([375, 1440].includes(width)) {
        const shot = await cdp("Page.captureScreenshot", { format: "png" });
        await writeFile(
          `${out}${phase}-${role}-${width}.png`,
          Buffer.from(shot.data, "base64"),
        );
      }
      if (width < 1024) await toggle();
      const initial = await evaluate(bounds);
      if (phase === "after") {
        assert.equal(initial.navOverflow, "auto");
        assert.ok(initial.logo.height > 0);
        assert.equal(initial.bodyOverflow, false);
        assert.ok(initial.nav.top >= initial.logo.bottom - 1);
        assert.ok(initial.nav.bottom <= initial.signout.top + 1);
        assert.ok(initial.signout.bottom <= innerHeightFor(width) + 1);
        if (width < 1024) await toggle();
        await evaluate(
          "document.querySelector('header a[aria-label=\"View my profile\"]').click()",
        );
        await until(
          "document.querySelector('h1')?.textContent === 'My profile'",
        );
        assert.equal(
          await evaluate(
            "document.querySelector('header a[aria-label=\"View my profile\"]').getAttribute('href')",
          ),
          {
            ADMIN: "/admin",
            DONOR: "/donor",
            CENTRE_MANAGER: "/centre",
            SHELTER_MANAGER: "/shelter",
            VOLUNTEER: "/volunteer",
          }[role] + "/profile",
        );
      }
      results.push({ role, width, phase, ...initial });
    }
  if (phase === "after")
    for (const role of roles) {
      for (const width of [375, 1024]) {
        await open(role, width, 400);
        if (width < 1024) await toggle();
        const before = await evaluate(bounds);
        await evaluate("document.querySelector('nav').scrollTop=10000");
        const after = await evaluate(bounds);
        assert.ok(after.logo.height > 0);
        assert.ok(after.profile.bottom <= 401);
        assert.equal(after.logo.top, before.logo.top);
        assert.equal(after.signout.top, before.signout.top);
        assert.ok(after.nav.bottom <= after.signout.top + 1);
        assert.ok(after.signout.bottom <= 400 + 1);
        if (before.navScrollHeight > before.navClientHeight)
          assert.ok(after.navScroll > 0);
        if (width >= 1024) {
          await evaluate("window.scrollTo(0,10000)");
          const scrolled = await evaluate(bounds);
          assert.ok(scrolled.bodyScroll > 0);
          assert.equal(scrolled.logo.top, before.logo.top);
          assert.equal(scrolled.signout.top, before.signout.top);
        }
        results.push({ role, width, height: 400, independentScrolling: true });
      }
    }
  assert.deepEqual(errors, []);
  await writeFile(
    `${out}${phase}-results.json`,
    JSON.stringify(
      {
        phase,
        results,
        errors,
        data: "Synthetic local content and production shared layout; actual profile page",
      },
      null,
      2,
    ),
  );
  console.log(
    JSON.stringify({ phase, checks: results.length, errors, passed: true }),
  );
} finally {
  ws.close();
}
function innerHeightFor() {
  return 900;
}
