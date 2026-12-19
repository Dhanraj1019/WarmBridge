import { connectBrowser, mkdir, writeFile } from "./mapbox-browser.mjs";
const reportDir = process.env.MAP_REPORT_DIR ?? "docs/mapbox-migration/shelter";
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
async function inspect(name, width) {
  await evaluate("document.fonts.ready");
  await new Promise((r) => setTimeout(r, 220));
  const check = await evaluate(
    `(()=>{const visible=e=>e.getBoundingClientRect().width>0&&e.getBoundingClientRect().height>0;const panel=document.querySelector('.shelter-connection-map');const map=document.querySelector('.wb-map');const bounds=map?.getBoundingClientRect();return {overflow:document.documentElement.scrollWidth>innerWidth,brokenImages:[...document.images].filter(i=>visible(i)&&i.complete&&!i.naturalWidth).length,closed:!!panel?.querySelector('header button[aria-expanded="false"]'),closedHeight:panel?.getBoundingClientRect().height??0,mapHeight:bounds?.height??0,markersOutside:bounds?[...document.querySelectorAll('.wb-marker')].filter(visible).filter(e=>{const r=e.getBoundingClientRect();return r.left<bounds.left||r.right>bounds.right||r.top<bounds.top||r.bottom>bounds.bottom}).length:0}})()`,
  );
  if (
    check.overflow ||
    check.brokenImages ||
    check.markersOutside ||
    errors.length ||
    (check.closed && check.closedHeight > 145) ||
    (check.mapHeight && check.mapHeight !== (width < 640 ? 320 : 400))
  )
    throw Error(JSON.stringify({ name, width, ...check, errors }));
  results.push({
    scene: activeScene,
    name,
    width,
    ...check,
    errors: [...errors],
  });
  const { cssContentSize: size } = await cdp("Page.getLayoutMetrics");
  const shot = await cdp("Page.captureScreenshot", {
    format: "png",
    captureBeyondViewport: true,
    clip: { x: 0, y: 0, width: size.width, height: size.height, scale: 1 },
  });
  await writeFile(
    `${reportDir}/after-${activeScene}-${name}-${width}.png`,
    Buffer.from(shot.data, "base64"),
  );
}
async function mapStates(name, width) {
  await inspect(name + "-closed", width);
  if (
    await evaluate(
      "!!document.querySelector('.shelter-connection-map button[aria-expanded=\"false\"]')",
    )
  ) {
    const start = tileRequests.length;
    await click("Show delivery connection map");
    await until("document.querySelector('.wb-marker')!==null");
    if (activeScene === "tile-failure")
      await until("document.body.innerText.includes('Mapbox unavailable')");
    if (activeScene === "private" && tileRequests.length > start)
      throw Error("Private map requested external tiles");
    await inspect(name + "-open", width);
    await click("Hide map");
    await until("!document.querySelector('.wb-map')");
  }
}
try {
  for (const scene of process.env.SHELTER_SCENES?.split(",") ?? [
    "populated",
    "no-awaiting",
    "empty",
    "loading",
    "error",
    "missing",
    "long",
    "private",
    "tile-failure",
  ])
    for (const page of process.env.SHELTER_PAGES?.split(",") ?? [
      "overview",
      "deliveries",
    ])
      for (const width of scene === "populated"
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
          url: `http://127.0.0.1:5178/tests/browser/shelter.html?scene=${scene}&page=${page}`,
        });
        await until("document.querySelector('.shelter-workspace')!==null");
        if (scene === "loading")
          await until("document.body.innerText.includes('Loading deliveries')");
        else if (scene === "error")
          await until("document.querySelector('[role=\"alert\"]')!==null");
        else
          await until(
            "!document.querySelector('[aria-busy=\"true\"]') && !document.body.innerText.includes('Loading')",
          );
        await mapStates(page, width);
        if (
          scene === "populated" &&
          page === "deliveries" &&
          [375, 1440].includes(width)
        ) {
          for (const [label, id] of [
            ["Incoming", "incoming"],
            ["History", "history"],
            ["All deliveries", "all"],
          ]) {
            await evaluate(
              `[...document.querySelectorAll('[role="tab"]')].find(e=>e.textContent.trim()===${JSON.stringify(label)}).click()`,
            );
            await mapStates(id, width);
          }
        }
      }
  await writeFile(
    `${reportDir}/${process.env.SHELTER_REPORT ?? "browser-results.json"}`,
    JSON.stringify({ results, tileRequests }, null, 2),
  );
  console.log(
    JSON.stringify({
      screenshots: results.length,
      overflowFailures: results.filter((r) => r.overflow).length,
      runtimeErrors: results.filter((r) => r.errors.length).length,
    }),
  );
} finally {
  await cdp("Page.close");
  ws.close();
}
