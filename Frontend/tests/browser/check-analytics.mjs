import assert from "node:assert/strict";
import { fileURLToPath } from "node:url";
import { connectBrowser, mkdir, writeFile } from "./browser-client.mjs";
let scene = "long";
const errors = [],
  results = [];
const { cdp, evaluate, until, ws } = await connectBrowser(
  () => scene,
  () => errors,
);
const out = fileURLToPath(
  new URL("../../../docs/milestone-14-browser/", import.meta.url),
);
await mkdir(out, { recursive: true });
async function navigate(variant) {
  scene = variant;
  await cdp("Page.navigate", {
    url: `http://127.0.0.1:5180/tests/browser/analytics.html?scene=${variant}`,
  });
  await until(
    "document.querySelector('h1')?.textContent === 'Analytics and Reports'",
  );
  if (variant !== "loading")
    await until(
      "!document.body.innerText.includes('Loading campaign analytics')",
    );
}
try {
  for (const width of [375, 390, 640, 768, 1024, 1280, 1440, 1920]) {
    await cdp("Emulation.setDeviceMetricsOverride", {
      width,
      height: 1000,
      deviceScaleFactor: 1,
      mobile: false,
    });
    await navigate("long");
    const result = await evaluate(
      `({ width: innerWidth, overflow: document.documentElement.scrollWidth > innerWidth + 1, charts: document.querySelectorAll('svg[role=img]').length, tables: document.querySelectorAll('table').length, exportDisabled: [...document.querySelectorAll('button')].find(b=>b.textContent.includes('Export CSV')).disabled, mapCount:document.querySelectorAll('canvas,.mapboxgl-map').length })`,
    );
    assert.equal(result.overflow, false, `Page overflow at ${width}`);
    assert.equal(result.charts, 1);
    assert.ok(result.tables >= 5);
    assert.equal(result.exportDisabled, false);
    assert.equal(result.mapCount, 0);
    if (width < 1024) {
      await evaluate(
        "document.querySelector('button[aria-label=\"Open navigation\"]').click()",
      );
      await until(
        "document.querySelector('button[aria-label=\"Close navigation\"]') !== null",
      );
      assert.equal(
        await evaluate(
          "document.querySelector('button[aria-label=\"Close navigation\"]').getAttribute('aria-expanded')",
        ),
        "true",
      );
      await evaluate(
        "document.querySelector('button[aria-label=\"Close navigation\"]').click()",
      );
    }
    await cdp("Input.dispatchKeyEvent", {
      type: "keyDown",
      key: "Tab",
      code: "Tab",
      windowsVirtualKeyCode: 9,
    });
    await cdp("Input.dispatchKeyEvent", {
      type: "keyUp",
      key: "Tab",
      code: "Tab",
      windowsVirtualKeyCode: 9,
    });
    assert.equal(
      await evaluate("document.activeElement !== document.body"),
      true,
    );
    results.push({
      scene,
      ...result,
      keyboardFocus: true,
      navigationChecked: width < 1024,
    });
    if ([375, 1440].includes(width)) {
      const shot = await cdp("Page.captureScreenshot", {
        format: "png",
        captureBeyondViewport: true,
      });
      await writeFile(
        `${out}analytics-${width}.png`,
        Buffer.from(shot.data, "base64"),
      );
    }
  }
  for (const variant of ["empty", "unavailable", "error", "loading"]) {
    await navigate(variant);
    assert.equal(
      await evaluate("document.documentElement.scrollWidth > innerWidth + 1"),
      false,
    );
    results.push({ scene: variant, width: 1920, overflow: false });
  }
  assert.deepEqual(errors, []);
  await writeFile(
    `${out}results.json`,
    JSON.stringify(
      {
        results,
        errors,
        liveCloudRequests: false,
        data: "Synthetic records through actual RTK Query, application router and dashboard shell",
      },
      null,
      2,
    ),
  );
  console.log(
    JSON.stringify({ widths: 8, additionalStates: 4, errors, passed: true }),
  );
} finally {
  ws.close();
}
