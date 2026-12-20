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
const widths =
  phase === "before"
    ? [375, 1440]
    : [375, 390, 640, 768, 1024, 1280, 1440, 1920];
let scene = "";
const errors = [],
  results = [];
const { cdp, evaluate, until, ws, requests } = await connectBrowser(
  () => scene,
  () => errors,
);
const out = fileURLToPath(
  new URL("../../../docs/dashboard-navbar-browser/", import.meta.url),
);
await mkdir(out, { recursive: true });
const bounds = `(()=>{const avatar=document.querySelector('a[aria-label="View my profile"]'),header=avatar.closest('header'),aside=document.querySelector('aside'),nav=document.querySelector('#workspace-navigation'),signout=[...aside.querySelectorAll('button')].find(e=>e.textContent.includes('Sign out'));const rect=e=>{const r=e.getBoundingClientRect();return{top:r.top,bottom:r.bottom,left:r.left,right:r.right,width:r.width,height:r.height}};return{header:rect(header),avatar:rect(avatar),aside:rect(aside),nav:rect(nav),signout:rect(signout),heading:rect(document.querySelector('h1')),title:rect(header.firstElementChild),identity:rect(avatar.parentElement),scroll:scrollY,overflow:document.documentElement.scrollWidth>innerWidth+1,headerBackground:getComputedStyle(header).backgroundColor,headerPosition:getComputedStyle(header).position,mainOverflow:getComputedStyle(document.querySelector('main')).overflowY,navOverflow:getComputedStyle(nav).overflowY,navScroll:nav.scrollTop,navScrollHeight:nav.scrollHeight,navClientHeight:nav.clientHeight,hitProfile:avatar.contains(document.elementFromPoint(avatar.getBoundingClientRect().left+22,avatar.getBoundingClientRect().top+22))}})()`;
async function open(role, width, height = 900, long = false) {
  scene = `${role}-${width}${long ? "-long" : ""}`;
  await cdp("Emulation.setDeviceMetricsOverride", {
    width,
    height,
    deviceScaleFactor: 1,
    mobile: false,
  });
  await cdp("Page.navigate", {
    url: `http://127.0.0.1:5181/tests/browser/layout.html?role=${role}${long ? "&long-title=1" : ""}`,
  });
  await until(
    "document.querySelector('h1')?.textContent==='Shared layout fixture' && [...document.images].every(i=>i.complete&&i.naturalWidth>0)",
  );
  await evaluate(
    "document.fonts.ready.then(()=>new Promise(resolve=>requestAnimationFrame(()=>requestAnimationFrame(()=>resolve(true)))))",
  );
}
async function scroll() {
  await evaluate(
    "window.scrollTo(0,1000);new Promise(resolve=>requestAnimationFrame(()=>requestAnimationFrame(()=>resolve(true))))",
  );
}
async function shot(role, width, position) {
  const s = await cdp("Page.captureScreenshot", {
    format: "png",
    captureBeyondViewport: false,
  });
  await writeFile(
    `${out}/${phase}-${role}-${width}-${position}.png`,
    Buffer.from(s.data, "base64"),
  );
}
try {
  for (const role of roles)
    for (const width of widths) {
      await open(role, width);
      const initial = await evaluate(bounds);
      if ([375, 1440].includes(width)) await shot(role, width, "top");
      await scroll();
      const after = await evaluate(bounds);
      if ([375, 1440].includes(width)) await shot(role, width, "scrolled");
      if (phase === "after") {
        const top = width < 1024 ? 64 : 0;
        assert.equal(initial.overflow, false);
        assert.equal(after.overflow, false);
        assert.equal(after.headerPosition, "fixed");
        assert.equal(initial.header.top, top);
        assert.equal(after.header.top, top);
        assert.equal(after.header.height, 64);
        assert.equal(after.header.left, width < 1024 ? 0 : 240);
        assert.equal(initial.header.left, after.header.left);
        assert.equal(initial.header.width, after.header.width);
        assert.ok(initial.heading.top >= initial.header.bottom);
        assert.ok(after.scroll > 0);
        assert.equal(initial.heading.top - after.heading.top, after.scroll);
        assert.ok(after.hitProfile);
        assert.ok(after.avatar.bottom <= after.header.bottom);
        assert.ok(after.title.right <= after.identity.left);
        assert.notEqual(after.headerBackground, "rgba(0, 0, 0, 0)");
        assert.equal(after.mainOverflow, "visible");
        if (width >= 1024) {
          assert.equal(initial.aside.top, after.aside.top);
          assert.equal(initial.signout.top, after.signout.top);
          assert.ok(after.header.left >= after.aside.right);
        }
      }
      results.push({ role, width, initial, scrolled: after });
    }
  if (phase === "after") {
    for (const role of roles)
      for (const width of widths) {
        await open(role, width, 900, true);
        await scroll();
        const state = await evaluate(bounds);
        assert.equal(state.overflow, false);
        assert.equal(state.header.height, 64);
        assert.ok(state.hitProfile);
        assert.ok(state.title.right <= state.identity.left);
        assert.equal(
          await evaluate(
            "(()=>{const title=document.querySelector('a[aria-label=\"View my profile\"]').closest('header').firstElementChild;return title.scrollWidth>title.clientWidth && title.getAttribute('title')===title.textContent.trim()})()",
          ),
          true,
        );
        results.push({
          role,
          width,
          scenario: "long workspace title and display name",
          passed: true,
        });
      }
    for (const role of roles)
      for (const width of [375, 1024]) {
        await open(role, width, 400);
        await scroll();
        const closed = await evaluate(bounds);
        if (width < 1024)
          await evaluate(
            "document.querySelector('button[aria-controls=\"workspace-navigation\"]').click()",
          );
        const initial = await evaluate(bounds);
        assert.ok(initial.hitProfile);
        assert.ok(initial.aside.top >= 0);
        assert.ok(initial.signout.bottom <= 400);
        if (width < 1024) {
          assert.equal(initial.aside.top, 128);
          assert.equal(initial.heading.top, closed.heading.top);
        }
        const logoTop = await evaluate(
          "[...document.querySelectorAll('img[alt=\"WarmBridge\"]')].find(e=>e.getBoundingClientRect().height>0).getBoundingClientRect().top",
        );
        await evaluate(
          "document.querySelector('#workspace-navigation').scrollTop=10000",
        );
        const scrolled = await evaluate(bounds);
        assert.equal(scrolled.scroll, initial.scroll);
        assert.equal(scrolled.signout.top, initial.signout.top);
        assert.equal(scrolled.aside.top, initial.aside.top);
        assert.equal(scrolled.header.top, initial.header.top);
        assert.equal(
          await evaluate(
            "[...document.querySelectorAll('img[alt=\"WarmBridge\"]')].find(e=>e.getBoundingClientRect().height>0).getBoundingClientRect().top",
          ),
          logoTop,
        );
        if (initial.navScrollHeight > initial.navClientHeight)
          assert.ok(scrolled.navScroll > 0);
        assert.equal(scrolled.navOverflow, "auto");
        assert.equal(
          await evaluate(
            "getComputedStyle(document.querySelector('aside')).overflowY",
          ),
          "visible",
        );
        assert.equal(
          await evaluate(
            "getComputedStyle(document.querySelector('main').parentElement).overflowY",
          ),
          "visible",
        );
        results.push({
          role,
          width,
          height: 400,
          scenario: "fixed sidebar, independent navigation scroll",
          passed: true,
        });
      }
    for (const role of roles)
      for (const width of [375, 1440]) {
        await open(role, width);
        await scroll();
        if (width < 1024)
          await evaluate(
            "document.querySelector('button[aria-controls=\"workspace-navigation\"]').click()",
          );
        await evaluate(
          "document.querySelector('a[aria-label=\"View my profile\"]').click()",
        );
        await until("document.querySelector('h1')?.textContent==='My profile'");
        if (width < 1024)
          assert.equal(
            await evaluate(
              "document.querySelector('button[aria-controls=\"workspace-navigation\"]').getAttribute('aria-expanded')",
            ),
            "false",
          );
        await open(role, width);
        await scroll();
        if (width < 1024)
          await evaluate(
            "document.querySelector('button[aria-controls=\"workspace-navigation\"]').click()",
          );
        await evaluate(
          "[...document.querySelector('aside').querySelectorAll('button')].find(e=>e.textContent.includes('Sign out')).click()",
        );
        await until(
          "document.querySelector('h1')?.textContent==='Signed out fixture'",
        );
        results.push({
          role,
          width,
          scenario: "profile and sign-out after document scrolling",
          passed: true,
        });
      }
  }
  assert.deepEqual(errors, []);
  assert.deepEqual(requests, []);
  await writeFile(
    `${out}/${phase}-results.json`,
    JSON.stringify({ results, errors, externalRequests: requests }, null, 2),
  );
  console.log(`${phase}: ${results.length} role/width scroll checks passed`);
} finally {
  await cdp("Page.close");
  ws.close();
}
