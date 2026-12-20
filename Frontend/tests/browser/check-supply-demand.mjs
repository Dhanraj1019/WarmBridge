import assert from "node:assert/strict";
import { fileURLToPath } from "node:url";
import { connectBrowser, mkdir, writeFile } from "./browser-client.mjs";

const phase = process.argv[2] ?? "after";
let scene = "populated";
const errors = [];
const browser = await connectBrowser(
  () => scene,
  () => errors,
);
const { cdp, evaluate, until, click, ws, requests } = browser;
const out = fileURLToPath(
  new URL("../../../docs/allocation-supply-demand-browser/", import.meta.url),
);
await mkdir(out, { recursive: true });
const results = [];
async function open(width, variant = "populated") {
  scene = variant;
  await cdp("Emulation.setDeviceMetricsOverride", {
    width,
    height: 1100,
    deviceScaleFactor: 1,
    mobile: false,
  });
  await cdp("Page.navigate", {
    url: `http://127.0.0.1:5178/tests/browser/supply-demand.html?scene=${variant}`,
  });
  await until("!!document.querySelector('#allocation-tab-supply')");
  await click("Supply & demand");
  if (variant !== "loading")
    await until(
      "!document.querySelector('#allocation-panel-supply').innerText.includes('Loading ')",
    );
}
async function screenshot(width) {
  await evaluate(
    "document.querySelector('#allocation-panel-supply').scrollIntoView({block:'start'})",
  );
  for (const full of [true, false]) {
    const shot = await cdp("Page.captureScreenshot", {
      format: "png",
      captureBeyondViewport: full,
    });
    await writeFile(
      `${out}/${phase}-${width}${full ? "" : "-panel"}.png`,
      Buffer.from(shot.data, "base64"),
    );
  }
}
try {
  for (const width of phase === "before"
    ? [375, 1440]
    : [375, 390, 640, 768, 1024, 1280, 1440, 1920]) {
    await open(width);
    const state = await evaluate(
      `({overflow:document.documentElement.scrollWidth>innerWidth+1, maps:document.querySelectorAll('canvas,.mapboxgl-map,.leaflet-container').length, directions:document.querySelectorAll('#allocation-panel-supply a[href*="google.com/maps"]').length})`,
    );
    assert.equal(state.overflow, false);
    assert.equal(state.maps, 0);
    assert.equal(state.directions, 2);
    if (phase === "after") {
      const layout = await evaluate(
        `({columns:getComputedStyle(document.querySelector('.sd-panels')).gridTemplateColumns.split(' ').length, stock:document.querySelectorAll('.sd-stock-card').length, demand:document.querySelectorAll('.sd-demand-card').length, locationsBelow:document.querySelector('.sd-locations').getBoundingClientRect().top>document.querySelector('.sd-panels').getBoundingClientRect().bottom-1})`,
      );
      assert.equal(layout.columns, width >= 1280 ? 2 : 1);
      assert.equal(layout.stock, 4);
      assert.equal(layout.demand, 3);
      assert.equal(layout.locationsBelow, true);
      await open(width, "long");
      assert.equal(
        await evaluate("document.documentElement.scrollWidth>innerWidth+1"),
        false,
      );
      results.push({ width, scene: "long", overflow: false });
      await open(width);
    }
    if ([375, 1440].includes(width)) await screenshot(width);
    results.push({ width, ...state });
  }
  if (phase === "after") {
    for (const variant of ["empty", "error", "missing", "loading"]) {
      await open(375, variant);
      const state = await evaluate(
        `({overflow:document.documentElement.scrollWidth>innerWidth+1, text:document.querySelector('#allocation-panel-supply').innerText, alerts:document.querySelectorAll('#allocation-panel-supply [role="alert"]').length})`,
      );
      assert.equal(state.overflow, false);
      if (variant === "empty")
        assert.match(state.text, /No inventory on this page/);
      if (variant === "error") assert.equal(state.alerts, 3);
      if (variant === "missing") {
        assert.equal(state.alerts, 1);
        assert.match(state.text, /Demand could not be loaded/);
        assert.doesNotMatch(state.text, /0 blanket unallocated/);
      }
      if (variant === "loading") {
        assert.match(state.text, /Loading inventory/);
        assert.match(state.text, /Unavailable/);
      }
      results.push({
        scene: variant,
        width: 375,
        overflow: state.overflow,
        alerts: state.alerts,
      });
    }
    await open(390);
    for (const [name, path] of [
      ["inventory", "/inventory"],
      ["demand", "/requirements"],
      ["organizations", "/organizations"],
    ]) {
      const prior = await evaluate("window.__supplyRequests.length");
      await click(`Next ${name}`);
      await until(
        `document.querySelector('nav[aria-label="${name} pagination"]').innerText.includes('Page 2') && !document.querySelector('#allocation-panel-supply').innerText.includes('Loading ')`,
      );
      const calls = await evaluate(`window.__supplyRequests.slice(${prior})`);
      assert.equal(calls.length, 1);
      const url = new URL(calls[0], "https://warmbridge.test");
      assert.equal(url.pathname, path);
      assert.equal(url.searchParams.get("limit"), "25");
      assert.ok(url.searchParams.get("cursor"));
      assert.equal(
        await evaluate(
          `[...document.querySelectorAll('button')].find(e=>e.textContent.trim()==='Next ${name}').disabled`,
        ),
        true,
      );
    }
    results.push({ scene: "independent pagination", width: 390, passed: true });
    for (const name of ["inventory", "demand", "organizations"])
      await click(`Previous ${name}`);
    await until(
      "document.querySelectorAll('.sd-stock-card').length===4 && document.querySelectorAll('.sd-demand-card').length===3 && document.querySelectorAll('.sd-location-card').length===4",
    );
    for (const [label, selector] of [
      ["stock", ".sd-stock-card"],
      ["demand", ".sd-demand-card"],
      ["locations", ".sd-locations"],
    ]) {
      await evaluate(
        `document.querySelector('${selector}').scrollIntoView({block:'start'})`,
      );
      const shot = await cdp("Page.captureScreenshot", {
        format: "png",
        captureBeyondViewport: false,
      });
      await writeFile(
        `${out}/after-390-${label}.png`,
        Buffer.from(shot.data, "base64"),
      );
    }
  }
  assert.deepEqual(errors, []);
  assert.deepEqual(requests, []);
  await writeFile(
    `${out}/${phase}-results.json`,
    JSON.stringify({ results, errors, externalRequests: requests }, null, 2),
  );
  console.log(
    `${phase}: ${results.length} responsive checks passed; no external requests`,
  );
} finally {
  await cdp("Page.close");
  ws.close();
}
