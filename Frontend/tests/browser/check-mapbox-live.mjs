import { writeFile } from "node:fs/promises";
const reportDir = "docs/mapbox-migration";
const scene = process.env.LIVE_MAP_SCENE ?? "donor";
const opener =
  scene === "donor"
    ? "Show collection centre map"
    : "Show delivery connections";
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
const requests = [];
const statuses = [];
const failures = [];
let exceptions = 0;
const cdp = (method, params = {}) =>
  new Promise((resolve, reject) => {
    const id = ++serial;
    const timer = setTimeout(
      () => reject(Error("Browser command timed out")),
      15000,
    );
    pending.set(id, { resolve, reject, timer });
    ws.send(JSON.stringify({ id, method, params }));
  });
const provider = (url) =>
  url.hostname === "mapbox.com" || url.hostname.endsWith(".mapbox.com");
ws.onmessage = ({ data }) => {
  const m = JSON.parse(data);
  if (m.method === "Fetch.requestPaused") {
    const { requestId, request } = m.params;
    const url = new URL(request.url);
    if (
      provider(url) &&
      !/(geocod|directions|matrix|tracking|searchbox)/i.test(url.pathname)
    ) {
      requests.push({ host: url.hostname, path: url.pathname });
      void cdp("Fetch.continueRequest", { requestId });
    } else {
      void cdp("Fetch.failRequest", {
        requestId,
        errorReason: "BlockedByClient",
      });
    }
  }
  if (m.method === "Network.responseReceived") {
    const r = m.params.response;
    const url = new URL(r.url);
    if (provider(url))
      statuses.push({
        host: url.hostname,
        path: url.pathname,
        status: r.status,
      });
  }
  if (m.method === "Network.loadingFailed")
    failures.push({ type: m.params.type, error: m.params.errorText });
  if (m.method === "Runtime.exceptionThrown") exceptions++;
  if (pending.has(m.id)) {
    const p = pending.get(m.id);
    clearTimeout(p.timer);
    pending.delete(m.id);
    m.error ? p.reject(Error("Browser command failed")) : p.resolve(m.result);
  }
};
const evaluate = async (expression) => {
  const result = await cdp("Runtime.evaluate", {
    expression,
    returnByValue: true,
    awaitPromise: true,
  });
  return result.result.value;
};
const wait = async (expression, attempts = 1200) => {
  for (let i = 0; i < attempts; i++) {
    if (await evaluate(expression)) return true;
    await new Promise((r) => setTimeout(r, 100));
  }
  return false;
};
let result;
try {
  await cdp("Page.enable");
  await cdp("Runtime.enable");
  await cdp("Network.enable");
  await cdp("Fetch.enable", { patterns: [{ urlPattern: "https://*" }] });
  await cdp("Emulation.setDeviceMetricsOverride", {
    width: 1440,
    height: 1000,
    deviceScaleFactor: 1,
    mobile: false,
  });
  await cdp("Page.navigate", {
    url:
      "http://127.0.0.1:5179/tests/browser/maps.html?scene=" +
      scene +
      "&live=1",
  });
  if (
    !(await wait(
      `[...document.querySelectorAll('button')].some(e=>e.textContent.trim()===${JSON.stringify(opener)})`,
    ))
  )
    throw Error("Live fixture did not become ready");
  await evaluate(
    `[...document.querySelectorAll('button')].find(e=>e.textContent.trim()===${JSON.stringify(opener)}).click()`,
  );
  const rendered = await wait(
    "!!document.querySelector('.mapboxgl-map .wb-marker') || !!document.querySelector('.wb-schematic') || document.body.innerText.includes('Map unavailable.')",
    600,
  );
  const state = await evaluate(
    `({markers:document.querySelectorAll('.mapboxgl-map .wb-marker').length,webglCanvas:!!document.querySelector('.mapboxgl-canvas'),schematic:!!document.querySelector('.wb-schematic'),attribution:!!document.querySelector('.mapboxgl-ctrl-attrib'),overflow:document.documentElement.scrollWidth>innerWidth})`,
  );
  result = {
    rendered: rendered && state.markers > 0 && !state.schematic,
    ...state,
    requests,
    statuses,
    failures,
    exceptions,
    attemptedMapLoads: 1,
    liveAwsWrites: false,
    tokenPrinted: false,
  };
  if (result.rendered) {
    await new Promise((r) => setTimeout(r, 500));
    const shot = await cdp("Page.captureScreenshot", {
      format: "png",
      captureBeyondViewport: true,
    });
    await writeFile(
      reportDir + "/live-mapbox-" + scene + "-1440.png",
      Buffer.from(shot.data, "base64"),
    );
  }
  if (result.rendered) {
    await cdp("Emulation.setDeviceMetricsOverride", {
      width: 375,
      height: 1000,
      deviceScaleFactor: 1,
      mobile: false,
    });
    await new Promise((r) => setTimeout(r, 500));
    const shot = await cdp("Page.captureScreenshot", {
      format: "png",
      captureBeyondViewport: true,
    });
    await writeFile(
      reportDir + "/live-mapbox-" + scene + "-375.png",
      Buffer.from(shot.data, "base64"),
    );
  }
  await evaluate(
    "[...document.querySelectorAll('button')].find(e=>e.textContent.trim()==='Hide map')?.click()",
  );
} catch {
  result = {
    rendered: false,
    limitation:
      "Live Mapbox smoke test could not finish; inspect redacted response statuses and network failures.",
    requests,
    statuses,
    failures,
    exceptions,
    attemptedMapLoads: 1,
    tokenPrinted: false,
  };
} finally {
  await writeFile(
    reportDir + "/live-smoke-" + scene + ".json",
    JSON.stringify(result, null, 2),
  );
  console.log(
    JSON.stringify({
      rendered: result.rendered,
      statusCodes: [...new Set(statuses.map((row) => row.status))],
      networkFailures: failures.length,
      exceptions,
    }),
  );
  await cdp("Page.close");
  ws.close();
}
