import { readFile, mkdir, writeFile } from "node:fs/promises";
const style = (
  await readFile("tests/browser/mapbox-style-fixture.json")
).toString("base64");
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
      if (
        url.hostname.endsWith(".mapbox.com") ||
        url.hostname === "mapbox.com"
      ) {
        requests.push({
          scene: getScene(),
          host: url.hostname,
          path: url.pathname,
        });
        if (
          url.pathname.startsWith("/styles/") &&
          getScene() === "invalid-token"
        ) {
          void cdp("Fetch.fulfillRequest", {
            requestId,
            responseCode: 401,
            responseHeaders: [
              { name: "Content-Type", value: "application/json" },
              { name: "Access-Control-Allow-Origin", value: "*" },
            ],
            body: Buffer.from('{"message":"Unauthorized"}').toString("base64"),
          }).catch(ignoreCancelled);
          return;
        }
        if (
          url.pathname.startsWith("/styles/") &&
          getScene() !== "tile-failure"
        ) {
          void cdp("Fetch.fulfillRequest", {
            requestId,
            responseCode: 200,
            responseHeaders: [
              { name: "Content-Type", value: "application/json" },
              { name: "Access-Control-Allow-Origin", value: "*" },
            ],
            body: style,
          }).catch(ignoreCancelled);
          return;
        }
        if (!url.pathname.startsWith("/styles/")) {
          void cdp("Fetch.fulfillRequest", {
            requestId,
            responseCode: 200,
            responseHeaders: [
              { name: "Content-Type", value: "application/json" },
              { name: "Access-Control-Allow-Origin", value: "*" },
            ],
            body: Buffer.from("{}").toString("base64"),
          }).catch(ignoreCancelled);
          return;
        }
      } else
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
  await cdp("Page.addScriptToEvaluateOnNewDocument", {
    source: `
  window.__wbConnectionPoint=id=>{
    const record=window.__warmbridgeMaps?.findLast(r=>!r.removed);if(!record)return null;
    const map=record.map,features=window.__wbFeatures();const feature=features.find(f=>f.id===id);if(!feature)return null;
    const points=feature.geometry.coordinates;const middle=map.project([(points[0][0]+points[1][0])/2,(points[0][1]+points[1][1])/2]);
    const layers=map.getStyle().layers.filter(layer=>layer.source==='wb-deliveries').map(layer=>layer.id);
    const bounds=map.getCanvas().getBoundingClientRect();const selected=features.find(f=>f.properties.selected)?.id;
    const choose=(x,y)=>{const ids=[...new Set(map.queryRenderedFeatures([[x-6,y-6],[x+6,y+6]],{layers}).map(f=>f.properties.deliveryId))].sort();return ids[(ids.indexOf(selected??'')+1)%ids.length]};
    const offsets=[];for(let dx=-18;dx<=18;dx+=2)for(let dy=-18;dy<=18;dy+=2)offsets.push({dx,dy});
    offsets.sort((a,b)=>a.dx*a.dx+a.dy*a.dy-b.dx*b.dx-b.dy*b.dy);
    for(const {dx,dy} of offsets){const x=middle.x+dx,y=middle.y+dy;
      if(!map.queryRenderedFeatures([x,y],{layers}).length)continue;
      // Click a rendered stroke with margin for fractional CSS/device pixels,
      // rather than the outermost edge of the expanded hit-test box.
      if([-1,0,1].every(ox=>[-1,0,1].every(oy=>choose(x+ox,y+oy)===id)))return {x:bounds.x+x,y:bounds.y+y};
    }
    return null;
  };
  window.__wbFeatures=()=>{const record=window.__warmbridgeMaps?.findLast(r=>!r.removed);return record?.map.getSource('wb-deliveries')?.serialize().data.features??[]};
  window.__wbConnections=()=>document.querySelector('.wb-schematic')?document.querySelectorAll('.wb-connection').length:window.__wbFeatures().length;
  window.__wbSelected=()=>document.querySelector('.wb-schematic')?document.querySelectorAll('.wb-connection-selected').length:window.__wbFeatures().filter(f=>f.properties.selected).length;
  window.__wbClickLine=()=>{const record=window.__warmbridgeMaps?.findLast(r=>!r.removed);if(!record){document.querySelector('.wb-connection')?.dispatchEvent(new MouseEvent('click',{bubbles:true}));return;}const points=window.__wbFeatures()[0]?.geometry.coordinates;if(points){const point=record.map.project([(points[0][0]+points[1][0])/2,(points[0][1]+points[1][1])/2]);record.map.fire('click',{point});}};
 `,
  });
  return { ws, cdp, evaluate, until, click, requests, blockedRequests };
}
export { mkdir, writeFile, readFile };
