import { mkdir, writeFile, readFile } from "node:fs/promises";
const reportDir = "docs/allocations-refinement";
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
// Navigation can cancel an intercepted request before its fixture is fulfilled.
const interceptionError = (error) => {
  if (!error.message.includes("Invalid InterceptionId"))
    errors.push(error.message);
};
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
        }).catch(interceptionError);
        return;
      }
    }
    void cdp("Fetch.failRequest", {
      requestId,
      errorReason: "BlockedByClient",
    }).catch(interceptionError);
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
     mapHeight:document.querySelector('.leaflet-container')?.getBoundingClientRect().height??0,
     markers:[...document.querySelectorAll('.leaflet-marker-icon')].filter(visible).length};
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
          await until("document.querySelector('.leaflet-marker-icon')!==null");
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
