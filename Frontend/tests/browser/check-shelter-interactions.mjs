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
try {
  await cdp("Emulation.setDeviceMetricsOverride", {
    width: 375,
    height: 1000,
    deviceScaleFactor: 1,
    mobile: false,
  });
  await cdp("Page.navigate", {
    url: "http://127.0.0.1:5178/tests/browser/shelter.html?scene=populated&page=deliveries",
  });
  await until("document.querySelector('#shelter-tab-incoming')!==null");
  await evaluate("document.querySelector('#shelter-tab-incoming').click()");
  await until(
    "document.querySelector('[data-delivery-id=\"available-centre\"] button')!==null",
  );
  await evaluate(
    "document.querySelector('[data-delivery-id=\"available-centre\"] button').click()",
  );
  await click("Show delivery connection map");
  await until(
    "document.querySelector('.wb-connection-available.wb-connection-selected')!==null",
  );
  results.push({ cardSelectsConnection: true });
  await evaluate(
    "document.querySelector('#shelter-map-delivery').value='assigned';document.querySelector('#shelter-map-delivery').dispatchEvent(new Event('change',{bubbles:true}))",
  );
  await until(
    "document.querySelector('[data-delivery-id=\"assigned\"]').dataset.selected==='true'",
  );
  await evaluate(
    "document.querySelector('.wb-connection-available').dispatchEvent(new MouseEvent('click',{bubbles:true}))",
  );
  await until(
    "document.querySelector('[data-delivery-id=\"available-centre\"]').dataset.selected==='true'",
  );
  results.push({ mapSelectsCard: true });
  await evaluate("document.querySelector('#shelter-tab-all').click()");
  await until("document.querySelectorAll('.wb-connection').length===6");
  for (const width of [1440, 375]) {
    await cdp("Emulation.setDeviceMetricsOverride", {
      width,
      height: 1000,
      deviceScaleFactor: 1,
      mobile: false,
    });
    await new Promise((r) => setTimeout(r, 500));
    const check = await evaluate(
      `(()=>{const bounds=document.querySelector('.wb-map').getBoundingClientRect();return {mapHeight:bounds.height,overflow:document.documentElement.scrollWidth>innerWidth,markersInside:[...document.querySelectorAll('.leaflet-marker-icon')].every(e=>{const r=e.getBoundingClientRect();return r.left>=bounds.left&&r.right<=bounds.right&&r.top>=bounds.top&&r.bottom<=bounds.bottom}),connectionCount:document.querySelectorAll('.wb-connection').length,selectedConnections:document.querySelectorAll('.wb-connection-selected').length,attribution:!!document.querySelector('.leaflet-control-attribution a[href*="openstreetmap"]'),syntheticDirections:!!document.querySelector('a[href*="google.com/maps"]')}})()`,
    );
    if (
      check.overflow ||
      !check.markersInside ||
      !check.attribution ||
      check.syntheticDirections ||
      check.mapHeight !== (width < 640 ? 320 : 400) ||
      check.selectedConnections !== 1
    )
      throw Error(JSON.stringify(check));
    results.push({ width, ...check });
  }
  await click("Hide map");
  await until("!document.querySelector('.leaflet-container')");
  const closedHeight = await evaluate(
    "document.querySelector('.shelter-connection-map').getBoundingClientRect().height",
  );
  if (closedHeight > 145) throw Error("Reserved closed map space");
  await click("Show delivery connection map");
  await until("document.querySelector('.wb-connection-selected')!==null");
  results.push({ closedHeight, reopened: true });
  await writeFile(
    `${reportDir}/interaction-results.json`,
    JSON.stringify(results, null, 2),
  );
  console.log(JSON.stringify(results));
} finally {
  await cdp("Page.close");
  ws.close();
}
