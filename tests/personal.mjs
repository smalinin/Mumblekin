// SPDX-License-Identifier: MPL-2.0
import assert from "node:assert/strict";
import { createRequire } from "node:module";
import { cp, mkdtemp, readFile, writeFile, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { createServer } from "node:http";
const { chromium } = createRequire(import.meta.url)("playwright");
const tmp = await mkdtemp(join(tmpdir(), "mumblekin-personal-"));
const root = join(tmp, "extension");
const requests = [];
const server = createServer(async (req, res) => {
  if (req.method === "POST") {
    let raw = "";
    for await (const chunk of req) raw += chunk;
    const body = JSON.parse(raw);
    requests.push(body.messages.at(-1).content);
    res.writeHead(200, { "content-type": "application/json" });
    res.end(JSON.stringify({ choices: [{ message: { role: "assistant", content: "OK" } }] }));
  } else {
    res.writeHead(200, { "content-type": "text/html" });
    res.end(
      "<title>Fixture " + req.url + "</title><p>Only visible " + req.url + "</p><form>Never expose</form>",
    );
  }
});
let context;
try {
  await new Promise((resolve) => server.listen(0, "127.0.0.1", resolve));
  const origin = "http://127.0.0.1:" + server.address().port;
  await cp(process.cwd(), root, { recursive: true, filter: (f) => !/(node_modules|\.git|dist)$/.test(f) });
  const manifest = JSON.parse(await readFile(join(root, "manifest.json")));
  assert.ok(manifest.optional_permissions.includes("tabs"));
  delete manifest.optional_permissions;
  manifest.permissions.push("tabs");
  manifest.host_permissions = ["http://127.0.0.1/*"];
  await writeFile(join(root, "manifest.json"), JSON.stringify(manifest));
  context = await chromium.launchPersistentContext(join(tmp, "profile"), {
    channel: "chromium",
    headless: true,
    args: [
      "--disable-gpu",
      "--disable-webgpu",
      "--disable-extensions-except=" + root,
      "--load-extension=" + root,
    ],
  });
  const worker =
    context.serviceWorkers()[0] || (await context.waitForEvent("serviceworker", { timeout: 8000 }));
  await worker.evaluate(
    (base) => chrome.storage.local.set({ config: { base, stream: false, lang: "en" } }),
    origin + "/v1",
  );
  const site = context.pages()[0];
  await site.goto(origin + "/alpha");
  const second = await context.newPage();
  await second.goto(origin + "/beta");
  const p = await context.newPage();
  p.on("pageerror", console.error);
  p.setDefaultTimeout(5000);
  await p.setViewportSize({ width: 320, height: 760 });
  await p.goto(worker.url().replace("background.js", "sidepanel.html"));
  await p.waitForSelector(".welcome");
  const send = async (text) => {
    await p.fill("#input", text);
    await p.press("#input", "Control+Enter");
  };
  await send("/remember tea with milk");
  await p.fill("#itemName", "Preference");
  await p.click("#libraryBody .primary");
  await p.waitForSelector(".library-row");
  await p.click("#closeLibrary");
  await p.reload();
  await p.waitForSelector("#memoryButton.in-use");
  await send("/skill");
  await p.click("#libraryBody .primary");
  await p.fill("#itemName", "Compare");
  await p.fill("#itemText", "Compare the facts in a table.");
  await p.click("#libraryBody .primary");
  await p.click(".library-row button");
  await p.waitForSelector("#skillChip");
  for (const word of ["alpha", "beta"]) {
    await p.fill("#input", "Compare @" + word);
    await p.waitForSelector("#mentionMenu [role=option]");
    await p.press("#input", "Enter");
  }
  assert.equal(await p.locator("#tabChips button").count(), 2);
  assert.equal(await p.inputValue("#input"), "Compare ");
  await p.click("#send");
  await p.waitForSelector("#permission[open]");
  await p.click("#deny");
  await p.waitForSelector("#send:not(.running)");
  assert.equal(requests.length, 0);
  assert.equal(await p.locator("#tabChips button").count(), 2);
  await p.click("#send");
  for (const word of ["alpha", "beta"]) {
    await p.waitForFunction(
      (word) => document.getElementById("preview").textContent.includes("Only visible /" + word),
      word,
    );
    await p.click("#allow");
  }
  await p.waitForSelector(".assistant");
  assert.equal(requests.length, 1);
  for (const text of ["tea with milk", "Compare the facts", "Only visible /alpha", "Only visible /beta"])
    assert.ok(requests[0].includes(text), text);
  assert.ok(!requests[0].includes("Never expose"));
  assert.equal(await p.locator("#tabChips button").count(), 0);
  assert.equal(await p.isVisible("#skillChip"), false);
  await p.click("#new");
  await send("Hello");
  await p.waitForSelector(".assistant");
  assert.ok(requests[1].includes("tea with milk"));
  assert.doesNotMatch(requests[1], /Compare the facts|Only visible/);
  await p.click(".assistant .save-memory");
  assert.equal(await p.inputValue("#itemText"), "OK");
  await p.click("#closeLibrary");
  await send("/skill Compare");
  await p.waitForSelector("#skillChip");
  await p.click("#skillChip");
  await p.fill("#input", "Read @alpha");
  await p.waitForSelector("#mentionMenu [role=option]");
  await p.press("#input", "Tab");
  await site.goto(origin + "/changed");
  await p.click("#send");
  await p.waitForFunction(() => document.getElementById("status").innerText.includes("changed or closed"));
  assert.equal(requests.length, 2);
  await p.click("#tabChips button");
  await send("/memory");
  await p.uncheck(".library-row input");
  await p.waitForSelector("#memoryButton:not(.in-use)", { state: "attached" });
  await p.click(".library-row button:first-of-type");
  await p.fill("#itemText", "tea with lemon");
  await p.check("#libraryBody input[type=checkbox]");
  await p.click("#libraryBody .primary");
  await p.waitForSelector("#memoryButton.in-use");
  await p.click("#closeLibrary");
  await p.click("#history");
  await p.click("#temporary");
  await send("Private");
  await p.waitForSelector(".assistant");
  assert.equal(requests[2], "Private");
  await p.reload();
  await p.waitForSelector(".welcome");
  await send("Welcome back");
  await p.waitForSelector(".assistant");
  assert.ok(requests[3].includes("tea with lemon"));
  await send("/memory");
  await p.click(".library-row button:last-child");
  await p.click(".library-row button:last-child");
  await p.waitForSelector(".library-row", { state: "detached" });
  await p.click("#closeLibrary");
  await p.click("#new");
  await send("Clean");
  await p.waitForSelector(".assistant");
  assert.equal(requests[4], "Clean");
  assert.ok(await p.evaluate(() => document.body.scrollWidth <= innerWidth));
  console.log("Passed: persistent memory, temporary chat, skill, two tab references, approval and denial");
} finally {
  await context?.close();
  server.close();
  await rm(tmp, { recursive: true, force: true });
}
