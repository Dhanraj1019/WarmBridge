import assert from "node:assert/strict";
import { fileURLToPath } from "node:url";
import { connectBrowser, writeFile } from "./browser-client.mjs";
let scene = "invitation-loading";
const errors = [],
  results = [];
const { cdp, evaluate, until, click, ws } = await connectBrowser(
  () => scene,
  () => errors,
);
try {
  for (const width of [375, 1440]) {
    await cdp("Emulation.setDeviceMetricsOverride", {
      width,
      height: 900,
      deviceScaleFactor: 1,
      mobile: width < 768,
    });
    for (const variant of ["invitation-loading", "invitation-submitting"]) {
      scene = variant;
      await cdp("Page.navigate", {
        url: `http://127.0.0.1:5179/tests/browser/lifecycle.html?path=/admin/volunteers/volunteer-a&scene=${scene}`,
      });
      if (scene === "invitation-loading") {
        await until(
          "document.body.innerText.includes('Checking invitation eligibility...')",
        );
        assert.equal(
          await evaluate(
            "[...document.querySelectorAll('button')].find(e=>e.textContent==='Resend invitation').disabled",
          ),
          true,
        );
      } else {
        await until(
          "[...document.querySelectorAll('button')].some(e=>e.textContent==='Resend invitation'&&!e.disabled)",
        );
        await click("Resend invitation");
        await click("Confirm resend invitation");
        await until("document.body.innerText.includes('Submitting...')");
        assert.equal(
          await evaluate(
            "[...document.querySelector('dialog').querySelectorAll('button')].every(e=>e.disabled)",
          ),
          true,
        );
      }
      assert.equal(
        await evaluate("document.documentElement.scrollWidth>innerWidth+1"),
        false,
      );
      results.push({ width, scene });
    }
  }
  assert.equal(errors.length, 0);
  const out = fileURLToPath(
    new URL(
      "../../../docs/operational-tooling/invitations/loading-results.json",
      import.meta.url,
    ),
  );
  await writeFile(
    out,
    JSON.stringify(
      { mode: "SYNTHETIC_ONLY", checks: results.length, results, errors },
      null,
      2,
    ),
  );
  console.log(
    JSON.stringify({ checks: results.length, errors: errors.length }),
  );
} finally {
  await cdp("Page.close").catch(() => {});
  ws.close();
}
