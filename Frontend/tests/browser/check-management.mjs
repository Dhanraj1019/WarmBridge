import assert from "node:assert/strict";
import { fileURLToPath } from "node:url";
import { connectBrowser, mkdir, writeFile } from "./browser-client.mjs";
let scene = "populated";
const errors = [],
  results = [];
const { cdp, evaluate, until, click, ws, requests } = await connectBrowser(
  () => scene,
  () => errors,
);
const out = fileURLToPath(
  new URL(
    "../../../docs/admin-organization-frontend/browser/",
    import.meta.url,
  ),
);
await mkdir(out, { recursive: true });
async function navigate(path, variant = "populated") {
  scene = variant;
  await cdp("Page.navigate", {
    url: `http://127.0.0.1:5178/tests/browser/management.html?path=${encodeURIComponent(path)}&scene=${variant}`,
  });
  await until("document.querySelector('h1') !== null");
  if (scene !== "loading")
    await until("!document.body.innerText.includes('Loading details...')");
}
try {
  const paths = [
    "/admin/collection-centres",
    "/admin/collection-centres/new",
    "/admin/collection-centres/centre-a",
    "/admin/collection-centres/centre-a/edit",
    "/admin/shelters",
    "/admin/shelters/new",
    "/admin/shelters/shelter-a",
    "/admin/shelters/shelter-a/edit",
    "/admin/volunteers",
    "/admin/volunteers/new",
    "/admin/volunteers/volunteer-a",
    "/admin/volunteers/volunteer-a/edit",
    "/admin/management-operations",
    "/admin/management-operations/71399192-0368-4075-af60-cb200911a10d",
    "/login",
  ];
  for (const width of [375, 390, 640, 768, 1024, 1280, 1440, 1920]) {
    await cdp("Emulation.setDeviceMetricsOverride", {
      width,
      height: 1100,
      deviceScaleFactor: 1,
      mobile: false,
    });
    for (const path of paths) {
      await navigate(path, path === "/login" ? "first-login" : "long");
      const result = await evaluate(
        `({heading:document.querySelector('h1').textContent,overflow:document.documentElement.scrollWidth > innerWidth+1,maps:document.querySelectorAll('canvas,.mapboxgl-map,.leaflet-container').length,externalLinks:[...document.querySelectorAll('a[href]')].filter(e=>/^https?:/.test(e.getAttribute('href'))).length,emptySections:[...document.querySelectorAll('main section')].filter(e=>!e.textContent.trim()&&!e.querySelector('input,button')).length})`,
      );
      assert.equal(result.overflow, false, `${width} ${path}`);
      assert.equal(result.maps, 0);
      assert.equal(result.externalLinks, 0);
      assert.equal(result.emptySections, 0);
      results.push({ width, path, scene, ...result });
      if (
        [375, 1440].includes(width) &&
        [
          "/admin/shelters/new",
          "/admin/shelters/shelter-a",
          "/admin/volunteers/new",
          "/login",
        ].includes(path)
      ) {
        const shot = await cdp("Page.captureScreenshot", {
          format: "png",
          captureBeyondViewport: true,
        });
        await writeFile(
          `${out}${path.replaceAll("/", "-")}-${width}.png`,
          Buffer.from(shot.data, "base64"),
        );
      }
    }
  }
  for (const variant of ["empty", "error", "loading", "ready", "resume"]) {
    await navigate(
      variant === "ready" || variant === "resume"
        ? "/admin/management-operations/71399192-0368-4075-af60-cb200911a10d"
        : "/admin/volunteers",
      variant,
    );
    const text = await evaluate("document.body.innerText");
    assert.ok(
      variant === "empty"
        ? text.includes("No volunteers")
        : variant === "error"
          ? text.includes("could not be loaded")
          : variant === "loading"
            ? text.includes("Loading details")
            : variant === "ready"
              ? text.includes("Invitation queued")
              : text.includes("Resume provisioning"),
    );
    results.push({ scene: variant, stateVerified: true });
  }
  await navigate("/admin/shelters/new");
  await evaluate(
    `for (const [id,value] of Object.entries({'org-name':'New synthetic shelter','org-address':'Private synthetic address','org-lat':'0','org-lon':'0','org-reason':'Reviewed private manual location'})) {const e=document.getElementById(id);Object.getOwnPropertyDescriptor(HTMLInputElement.prototype,'value').set.call(e,value);e.dispatchEvent(new Event('input',{bubbles:true}));}`,
  );
  await click("Save organization");
  await until("document.body.innerText.includes('Invite a manager')");
  const saved = await evaluate(
    "window.__managementRequests.find(r=>r.method==='POST')",
  );
  assert.equal(saved.body.location.coordinates.latitude, 0);
  assert.equal(saved.body.location.coordinates.longitude, 0);
  assert.equal(saved.body.locationPrivacy, "PROTECTED");
  assert.ok(saved.key);
  results.push({ scene: "manual-zero-submit", stateVerified: true });
  await navigate("/admin/shelters/shelter-a/edit", "active");
  await evaluate(
    `document.getElementById('org-name').value='Renamed synthetic shelter'`,
  );
  await click("Save organization");
  await until("window.__managementRequests.some(r=>r.method==='PATCH')");
  const edit = await evaluate(
    "window.__managementRequests.find(r=>r.method==='PATCH')",
  );
  assert.deepEqual(edit.body, {
    name: "Renamed synthetic shelter",
    expectedVersion: 1,
  });
  results.push({ scene: "active-name-only", stateVerified: true });
  // Check existing administrator navigation at each breakpoint and retain the overview destination.
  for (const width of [375, 390, 640, 768, 1024, 1280, 1440, 1920]) {
    await cdp("Emulation.setDeviceMetricsOverride", {
      width,
      height: 1100,
      deviceScaleFactor: 1,
      mobile: false,
    });
    await navigate("/admin/shelters");
    if (width < 1024)
      await evaluate(
        "document.querySelector('button[aria-label=\"Open navigation\"]').click()",
      );
    const links = await evaluate(
      "[...document.querySelectorAll('#workspace-navigation a')].map(e=>({label:e.textContent.trim(),path:e.getAttribute('href'),visible:e.getBoundingClientRect().height>0}))",
    );
    for (const path of [
      "/admin",
      "/admin/allocations",
      "/admin/inventory",
      "/admin/requirements",
      "/admin/collection-centres",
      "/admin/shelters",
      "/admin/volunteers",
      "/admin/profile",
    ])
      assert.ok(
        links.some((e) => e.path === path && e.visible),
        path,
      );
    await evaluate(
      "document.querySelector('#workspace-navigation a[href=\"/admin/volunteers\"]').click()",
    );
    await until("document.querySelector('h1')?.textContent==='Volunteers'");
    if (width < 1024)
      assert.equal(
        await evaluate(
          "getComputedStyle(document.querySelector('aside')).display",
        ),
        "none",
      );
    results.push({
      width,
      scene: "administrator-navigation",
      stateVerified: true,
    });
  }
  assert.deepEqual(errors, []);
  assert.deepEqual(requests, []);
  await writeFile(
    `${out}verification.json`,
    JSON.stringify(
      {
        checks: results.length,
        results,
        browserErrors: errors,
        externalRequests: requests,
      },
      null,
      2,
    ),
  );
  process.stdout.write(
    JSON.stringify({
      checks: results.length,
      browserErrors: errors.length,
      externalRequests: requests.length,
    }) + "\n",
  );
} finally {
  await cdp("Page.close").catch(() => {});
  ws.close();
}
