import {
  connectBrowser,
  mkdir,
  writeFile,
  readFile,
} from "./mapbox-browser.mjs";
const reportDir =
  process.env.MAP_REPORT_DIR ?? "docs/mapbox-migration/volunteer-preservation";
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
const results = [];
await mkdir(reportDir, { recursive: true });
await cdp("Page.enable");
await cdp("Runtime.enable");
await cdp("Network.enable");
await cdp("Fetch.enable", { patterns: [{ urlPattern: "https://*" }] });
try {
  for (const width of [375, 1440]) {
    await cdp("Emulation.setDeviceMetricsOverride", {
      width,
      height: 1000,
      deviceScaleFactor: 1,
      mobile: false,
    });
    await cdp("Page.navigate", {
      url: "http://127.0.0.1:5178/tests/browser/allocations.html?scene=populated",
    });
    await until("document.querySelector('[role=tab]')!==null");
    await click("Generate allocation preview");
    await until("!document.querySelector('#allocation-category').disabled");
    for (const [tab, filename] of [
      ["Allocation planner", "populated-planner"],
      ["Confirmed allocations", "confirmed-closed"],
      ["Supply & demand", "populated-supply"],
    ]) {
      await click(tab);
      await evaluate("document.fonts.ready.then(()=>true)");
      await new Promise((r) => setTimeout(r, 300));
      const { cssContentSize: size } = await cdp("Page.getLayoutMetrics");
      const shot = await cdp("Page.captureScreenshot", {
        format: "png",
        captureBeyondViewport: true,
        clip: { x: 0, y: 0, width: size.width, height: size.height, scale: 1 },
      });
      const bytes = Buffer.from(shot.data, "base64"),
        approved = await readFile(
          `docs/allocations-refinement/${filename}-${width}.png`,
        );
      await writeFile(
        `${reportDir}/preserved-admin-${filename}-${width}.png`,
        bytes,
      );
      results.push({
        tab,
        width,
        byteIdentical: bytes.equals(approved),
        overflow: await evaluate(
          "document.documentElement.scrollWidth>innerWidth",
        ),
      });
    }
  }
  await writeFile(
    `${reportDir}/admin-preservation.json`,
    JSON.stringify({ results, errors }, null, 2),
  );
  console.log(results);
} finally {
  await cdp("Page.close");
  ws.close();
}
