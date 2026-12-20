import assert from "node:assert/strict";
import { fileURLToPath } from "node:url";
import { connectBrowser, mkdir, writeFile } from "./browser-client.mjs";
let scene = "ready";
const errors = [], results = [];
const { cdp, evaluate, until, ws, requests } = await connectBrowser(() => scene, () => errors);
const out = fileURLToPath(new URL("../../../docs/admin-organization-frontend/browser/", import.meta.url));
await mkdir(out, { recursive: true });
async function page(path, width, variant) {
  scene = variant;
  await cdp("Emulation.setDeviceMetricsOverride", { width, height: 1100, deviceScaleFactor: 1, mobile: false });
  await cdp("Page.navigate", { url: `http://127.0.0.1:5178/tests/browser/management.html?path=${encodeURIComponent(path)}&scene=${variant}` });
  await until("document.querySelector('h1') && !document.body.innerText.includes('Loading details...')");
  assert.equal(await evaluate("document.documentElement.scrollWidth>innerWidth+1"), false);
}
try {
  for (const width of [375, 390, 640, 768, 1024, 1280, 1440, 1920]) for (const variant of ["ready", "resume", "review"]) {
    await page("/admin/management-operations/71399192-0368-4075-af60-cb200911a10d", width, variant);
    const status = await evaluate("({text:document.body.innerText,resume:[...document.querySelectorAll('button')].some(e=>e.textContent.trim()==='Resume provisioning'),credentials:document.querySelectorAll('input[type=password]').length})");
    assert.ok(status.text.includes("Operation reference:")); assert.equal(status.credentials, 0);
    assert.equal(status.resume, variant === "resume");
    assert.ok(status.text.includes(variant === "ready" ? "Email delivery is not confirmed" : variant === "resume" ? "The account is not ready" : "An operator must review"));
    results.push({ width, scene: variant, statusVerified: true });
    if (width === 375 || width === 1440) {
      const shot = await cdp("Page.captureScreenshot", { format: "png", captureBeyondViewport: true });
      await writeFile(`${out}status-${variant}-${width}.png`, Buffer.from(shot.data, "base64"));
    }
  }
  for (const width of [375, 1440]) for (const path of ["/admin/collection-centres", "/admin/shelters", "/admin/volunteers", "/admin/volunteers/volunteer-a"]) {
    await page(path, width, "long");
    if (path === "/admin/volunteers/volunteer-a") await until("document.body.innerText.includes('Operation reference:')");
    else assert.equal(await evaluate("document.querySelectorAll('table').length"), 1);
    const shot = await cdp("Page.captureScreenshot", { format: "png", captureBeyondViewport: true });
    await writeFile(`${out}directory${path.replaceAll("/", "-")}-${width}.png`, Buffer.from(shot.data, "base64"));
    results.push({width,path,layoutVerified:true});
  }
  assert.deepEqual(errors, []); assert.deepEqual(requests, []);
  await writeFile(`${out}status-verification.json`, JSON.stringify({checks:results.length,results,browserErrors:errors,externalRequests:requests},null,2));
  console.log(JSON.stringify({checks:results.length,browserErrors:errors.length,externalRequests:requests.length}));
} finally { await cdp("Page.close").catch(()=>{}); ws.close(); }
