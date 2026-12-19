import { connectBrowser, mkdir, writeFile } from "./mapbox-browser.mjs";
const reportDir =
  process.env.MAP_REPORT_DIR ?? "docs/mapbox-migration/volunteer";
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
async function inspect(name, width, capture = false) {
  await new Promise((r) => setTimeout(r, 180));
  const layout = await evaluate(`(()=>{
 const visible=e=>e.getBoundingClientRect().width>0&&e.getBoundingClientRect().height>0;
 const panel=document.querySelector('.volunteer-connection-map');
 const map=document.querySelector('.wb-map');const bounds=map?.getBoundingClientRect();
 return {overflow:document.documentElement.scrollWidth>innerWidth,brokenImages:[...document.images].filter(i=>visible(i)&&i.complete&&!i.naturalWidth).length,
 closed:!!panel?.querySelector('header button[aria-expanded="false"]'),closedHeight:panel?.getBoundingClientRect().height??0,
 mapHeight:bounds?.height??0,markersOutside:[...document.querySelectorAll('.wb-marker')].filter(visible).filter(e=>{const r=e.getBoundingClientRect();return r.left<bounds.left||r.right>bounds.right||r.top<bounds.top||r.bottom>bounds.bottom}).length};})()`);
  results.push({
    scene: activeScene,
    name,
    width,
    ...layout,
    errors: [...errors],
  });
  if (
    layout.overflow ||
    layout.brokenImages ||
    layout.markersOutside ||
    errors.length
  )
    throw Error(JSON.stringify(results.at(-1)));
  if (layout.closed && layout.closedHeight > 160)
    throw Error("Closed map reserves excess height: " + layout.closedHeight);
  if (layout.mapHeight && (layout.mapHeight < 280 || layout.mapHeight > 440))
    throw Error("Map height outside expected range");
  if (capture) {
    const { cssContentSize: size } = await cdp("Page.getLayoutMetrics");
    const shot = await cdp("Page.captureScreenshot", {
      format: "png",
      captureBeyondViewport: true,
      clip: { x: 0, y: 0, width: size.width, height: size.height, scale: 1 },
    });
    await writeFile(
      `${reportDir}/after-${name}-${width}.png`,
      Buffer.from(shot.data, "base64"),
    );
  }
}
try {
  for (const scene of process.env.VOLUNTEER_SCENES?.split(",") ?? [
    "populated",
    "no-active",
    "empty",
    "missing",
    "private",
    "long",
    "error",
    "loading",
  ]) {
    activeScene = scene;
    for (const page of ["overview", "deliveries"]) {
      errors = [];
      await cdp("Page.navigate", {
        url: `http://127.0.0.1:5178/tests/browser/volunteer.html?scene=${scene}&page=${page}`,
      });
      await until("document.querySelector('.volunteer-workspace')!==null");
      if (scene !== "loading")
        await until("!document.querySelector('[aria-busy=true]')");
      for (const width of [375, 390, 640, 768, 1024, 1280, 1440, 1920]) {
        await cdp("Emulation.setDeviceMetricsOverride", {
          width,
          height: 1000,
          deviceScaleFactor: 1,
          mobile: false,
        });
        if (page === "deliveries") await click("Active");
        await inspect(
          `${scene}-${page}-closed`,
          width,
          [375, 1440].includes(width),
        );
        if (!["loading", "error", "empty", "missing"].includes(scene)) {
          if (scene === "no-active" && page === "deliveries")
            await click("History");
          const show = await evaluate(
            "[...document.querySelectorAll('button')].some(e=>e.textContent.trim()==='Show delivery connection map')",
          );
          if (show) {
            await click("Show delivery connection map");
            await until("document.querySelector('.wb-marker')!==null");
            await inspect(
              `${scene}-${page}-open`,
              width,
              [375, 1440].includes(width),
            );
            if (page === "deliveries" && scene === "populated") {
              await evaluate(
                "document.querySelector('#volunteer-map-delivery').value='transit';document.querySelector('#volunteer-map-delivery').dispatchEvent(new Event('change',{bubbles:true}))",
              );
              await inspect("selected-transit", width);
            }
            await click("Hide map");
            await inspect(`${scene}-${page}-reclosed`, width);
          }
        }
        if (page === "deliveries" && !["loading", "error"].includes(scene)) {
          await click("History");
          await inspect(`${scene}-history`, width, [375, 1440].includes(width));
          await click("All deliveries");
          await inspect(`${scene}-all`, width, [375, 1440].includes(width));
        }
      }
    }
  }
  console.log(`${results.length} responsive/state checks passed`);
} finally {
  await writeFile(
    `${reportDir}/${process.env.VOLUNTEER_REPORT ?? "browser-results.json"}`,
    JSON.stringify({ results, tileRequests }, null, 2),
  );
  await cdp("Page.close");
  ws.close();
}
