import assert from "node:assert/strict";
import { fileURLToPath } from "node:url";
import { connectBrowser, mkdir, writeFile } from "./browser-client.mjs";
const phase = process.argv.includes("--before") ? "before" : "after";
let scene = "populated";
const errors = [],
  results = [];
const { cdp, evaluate, until, ws, requests } = await connectBrowser(
  () => scene,
  () => errors,
);
const out = fileURLToPath(
  new URL("../../../docs/analytics-layout-browser/", import.meta.url),
);
await mkdir(out, { recursive: true });
try {
  for (const width of phase === "before"
    ? [375, 1440]
    : [375, 390, 640, 768, 1024, 1280, 1440, 1920]) {
    await cdp("Emulation.setDeviceMetricsOverride", {
      width,
      height: 1000,
      deviceScaleFactor: 1,
      mobile: false,
    });
    await cdp("Page.navigate", {
      url: "http://127.0.0.1:5180/tests/browser/analytics.html",
    });
    await until("!!document.querySelector('.analytics-inventory-stack')");
    await evaluate("document.fonts.ready.then(()=>new Promise(resolve=>setTimeout(()=>resolve(true),300)))");
    const state = await evaluate(
      `({overflow:document.documentElement.scrollWidth>innerWidth+1, states:document.querySelectorAll('.analytics-inventory-stack [data-state]').length,deliveryStates:document.querySelectorAll('.analytics-state-bar').length,columns:document.querySelector('.analytics-performance-grid')?getComputedStyle(document.querySelector('.analytics-performance-grid')).gridTemplateColumns.split(' ').length:null})`,
    );
    assert.equal(state.overflow, false);
    assert.equal(state.states, 6);
    assert.equal(state.deliveryStates, 6);
    if (phase === "after")
      assert.equal(state.columns, width >= 1280 ? 3 : width >= 640 ? 2 : 1);
    if (phase === "after") {
      const colors = await evaluate("[...document.querySelectorAll('.analytics-inventory-stack [data-state]')].map(e=>getComputedStyle(e).backgroundColor)");
      assert.deepEqual(colors, ["rgb(39, 132, 90)", "rgb(197, 139, 57)", "rgb(82, 122, 148)", "rgb(20, 83, 45)", "rgb(169, 77, 77)", "rgb(100, 116, 139)"]);
      await evaluate("document.querySelector('.analytics-inventory-overview details').open=true");
      assert.equal(await evaluate("document.documentElement.scrollWidth>innerWidth+1"), false);
      assert.equal(await evaluate("document.querySelectorAll('.analytics-inventory-overview thead th').length"), 8);
      await evaluate("document.querySelector('.analytics-inventory-overview details').open=false");
      assert.equal(await evaluate("document.querySelectorAll('.analytics-kpi').length"), 8);
    }
    if ([375, 1440].includes(width)) {
      // Keep the entire capture inside the viewport so CDP does not resize it
      // while capturing an offscreen clip and shift responsive content.
      await cdp("Emulation.setDeviceMetricsOverride", { width, height: 6000, deviceScaleFactor: 1, mobile: false });
      await evaluate("document.documentElement.style.overflowY='scroll'; document.fonts.ready.then(()=>new Promise(resolve=>setTimeout(()=>resolve(true),300)))");
      const clip = await evaluate(
        `(()=>{const cards=[...document.querySelectorAll('.analytics-page h2')].filter(e=>['Current inventory distribution','Delivery performance'].includes(e.textContent)).map(e=>(e.closest('.analytics-inventory-delivery')??e.closest('section')).getBoundingClientRect());const x=Math.min(...cards.map(r=>r.x)),y=Math.min(...cards.map(r=>r.y));return{x:x+scrollX,y:y+scrollY,width:Math.max(...cards.map(r=>r.right))-x,height:Math.max(...cards.map(r=>r.bottom))-y,scale:1}})()`,
      );
      const shot = await cdp("Page.captureScreenshot", {
        format: "png",
        captureBeyondViewport: false,
        clip,
      });
      await writeFile(
        `${out}/${phase}-${width}.png`,
        Buffer.from(shot.data, "base64"),
      );
      await evaluate("document.documentElement.style.overflowY=''");
      await cdp("Emulation.setDeviceMetricsOverride", { width, height: 1000, deviceScaleFactor: 1, mobile: false });
    }
    results.push({ width, ...state });
  }
  if (phase === "after") {
    for (const width of [375, 390, 640, 768, 1024, 1280, 1440, 1920]) {
      for (const variant of [
        "empty",
        "layout-missing-samples",
        "layout-large",
      ]) {
        scene = variant;
        await cdp("Emulation.setDeviceMetricsOverride", {
          width,
          height: 1000,
          deviceScaleFactor: 1,
          mobile: false,
        });
        await cdp("Page.navigate", {
          url: `http://127.0.0.1:5180/tests/browser/analytics.html?scene=${variant}`,
        });
        await until(
          "!!document.querySelector('.analytics-inventory-delivery')",
        );
        const state = await evaluate(
          `({overflow:document.documentElement.scrollWidth>innerWidth+1,text:document.querySelector('.analytics-inventory-delivery').innerText,groups:document.querySelectorAll('.analytics-performance-grid > section').length})`,
        );
        assert.equal(state.overflow, false);
        assert.equal(state.groups, 3);
        if (variant === "empty") {
          assert.match(
            state.text,
            /No inventory quantities have been recorded/,
          );
          assert.match(state.text, /No deliveries have been recorded/);
          assert.match(state.text, /Unavailable/);
        }
        if (variant === "layout-missing-samples") {
          assert.match(state.text, /0 samples · 7 unavailable/);
          assert.match(state.text, /2 samples · 1 unavailable/);
        }
        if (variant === "layout-large")
          assert.match(state.text, /90,00,00,00,00,000/);
        results.push({
          width,
          scene: variant,
          overflow: state.overflow,
          groups: state.groups,
        });
      }
    }
  }
  assert.deepEqual(errors, []);
  assert.deepEqual(requests, []);
  await writeFile(
    `${out}/${phase}-results.json`,
    JSON.stringify({ results, errors, externalRequests: requests }, null, 2),
  );
  console.log(`${phase}: ${results.length} layout checks passed`);
} finally {
  await cdp("Page.close");
  ws.close();
}
