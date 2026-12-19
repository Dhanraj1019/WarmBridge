import { connectBrowser, mkdir, writeFile } from "./mapbox-browser.mjs";
const reportDir = process.env.MAP_REPORT_DIR ?? "docs/mapbox-migration/after";
let activeScene,
  errors = [];
const browser = await connectBrowser(
  () => activeScene,
  () => errors,
);
const { cdp, evaluate, until, click, ws } = browser;
const widths = [375, 390, 640, 768, 1024, 1280, 1440, 1920];
const cases = [
  {
    name: "public",
    page: "maps.html?scene=public",
    open: "Show collection centre map",
  },
  {
    name: "admin",
    page: "maps.html?scene=admin",
    setup: "Supply & demand",
    open: "Show organization map",
    full: true,
  },
  {
    name: "donor",
    page: "donor.html?page=centres",
    open: "Show collection centre map",
    full: true,
  },
  {
    name: "centre",
    page: "centre.html?scene=populated",
    open: "Show delivery connection map",
    full: true,
  },
  {
    name: "shelter",
    page: "shelter.html?scene=populated",
    open: "Show delivery connection map",
    full: true,
  },
  {
    name: "volunteer",
    page: "volunteer.html?scene=populated",
    open: "Show delivery connection map",
    full: true,
  },
  {
    name: "centre-list",
    page: "centre.html?scene=populated&page=deliveries",
    open: "Show delivery connection map",
  },
  {
    name: "shelter-list",
    page: "shelter.html?scene=populated&page=deliveries",
    open: "Show delivery connection map",
  },
  {
    name: "volunteer-list",
    page: "volunteer.html?scene=populated&page=deliveries",
    open: "Show delivery connection map",
  },
  ...["centre", "shelter", "volunteer"].map((role) => ({
    name: role + "-detail",
    page: "maps.html?scene=" + role,
    open: "Show delivery connections",
  })),
  {
    name: "confirmed",
    page: "maps.html?scene=multiple",
    setup: "Confirmed allocations",
    open: "Show delivery connections",
  },
  {
    name: "proposal",
    page: "maps.html?scene=proposal",
    proposal: true,
    open: "Show proposed allocation connection",
  },
  {
    name: "history-zero",
    page: "shelter.html?scene=populated&page=deliveries",
    setup: "History",
    open: "Show delivery connection map",
  },
  {
    name: "verified",
    page: "maps.html?scene=verified",
    open: "Show delivery connections",
  },
  {
    name: "private",
    page: "maps.html?scene=private",
    open: "Show delivery connections",
    private: true,
  },
  {
    name: "mixed",
    page: "maps.html?scene=mixed",
    setup: "Supply & demand",
    open: "Show organization map",
    private: true,
  },
  {
    name: "wrong-campaign",
    page: "maps.html?scene=wrong-campaign",
    setup: "Supply & demand",
    open: "Show organization map",
    private: true,
  },
  {
    name: "missing",
    page: "maps.html?scene=missing",
    setup: "Supply & demand",
    open: "Show organization map",
    private: true,
  },
  { name: "missing-all", page: "centre.html?scene=missing", none: true },
  { name: "available", page: "maps.html?scene=available", none: true },
  {
    name: "tile-failure",
    page: "maps.html?scene=tile-failure",
    open: "Show collection centre map",
    fallback: true,
  },
  {
    name: "invalid-token",
    page: "maps.html?scene=donor",
    open: "Show collection centre map",
    fallback: true,
  },
  {
    name: "scope-change",
    page: "maps.html?scene=scope-change",
    open: "Show scope map",
    transition: true,
  },
  {
    name: "zero-coordinate",
    page: "maps.html?scene=zero-coordinate",
    open: "Show geometry map",
  },
  {
    name: "identical",
    page: "maps.html?scene=identical",
    open: "Show geometry map",
  },
];
const results = [];
async function inspect(test, width, state) {
  await evaluate("document.fonts.ready");
  await new Promise((r) => setTimeout(r, 180));
  const data = await evaluate(`(()=>{
  const visible=e=>e.getBoundingClientRect().width>0&&e.getBoundingClientRect().height>0;
  const maps=[...document.querySelectorAll('.wb-map')].filter(visible);
  const bounds=maps[0]?.getBoundingClientRect();
  const markers=[...document.querySelectorAll('.wb-marker')].filter(visible);
  return {overflow:document.documentElement.scrollWidth>innerWidth,brokenImages:[...document.images].filter(i=>visible(i)&&i.complete&&!i.naturalWidth).length,maps:maps.length,mapHeight:bounds?.height??0,markers:markers.length,markersOutside:bounds?markers.filter(e=>{const r=e.getBoundingClientRect();return r.left<bounds.left-1||r.right>bounds.right+1||r.top<bounds.top-1||r.bottom>bounds.bottom+1}).length:0,activeProviders:window.__warmbridgeMaps?.filter(r=>!r.removed).length??0,schematic:!!document.querySelector('.wb-schematic'),connections:window.__wbConnections(),selectedConnections:window.__wbSelected(),attribution:!!document.querySelector('.mapboxgl-ctrl-attrib'),externalDirections:!!document.querySelector('a[href*="google.com/maps"]'),providerResourceLoads:performance.getEntriesByType('resource').filter(r=>r.name.includes('mapbox-gl')).length};
 })()`);
  if (
    data.overflow ||
    data.brokenImages ||
    data.markersOutside ||
    errors.length ||
    data.maps > 1
  )
    throw Error(
      JSON.stringify({ test: test.name, width, state, ...data, errors }),
    );
  if (state === "closed" && (data.maps || data.activeProviders))
    throw Error("Closed map initialized or reserved a viewport");
  if (state === "open" && data.mapHeight !== (width < 640 ? 320 : 400))
    throw Error("Incorrect responsive map height");
  if (
    state === "open" &&
    !test.private &&
    !test.fallback &&
    (!data.activeProviders || !data.attribution)
  )
    throw Error("Approved Mapbox map or attribution missing");
  if (test.private && (data.activeProviders || data.providerResourceLoads))
    throw Error("Protected scope loaded Mapbox SDK or initialized provider");
  if (test.none && data.maps)
    throw Error("Missing/minimized location scope rendered a map");
  results.push({
    scene: test.name,
    width,
    state,
    ...data,
    errors: [...errors],
  });
  const { cssContentSize: size } = await cdp("Page.getLayoutMetrics");
  const image = await cdp("Page.captureScreenshot", {
    format: "png",
    captureBeyondViewport: true,
    clip: { x: 0, y: 0, width: size.width, height: size.height, scale: 1 },
  });
  await writeFile(
    `${reportDir}/${test.name}-${state}-${width}.png`,
    Buffer.from(image.data, "base64"),
  );
}
try {
  await mkdir(reportDir, { recursive: true });
  for (const test of cases.filter(
    (test) =>
      !process.env.MAP_SCENES ||
      process.env.MAP_SCENES.split(",").includes(test.name),
  )) {
    activeScene = test.name;
    errors = [];
    const before = browser.requests.length;
    await cdp("Emulation.setDeviceMetricsOverride", {
      width: 1440,
      height: 1000,
      deviceScaleFactor: 1,
      mobile: false,
    });
    await cdp("Page.navigate", {
      url: "http://127.0.0.1:5178/tests/browser/" + test.page,
    });
    await until("document.querySelector('h1')!==null");
    if (test.setup) await click(test.setup);
    if (test.proposal) {
      await click("Generate allocation preview");
      await until(
        "document.querySelector('[aria-label=\"Review proposal 1\"]')!==null",
      );
      await evaluate(
        "document.querySelector('[aria-label=\"Review proposal 1\"]').click()",
      );
    }
    if (!test.none)
      await until(
        `[...document.querySelectorAll('button')].some(e=>e.textContent.trim()===${JSON.stringify(test.open)})`,
      );
    else await until("!document.body.innerText.includes('Loading')");
    for (const width of test.full ? widths : [375, 1440]) {
      await cdp("Emulation.setDeviceMetricsOverride", {
        width,
        height: 1000,
        deviceScaleFactor: 1,
        mobile: false,
      });
      await inspect(test, width, "closed");
      if (test.none) continue;
      const openingRequests = browser.requests.length;
      await click(test.open);
      await until("document.querySelector('.wb-marker')!==null");
      if (test.fallback)
        await until("document.querySelector('.wb-schematic')!==null");
      else if (!test.private)
        await until(
          "window.__warmbridgeMaps?.some(r=>!r.removed&&r.map.loaded())",
        );
      await inspect(test, width, "open");
      if (test.private && browser.requests.length !== openingRequests)
        throw Error("Protected map made provider requests");
      if (test.transition) {
        const count = browser.requests.length;
        await click("Private coordinates");
        await until("document.querySelector('.wb-schematic')!==null");
        await new Promise((r) => setTimeout(r, 150));
        const state = await evaluate(
          "({active:window.__warmbridgeMaps.filter(r=>!r.removed).length,markers:document.querySelectorAll('.wb-schematic .wb-marker').length})",
        );
        if (state.active || browser.requests.length !== count)
          throw Error("Privacy transition retained provider activity");
        results.push({
          scene: test.name,
          width,
          transition: "approved-to-private",
          providerRequests: browser.requests.length - count,
          ...state,
        });
        await click("Approved coordinates");
        await until(
          "window.__warmbridgeMaps.some(r=>!r.removed&&r.map.loaded())",
        );
      }
      if (test.name === "history-zero")
        await until(
          "document.body.innerText.includes('46 jackets')&&document.body.innerText.includes('Zero verified receipt')",
        );
      await click("Hide map");
      await until("!document.querySelector('.wb-map')");
    }
    if (test.private && browser.requests.length !== before)
      throw Error("Private scope contacted Mapbox");
    console.log(test.name + ": passed");
  }
  await writeFile(
    `${reportDir}/responsive-checks.json`,
    JSON.stringify(
      {
        method:
          "Actual role pages, real Mapbox GL JS/WebGL, local style/API fixtures, all HTTPS intercepted; token/query strings excluded",
        widths,
        results,
        requests: browser.requests,
        blockedRequests: browser.blockedRequests,
      },
      null,
      2,
    ),
  );
  console.log(JSON.stringify({ checks: results.length, errors: 0 }));
} finally {
  await cdp("Page.close");
  ws.close();
}
