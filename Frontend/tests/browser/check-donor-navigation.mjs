import { connectBrowser, mkdir, writeFile } from "./mapbox-browser.mjs";
const reportDir =
  process.env.MAP_REPORT_DIR ?? "docs/mapbox-migration/donor-navigation";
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
  for (const mode of ["directory-navigation", "unchanged-form-baseline"]) {
    await cdp("Emulation.setDeviceMetricsOverride", {
      width: 390,
      height: 1000,
      deviceScaleFactor: 1,
      mobile: false,
    });
    await cdp("Page.navigate", {
      url: `http://127.0.0.1:5178/tests/browser/donor.html?page=${mode === "directory-navigation" ? "centres" : "form-baseline"}`,
    });
    if (mode === "directory-navigation") {
      await until("document.querySelector('.donor-centre-grid a')!==null");
      await evaluate("document.querySelector('.donor-centre-grid a').click()");
    }
    await until(
      "document.querySelector('#centreId')!==null && document.querySelector('#centreId').options.length>1",
    );
    await new Promise((r) => setTimeout(r, 300));
    const result = await evaluate(
      "({visibleSelection:document.querySelector('#centreId').value,hasSelectedCentreDetails:document.body.innerText.includes('DEMO ONLY: synthetic collection location')})",
    );
    results.push({ mode, ...result });
  }
  await writeFile(
    `${reportDir}/navigation-browser-results.json`,
    JSON.stringify(results, null, 2),
  );
  console.log(JSON.stringify(results));
} finally {
  await cdp("Page.close");
  ws.close();
}
