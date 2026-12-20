import assert from "node:assert/strict";
import { fileURLToPath } from "node:url";
import { connectBrowser, mkdir, writeFile } from "./browser-client.mjs";
const phase = process.argv.includes("--before") ? "before" : "after";
let scene = "populated";
const errors = [],
  results = [];
const { cdp, evaluate, until, click, ws, requests } = await connectBrowser(
  () => scene,
  () => errors,
);
const out = fileURLToPath(
  new URL("../../../docs/shelter-incoming-browser/", import.meta.url),
);
await mkdir(out, { recursive: true });
async function open(width, variant = "populated") {
  scene = variant;
  await cdp("Emulation.setDeviceMetricsOverride", {
    width,
    height: 1000,
    deviceScaleFactor: 1,
    mobile: false,
  });
  await cdp("Page.navigate", {
    url: `http://127.0.0.1:5178/tests/browser/shelter-incoming.html?scene=${variant}`,
  });
  await until("!!document.querySelector('h1')");
  if (variant !== "loading")
    await until("!document.body.innerText.includes('Loading deliveries')");
  await evaluate(
    "document.fonts.ready.then(()=>new Promise(resolve=>setTimeout(()=>resolve(true),250)))",
  );
}
try {
  for (const width of phase === "before"
    ? [375, 1440]
    : [375, 390, 640, 768, 1024, 1280, 1440, 1920]) {
    await open(width);
    const state = await evaluate(
      "({overflow:document.documentElement.scrollWidth>innerWidth+1,cards:document.querySelectorAll('[aria-label=\"Delivery records\"] article').length,heights:[...document.querySelectorAll('[aria-label=\"Delivery records\"] article')].map(e=>e.getBoundingClientRect().height)})",
    );
    assert.equal(state.overflow, false);
    assert.equal(state.cards, 2);
    if (phase === "after") {
      const layout = await evaluate(
        `({columns:getComputedStyle(document.querySelector('.shelter-delivery-grid')).gridTemplateColumns.split(' ').length,clipped:[...document.querySelectorAll('.incoming-state,.incoming-card-actions a,.incoming-card-actions button')].some(e=>{const r=e.getBoundingClientRect(),c=e.closest('article').getBoundingClientRect();return r.left<c.left||r.right>c.right}),addressesInCards:document.querySelector('[aria-label="Delivery records"]').innerText.includes('synthetic pickup address')})`,
      );
      assert.equal(layout.columns, width >= 1440 ? 3 : width >= 640 ? 2 : 1);
      assert.equal(layout.clipped, false);
      assert.equal(layout.addressesInCards, false);
      await evaluate(
        "document.querySelector('[data-delivery-id=\"awaiting-b\"] button').click()",
      );
      assert.equal(
        await evaluate(
          "document.querySelector('#shelter-location-delivery').value",
        ),
        "awaiting-b",
      );
      assert.equal(
        await evaluate(
          "document.querySelector('[data-delivery-id=\"awaiting-b\"] button').getAttribute('aria-pressed')",
        ),
        "true",
      );
    }
    if ([375, 1440].includes(width)) {
      const shot = await cdp("Page.captureScreenshot", {
        format: "png",
        captureBeyondViewport: true,
      });
      await writeFile(
        `${out}/${phase}-${width}.png`,
        Buffer.from(shot.data, "base64"),
      );
    }
    results.push({ width, ...state });
    if (phase === "after") {
      await open(width, "long");
      assert.equal(
        await evaluate("document.documentElement.scrollWidth>innerWidth+1"),
        false,
      );
      results.push({ width, scene: "long", overflow: false });
    }
  }
  if (phase === "after") {
    for (const variant of ["missing", "empty", "error", "loading"]) {
      await open(375, variant);
      const state = await evaluate(
        "({overflow:document.documentElement.scrollWidth>innerWidth+1,text:document.body.innerText,links:document.querySelectorAll('a[href*=\"google.com/maps\"]').length})",
      );
      assert.equal(state.overflow, false);
      assert.equal(state.links, 0);
      if (variant === "missing")
        assert.match(state.text, /Coordinates unavailable/);
      if (variant === "empty")
        assert.match(
          state.text,
          /No deliveries awaiting verification on this page/,
        );
      if (variant === "loading") assert.match(state.text, /Loading deliveries/);
      if (variant === "error")
        assert.match(
          state.text,
          /could not load|could not be loaded|try again/i,
        );
      results.push({ width: 375, scene: variant, overflow: false });
    }
    await open(1440);
    await click("All deliveries");
    await until(
      "document.querySelectorAll('.incoming-delivery-card').length===11",
    );
    const states = await evaluate(
      "[...document.querySelectorAll('.incoming-state')].map(e=>e.dataset.state)",
    );
    assert.deepEqual(
      [...new Set(states)].sort(),
      [
        "AVAILABLE",
        "ASSIGNED",
        "AWAITING_VERIFICATION",
        "CANCELLED",
        "IN_TRANSIT",
        "VERIFIED",
      ].sort(),
    );
    const zero = await evaluate(
      "document.querySelector('[data-delivery-id=\"zero\"]').innerText",
    );
    assert.match(zero, /Verified received\s+0 jackets/);
    assert.match(zero, /Missing quantity\s+50 jackets/);
    assert.equal(
      await evaluate(
        "document.querySelector('[data-delivery-id=\"cancelled\"] button')===null",
      ),
      true,
    );
    const shot = await cdp("Page.captureScreenshot", {
      format: "png",
      captureBeyondViewport: true,
    });
    await writeFile(
      `${out}/after-1440-all-states.png`,
      Buffer.from(shot.data, "base64"),
    );
    await click("History");
    await until(
      "document.querySelectorAll('.incoming-delivery-card').length===6",
    );
    await click("Incoming");
    await until(
      "document.querySelectorAll('.incoming-delivery-card').length===3",
    );
    await click("Awaiting verification");
    await until(
      "document.querySelectorAll('.incoming-delivery-card').length===2",
    );
    await evaluate(
      "document.querySelector('[data-delivery-id=\"awaiting-a\"] a').click()",
    );
    await until(
      "document.querySelector('h1')?.textContent==='Delivery details' && document.body.innerText.includes('Next authorized action') && !document.body.innerText.includes('Loading requirement fulfillment')",
    );
    const detail = await evaluate("document.body.innerText");
    for (const text of [
      "Reference details",
      "Recorded delivery timeline",
      "Next authorized action",
      "DEMO ONLY: synthetic pickup address",
      "DEMO ONLY: synthetic shelter address",
      "Target quantity",
    ])
      assert.ok(detail.includes(text), `Detail content missing: ${text}`);
    await evaluate(
      "[...document.querySelectorAll('a')].find(e=>e.textContent.trim()==='Back to deliveries').click()",
    );
    await until(
      "document.querySelectorAll('.incoming-delivery-card').length===2",
    );
    await click("Next deliveries");
    await until(
      "document.body.innerText.includes('No deliveries awaiting verification on this page')",
    );
    assert.ok(
      await evaluate(
        "window.__incomingRequests.some(path=>path==='/deliveries?limit=25&includeLocations=true&cursor=incoming-next')",
      ),
    );
    await click("Previous deliveries");
    await until(
      "document.querySelectorAll('.incoming-delivery-card').length===2",
    );
    await evaluate(
      "document.querySelector('#delivery-category').value='SOCKS';document.querySelector('#delivery-category').dispatchEvent(new Event('change',{bubbles:true}))",
    );
    await until(
      "document.querySelectorAll('.incoming-delivery-card').length===1",
    );
    await evaluate(
      "document.querySelector('#delivery-state').value='AWAITING_VERIFICATION';document.querySelector('#delivery-state').dispatchEvent(new Event('change',{bubbles:true}))",
    );
    await until(
      "window.__incomingRequests.some(path=>path==='/deliveries?limit=25&category=SOCKS&state=AWAITING_VERIFICATION&includeLocations=true') && document.querySelectorAll('.incoming-delivery-card').length===1",
    );
    const prior = await evaluate(
      "window.__incomingRequests.filter(path=>path.startsWith('/deliveries?')).length",
    );
    await click("Refresh deliveries");
    await until(
      `window.__incomingRequests.filter(path=>path.startsWith('/deliveries?')).length===${prior + 1}`,
    );
    results.push({
      width: 1440,
      scene: "all states, tabs, details, cursor, filters and refresh",
      passed: true,
    });
  }
  assert.deepEqual(errors, []);
  assert.deepEqual(requests, []);
  await writeFile(
    `${out}/${phase}-results.json`,
    JSON.stringify({ results, errors, externalRequests: requests }, null, 2),
  );
  console.log(`${phase}: ${results.length} responsive checks passed`);
} finally {
  await cdp("Page.close");
  ws.close();
}
