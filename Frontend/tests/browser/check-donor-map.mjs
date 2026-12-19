import { connectBrowser, mkdir, writeFile } from "./mapbox-browser.mjs";
const reportDir =
  process.env.MAP_REPORT_DIR ?? "docs/mapbox-migration/donor-map";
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
    url: "http://127.0.0.1:5178/tests/browser/donor.html?page=centres",
  });
  await until("document.querySelector('.donor-centre-grid button')!==null");
  await evaluate(
    "document.querySelectorAll('.donor-centre-grid button')[1].click()",
  );
  await click("Show collection centre map");
  await until("document.querySelectorAll('.wb-marker').length===6");
  await until(
    "document.querySelector('.map-workspace-aside').innerText.includes('Northern community')",
  );
  await evaluate("[...document.querySelectorAll('.wb-marker')].at(-1).click()");
  await until(
    "document.querySelectorAll('.donor-centre-card')[5].dataset.selected==='true'",
  );
  for (const width of [1440, 375]) {
    await cdp("Emulation.setDeviceMetricsOverride", {
      width,
      height: 1000,
      deviceScaleFactor: 1,
      mobile: false,
    });
    await new Promise((r) => setTimeout(r, 600));
    const check = await evaluate(
      `(()=>{const map=document.querySelector('.wb-map').getBoundingClientRect();const marker=[...document.querySelectorAll('.wb-marker')].at(-1).getBoundingClientRect();return {mapHeight:map.height,markerInside:marker.x>=map.x&&marker.right<=map.right&&marker.y>=map.y&&marker.bottom<=map.bottom,overflow:document.documentElement.scrollWidth>innerWidth,attribution:!!document.querySelector('.mapboxgl-ctrl-attrib a[href*="openstreetmap"]'),externalDirections:!!document.querySelector('a[href*="google.com/maps"]')}})()`,
    );
    if (
      !check.markerInside ||
      check.overflow ||
      !check.attribution ||
      check.externalDirections ||
      check.mapHeight !== (width < 640 ? 320 : 400)
    )
      throw Error(JSON.stringify(check));
    results.push({ width, ...check });
  }
  await click("Hide map");
  await until("!document.querySelector('.wb-map')");
  await click("Show collection centre map");
  await until("document.querySelectorAll('.wb-marker').length===6");
  results.push({
    reopened: true,
    selectionPreserved: await evaluate(
      "document.querySelectorAll('.donor-centre-card')[5].dataset.selected==='true'",
    ),
  });
  await writeFile(
    `${reportDir}/map-interaction-results.json`,
    JSON.stringify(results, null, 2),
  );
  console.log(JSON.stringify(results));
} finally {
  await cdp("Page.close");
  ws.close();
}
