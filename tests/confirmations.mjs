// SPDX-License-Identifier: MPL-2.0
import assert from "node:assert/strict";
import { createRequire } from "node:module";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
const { chromium } = createRequire(import.meta.url)("playwright");
const tmp = await mkdtemp(join(tmpdir(), "dm-confirmations-"));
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
  await p.setViewportSize({ width: 340, height: 630 });
  const external = [];
  p.on("dialog", async (d) => {
    external.push(d.message());
    await d.dismiss();
  });
  await p.evaluate(async () => {
    const { save } = await import("./lib/browser/store.js");
    await save({ id: "rename", title: "Original", model: "test", entries: [{ role: "user", content: "Hi" }] });
  });
  const decisions = await p.evaluate(async () => {
    const { ask } = await import("./components/confirmation.js");
    const open = () => ask({ title: "Test", action: "Accept" });
    const first = open();
    document.getElementById("confirmationCancel").click();
    const second = open();
    document.getElementById("confirmationAccept").click();
    return Promise.all([first, second]);
  });
  assert.deepEqual(decisions, [null, true]);
  await p.click("#history");
  const rename = p.locator("#list .row button").nth(1);
  await rename.click();
  const input = p.locator("#confirmationInput");
  assert.equal(await input.inputValue(), "Original");
  await input.fill("   ");
  assert.ok(await p.isDisabled("#confirmationAccept"));
  await input.press("Escape");
  assert.ok(await p.isVisible("#sessions"));
  await rename.click();
  assert.equal(await input.inputValue(), "Original");
  await input.fill("  New title  ");
  await input.press("Enter");
  await p.waitForSelector("#list button:has-text('New title')");
  await p.click("#temporary");
  await p.fill("#input", "/js return 42");
  await p.click("#send");
  await p.click("#allow");
  await p.waitForFunction(() => document.querySelector("#chat").innerText.includes("=> 42"));
  await p.click("#new");
  await p.waitForSelector("#confirmation[open]");
  await p.keyboard.press("Escape");
  assert.match(await p.innerText("#chat"), /=> 42/);
  await p.click("#new");
  await p.click("#confirmationAccept");
  await p.waitForSelector(".welcome");
  await p.click("#settings");
  await p.click('[data-group="sandbox"] summary');
  const network = p.locator('[name="jsNetwork"]');
  await network.selectOption("true");
  assert.equal(await network.inputValue(), "false");
  await p.click("#confirmationCancel");
  assert.equal(await network.inputValue(), "false");
  await network.selectOption("true");
  await p.click("#confirmationAccept");
  await p.waitForFunction(() => document.querySelector('[name="jsNetwork"]').value === "true");
  assert.deepEqual(external, []);
  console.log("Passed: rename, temporary chat, Escape after acceptance and JS network consent");
} finally {
  await context?.close();
  await rm(tmp, { recursive: true, force: true });
}
