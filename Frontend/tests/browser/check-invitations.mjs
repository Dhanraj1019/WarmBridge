import assert from "node:assert/strict";
import { fileURLToPath } from "node:url";
import { connectBrowser, mkdir, writeFile } from "./browser-client.mjs";
let scene = "invitation-long";
const errors = [],
  results = [];
const { cdp, evaluate, until, click, ws } = await connectBrowser(
  () => scene,
  () => errors,
);
const out = fileURLToPath(
  new URL("../../../docs/operational-tooling/invitations/", import.meta.url),
);
await mkdir(out, { recursive: true });
const op = "/admin/management-operations/71399192-0368-4075-af60-cb200911a10d";
async function navigate(path, variant = "invitation-long") {
  scene = variant;
  await cdp("Page.navigate", {
    url: `http://127.0.0.1:5179/tests/browser/lifecycle.html?path=${encodeURIComponent(path)}&scene=${variant}`,
  });
  await until("document.querySelector('h1')!==null");
}
async function check(width, label) {
  assert.equal(
    await evaluate("document.documentElement.scrollWidth > innerWidth+1"),
    false,
    label,
  );
  assert.equal(
    await evaluate(
      "[...document.querySelectorAll('dialog[open]')].some(e=>e.scrollWidth>e.clientWidth+1)",
    ),
    false,
    label,
  );
  results.push({ width, label });
}
async function shot(name) {
  const result = await cdp("Page.captureScreenshot", { format: "png" });
  await writeFile(out + name + ".png", Buffer.from(result.data, "base64"));
}
try {
  for (const width of [375, 390, 640, 768, 1024, 1280, 1440, 1920]) {
    await cdp("Emulation.setDeviceMetricsOverride", {
      width,
      height: 900,
      deviceScaleFactor: 1,
      mobile: width < 768,
    });
    for (const path of [
      "/admin/collection-centres/centre-a",
      "/admin/shelters/shelter-a",
      "/admin/volunteers/volunteer-a",
    ]) {
      await navigate(path);
      await until(
        "[...document.querySelectorAll('button')].some(e=>e.textContent==='Resend invitation'&&!e.disabled)",
      );
      await check(width, path);
      await evaluate(
        "[...document.querySelectorAll('button')].find(e=>e.textContent==='Resend invitation').focus()",
      );
      await click("Resend invitation");
      await until("document.querySelector('dialog[open]')!==null");
      await check(width, "confirmation");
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
        await evaluate(
          "document.querySelector('dialog').contains(document.activeElement) || document.activeElement===document.body",
        ),
        true,
      );
      if (width === 375 && path.includes("shelters"))
        await shot("mobile-confirmation");
      if (width === 1440 && path.includes("volunteers"))
        await shot("desktop-confirmation");
      await cdp("Input.dispatchKeyEvent", {
        type: "keyDown",
        key: "Escape",
        code: "Escape",
        windowsVirtualKeyCode: 27,
      });
      await until("!document.querySelector('dialog[open]')");
      await until("document.activeElement?.textContent==='Resend invitation'");
      await click("Resend invitation");
      await click("Confirm resend invitation");
      await until(
        "document.body.innerText.includes('Request accepted. Check the confirmed operation status')",
      );
      await check(width, "accepted");
    }
    await navigate(op, "invitation-pending");
    await until(
      "document.body.innerText.includes('provider outcome may be uncertain')",
    );
    await check(width, "pending-review");
    await navigate(op, "invitation-success");
    await until(
      "document.body.innerText.includes('Cognito accepted the invitation request')",
    );
    await check(width, "confirmed-acceptance");
    await navigate("/admin/volunteers/volunteer-a", "invitation-ineligible");
    await until(
      "document.body.innerText.includes('Confirmed or disabled accounts')",
    );
    assert.equal(
      await evaluate(
        "[...document.querySelectorAll('button')].find(e=>e.textContent==='Resend invitation').disabled",
      ),
      true,
    );
    await check(width, "ineligible");
    await navigate("/admin/volunteers/volunteer-a", "invitation-error-long");
    await until(
      "[...document.querySelectorAll('button')].some(e=>e.textContent==='Resend invitation'&&!e.disabled)",
    );
    await click("Resend invitation");
    await click("Confirm resend invitation");
    await until("document.querySelector('[role=alert]')!==null");
    await check(width, "long-error");
    if (width === 375) await shot("mobile-error");
  }
  assert.equal(errors.length, 0, errors.join("\n"));
  await writeFile(
    out + "results.json",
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
