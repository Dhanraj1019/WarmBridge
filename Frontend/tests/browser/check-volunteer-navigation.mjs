import assert from "node:assert/strict";
import { fileURLToPath } from "node:url";
import { connectBrowser, mkdir, writeFile } from "./browser-client.mjs";
let scene = "navigation-allowed";
const errors = [];
const browser = await connectBrowser(
  () => scene,
  () => errors,
);
const out = fileURLToPath(
  new URL("../../../docs/volunteer-navigation-browser/", import.meta.url),
);
await mkdir(out, { recursive: true });
const results = [];
try {
  for (const width of [375, 390, 640, 768, 1024, 1280, 1440, 1920]) {
    for (const page of ["overview", "deliveries", "detail"]) {
      scene = "navigation-allowed";
      await browser.cdp("Emulation.setDeviceMetricsOverride", {
        width,
        height: 900,
        deviceScaleFactor: 1,
        mobile: width < 640,
      });
      await browser.cdp("Page.navigate", {
        url: `http://127.0.0.1:5178/tests/browser/volunteer.html?scene=${scene}&page=${page}`,
      });
      await browser.until(
        `!![...document.querySelectorAll('button')].find(e=>e.textContent.includes('Navigate with Google Maps'))`,
      );
      const result = await browser.evaluate(
        `({overflow:document.documentElement.scrollWidth>innerWidth+1,buttons:[...document.querySelectorAll('button')].filter(e=>e.textContent.includes('Navigate with Google Maps')).length})`,
      );
      assert.equal(result.overflow, false);
      assert.equal(result.buttons, 1);
      if ([375, 1440].includes(width) && page === "detail") {
        await browser.evaluate(
          `[...document.querySelectorAll('button')].find(e=>e.textContent.includes('Navigate with Google Maps')).scrollIntoView({block:'center'})`,
        );
        const screenshot = await browser.cdp("Page.captureScreenshot", {
          format: "png",
        });
        await writeFile(
          `${out}/detail-${width}.png`,
          Buffer.from(screenshot.data, "base64"),
        );
      }
      results.push({ width, page, ...result });
      if (page === "detail") {
        await browser.evaluate(
          `window.__navigationUrl=null; window.open=()=>({opener:null,document:document.implementation.createHTMLDocument('Checking navigation'),closed:false,location:{replace:url=>{window.__navigationUrl=url}},close(){this.closed=true}}); [...document.querySelectorAll('button')].find(e=>e.textContent.includes('Navigate with Google Maps')).click()`,
        );
        await browser.until(`!!window.__navigationUrl`);
        const url = new URL(await browser.evaluate(`window.__navigationUrl`));
        assert.equal(
          url.origin + url.pathname,
          "https://www.google.com/maps/dir/",
        );
        assert.equal(url.searchParams.get("origin"), "26.9124,75.7873");
        assert.equal(url.searchParams.get("destination"), "26.9304,75.8073");
      }
    }
  }
  for (scene of ["navigation-blocked", "navigation-available"]) {
    await browser.cdp("Page.navigate", {
      url: `http://127.0.0.1:5178/tests/browser/volunteer.html?scene=${scene}&page=detail`,
    });
    await browser.until(
      `document.querySelector('h1')?.textContent==='Delivery details' && document.body.textContent.includes('Next authorized action')`,
    );
    assert.equal(
      await browser.evaluate(
        `[...document.querySelectorAll('button')].some(e=>e.textContent.includes('Navigate with Google Maps'))`,
      ),
      false,
    );
    results.push({ scene, hidden: true });
  }
  assert.deepEqual(errors, []);
  await writeFile(
    `${out}/results.json`,
    JSON.stringify(
      {
        syntheticAuthorizedResponses: true,
        externalNavigationNotOpened: true,
        results,
        externalRequests: browser.requests,
        errors,
      },
      null,
      2,
    ),
  );
  console.log(
    `${results.length} browser checks passed; screenshots saved. External destinations were not contacted.`,
  );
} finally {
  browser.ws.close();
}
