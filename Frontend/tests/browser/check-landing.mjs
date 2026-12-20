import assert from "node:assert/strict";
import { fileURLToPath } from "node:url";
import { connectBrowser, mkdir, writeFile } from "./browser-client.mjs";
const errors = [];
const browser = await connectBrowser(
  () => "landing",
  () => errors,
);
const out = fileURLToPath(
  new URL("../../../docs/landing-browser/", import.meta.url),
);
await mkdir(out, { recursive: true });
const results = [];
try {
  await browser.cdp("Emulation.setEmulatedMedia", {
    features: [{ name: "prefers-reduced-motion", value: "reduce" }],
  });
  for (const width of [375, 390, 640, 768, 1024, 1280, 1440, 1920]) {
    await browser.cdp("Emulation.setDeviceMetricsOverride", {
      width,
      height: 950,
      deviceScaleFactor: 1,
      mobile: width < 640,
    });
    await browser.cdp("Page.navigate", {
      url: "http://127.0.0.1:5178/tests/browser/landing.html",
    });
    await browser.until(
      `document.querySelector('h1')?.textContent.includes('Generosity') && [...document.images].every(i=>i.complete&&i.naturalWidth>0)`,
    );
    const result = await browser.evaluate(
      `({overflow:document.documentElement.scrollWidth>innerWidth+1,images:[...document.images].every(i=>i.naturalWidth>0),headingVisible:document.querySelector('h1').getBoundingClientRect().top>=document.querySelector('header').getBoundingClientRect().bottom,roleCards:document.querySelectorAll('.landing-roles article').length,featureCards:document.querySelectorAll('.landing-features article').length,steps:document.querySelectorAll('.landing-workflow li').length,main:!!document.getElementById('main-content'),mobileToggle:getComputedStyle(document.querySelector('.landing-menu-toggle')).display!=='none'})`,
    );
    assert.equal(result.overflow, false);
    assert.equal(result.images, true);
    assert.equal(result.headingVisible, true);
    assert.equal(result.roleCards, 5);
    assert.equal(result.featureCards, 7);
    assert.equal(result.steps, 4);
    if ([375, 1440].includes(width)) {
      const shot = await browser.cdp("Page.captureScreenshot", {
        format: "png",
      });
      await writeFile(
        `${out}/hero-${width}.png`,
        Buffer.from(shot.data, "base64"),
      );
    }
    if (width < 1024) {
      await browser.evaluate(
        `document.querySelector('.landing-menu-toggle').click()`,
      );
      await browser.until(
        `document.querySelector('.landing-menu-toggle').getAttribute('aria-expanded')==='true'`,
      );
      await browser.evaluate(
        `document.querySelector('.landing-menu-toggle').focus()`,
      );
      await browser.cdp("Input.dispatchKeyEvent", {
        type: "keyDown",
        key: "Escape",
        code: "Escape",
        windowsVirtualKeyCode: 27,
      });
      await browser.until(
        `document.querySelector('#landing-mobile-navigation').hidden`,
      );
      await browser.evaluate(
        `document.querySelector('.landing-menu-toggle').click()`,
      );
      await browser.until(
        `document.querySelector('.landing-menu-toggle').getAttribute('aria-expanded')==='true'`,
      );
      assert.equal(
        await browser.evaluate(
          `document.querySelector('h1').getBoundingClientRect().top>=document.querySelector('header').getBoundingClientRect().bottom`,
        ),
        true,
      );
      if (width === 375) {
        const shot = await browser.cdp("Page.captureScreenshot", {
          format: "png",
        });
        await writeFile(
          `${out}/menu-375.png`,
          Buffer.from(shot.data, "base64"),
        );
      }
      await browser.evaluate(
        `document.querySelector('#landing-mobile-navigation a[href="#about"]').click()`,
      );
      await browser.until(
        `document.querySelector('#landing-mobile-navigation').hidden && Math.abs(document.getElementById('about').getBoundingClientRect().top-100)<3`,
      );
    } else {
      await browser.evaluate(
        `document.querySelector('.landing-desktop-nav a[href="#features"]').click()`,
      );
      await browser.until(
        `Math.abs(document.getElementById('features').getBoundingClientRect().top-100)<3`,
      );
    }
    assert.equal(
      await browser.evaluate(
        `Math.abs(document.querySelector('header').getBoundingClientRect().top)<1`,
      ),
      true,
    );
    await browser.evaluate(
      `document.querySelector('.landing-footer a[href="#how-it-works"]').click()`,
    );
    await browser.until(
      `Math.abs(document.getElementById('how-it-works').getBoundingClientRect().top-100)<3`,
    );
    if (width === 1440) {
      await browser.evaluate(`window.scrollTo(0,0)`);
      const metrics = await browser.cdp("Page.getLayoutMetrics");
      const shot = await browser.cdp("Page.captureScreenshot", {
        format: "png",
        captureBeyondViewport: true,
        clip: {
          x: 0,
          y: 0,
          width,
          height: metrics.cssContentSize.height,
          scale: 1,
        },
      });
      await writeFile(`${out}/full-1440.png`, Buffer.from(shot.data, "base64"));
    }
    results.push({ width, ...result });
  }
  assert.equal(browser.requests.length, 0);
  const metadata = await browser.evaluate(
    `fetch('/index.html').then(r=>r.text()).then(html=>{const doc=new DOMParser().parseFromString(html,'text/html');return {title:doc.title,description:doc.querySelector('meta[name="description"]').content,ogTitle:doc.querySelector('meta[property="og:title"]').content,theme:doc.querySelector('meta[name="theme-color"]').content,favicon:doc.querySelector('link[rel="icon"]').getAttribute('href')}})`,
  );
  assert.equal(
    metadata.title,
    "WarmBridge — Connecting Generosity with Community Needs",
  );
  assert.equal(metadata.ogTitle, metadata.title);
  assert.ok(metadata.description.includes("delivery verification"));
  assert.equal(metadata.theme, "#172B3A");
  assert.equal(metadata.favicon, "/half_logo.png");
  await browser.evaluate(
    `document.querySelector('.landing-header-actions a').click()`,
  );
  await browser.until(
    `document.querySelector('h1')?.textContent==='Sign in to your account'`,
  );
  assert.deepEqual(errors, []);
  await writeFile(
    `${out}/results.json`,
    JSON.stringify(
      {
        results,
        metadata,
        loginNavigation: true,
        externalRequests: browser.requests,
        errors,
      },
      null,
      2,
    ),
  );
  console.log(`${results.length} responsive landing checks passed.`);
} finally {
  browser.ws.close();
}
