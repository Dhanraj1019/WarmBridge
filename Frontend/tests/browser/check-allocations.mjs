import { connectBrowser, mkdir, writeFile } from "./mapbox-browser.mjs";
const reportDir =
  process.env.MAP_REPORT_DIR ?? "docs/mapbox-migration/allocations";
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
async function inspect(name, width, screenshot = false) {
  await new Promise((r) => setTimeout(r, 220));
  const layout = await evaluate(`(() => {
   const visible=e=>e.getBoundingClientRect().width>0&&e.getBoundingClientRect().height>0;
   const map=document.querySelector('.allocation-selected .map-workspace-visual');
   return {overflow:document.documentElement.scrollWidth>innerWidth,
     closedMapHeight: document.querySelector('.allocation-selected header button[aria-expanded="false"]') ? map?.getBoundingClientRect().height??0 : 0,
     brokenImages:[...document.images].filter(i=>visible(i)&&i.complete&&!i.naturalWidth).length,
     mapHeight:document.querySelector('.wb-map')?.getBoundingClientRect().height??0,
     markers:[...document.querySelectorAll('.wb-marker')].filter(visible).length};
 })()`);
  results.push({ name, width, ...layout, errors: [...errors] });
  if (layout.overflow || layout.brokenImages || errors.length)
    throw Error(JSON.stringify(results.at(-1)));
  if (name === "confirmed-closed" && layout.closedMapHeight !== 0)
    throw Error("Closed map reserves space");
  if (screenshot) {
    const { cssContentSize: size } = await cdp("Page.getLayoutMetrics");
    const shot = await cdp("Page.captureScreenshot", {
      format: "png",
      captureBeyondViewport: true,
      clip: { x: 0, y: 0, width: size.width, height: size.height, scale: 1 },
    });
    await writeFile(
      `${reportDir}/${name}-${width}.png`,
      Buffer.from(shot.data, "base64"),
    );
  }
}
try {
  for (const scene of [
    "populated",
    "empty",
    "error",
    "loading",
    "missing",
    "long",
  ]) {
    activeScene = scene;
    errors = [];
    await cdp("Page.navigate", {
      url:
        "http://127.0.0.1:5178/tests/browser/allocations.html?scene=" + scene,
    });
    await until("document.querySelector('[role=tab]')!==null");
    await click("Generate allocation preview");
    if (scene !== "loading")
      await until("!document.querySelector('#allocation-category').disabled");
    for (const width of [375, 640, 768, 1024, 1280, 1440, 1920]) {
      await cdp("Emulation.setDeviceMetricsOverride", {
        width,
        height: 1000,
        deviceScaleFactor: 1,
        mobile: false,
      });
      await click("Allocation planner");
      await inspect(scene + "-planner", width, [375, 1440].includes(width));
      if (scene === "populated") {
        await evaluate(
          `document.querySelector('[aria-label="Review proposal 1"]').click()`,
        );
        await until("document.querySelector('dialog[open]')!==null");
        const dialogFits = await evaluate(
          "(() => {const r=document.querySelector('dialog[open]').getBoundingClientRect();return r.x>=0&&r.y>=0&&r.right<=innerWidth&&r.bottom<=innerHeight})()",
        );
        if (!dialogFits)
          throw Error("Review dialog outside viewport at " + width);
        await inspect(
          "confirmation-review",
          width,
          [375, 1440].includes(width),
        );
        await click("Back to details");
      }
      await click("Confirmed allocations");
      await inspect(
        "confirmed-closed",
        width,
        scene === "populated" && [375, 1440].includes(width),
      );
      if (!["empty", "error", "loading"].includes(scene)) {
        if (scene !== "missing") {
          await click("Show delivery connections");
          await until("document.querySelector('.wb-marker')!==null");
          await inspect(
            scene + "-map-open",
            width,
            [375, 1440].includes(width),
          );
          await click("Supply & demand");
          await click("Confirmed allocations");
          await inspect(scene + "-map-return", width);
          await click("Hide map");
          await inspect("confirmed-closed", width);
        } else
          await inspect(
            "missing-coordinates",
            width,
            [375, 1440].includes(width),
          );
      }
      await click("Supply & demand");
      await inspect(
        scene + "-supply",
        width,
        scene === "populated" && [375, 1440].includes(width),
      );
    }
  }
  await writeFile(
    `${reportDir}/browser-results.json`,
    JSON.stringify({ results, tileRequests }, null, 2),
  );
  console.log(`${results.length} responsive/state checks passed`);
} finally {
  await writeFile(
    `${reportDir}/browser-results.json`,
    JSON.stringify({ results, tileRequests }, null, 2),
  );
  await cdp("Page.close");
  ws.close();
}
