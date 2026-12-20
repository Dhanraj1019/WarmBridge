import assert from "node:assert/strict";
import { fileURLToPath } from "node:url";
import { connectBrowser, mkdir, writeFile } from "./browser-client.mjs";
const phase = process.argv.includes("--before") ? "before" : "after";
let scene = "populated";
const errors = [],
  results = [];
const { cdp, evaluate, until, ws } = await connectBrowser(
  () => scene,
  () => errors,
);
const out = fileURLToPath(
  new URL("../../../docs/analytics-ui-browser/", import.meta.url),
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
async function screenshot(name, full = true) {
  const shot = await cdp("Page.captureScreenshot", {
    format: "png",
    captureBeyondViewport: full,
  });
  await writeFile(`${out}${name}.png`, Buffer.from(shot.data, "base64"));
}
try {
  for (const width of phase === "before"
    ? [375, 1440]
    : [375, 390, 640, 768, 1024, 1280, 1440, 1920]) {
    await cdp("Emulation.setDeviceMetricsOverride", {
      width,
      height: 1000,
      deviceScaleFactor: 1,
      mobile: false,
    });
    await navigate("populated");
    assert.equal(
      await evaluate("document.documentElement.scrollWidth > innerWidth+1"),
      false,
    );
    if ([375, 1440].includes(width)) {
      await screenshot(`${phase}-${width}`);
      await screenshot(`${phase}-${width}-header`, false);
    }
    if (phase === "after") {
      const sectionOrder = await evaluate(
        "[...document.querySelectorAll('.analytics-page h2')].map(e=>e.textContent.trim())",
      );
      assert.deepEqual(sectionOrder, [
        "Operational attention",
        "Donation and distribution trends",
        "Current inventory distribution",
        "Delivery performance",
        "Shelter requirement fulfillment",
        "Donation collection",
        "Collection centre performance",
        "Shelter performance",
        "Volunteer contributions",
        "Data quality and completeness",
        "Report exports",
      ]);
      const mobileTable = await evaluate(
        "(()=>{const table=[...document.querySelectorAll('.analytics-table table')].find(e=>e.getBoundingClientRect().height>0),td=table.querySelector('td');return{display:getComputedStyle(table).display,label:getComputedStyle(td,'::before').content}})()",
      );
      if (width < 640) {
        assert.equal(mobileTable.display, "block");
        assert.notEqual(mobileTable.label, "none");
      }
      assert.equal(
        await evaluate("document.querySelectorAll('.analytics-kpi').length"),
        8,
      );
      assert.equal(
        await evaluate(
          "document.querySelectorAll('.analytics-state-bar[data-tone]').length",
        ),
        6,
      );
      const comparisonColors = await evaluate("(()=>{const bar=document.querySelector('.analytics-comparison-bar');return{primary:getComputedStyle(bar.querySelector('.analytics-bar-fill')).backgroundColor,secondary:getComputedStyle(bar.querySelector('.analytics-bar-secondary .analytics-bar-fill')).backgroundColor,success:getComputedStyle(document.querySelector('.analytics-delivered-line')).stroke}})()");
      assert.notEqual(comparisonColors.primary, comparisonColors.secondary);
      assert.equal(comparisonColors.secondary, comparisonColors.success);
      await evaluate(
        "document.querySelector('.analytics-trend-point').focus()",
      );
      await until("document.querySelector('[role=tooltip]') !== null");
      const tooltip = await evaluate(
        "(()=>{const e=document.querySelector('[role=tooltip]'),r=e.getBoundingClientRect();return{text:e.textContent,left:r.left,right:r.right,width:r.width,scroll:e.scrollWidth,client:e.clientWidth}})()",
      );
      assert.ok(tooltip.text.includes("Actual received"));
      assert.ok(tooltip.text.includes("Verified delivered"));
      assert.ok(tooltip.text.includes("clothing units"));
      assert.ok(tooltip.left >= 0 && tooltip.right <= width + 1);
      assert.ok(tooltip.scroll <= tooltip.client + 1);
      if ([375, 1440].includes(width))
        await screenshot(`${phase}-${width}-tooltip`, false);
      await cdp("Input.dispatchKeyEvent", {
        type: "keyDown",
        key: "Escape",
        code: "Escape",
        windowsVirtualKeyCode: 27,
      });
      await until("document.querySelector('[role=tooltip]') === null");
      await navigate("long");
      assert.equal(
        await evaluate("document.documentElement.scrollWidth > innerWidth+1"),
        false,
      );
      results.push({
        width,
        tooltipFits: true,
        escapeDismissal: true,
        longNames: true,
        overflow: false,
      });
    } else results.push({ width, overflow: false });
  }
  if (phase === "after")
    for (const variant of ["empty", "unavailable", "error", "loading"]) {
      await cdp("Emulation.setDeviceMetricsOverride", {
        width: 375,
        height: 1000,
        deviceScaleFactor: 1,
        mobile: false,
      });
      await navigate(variant);
      assert.equal(
        await evaluate("document.documentElement.scrollWidth > innerWidth+1"),
        false,
      );
      results.push({ scene: variant, width: 375, overflow: false });
    }
  assert.deepEqual(errors, []);
  await writeFile(
    `${out}${phase}-results.json`,
    JSON.stringify(
      {
        phase,
        results,
        errors,
        liveAwsVerification: false,
        data: "Existing synthetic analytics fixtures through actual router/RTK Query/shared shell",
      },
      null,
      2,
    ),
  );
  console.log(
    JSON.stringify({ phase, passed: true, checks: results.length, errors }),
  );
} finally {
  ws.close();
}
