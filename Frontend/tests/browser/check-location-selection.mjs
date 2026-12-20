import assert from "node:assert/strict";
import { fileURLToPath } from "node:url";
import { connectBrowser, mkdir, writeFile } from "./browser-client.mjs";
let scene = "normal";
const errors = [],
  results = [];
const { cdp, evaluate, until, click, ws, requests } = await connectBrowser(
  () => scene,
  () => errors,
);
const out = fileURLToPath(
  new URL("../../../docs/mapbox-location-browser/", import.meta.url),
);
await mkdir(out, { recursive: true });
const change = (selector, value) =>
  evaluate(
    `(()=>{const e=document.querySelector(${JSON.stringify(selector)});const setter=Object.getOwnPropertyDescriptor(e instanceof HTMLSelectElement?HTMLSelectElement.prototype:HTMLInputElement.prototype,'value').set;setter.call(e,${JSON.stringify(value)});e.dispatchEvent(new Event('change',{bubbles:true}));e.dispatchEvent(new Event('input',{bubbles:true}));return true;})()`,
  );
async function open(width, path, variant = "normal") {
  scene = variant;
  await cdp("Emulation.setDeviceMetricsOverride", {
    width,
    height: 1000,
    deviceScaleFactor: 1,
    mobile: false,
  });
  await cdp("Page.navigate", {
    url: `http://127.0.0.1:5178/tests/browser/location-selection.html?path=${encodeURIComponent(path)}&scene=${variant}`,
  });
  await until("!!document.querySelector('#org-name')");
}
async function enable() {
  await change("#org-privacy", "PUBLIC");
  await until(
    "document.body.innerText.includes('Approve public disclosure before opening')",
  );
  await evaluate("document.querySelector('[name=publicReview]').click()");
  await until("!!document.querySelector('[role=combobox][aria-autocomplete]')");
}
try {
  for (const width of [375, 390, 640, 768, 1024, 1280, 1440, 1920])
    for (const path of [
      "/admin/collection-centres/new",
      "/admin/shelters/new",
    ]) {
      await open(width, path);
      assert.equal(await evaluate("!!window.__fixtureMap"), false);
      assert.equal(await evaluate("window.__locationRequests.length"), 0);
      await enable();
      await until("!!window.__fixtureMap");
      await change("[aria-autocomplete=list]", "Synthetic street");
      await until(
        "document.querySelectorAll('[role=listbox] [role=option]').length===10",
      );
      assert.equal(
        await evaluate("document.documentElement.scrollWidth>innerWidth+1"),
        false,
      );
      await evaluate("document.querySelector('[role=option] button').click()");
      await click("Confirm location");
      await until(
        "document.body.innerText.includes('Confirmed — pending organization save')",
      );
      await click("Select on map");
      assert.equal(
        await evaluate(
          "document.body.innerText.includes('Confirmed — pending organization save')",
        ),
        true,
      );
      await click("Use map centre");
      await until(
        "window.__locationRequests.some(r=>r.path==='/locations/preview-reverse') && document.body.innerText.includes('Preview — confirmation required')",
      );
      await click("Confirm location");
      assert.equal(
        await evaluate("document.documentElement.scrollWidth>innerWidth+1"),
        false,
      );
      assert.equal(
        await evaluate(
          "window.__locationRequests.some(r=>r.path==='/organizations')",
        ),
        false,
      );
      const metrics = await evaluate(
        "({mapHeight:document.querySelector('.location-map').getBoundingClientRect().height,requests:window.__locationRequests.length})",
      );
      assert.ok(metrics.mapHeight <= 280 && metrics.mapHeight >= 240);
      if ([375, 1440].includes(width)) {
        await evaluate(
          "document.querySelector('.organization-location-picker').scrollIntoView({block:'start'})",
        );
        const shot = await cdp("Page.captureScreenshot", {
          format: "png",
          captureBeyondViewport: true,
        });
        await writeFile(
          `${out}/${path.includes("shelters") ? "shelter" : "centre"}-${width}.png`,
          Buffer.from(shot.data, "base64"),
        );
      }
      await click("Clear location");
      assert.equal(
        await evaluate(
          "document.body.innerText.includes('Confirmed — pending organization save')",
        ),
        false,
      );
      await change("#org-privacy", "PROTECTED");
      await until("!document.querySelector('.location-map')");
      const count = await evaluate("window.__locationRequests.length");
      await change("#org-address", "Protected synthetic internal address");
      assert.equal(await evaluate("window.__locationRequests.length"), count);
      results.push({ width, path, passed: true, ...metrics });
    }
  for (const variant of ["long", "empty", "error", "disabled"]) {
    await open(375, "/admin/shelters/new", variant);
    if (variant === "disabled") {
      await change("#org-privacy", "PUBLIC");
      await until(
        "document.body.innerText.includes('Mapbox selection is unavailable')",
      );
      assert.equal(
        await evaluate("!!document.querySelector('.location-map')"),
        false,
      );
    } else {
      await enable();
      await change("[aria-autocomplete=list]", "Synthetic street");
      await until(
        variant === "empty"
          ? "document.body.innerText.includes('No matching address')"
          : variant === "error"
            ? "document.body.innerText.includes('lookup failed')"
            : "document.querySelectorAll('[role=listbox] [role=option]').length===10",
      );
    }
    assert.equal(
      await evaluate("document.documentElement.scrollWidth>innerWidth+1"),
      false,
    );
    results.push({ scene: variant, passed: true });
  }
  assert.deepEqual(errors, []);
  assert.deepEqual(requests, []);
  await writeFile(
    `${out}/results.json`,
    JSON.stringify(
      {
        results,
        errors,
        externalRequests: requests,
        mockSdk: true,
        mockProvider: true,
      },
      null,
      2,
    ),
  );
  console.log(`${results.length} synthetic responsive location checks passed`);
} finally {
  await cdp("Page.close");
  ws.close();
}
