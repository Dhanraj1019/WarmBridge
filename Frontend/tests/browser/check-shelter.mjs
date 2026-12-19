import { mkdir, writeFile, readFile } from "node:fs/promises";
const reportDir = "docs/shelter-refinement";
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
    `(()=>{const visible=e=>e.getBoundingClientRect().width>0&&e.getBoundingClientRect().height>0;const panel=document.querySelector('.shelter-connection-map');const map=document.querySelector('.wb-map');const bounds=map?.getBoundingClientRect();return {overflow:document.documentElement.scrollWidth>innerWidth,brokenImages:[...document.images].filter(i=>visible(i)&&i.complete&&!i.naturalWidth).length,closed:!!panel?.querySelector('[aria-expanded="false"]'),closedHeight:panel?.getBoundingClientRect().height??0,mapHeight:bounds?.height??0,markersOutside:bounds?[...document.querySelectorAll('.leaflet-marker-icon')].filter(visible).filter(e=>{const r=e.getBoundingClientRect();return r.left<bounds.left||r.right>bounds.right||r.top<bounds.top||r.bottom>bounds.bottom}).length:0}})()`,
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
    await until("document.querySelector('.leaflet-marker-icon')!==null");
    if (activeScene === "tile-failure")
      await until("document.body.innerText.includes('Map tiles unavailable')");
    if (activeScene === "private" && tileRequests.length > start)
      throw Error("Private map requested external tiles");
    await inspect(name + "-open", width);
    await click("Hide map");
    await until("!document.querySelector('.leaflet-container')");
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
    for (const page of process.env.SHELTER_PAGES?.split(",") ?? ["overview", "deliveries"])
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
