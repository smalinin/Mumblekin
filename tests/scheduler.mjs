// SPDX-License-Identifier: MPL-2.0
import assert from "node:assert/strict";
import { createRequire } from "node:module";
import { mkdtemp, rm, cp, readFile, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { createServer } from "node:http";
const { chromium } = createRequire(import.meta.url)("playwright");
const tmp = await mkdtemp(join(tmpdir(), "dm-schedule-"));
const root = join(tmp, "extension");
let context;
const requests = [];
const server = createServer(async (req, res) => {
  let text = "";
  for await (const chunk of req) text += chunk;
  requests.push(JSON.parse(text));
  if (requests.at(-1).messages.at(-1).content === "Slow") return;
  res.writeHead(200, { "Content-Type": "application/json" });
  res.end(JSON.stringify({ choices: [{ message: { role: "assistant", content: "Scheduled reply" } }] }));
});
try {
  await new Promise(resolve => server.listen(0, "127.0.0.1", resolve));
  const base = "http://127.0.0.1:" + server.address().port + "/v1";
  await cp(process.env.MUMBLEKIN_EXTENSION || process.cwd(), root, {
    recursive: true,
    filter: path => !/\/(node_modules|dist|\.git)$/.test(path),
  });
  const path = join(root, "manifest.json");
  const manifest = JSON.parse(await readFile(path));
  manifest.host_permissions = ["http://127.0.0.1/*"];
  await writeFile(path, JSON.stringify(manifest));
  context = await chromium.launchPersistentContext(join(tmp, "profile"), {
    channel: "chromium", headless: true,
    args: ["--disable-gpu", "--disable-extensions-except=" + root, "--load-extension=" + root],
  });
  const worker = context.serviceWorkers()[0] || await context.waitForEvent("serviceworker", { timeout: 8000 });
  const url = worker.url().replace("background.js", "sidepanel.html");
  await worker.evaluate(base => chrome.storage.local.set({ config: { base, model: "fixture", lang: "en", stream: false } }), base);
  const p = await context.newPage();
  p.setDefaultTimeout(5000);
  p.on("pageerror", console.error);
  await p.goto(url);
  await p.waitForSelector(".welcome");
  await p.fill("#input", "/tasks First draft");
  await p.click("#send");
  await p.waitForSelector("#taskEditor:not([hidden])");
  assert.equal(await p.inputValue("#taskEditor textarea"), "First draft");
  await p.click("#taskClose");
  await p.fill("#input", "Test scheduled prompt");
  await p.click("#tasks");
  await p.click("#taskAdd");
  assert.equal(await p.inputValue("#taskEditor textarea"), "Test scheduled prompt");
  await p.fill("#taskEditor [name=title]", "Morning");
  await p.selectOption("#taskEditor [name=repeat]", "daily");
  await p.click("#taskEditor .primary");
  const card = p.locator(".task-card");
  await p.waitForSelector(".task-card, #taskError:not(:empty)");
  assert.equal(await p.innerText("#taskError"), "");
  await card.getByText("Pause", { exact: true }).click();
  await card.getByText("Resume", { exact: true }).click();
  await card.getByText("Run now", { exact: true }).click();
  await card.locator("summary").click();
  await card.locator("details button").click();
  await p.getByText("Scheduled reply", { exact: true }).waitFor();
  assert.equal(requests.length, 1);
  assert.ok(!requests[0].tools);
  assert.equal(requests[0].messages.at(-1).content, "Test scheduled prompt");
  await p.click("#tasks");
  await worker.evaluate(async () => {
    const { config } = await chrome.storage.local.get("config");
    await chrome.storage.local.set({ config: { ...config, model: "different" } });
  });
  await card.getByText("Run now", { exact: true }).click();
  await card.locator(".task-failed").getByText(/Model or endpoint/).waitFor();
  assert.equal(requests.length, 1);
  await worker.evaluate(async () => {
    const { config } = await chrome.storage.local.get("config");
    await chrome.storage.local.set({ config: { ...config, model: "fixture" } });
  });
  await card.locator('[title="Edit"]').click();
  await p.fill("#taskEditor textarea", "Slow");
  await p.click("#taskEditor .primary");
  await card.getByText("Run now", { exact: true }).click();
  for (let i=0; i<50 && requests.length<2; ++i) await new Promise(resolve => setTimeout(resolve, 50));
  assert.equal(requests.length, 2);
  await card.locator('[title="Stop"]').click();
  await card.getByText("Stopped", { exact: true }).waitFor();
  await card.locator('[title="Edit"]').click();
  await p.selectOption("#taskEditor [name=kind]", "reminder");
  await p.selectOption("#taskEditor [name=repeat]", "once");
  const start = await p.evaluate(() => {
    const d = new Date(Date.now() + 120000);
    return new Date(+d - d.getTimezoneOffset()*60000).toISOString().slice(0,16);
  });
  await p.fill("#taskEditor [name=start]", start);
  await p.fill("#taskEditor textarea", "Clock works");
  await p.click("#taskEditor .primary");
  await card.getByText(/Reminder/).waitFor();
  await p.close();
  // Bring the real extension alarm forward in this disposable profile.
  await worker.evaluate(async () => {
    const { scheduledTasks } = await chrome.storage.local.get("scheduledTasks");
    scheduledTasks[0].next = scheduledTasks[0].start = Date.now() + 1100;
    await chrome.storage.local.set({ scheduledTasks });
    await chrome.alarms.create("mumblekin.tasks", { when: Date.now() + 1300 });
  });
  await new Promise(resolve => setTimeout(resolve, 3200));
  const panel = await context.newPage();
  panel.setDefaultTimeout(6000);
  await panel.goto(url);
  await panel.click("#tasks");
  await panel.locator(".task-card p").getByText("Clock works").waitFor();
  await panel.click('.task-card [title="Delete"]');
  await panel.getByText("Delete task?", { exact: true }).click();
  await panel.waitForSelector(".task-card", { state: "detached" });
  assert.equal(requests.length, 2);
  console.log("Passed scheduling, pause, resume, model, history, editing, alarm without panel and deletion");
} finally {
  await context?.close();
  server.close();
  await rm(tmp, {recursive:true,force:true});
}
