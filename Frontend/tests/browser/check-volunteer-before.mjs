import { mkdir, writeFile, readFile } from "node:fs/promises";
const reportDir = "docs/volunteer-refinement";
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
try {
  for (const page of ["overview", "deliveries"])
    for (const width of [375, 1440]) {
      activeScene = "populated";
      errors = [];
      await cdp("Emulation.setDeviceMetricsOverride", {
        width,
        height: 1000,
        deviceScaleFactor: 1,
        mobile: false,
      });
      await cdp("Page.navigate", {
        url: `http://127.0.0.1:5178/tests/browser/volunteer.html?scene=populated&page=${page}`,
      });
      await until(
        "document.body.innerText.includes('Deliveries on this page')",
      );
      for (const map of ["closed", "open"]) {
        if (map === "open") {
          await click("Show delivery connections");
          await until("document.querySelector('.leaflet-marker-icon')!==null");
        }
        await new Promise((r) => setTimeout(r, 300));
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
          `${reportDir}/before-${page}-${map}-${width}.png`,
          Buffer.from(shot.data, "base64"),
        );
      }
    }
  console.log("8 fresh before screenshots captured");
} finally {
  await cdp("Page.close");
  ws.close();
}
