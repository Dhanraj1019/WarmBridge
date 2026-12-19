import { connectBrowser, mkdir, writeFile } from "./mapbox-browser.mjs";
const reportDir = "docs/mapbox-migration/selection";
const errors = [];
const browser = await connectBrowser(
  () => "selection",
  () => errors,
);
const { cdp, evaluate, until, click, ws } = browser;
const results = [];
try {
  await mkdir(reportDir, { recursive: true });
  await cdp("Emulation.setDeviceMetricsOverride", {
    width: 1440,
    height: 1000,
    deviceScaleFactor: 1,
    mobile: false,
  });
  await cdp("Page.navigate", {
    url: "http://127.0.0.1:5178/tests/browser/maps.html?scene=multiple",
  });
  await click("Confirmed allocations");
  await click("Show delivery connections");
  await until(
    "window.__warmbridgeMaps?.some(r=>!r.removed&&r.map.loaded())&&window.__wbFeatures().length===2",
  );
  const instance = await evaluate("window.__warmbridgeMaps.length");
  await evaluate(
    `[...document.querySelectorAll('button[aria-label="Select delivery delivery-b"]')].find(e=>e.getBoundingClientRect().width>0).click()`,
  );
  await until(
    "window.__wbFeatures().some(f=>f.id==='delivery-b'&&f.properties.selected)",
  );
  results.push({ listSelectsGeoJSONConnection: true });
  await evaluate(
    "document.querySelector('.wb-map').scrollIntoView({block:'center',behavior:'instant'})",
  );
  await new Promise((r) => setTimeout(r, 400));
  await until("window.__wbConnectionPoint('delivery-a')!==null");
  const point = await evaluate("window.__wbConnectionPoint('delivery-a')");
  await evaluate(
    `window.__selectionClick=[];window.__warmbridgeMaps.findLast(r=>!r.removed).map.on('click',e=>{const map=window.__warmbridgeMaps.findLast(r=>!r.removed).map;window.__selectionClick.push({x:e.point.x,y:e.point.y,hits:map.queryRenderedFeatures([[e.point.x-6,e.point.y-6],[e.point.x+6,e.point.y+6]],{layers:map.getStyle().layers.filter(l=>l.source==='wb-deliveries').map(l=>l.id)}).map(f=>f.properties.deliveryId)})});undefined`,
  );
  await cdp("Input.dispatchMouseEvent", { type: "mouseMoved", ...point });
  await cdp("Input.dispatchMouseEvent", {
    type: "mousePressed",
    ...point,
    button: "left",
    clickCount: 1,
  });
  await cdp("Input.dispatchMouseEvent", {
    type: "mouseReleased",
    ...point,
    button: "left",
    clickCount: 1,
  });
  await new Promise((r) => setTimeout(r, 300));
  const selected = await evaluate(
    "window.__wbFeatures().some(f=>f.id==='delivery-a'&&f.properties.selected)",
  );
  if (!selected) {
    console.log(
      JSON.stringify(
        await evaluate(
          `({point:${JSON.stringify(point)},element:document.elementFromPoint(${point.x},${point.y})?.tagName,clicks:window.__selectionClick,bounds:window.__warmbridgeMaps.findLast(r=>!r.removed).map.getCanvas().getBoundingClientRect().toJSON(),features:window.__wbFeatures().map(f=>({id:f.id,selected:f.properties.selected}))})`,
        ),
      ),
    );
    throw Error("Actual canvas click did not select the requested connection");
  }
  results.push({ actualCanvasClickSelectsOverlappingConnection: true });
  await click("Allocation planner");
  await click("Confirmed allocations");
  await until("window.__warmbridgeMaps.findLast(r=>!r.removed).map.loaded()");
  if ((await evaluate("window.__warmbridgeMaps.length")) !== instance)
    throw Error("Application tab switch recreated Mapbox");
  results.push({ instancePreservedAcrossApplicationTabs: true });
  for (const width of [375, 1440]) {
    await cdp("Emulation.setDeviceMetricsOverride", {
      width,
      height: 1000,
      deviceScaleFactor: 1,
      mobile: false,
    });
    await new Promise((r) => setTimeout(r, 350));
    const state = await evaluate(
      `({connections:window.__wbConnections(),selected:window.__wbSelected(),active:window.__warmbridgeMaps.filter(r=>!r.removed).length,overflow:document.documentElement.scrollWidth>innerWidth})`,
    );
    if (
      state.connections !== 2 ||
      state.selected !== 1 ||
      state.active !== 1 ||
      state.overflow
    )
      throw Error("Selection/resize failed");
    results.push({ width, ...state });
  }
  await click("Hide map");
  await until("window.__warmbridgeMaps.every(r=>r.removed)");
  await click("Show delivery connections");
  await until(
    "window.__warmbridgeMaps.filter(r=>!r.removed).length===1&&window.__wbSelected()===1",
  );
  results.push({ cleanupAndReopen: true });
  await writeFile(
    reportDir + "/results.json",
    JSON.stringify({ results, errors, requests: browser.requests }, null, 2),
  );
  console.log(JSON.stringify(results));
} finally {
  await cdp("Page.close");
  ws.close();
}
