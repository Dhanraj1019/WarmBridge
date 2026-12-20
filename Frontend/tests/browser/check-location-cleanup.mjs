import assert from "node:assert/strict";
import { fileURLToPath } from "node:url";
import { connectBrowser, mkdir, writeFile } from "./browser-client.mjs";
const widths = [375, 390, 640, 768, 1024, 1280, 1440, 1920];
export async function checkRole(role) {
  let scene = role;
  const errors = [];
  const { cdp, evaluate, until, click, ws, requests } = await connectBrowser(
    () => scene,
    () => errors,
  );
  const out = fileURLToPath(new URL(`../../docs/map-removal/browser/${role}`, import.meta.url));
  await mkdir(out, { recursive: true });
  const results = [];
  try {
    const pages =
      role === "donor"
        ? ["centres", "donations"]
        : role === "allocations"
          ? ["planner", "confirmed", "locations"]
          : ["overview", "deliveries"];
    for (const width of widths)
      for (const page of pages) {
        scene = role + "-" + page;
        await cdp("Emulation.setDeviceMetricsOverride", {
          width,
          height: 1100,
          deviceScaleFactor: 1,
          mobile: false,
        });
        await cdp("Page.navigate", {
          url: `http://127.0.0.1:5178/tests/browser/${role}.html?page=${page}&scene=populated`,
        });
        await until(
          "document.querySelector('h1')!==null && !document.body.innerText.includes('Loading ')",
        );
        if (role === "allocations" && page === "confirmed")
          await click("Confirmed allocations");
        if (role === "allocations" && page === "locations")
          await click("Supply & demand");
        await until("!document.body.innerText.includes('Loading ')");
        const result = await evaluate(
          `({heading:document.querySelector('h1')?.textContent,overflow:document.documentElement.scrollWidth>innerWidth+1,mapNodes:document.querySelectorAll('canvas,.wb-map,.mapboxgl-map,.leaflet-container,.map-workspace-grid').length,mapActions:[...document.querySelectorAll('button')].filter(e=>/Show .*map|Hide map|Select for map/i.test(e.textContent)).length,syntheticDirections:document.querySelectorAll('a[href*="google.com/maps"]').length,emptySections:[...document.querySelectorAll('main section')].filter(e=>!e.textContent.trim()&&!e.querySelector('input,button')).length})`,
        );
        assert.ok(result.heading);
        assert.equal(result.overflow, false);
        assert.equal(result.mapNodes, 0);
        assert.equal(result.mapActions, 0);
        assert.equal(result.syntheticDirections, 0);
        assert.equal(result.emptySections, 0);
        if ([375, 1440].includes(width)) {
          const shot = await cdp("Page.captureScreenshot", {
            format: "png",
            captureBeyondViewport: true,
          });
          await writeFile(
            `${out}/${page}-${width}.png`,
            Buffer.from(shot.data, "base64"),
          );
        }
        results.push({ width, page, ...result });
      }
    // Missing coordinates, private snapshots, long names, loading/error and empty views.
    if (!["donor", "allocations"].includes(role))
      for (const variant of [
        "missing",
        "private",
        "mixed",
        "long",
        "empty",
        "error",
        "loading",
      ]) {
        scene = role + "-" + variant;
        await cdp("Emulation.setDeviceMetricsOverride", {
          width: 375,
          height: 1100,
          deviceScaleFactor: 1,
          mobile: false,
        });
        await cdp("Page.navigate", {
          url: `http://127.0.0.1:5178/tests/browser/${role}.html?page=deliveries&scene=${variant}`,
        });
        await until("document.querySelector('h1')!==null");
        if (variant !== "loading")
          await until("!document.body.innerText.includes('Loading ')");
        const state = await evaluate(
          `({overflow:document.documentElement.scrollWidth>innerWidth+1,mapNodes:document.querySelectorAll('canvas,.wb-map,.map-workspace-grid').length,missing:document.body.innerText.includes('Coordinates unavailable')})`,
        );
        assert.equal(state.overflow, false);
        assert.equal(state.mapNodes, 0);
        if (variant === "missing") assert.equal(state.missing, true);
        results.push({ width: 375, variant, ...state });
      }
    assert.deepEqual(errors, []);
    assert.deepEqual(requests, []);
    await writeFile(
      out + "/results.json",
      JSON.stringify({ results, errors, externalRequests: requests }, null, 2),
    );
    console.log(
      role + ": " + results.length + " checks passed; zero external requests",
    );
  } finally {
    await cdp("Page.close");
    ws.close();
  }
}
