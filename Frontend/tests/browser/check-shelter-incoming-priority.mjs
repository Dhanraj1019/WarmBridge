import assert from "node:assert/strict";
import { fileURLToPath } from "node:url";
import { connectBrowser, mkdir, writeFile } from "./browser-client.mjs";
let scene = "priority";
const errors = [],
  results = [];
const { cdp, evaluate, until, ws, requests } = await connectBrowser(
  () => scene,
  () => errors,
);
const out = fileURLToPath(
  new URL("../../../docs/shelter-incoming-priority-browser/", import.meta.url),
);
await mkdir(out, { recursive: true });
try {
  for (const width of [375, 390, 640, 768, 1024, 1280, 1440, 1920]) {
    await cdp("Emulation.setDeviceMetricsOverride", {
      width,
      height: 1000,
      deviceScaleFactor: 1,
      mobile: false,
    });
    await cdp("Page.navigate", {
      url: "http://127.0.0.1:5178/tests/browser/shelter-incoming.html?scene=priority",
    });
    await until(
      "document.querySelector('[data-delivery-id=\"awaiting-a\"] .incoming-priority')?.innerText==='Critical priority' && document.querySelector('[data-delivery-id=\"awaiting-b\"] .incoming-priority')?.innerText==='High priority'",
    );
    await evaluate("document.fonts.ready.then(()=>true)");
    await evaluate(
      "[...document.querySelectorAll('[role=tab]')].find(e=>e.textContent==='All deliveries').click()",
    );
    await until(
      "document.querySelectorAll('.incoming-priority').length===11 && ![...document.querySelectorAll('.incoming-priority')].some(e=>e.innerText==='Priority unavailable')",
    );
    const state = await evaluate(
      `({overflow:document.documentElement.scrollWidth>innerWidth+1, cards:[...document.querySelectorAll('.incoming-delivery-card')].map(e=>({id:e.dataset.deliveryId,priority:e.querySelector('.incoming-priority').innerText,status:e.querySelector('.incoming-state').innerText,headerHeight:e.querySelector('header').getBoundingClientRect().height})),clipped:[...document.querySelectorAll('.incoming-priority,.incoming-state')].some(e=>{const r=e.getBoundingClientRect(), c=e.closest('article').getBoundingClientRect();return r.left<c.left||r.right>c.right}),paths:window.__incomingRequests})`,
    );
    assert.equal(state.overflow, false);
    assert.equal(state.clipped, false);
    assert.equal(state.cards.length, 11);
    assert.equal(
      state.cards.find((c) => c.id === "available").priority,
      "Normal priority",
    );
    assert.equal(
      state.cards.find((c) => c.id === "awaiting-a").status,
      "Awaiting verification",
    );
    assert.ok(
      state.cards.every((c) => c.headerHeight < 80),
      `Two badges should fit the existing compact header at ${width}: ${JSON.stringify(state.cards)}`,
    );
    assert.ok(
      state.paths
        .filter((p) => p.startsWith("/requirements"))
        .every((p) => p.startsWith("/requirements/priority-")),
    );
    if ([375, 1440].includes(width)) {
      const shot = await cdp("Page.captureScreenshot", {
        format: "png",
        captureBeyondViewport: true,
      });
      await writeFile(
        `${out}/priority-${width}.png`,
        Buffer.from(shot.data, "base64"),
      );
    }
    results.push({ width, ...state });
  }
  scene = "priority-unavailable";
  await cdp("Page.navigate", {
    url: "http://127.0.0.1:5178/tests/browser/shelter-incoming.html?scene=priority-unavailable",
  });
  await until(
    "document.querySelectorAll('.incoming-priority').length===2 && window.__incomingRequests.includes('/requirements/requirement-a')",
  );
  assert.equal(
    await evaluate(
      "[...document.querySelectorAll('.incoming-priority')].every(e=>e.innerText==='Priority unavailable')",
    ),
    true,
  );
  assert.deepEqual(errors, []);
  assert.deepEqual(requests, []);
  await writeFile(
    `${out}/results.json`,
    JSON.stringify(
      { results, unavailable: true, errors, externalRequests: requests },
      null,
      2,
    ),
  );
  console.log(
    `${results.length} responsive priority checks and unavailable rendering passed`,
  );
} finally {
  await cdp("Page.close");
  ws.close();
}
