// SPDX-License-Identifier: MPL-2.0
import assert from "node:assert/strict";
import { createRequire } from "node:module";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
const { chromium } = createRequire(import.meta.url)("playwright");
const tmp = await mkdtemp(join(tmpdir(), "dm-guide-"));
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
  await p.setViewportSize({ width: 340, height: 620 });
  await p.selectOption("#assistantRole", "chat");
  await p.waitForFunction(() => document.getElementById("enabled").innerText.endsWith("6/9"));
  await p.click("#howto");
  await p.waitForSelector("#guideBody .guideEntry");
  const initial = await p.getAttribute("html", "lang");
  await p.selectOption("#guideLanguage", "ru");
  await p.fill("#guideSearch", "WebGPU");
  await p.click("#guideBody .guideEntry >> nth=0");
  await p.waitForSelector("#guideBody article");
  assert.match(await p.innerText("#guideBody"), /WebGPU/);
  const number = await p.inputValue("#guideContents");
  await p.selectOption("#guideLanguage", "en");
  await p.waitForSelector("#guideBody article");
  assert.equal(await p.inputValue("#guideContents"), number);
  assert.match(await p.innerText("#guideBody"), /WebGPU/);
  assert.equal(await p.getAttribute("html", "lang"), initial);
  assert.ok(await p.evaluate(() => document.body.scrollWidth <= innerWidth));
  await p.keyboard.press("Escape");
  await p.waitForSelector("#guide", { state: "hidden" });
  await p.evaluate(async () => {
    const { renderMarkdown } = await import("./lib/ai/markdown.js");
    renderMarkdown(document.querySelector(".welcome"), "[Guide](#howto-ru-1)");
  });
  await p.click('a[href="#howto-ru-1"]');
  await p.waitForSelector("#guideBody article");
  assert.equal(await p.inputValue("#guideContents"), "1");
  assert.equal(await p.inputValue("#guideLanguage"), "ru");
  await p.click("#guideClose");
  console.log("Guide passed");
} finally {
  await context?.close();
  await rm(tmp, { recursive: true, force: true });
}
