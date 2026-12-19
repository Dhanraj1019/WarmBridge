import { connectBrowser, mkdir, writeFile } from "./mapbox-browser.mjs";
const reportDir = process.env.MAP_REPORT_DIR ?? "docs/mapbox-migration/donor";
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
const phase = process.env.DONOR_PHASE ?? "after";
const results = [];
try {
  for (const scene of process.env.DONOR_SCENES?.split(",") ??
    (phase === "before"
      ? ["populated", "empty"]
      : ["populated", "empty", "missing", "loading", "error", "tile-failure"]))
    for (const page of ["donations", "centres"])
      for (const width of phase === "before"
        ? [375, 1440]
        : scene === "populated"
          ? [375, 390, 640, 768, 1024, 1280, 1440, 1920]
          : [375, 1440]) {
        activeScene = scene;
        errors = [];
        await cdp("Emulation.setDeviceMetricsOverride", {
          width,
          height: 1000,
          deviceScaleFactor: 1,
          mobile: false,
        });
        await cdp("Page.navigate", {
          url: `http://127.0.0.1:5178/tests/browser/donor.html?scene=${scene}&page=${page}`,
        });
        await until(
          "document.querySelector('h1') && document.body.innerText.includes(" +
            JSON.stringify(
              scene === "loading"
                ? "Loading"
                : scene === "error"
                  ? "Retry"
                  : scene === "empty"
                    ? page === "donations"
                      ? "No donations yet"
                      : "No active collection centres"
                    : page === "donations"
                      ? "61 jackets"
                      : "Jaipur demonstration",
            ) +
            ")",
        );
        const maps =
          page === "centres" && ["populated", "tile-failure"].includes(scene)
            ? ["closed", "open"]
            : ["closed"];
        for (const map of maps) {
          if (map === "open") {
            await click("Show collection centre map");
            await until("document.querySelector('.wb-marker')!==null");
          }
          await evaluate("document.fonts.ready");
          await new Promise((r) => setTimeout(r, 250));
          const check = await evaluate(
            `({overflow:document.documentElement.scrollWidth>innerWidth,mapHeight:document.querySelector('.wb-map')?.getBoundingClientRect().height,closedHeight:document.querySelector('[aria-label="Collection centre map"]')?.getBoundingClientRect().height,columns:document.querySelector('.donor-centre-grid')?getComputedStyle(document.querySelector('.donor-centre-grid')).gridTemplateColumns:null})`,
          );
          if (phase !== "before") {
            if (check.overflow || errors.length)
              throw Error(
                "Browser overflow or runtime error: " +
                  JSON.stringify({ scene, page, width, map, check, errors }),
              );
            if (map === "open" && check.mapHeight !== (width < 640 ? 320 : 400))
              throw Error("Unexpected map height");
            if (map === "closed" && check.closedHeight > 140)
              throw Error("Closed map reserves unnecessary space");
            if (["empty", "missing"].includes(scene) && check.closedHeight)
              throw Error("Empty map container remains");
          }
          results.push({
            scene,
            page,
            width,
            map,
            ...check,
            errors: [...errors],
          });
          const { cssContentSize: size } = await cdp("Page.getLayoutMetrics");
          const shot = await cdp("Page.captureScreenshot", {
            format: "png",
            captureBeyondViewport: true,
            clip: {
              x: 0,
              y: 0,
              width: size.width,
              height: size.height,
              scale: 1,
            },
          });
          await writeFile(
            `${reportDir}/${phase}-${scene}-${page}-${map}-${width}.png`,
            Buffer.from(shot.data, "base64"),
          );
          if (map === "open") {
            if (scene === "tile-failure")
              await until(
                "document.body.innerText.includes('Mapbox unavailable')",
              );
            await click("Hide map");
            if (phase !== "before")
              await until(
                "!document.querySelector('.wb-map') && document.querySelector('[aria-label=\"Collection centre map\"]').getBoundingClientRect().height<=140",
              );
          }
        }
      }
  await writeFile(
    `${reportDir}/${process.env.DONOR_REPORT ?? phase + "-browser-results.json"}`,
    JSON.stringify(results, null, 2),
  );
  console.log(
    JSON.stringify({
      screenshots: results.length,
      overflow: results.filter((r) => r.overflow),
      errors: results.filter((r) => r.errors.length),
    }),
  );
} finally {
  await cdp("Page.close");
  ws.close();
}
