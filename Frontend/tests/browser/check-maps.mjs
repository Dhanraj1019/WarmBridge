import { mkdir, writeFile, readFile } from "node:fs/promises";
const reportDir = process.env.MAP_REPORT_DIR ?? "docs/maps-basemap";
const tileFixture = (await readFile("tests/browser/tile-fixture.svg")).toString(
  "base64",
);
let activeScene;
const tileRequests = [];
const target = await fetch("http://127.0.0.1:9223/json/new?about:blank", {
  method: "PUT",
}).then((r) => r.json());
const ws = new WebSocket(target.webSocketDebuggerUrl);
await new Promise((resolve, reject) => {
  ws.onopen = resolve;
  ws.onerror = reject;
});
let serial = 0;
const pending = new Map();
let errors = [];
ws.onmessage = ({ data }) => {
  const m = JSON.parse(data);
  if (m.method === "Fetch.requestPaused") {
    const { requestId, request } = m.params;
    if (request.url.startsWith("https://tile.openstreetmap.org/")) {
      tileRequests.push({ scene: activeScene, url: request.url });
      if (activeScene !== "tile-failure") {
        void cdp("Fetch.fulfillRequest", {
          requestId,
          responseCode: 200,
          responseHeaders: [{ name: "Content-Type", value: "image/svg+xml" }],
          body: tileFixture,
        });
        return;
      }
    }
    void cdp("Fetch.failRequest", {
      requestId,
      errorReason: "BlockedByClient",
    });
  }
  if (m.method === "Runtime.exceptionThrown")
    errors.push(
      m.params.exceptionDetails.exception?.description ??
        m.params.exceptionDetails.text,
    );
  if (pending.has(m.id)) {
    const p = pending.get(m.id);
    clearTimeout(p.timer);
    pending.delete(m.id);
    m.error ? p.reject(Error(JSON.stringify(m.error))) : p.resolve(m.result);
  }
};
const cdp = (method, params = {}) =>
  new Promise((resolve, reject) => {
    const id = ++serial;
    const timer = setTimeout(() => reject(Error(method + " timed out")), 20000);
    pending.set(id, { resolve, reject, timer });
    ws.send(JSON.stringify({ id, method, params }));
  });
async function evaluate(expression) {
  const r = await cdp("Runtime.evaluate", {
    expression,
    awaitPromise: true,
    returnByValue: true,
  });
  if (r.exceptionDetails) throw Error(JSON.stringify(r.exceptionDetails));
  return r.result.value;
}
async function until(expression) {
  for (let i = 0; i < 120; i++) {
    if (errors.length) throw Error(errors.join("\n"));
    if (await evaluate(expression)) return;
    await new Promise((r) => setTimeout(r, 100));
  }
  throw Error(
    "Timed out: " +
      expression +
      " " +
      (await evaluate("document.body.innerText.slice(-2000)")),
  );
}
async function click(text) {
  await until(
    `[...document.querySelectorAll('button')].some(e=>e.textContent.trim()===${JSON.stringify(text)})`,
  );
  await evaluate(
    `[...document.querySelectorAll('button')].find(e=>e.textContent.trim()===${JSON.stringify(text)}).click()`,
  );
}
const scenes = process.env.MAP_SCENES?.split(",") ?? [
  "donor",
  "admin",
  "proposal",
  "multiple",
  "volunteer",
  "centre",
  "shelter",
  "verified",
  "missing",
  "tile-failure",
  "available",
  "dashboard",
  "private",
  "mixed",
  "wrong-campaign",
  "scope-change",
];
const results = [];
try {
  await mkdir(reportDir, { recursive: true });
  await cdp("Page.enable");
  await cdp("Runtime.enable");
  await cdp("Network.enable");
  // No real tiles, AWS calls, geocoding or navigation requests leave this browser.
  await cdp("Network.setBlockedURLs", {
    urls: ["http://warmbridge.test/*"],
  });
  // Intercept every HTTPS request before it leaves Chrome. Approved tile URLs
  // receive a local, visibly labelled synthetic grid; all other requests fail.
  await cdp("Fetch.enable", { patterns: [{ urlPattern: "https://*" }] });
  for (const scene of scenes) {
    activeScene = scene;
    errors = [];
    await cdp("Emulation.setDeviceMetricsOverride", {
      width: 1440,
      height: 900,
      deviceScaleFactor: 1,
      mobile: false,
    });
    await cdp("Page.navigate", {
      url: "http://127.0.0.1:5178/tests/browser/maps.html?scene=" + scene,
    });
    await until(`document.querySelector('h1')!==null`);
    if (scene === "proposal") {
      await click("Generate allocation preview");
      await until(
        `document.querySelector('[aria-label="Review proposal 1"]')!==null`,
      );
      await evaluate(
        `document.querySelector('[aria-label="Review proposal 1"]').click()`,
      );
      await click("Show proposed allocation connection");
    } else if (["donor", "tile-failure"].includes(scene)) {
      await click("Show collection centre map");
    } else if (
      ["admin", "missing", "mixed", "wrong-campaign"].includes(scene)
    ) {
      await click("Show organization map");
    } else if (scene === "scope-change") {
      await click("Show scope map");
    } else if (scene !== "available") {
      await click("Show delivery connections");
    }
    if (scene !== "available")
      await until(`document.querySelector('.leaflet-marker-icon')!==null`);
    if (scene === "tile-failure")
      await until(
        `document.body.textContent.includes('Map tiles unavailable')`,
      );
    const privateScene = [
      "private",
      "mixed",
      "missing",
      "wrong-campaign",
      "available",
      "tile-failure",
    ].includes(scene);
    if (!privateScene) {
      await until(`document.querySelectorAll('.leaflet-tile-loaded').length>0`);
      await until(
        `[...document.querySelectorAll('.leaflet-tile')].every(i=>i.complete&&i.naturalWidth>0)`,
      );
      await until(
        `document.body.textContent.includes('OpenStreetMap contributors')`,
      );
    }
    if (scene === "scope-change") {
      const previousRequests = tileRequests.length;
      await click("Private coordinates");
      await until(
        `document.querySelectorAll('.leaflet-tile-pane img').length===0`,
      );
      await until(
        `document.body.textContent.includes('external map tiles are disabled')`,
      );
      await new Promise((resolve) => setTimeout(resolve, 300));
      if (tileRequests.length !== previousRequests)
        throw Error("Private scope requested external tiles");
      await click("Approved coordinates");
      await until(`document.querySelectorAll('.leaflet-tile-loaded').length>0`);
    }
    if (scene === "multiple") {
      await until(`document.querySelectorAll('path.wb-connection').length===2`);
      await evaluate(
        `[...document.querySelectorAll('button')].find(e=>e.textContent.includes('Select delivery delivery-b')).click()`,
      );
      await until(
        `document.body.textContent.includes('Responsible volunteer: other-volunteer')`,
      );
      await evaluate(
        `document.querySelector('path.wb-connection').dispatchEvent(new MouseEvent('click',{bubbles:true}))`,
      );
    }
    if (scene === "donor") {
      await evaluate(`document.querySelector('.leaflet-marker-icon').click()`);
      await until(
        `[...document.querySelectorAll('button[aria-pressed=true]')].some(e=>e.textContent.includes('Demo collection centre A'))`,
      );
    }
    if (scene === "verified")
      await until(
        `document.body.textContent.includes('Actual verified receipt: 46 jackets')&&document.body.textContent.includes('76.67%')`,
      );
    for (const [width, height] of [
      [375, 812],
      [640, 900],
      [768, 1024],
      [1024, 768],
      [1440, 900],
    ]) {
      await cdp("Emulation.setDeviceMetricsOverride", {
        width,
        height,
        deviceScaleFactor: 1,
        mobile: false,
      });
      await evaluate(
        `document.fonts.ready.then(()=>new Promise(resolve=>requestAnimationFrame(()=>requestAnimationFrame(resolve))))`,
      );
      await new Promise((resolve) => setTimeout(resolve, 150));
      const state = await evaluate(
        `({width:innerWidth,contentWidth:document.documentElement.scrollWidth,heading:document.querySelector('h1')?.textContent,markers:document.querySelectorAll('.leaflet-marker-icon').length,connections:document.querySelectorAll('path.wb-connection').length,tiles:document.querySelectorAll('.leaflet-tile-loaded').length,brokenImages:[...document.images].filter(i=>!i.complete||!i.naturalWidth).length,markerClipping:[...document.querySelectorAll('.leaflet-marker-icon')].some(e=>{const r=e.getBoundingClientRect(),m=e.closest('.wb-map').getBoundingClientRect();return r.left<m.left||r.right>m.right||r.top<m.top||r.bottom>m.bottom}),maps:[...document.querySelectorAll('.wb-map')].map(e=>({width:e.getBoundingClientRect().width,height:e.getBoundingClientRect().height})),privateAddress:document.body.textContent.includes('synthetic shelter location'),selected:[...document.querySelectorAll('[aria-pressed=true]')].map(e=>e.textContent.trim())})`,
      );
      if (
        state.contentWidth > width ||
        state.brokenImages ||
        state.markerClipping ||
        !state.heading ||
        state.maps.some(
          (m) => m.height < (width >= 1024 ? 448 : 352) || m.width > width,
        ) ||
        errors.length
      )
        throw Error(JSON.stringify({ scene, ...state, errors }));
      if (scene === "available" && (state.maps.length || state.privateAddress))
        throw Error("Minimized task leaked location");
      if (scene === "missing" && state.markers !== 1)
        throw Error("Missing coordinates produced false marker");
      if (scene === "multiple" && state.connections !== 2)
        throw Error("Overlapping delivery identities merged");
      if (
        privateScene &&
        scene !== "tile-failure" &&
        (state.tiles || tileRequests.some((request) => request.scene === scene))
      )
        throw Error("Unapproved scope requested tiles");
      if (!privateScene && !state.tiles)
        throw Error("Approved scope did not render fixture basemap tiles");
      if (
        scene === "volunteer" &&
        width === 1440 &&
        state.maps[0].width < (width - 304) * 0.55
      )
        throw Error("Delivery map is not using the wider dashboard column");
      results.push({ scene, ...state });
      if (width === 375 || width === 1440) {
        const shot = await cdp("Page.captureScreenshot", {
          format: "png",
          captureBeyondViewport: true,
        });
        await writeFile(
          `${reportDir}/${scene}-${width}.png`,
          Buffer.from(shot.data, "base64"),
        );
      }
    }
    console.log(scene + ": five responsive layouts passed");
  }
  await writeFile(
    `${reportDir}/responsive-checks.json`,
    JSON.stringify(
      {
        method:
          "Actual React application pages and real Leaflet in hidden Chrome. Synthetic API/auth fixtures. All HTTPS intercepted: tile images fulfilled with labelled local SVG fixtures; all other HTTPS failed. No live AWS, Nominatim, navigation or provider tile traffic.",
        widths: [375, 640, 768, 1024, 1440],
        results,
        tileRequests,
      },
      null,
      2,
    ) + "\n",
  );
  console.log(
    JSON.stringify({
      scenes: scenes.length,
      layouts: results.length,
      errors: 0,
      externalRequests: "blocked",
    }),
  );
} finally {
  await cdp("Page.close");
  ws.close();
}
