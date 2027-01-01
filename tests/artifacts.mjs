// SPDX-License-Identifier: MPL-2.0
import assert from "node:assert/strict";
import { createRequire } from "node:module";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
const { chromium } = createRequire(import.meta.url)("playwright");
const tmp = await mkdtemp(join(tmpdir(), "dm-artifacts-"));
const root = process.env.MUMBLEKIN_EXTENSION || process.cwd();
let context;
try {
  context = await chromium.launchPersistentContext(tmp, {
    channel: "chromium",
    headless: true,
    args: ["--disable-gpu", "--disable-extensions-except=" + root, "--load-extension=" + root],
  });
  const worker =
    context.serviceWorkers()[0] || (await context.waitForEvent("serviceworker", { timeout: 8000 }));
  const p = await context.newPage();
  p.on("pageerror", console.error);
  p.on("console", (msg) => console.log(msg.text().slice(0, 200)));
  p.setDefaultTimeout(45000);
  await p.goto(worker.url().replace("background.js", "sidepanel.html"));
  await p.waitForSelector(".welcome");
  p.setDefaultTimeout(6000);
  await p.setViewportSize({ width: 360, height: 760 });
  await p.evaluate(async () => {
    const { save, fresh } = await import("./lib/browser/store.js");
    const html = `<title>Counter</title><style>button{color:rgb(10,20,30)}</style>
      <button onclick="this.textContent++">0</button>
      <script>document.body.dataset.ready = "yes"</script>`;
    const content = "~~~html\n" + html + "\n~~~";
    await save({ ...fresh(), title: "Test", entries: [
      { role: "user", content },
      { role: "assistant", content, interrupted: true },
      { role: "assistant", content: 'График:<html><head><title>Monthly</title></head><body><svg id="plot"></svg>' +
        '<script>document.getElementById("plot").append(document.createElement("rect"))</script></body></html>' },
      { role: "assistant", content: 'До\n<iframe srcdoc="&lt;title&gt;Embedded&lt;/title&gt;"></iframe>\nПосле' },
      { role: "assistant", content: "a".repeat(4200) + "\n\n" + content +
        "\n\n~~~svg\n<svg style='display:block;width:100%;height:auto'><circle cx='400' cy='250' r='120'/><text x='32' y='402'>June</text></svg>\n~~~" },
    ] });
  });
  const open = async () => {
    await p.click("#history");
    await p.click("#list .row button");
    await p.waitForSelector(".artifact");
    assert.equal(await p.locator(".artifact").count(), 4);
    assert.equal(await p.locator(".artifact iframe").count(), 0);
  };
  await open();
  const app = p.locator(".artifact").nth(2);
  const controls = app.locator(".artifact-bar button");
  await controls.nth(0).click();
  const view = app.frameLocator("iframe");
  await view.locator("body[data-ready=yes]").waitFor();
  assert.deepEqual(await view.locator("body").evaluate(async (body) => {
    let blocked = false;
    try { void parent.document; } catch { blocked = true; }
    return [origin, blocked, typeof globalThis.chrome?.runtime, getComputedStyle(body.querySelector("button")).color,
      await fetch("data:text/plain,test").then(() => false, () => true)];
  }), ["null", true, "undefined", "rgb(10, 20, 30)", true]);
  assert.ok(Math.abs((await app.locator("iframe").boundingBox()).height - 760 * 0.52) < 1);
  await view.locator("button").click();
  await context.grantPermissions(["clipboard-read", "clipboard-write"]);
  await app.locator('[title="Copy code"]').click();
  assert.equal(await p.evaluate(() => navigator.clipboard.readText()), await app.locator("pre code").textContent());
  await controls.nth(1).click();
  assert.match(await app.locator("pre").innerText(), /onclick/);
  await controls.nth(0).click();
  await controls.last().click();
  await p.waitForSelector(".artifact:popover-open");
  assert.equal(await view.locator("button").innerText(), "1");
  const full = controls.nth(4);
  await full.click();
  await p.waitForSelector(".artifact:fullscreen");
  assert.equal(await view.locator("button").innerText(), "1");
  await full.click();
  await p.waitForSelector(".artifact:popover-open");
  await controls.nth(5).click();
  await view.locator("body[data-ready=yes]").waitFor();
  assert.equal(await view.locator("button").innerText(), "0");
  assert.ok(await app.evaluate(node => node.matches(":popover-open")));
  await controls.last().click();
  await p.evaluate(() => Object.defineProperty(chrome.tabs, "getCurrent", { value: async () => undefined }));
  const [popup] = await Promise.all([context.waitForEvent("page", { timeout: 6000 }), full.click()]);
  popup.setDefaultTimeout(5000);
  await popup.frameLocator("iframe").locator("body[data-ready=yes]").waitFor();
  assert.equal(await popup.locator("iframe").getAttribute("sandbox"), "allow-scripts");
  await popup.waitForFunction(async () => (await chrome.windows.getCurrent()).state === "fullscreen");
  await popup.locator('[title="Copy code"]').click();
  assert.equal(await popup.evaluate(() => navigator.clipboard.readText()), await app.locator("pre code").textContent());
  await popup.locator("button").last().click();
  await controls.nth(2).click();
  assert.equal(await app.locator("iframe").count(), 0);
  const monthly = p.locator(".artifact").first();
  assert.equal(await monthly.locator("strong").textContent(), "Monthly");
  assert.equal(await p.locator(".artifact").nth(1).locator("code").textContent().then(s => s.trim()), "<title>Embedded</title>");
  await monthly.locator("button").first().click();
  const bar = monthly.frameLocator("iframe").locator("#plot rect");
  await bar.waitFor({ state: "attached" });
  assert.ok(await bar.evaluate(node => node instanceof SVGRectElement));
  const chart = p.locator(".artifact").last();
  await chart.locator("button").first().click();
  const plot = chart.frameLocator("iframe").locator("svg[viewBox]");
  await p.bringToFront();
  await chart.locator("iframe").scrollIntoViewIfNeeded();
  await plot.waitFor();
  assert.ok(await plot.evaluate(svg =>
    svg.querySelector("text").getBoundingClientRect().bottom <= svg.getBoundingClientRect().bottom));
  await p.reload();
  await p.waitForSelector(".welcome");
  await open();
  console.log("Passed artifact isolation, controls, SVG, chat history and manual activation");
} finally {
  await context?.close();
  await rm(tmp, { recursive: true, force: true });
}
