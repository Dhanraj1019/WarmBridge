import { mkdir, writeFile, readFile } from "node:fs/promises";
const reportDir = "docs/donor-refinement";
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
            await until(
              "document.querySelector('.leaflet-marker-icon')!==null",
            );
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
                "document.body.innerText.includes('Map tiles unavailable')",
              );
            await click("Hide map");
            if (phase !== "before")
              await until(
                "!document.querySelector('.leaflet-container') && document.querySelector('[aria-label=\"Collection centre map\"]').getBoundingClientRect().height<=140",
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
