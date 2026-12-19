import { connectBrowser, mkdir, writeFile } from "./mapbox-browser.mjs";
const reportDir =
  process.env.MAP_REPORT_DIR ?? "docs/mapbox-migration/shelter-interactions";
let activeScene;
let errors = [];
const {
  cdp,
  evaluate,
  until,
  click,
  ws,
  requests: tileRequests,
} = await connectBrowser(
  () => activeScene,
  () => errors,
);
await mkdir(reportDir, { recursive: true });
await cdp("Page.enable");
await cdp("Runtime.enable");
await cdp("Network.enable");
await cdp("Fetch.enable", { patterns: [{ urlPattern: "https://*" }] });
const results = [];
try {
  await cdp("Emulation.setDeviceMetricsOverride", {
    width: 375,
    height: 1000,
    deviceScaleFactor: 1,
    mobile: false,
  });
  await cdp("Page.navigate", {
    url: "http://127.0.0.1:5178/tests/browser/shelter.html?scene=populated&page=deliveries",
  });
  await until("document.querySelector('#shelter-tab-incoming')!==null");
  await evaluate("document.querySelector('#shelter-tab-incoming').click()");
  await until(
    "document.querySelector('[data-delivery-id=\"available-centre\"] button')!==null",
  );
  await evaluate(
    "document.querySelector('[data-delivery-id=\"available-centre\"] button').click()",
  );
  await click("Show delivery connection map");
  await until(
    "window.__wbFeatures().some(f=>f.properties.state==='AVAILABLE'&&f.properties.selected)",
  );
  results.push({ cardSelectsConnection: true });
  const initialInstances = await evaluate("window.__warmbridgeMaps.length");
  await evaluate(
    "document.querySelector('#shelter-map-delivery').value='assigned';document.querySelector('#shelter-map-delivery').dispatchEvent(new Event('change',{bubbles:true}))",
  );
  await until(
    "document.querySelector('[data-delivery-id=\"assigned\"]').dataset.selected==='true'",
  );
  await evaluate(
    "document.querySelector('.wb-map').scrollIntoView({block:'center'})",
  );
  await until("window.__wbConnectionPoint('available-centre')!==null");
  const point = await evaluate(
    "window.__wbConnectionPoint('available-centre')",
  );
  await cdp("Input.dispatchMouseEvent", {
    type: "mousePressed",
    x: point.x,
    y: point.y,
    button: "left",
    clickCount: 1,
  });
  await cdp("Input.dispatchMouseEvent", {
    type: "mouseReleased",
    x: point.x,
    y: point.y,
    button: "left",
    clickCount: 1,
  });
  await until(
    "document.querySelector('[data-delivery-id=\"available-centre\"]').dataset.selected==='true'",
  );
  results.push({ mapSelectsCard: true });
  await evaluate("document.querySelector('#shelter-tab-all').click()");
  await until("window.__wbConnections()===6");
  if ((await evaluate("window.__warmbridgeMaps.length")) !== initialInstances)
    throw Error("Tab data update recreated the provider map");
  results.push({ reusedForTabData: true });
  for (const width of [1440, 375]) {
    await cdp("Emulation.setDeviceMetricsOverride", {
      width,
      height: 1000,
      deviceScaleFactor: 1,
      mobile: false,
    });
    await new Promise((r) => setTimeout(r, 500));
    const check = await evaluate(
      `(()=>{const bounds=document.querySelector('.wb-map').getBoundingClientRect();return {mapHeight:bounds.height,overflow:document.documentElement.scrollWidth>innerWidth,markersInside:[...document.querySelectorAll('.wb-marker')].every(e=>{const r=e.getBoundingClientRect();return r.left>=bounds.left&&r.right<=bounds.right&&r.top>=bounds.top&&r.bottom<=bounds.bottom}),connectionCount:window.__wbConnections(),selectedConnections:window.__wbSelected(),attribution:!!document.querySelector('.mapboxgl-ctrl-attrib a[href*="openstreetmap"]'),syntheticDirections:!!document.querySelector('a[href*="google.com/maps"]')}})()`,
    );
    if (
      check.overflow ||
      !check.markersInside ||
      !check.attribution ||
      check.syntheticDirections ||
      check.mapHeight !== (width < 640 ? 320 : 400) ||
      check.selectedConnections !== 1
    )
      throw Error(JSON.stringify(check));
    results.push({ width, ...check });
  }
  await click("Hide map");
  await until("!document.querySelector('.wb-map')");
  const closedHeight = await evaluate(
    "document.querySelector('.shelter-connection-map').getBoundingClientRect().height",
  );
  if (closedHeight > 145) throw Error("Reserved closed map space");
  await click("Show delivery connection map");
  await until("window.__wbSelected()>0");
  results.push({ closedHeight, reopened: true });
  await writeFile(
    `${reportDir}/interaction-results.json`,
    JSON.stringify(results, null, 2),
  );
  console.log(JSON.stringify(results));
} finally {
  await cdp("Page.close");
  ws.close();
}
