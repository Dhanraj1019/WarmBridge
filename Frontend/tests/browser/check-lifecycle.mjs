import assert from "node:assert/strict";
import { fileURLToPath } from "node:url";
import { connectBrowser, mkdir, writeFile } from "./browser-client.mjs";
let scene = "active";
const errors = [],
  results = [];
const {
  cdp,
  evaluate,
  until,
  click: clickButton,
  ws,
  requests,
} = await connectBrowser(
  () => scene,
  () => errors,
);
async function click(text) {
  await until(
    `[...document.querySelectorAll('button')].some(e=>e.textContent.trim()===${JSON.stringify(text)})`,
  );
  await evaluate(
    `[...document.querySelectorAll('button')].find(e=>e.textContent.trim()===${JSON.stringify(text)}).focus()`,
  );
  await clickButton(text);
}
const out = fileURLToPath(
  new URL("../../../docs/lifecycle-frontend/browser/", import.meta.url),
);
await mkdir(out, { recursive: true });
const opPath =
  "/admin/management-operations/71399192-0368-4075-af60-cb200911a10d";
async function navigate(path, variant = "active") {
  scene = variant;
  await cdp("Page.navigate", {
    url: `http://127.0.0.1:5179/tests/browser/lifecycle.html?path=${encodeURIComponent(path)}&scene=${variant}`,
  });
  await until("document.querySelector('h1')!==null");
  if (variant !== "loading")
    await until("!document.body.innerText.includes('Loading details...')");
}
async function check(width, path, variant) {
  const state = await evaluate(
    `({overflow:document.documentElement.scrollWidth>innerWidth+1,dialogOverflow:[...document.querySelectorAll('dialog[open]')].some(e=>e.scrollWidth>e.clientWidth+1),maps:document.querySelectorAll('canvas,.mapboxgl-map,.leaflet-container').length})`,
  );
  assert.equal(state.overflow, false, `${width} ${path} ${variant}`);
  assert.equal(
    state.dialogOverflow,
    false,
    `dialog ${width} ${path} ${variant}`,
  );
  assert.equal(state.maps, 0);
  results.push({ width, path, scene: variant, ...state });
}
async function screenshot(name) {
  const modal = await evaluate("!!document.querySelector('dialog[open]')");
  if (modal) await evaluate("document.querySelector('dialog').scrollTop=0");
  const shot = await cdp("Page.captureScreenshot", {
    format: "png",
    captureBeyondViewport: !modal,
  });
  await writeFile(out + name + ".png", Buffer.from(shot.data, "base64"));
}
try {
  for (const width of [375, 390, 640, 768, 1024, 1280, 1440, 1920]) {
    await cdp("Emulation.setDeviceMetricsOverride", {
      width,
      height: 1000,
      deviceScaleFactor: 1,
      mobile: false,
    });
    for (const path of [
      "/admin/collection-centres/centre-a",
      "/admin/shelters/shelter-a",
      "/admin/volunteers/volunteer-a",
      "/admin/management-operations",
    ]) {
      await navigate(path, path.includes("volunteers") ? "provision" : "long");
      await check(width, path, "long");
    }
    for (const [path, action, variant] of [
      [
        "/admin/collection-centres/centre-a",
        "Activate organization",
        "inactive",
      ],
      ["/admin/shelters/shelter-a", "Deactivate organization", "long"],
      ["/admin/shelters/shelter-a", "Deactivate account", "long"],
      [
        "/admin/shelters/shelter-a",
        "Deactivate organization and this manager",
        "long",
      ],
      ["/admin/volunteers/volunteer-a", "Activate account", "inactive"],
      ["/admin/volunteers/volunteer-a", "Deactivate account", "provision"],
    ]) {
      await navigate(path, variant);
      await click(action);
      await until("document.querySelector('dialog[open]')!==null");
      assert.ok(
        await evaluate(
          "document.querySelector('dialog').contains(document.activeElement)",
        ),
      );
      for (let i = 0; i < 9; i++) {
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
        assert.ok(
          await evaluate(
            "document.querySelector('dialog').contains(document.activeElement) || document.activeElement===document.body",
          ),
          "native modal tab cycle",
        );
      }
      await check(width, path, action);
      if ([375, 1440].includes(width) && action.includes("organization"))
        await screenshot(`${width}-${action.replaceAll(" ", "-")}`);
      await cdp("Input.dispatchKeyEvent", {
        type: "keyDown",
        key: "Escape",
        code: "Escape",
        windowsVirtualKeyCode: 27,
      });
      await cdp("Input.dispatchKeyEvent", {
        type: "keyUp",
        key: "Escape",
        code: "Escape",
        windowsVirtualKeyCode: 27,
      });
      await until("document.querySelector('dialog')===null");
      assert.equal(
        await evaluate("document.activeElement.textContent.trim()"),
        action,
        "focus returns to launcher",
      );
    }
    for (const variant of [
      "blocked",
      "review",
      "retry",
      "success",
      "active",
      "loading",
      "error",
    ]) {
      await navigate(opPath, variant);
      if (variant !== "loading" && variant !== "error")
        await until("document.querySelector('h3')!==null");
      await check(width, opPath, variant);
      if (variant === "blocked")
        assert.equal(
          await evaluate(
            "document.querySelectorAll('[aria-label=\"Lifecycle blockers\"] li').length",
          ),
          16,
        );
      if (variant === "review")
        assert.ok(
          !(await evaluate(
            "document.body.innerText.includes('Resume lifecycle operation')",
          )),
        );
      if (
        [375, 1440].includes(width) &&
        ["blocked", "review", "retry"].includes(variant)
      )
        await screenshot(`${width}-${variant}`);
    }
    await navigate("/admin/shelters/shelter-a");
    if (width < 1024) {
      await until(
        "document.querySelector('button[aria-label=\"Open navigation\"]')!==null",
      );
      await evaluate(
        "document.querySelector('button[aria-label=\"Open navigation\"]').click()",
      );
    }
    assert.ok(
      await evaluate(
        "[...document.querySelectorAll('nav a')].some(a=>a.textContent.trim()==='Volunteers')",
      ),
    );
    await check(width, "navigation", "existing admin navigation");
  }
  for (const width of [375, 1440]) {
    await cdp("Emulation.setDeviceMetricsOverride", {
      width,
      height: 1000,
      deviceScaleFactor: 1,
      mobile: false,
    });
    await navigate("/admin/shelters/shelter-a");
    await click("Deactivate organization and this manager");
    await screenshot(`${width}-combined-confirmation`);
  }
  // Real form interaction against the isolated 202 fixture; acceptance remains pending.
  await navigate("/admin/shelters/shelter-a");
  await click("Deactivate organization and this manager");
  await evaluate(
    `const e=document.getElementById('lifecycle-reason');Object.getOwnPropertyDescriptor(HTMLTextAreaElement.prototype,'value').set.call(e,'Reviewed idle organization and manager');e.dispatchEvent(new Event('input',{bubbles:true}));for(const box of document.querySelectorAll('dialog input[type=checkbox]'))box.click();`,
  );
  await click("Confirm lifecycle request");
  await until("window.__lifecycleRequests.some(r=>r.method==='POST')");
  const write = await evaluate(
    "window.__lifecycleRequests.find(r=>r.method==='POST')",
  );
  assert.equal(
    write.path,
    "/organizations/shelter-a/deactivate-with-last-manager",
  );
  assert.deepEqual(write.body, {
    expectedVersion: 4,
    managerId: "manager-a",
    expectedManagerVersion: 7,
    reason: "Reviewed idle organization and manager",
    confirmOrganization: true,
    confirmManager: true,
  });
  assert.ok(write.key);
  await until("document.body.innerText.includes('Lifecycle request accepted')");
  assert.ok(
    !(await evaluate(
      "document.body.innerText.includes('Lifecycle change confirmed')",
    )),
  );
  results.push({ scene: "combined-accepted-not-completed", verified: true });
  assert.deepEqual(errors, []);
  assert.equal(requests.length, 0, "no external page requests");
  await writeFile(
    out + "results.json",
    JSON.stringify(
      { checks: results.length, results, errors, externalRequests: requests },
      null,
      2,
    ),
  );
  console.log(
    JSON.stringify({
      checks: results.length,
      errors: errors.length,
      externalRequests: requests.length,
    }),
  );
} catch (error) {
  await screenshot("failure");
  await writeFile(
    out + "failure.json",
    JSON.stringify({ message: String(error), errors, results }, null, 2),
  );
  throw error;
} finally {
  await cdp("Page.close").catch(() => {});
  ws.close();
}
