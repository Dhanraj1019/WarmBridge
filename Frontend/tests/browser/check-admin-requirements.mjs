import assert from "node:assert/strict";
import { fileURLToPath } from "node:url";
import {
  connectBrowser,
  mkdir,
  writeFile,
  readFile,
} from "./browser-client.mjs";
const phase = process.argv.includes("--before") ? "before" : "after";
let scene = "populated";
const errors = [],
  results = [];
const { cdp, evaluate, until, click, ws, requests } = await connectBrowser(
  () => scene,
  () => errors,
);
const out = fileURLToPath(
  new URL("../../../docs/admin-requirements-browser/", import.meta.url),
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
    url: `http://127.0.0.1:5178/tests/browser/admin-requirements.html?scene=${variant}`,
  });
  await until("!!document.querySelector('h1')");
  if (variant !== "loading")
    await until("!document.body.innerText.includes('Loading requirements')");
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
      "({overflow:document.documentElement.scrollWidth>innerWidth+1,cards:document.querySelectorAll('a[href^=\"/admin/requirements/\"]').length,heights:[...document.querySelectorAll('a[href^=\"/admin/requirements/\"]')].map(e=>e.closest('section').getBoundingClientRect().height)})",
    );
    assert.equal(state.overflow, false);
    assert.equal(state.cards, 4);
    if (phase === "after") {
      const layout = await evaluate(
        `({columns:getComputedStyle(document.querySelector('.ar-grid')).gridTemplateColumns.split(' ').length,clipped:[...document.querySelectorAll('.ar-badges > span,.ar-metrics > div')].some(e=>{const r=e.getBoundingClientRect(),c=e.closest('.admin-requirement-card').getBoundingClientRect();return r.right>c.right||r.left<c.left}),rows:[...document.querySelectorAll('.admin-requirement-card')].map(e=>({top:e.getBoundingClientRect().top,bottom:e.getBoundingClientRect().bottom})),names:document.querySelectorAll('.ar-shelter').length})`,
      );
      assert.equal(layout.columns, width >= 1280 ? 2 : 1);
      assert.equal(layout.clipped, false);
      assert.equal(layout.names, 4);
      if (width >= 1280)
        for (const index of [0, 2])
          assert.ok(
            Math.abs(
              layout.rows[index].bottom - layout.rows[index + 1].bottom,
            ) < 1,
          );
      if ([375, 1440].includes(width)) {
        const before = JSON.parse(await readFile(`${out}/before-results.json`));
        const prior = before.results.find((row) => row.width === width);
        assert.ok(
          state.heights[0] < prior.heights[0],
          `Expected a more compact first card at ${width}px`,
        );
      }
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
    for (const variant of ["empty", "loading", "error", "missing"]) {
      await open(375, variant);
      const text = await evaluate("document.body.innerText");
      if (variant === "empty")
        assert.match(text, /No requirements on this page/);
      if (variant === "loading") assert.match(text, /Loading requirements/);
      if (variant === "error")
        assert.match(text, /Requirements could not be loaded/);
      if (variant === "missing") assert.match(text, /Shelter shelter-a/);
      assert.equal(
        await evaluate("document.documentElement.scrollWidth>innerWidth+1"),
        false,
      );
      results.push({ width: 375, scene: variant, overflow: false });
    }
    await open(390);
    await evaluate("document.querySelector('.ar-footer summary').click()");
    assert.equal(
      await evaluate("document.querySelector('.ar-footer details').open"),
      true,
    );
    assert.equal(
      await evaluate(
        "document.querySelector('.ar-footer details').innerText.includes('requirement-a')",
      ),
      true,
    );
    await evaluate("document.querySelector('.ar-footer a').click()");
    await until(
      "document.querySelector('h1')?.textContent==='Requirement details'",
    );
    await evaluate(
      "[...document.querySelectorAll('a')].find(e=>e.textContent.trim()==='Back to requirements').click()",
    );
    await until(
      "document.querySelectorAll('.admin-requirement-card').length===4",
    );
    await click("Next requirements");
    await until(
      "document.body.innerText.includes('No requirements on this page')",
    );
    assert.ok(
      await evaluate(
        "window.__requirementRequests.some(path=>path==='/requirements?limit=25&cursor=requirements-next')",
      ),
    );
    await click("Previous requirements");
    await until(
      "document.querySelectorAll('.admin-requirement-card').length===4",
    );
    await evaluate(
      "document.querySelector('#requirement-category').value='SOCKS';document.querySelector('#requirement-category').dispatchEvent(new Event('change',{bubbles:true}))",
    );
    await until(
      "document.querySelectorAll('.admin-requirement-card').length===1",
    );
    await evaluate(
      "document.querySelector('#requirement-status').value='OPEN';document.querySelector('#requirement-status').dispatchEvent(new Event('change',{bubbles:true}))",
    );
    await until(
      "window.__requirementRequests.some(path=>path==='/requirements?limit=25&category=SOCKS&status=OPEN') && document.querySelectorAll('.admin-requirement-card').length===1",
    );
    const prior = await evaluate(
      "window.__requirementRequests.filter(path=>path.startsWith('/requirements?')).length",
    );
    await click("Refresh requirements");
    await until(
      `window.__requirementRequests.filter(path=>path.startsWith('/requirements?')).length===${prior + 1}`,
    );
    results.push({
      width: 390,
      scene: "references, navigation, filters, cursor and refresh",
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
