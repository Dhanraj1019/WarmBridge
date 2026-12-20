import { readFile, mkdir, writeFile } from "node:fs/promises";
export async function connectBrowser(getScene, getErrors) {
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
  const blockedRequests = [];
  const cdp = (method, params = {}) =>
    new Promise((resolve, reject) => {
      const id = ++serial;
      const timer = setTimeout(
        () => reject(Error(method + " timed out")),
        30000,
      );
      pending.set(id, { resolve, reject, timer });
      ws.send(JSON.stringify({ id, method, params }));
    });
  const ignoreCancelled = (error) => {
    if (!error.message.includes("Invalid InterceptionId"))
      getErrors().push("Browser interception failed");
  };
  ws.onmessage = ({ data }) => {
    const m = JSON.parse(data);
    if (m.method === "Fetch.requestPaused") {
      const { requestId, request } = m.params;
      const url = new URL(request.url);
      requests.push({
        scene: getScene(),
        host: url.hostname,
        path: url.pathname,
      });
      blockedRequests.push({
        scene: getScene(),
        host: url.hostname,
        path: url.pathname,
      });
      void cdp("Fetch.failRequest", {
        requestId,
        errorReason: "BlockedByClient",
      }).catch(ignoreCancelled);
    }
    if (m.method === "Runtime.exceptionThrown")
      getErrors().push(
        "Browser runtime exception: " + m.params.exceptionDetails.text,
      );
    if (pending.has(m.id)) {
      const p = pending.get(m.id);
      clearTimeout(p.timer);
      pending.delete(m.id);
      m.error ? p.reject(Error(m.error.message)) : p.resolve(m.result);
    }
  };
  const evaluate = async (expression) => {
    const r = await cdp("Runtime.evaluate", {
      expression,
      awaitPromise: true,
      returnByValue: true,
    });
    if (r.exceptionDetails)
      throw Error("Browser evaluation failed: " + r.exceptionDetails.text);
    return r.result.value;
  };
  const until = async (expression) => {
    for (let i = 0; i < 1200; i++) {
      if (getErrors().length) throw Error(getErrors().join("; "));
      if (await evaluate(expression)) return;
      await new Promise((r) => setTimeout(r, 100));
    }
    throw Error("Timed out: " + expression);
  };
  const click = async (text) => {
    await until(
      `[...document.querySelectorAll('button')].some(e=>e.textContent.trim()===${JSON.stringify(text)})`,
    );
    await evaluate(
      `[...document.querySelectorAll('button')].find(e=>e.textContent.trim()===${JSON.stringify(text)}).click()`,
    );
  };
  await cdp("Page.enable");
  await cdp("Page.bringToFront");
  await cdp("Runtime.enable");
  await cdp("Network.enable");
  await cdp("Fetch.enable", { patterns: [{ urlPattern: "https://*" }] });
  return { ws, cdp, evaluate, until, click, requests, blockedRequests };
}
export { mkdir, writeFile, readFile };
