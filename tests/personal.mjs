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
    if (body.tools?.some((t) => t.function.name === "save_memory") && body.messages.at(-1).role === "user") {
      const text = body.messages.at(-1).content.endsWith("I like tea") ? "I like tea" : "I prefer coffee";
      res.end(
        JSON.stringify({
          choices: [
            {
              message: {
                role: "assistant",
                content: "",
                tool_calls: [
                  {
                    id: "note",
                    type: "function",
                    function: { name: "save_memory", arguments: JSON.stringify({ text }) },
                  },
                ],
              },
            },
          ],
        }),
      );
      return;
    }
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
  await p.click("#new");
  await send("Remember I like tea");
  await p.waitForSelector("#permission[open]");
  assert.equal(await p.innerText("#action"), "save_memory");
  assert.equal(await p.isVisible("#allowSession"), false);
  await p.click("#deny");
  await p.waitForSelector(".assistant");
  const notes = () =>
    worker.evaluate(async () =>
      (await chrome.storage.local.get("assistantLibrary")).assistantLibrary.filter(
        (r) => r.kind === "memory",
      ),
    );
  assert.equal((await notes()).length, 0);
  await p.click("#settings");
  const group = async (id) => p.click('[data-group="' + id + '"] > summary');
  await group("memory");
  assert.equal(await p.inputValue("[name=memoryTotal]"), "8000");
  await p.selectOption("[name=memorySuggest]", "true");
  await group("skills");
  await p.selectOption("[name=skillSticky]", "true");
  await p.selectOption("[name=skillAuto]", "true");
  await p.click("#manageSkills");
  await p.getByText("Compare sources", { exact: true }).click();
  await p.fill("#itemText", "This is an override");
  await p.click("#libraryBody .primary");
  await p.locator(".library-row").filter({ hasText: "Compare sources" }).getByText("Reset").click();
  await p.waitForFunction(
    () =>
      ![...document.querySelectorAll(".library-row button")].some((b) => b.title === "This is an override"),
  );
  await p.click("#closeLibrary");
  await group("automation");
  await p.selectOption("[name=mentionUrl]", "false");
  await p.selectOption("[name=mentionConfirm]", "chat");
  await p.click("#saveConfig");
  await p.waitForSelector("#options", { state: "hidden" });
  await p.reload();
  await p.waitForSelector(".welcome");
  await send("I prefer coffee");
  await p.waitForSelector("#permission[open]");
  assert.ok((await p.innerText("#preview")).includes("I prefer coffee"));
  assert.equal((await notes()).length, 0);
  await p.click("#allow");
  await p.waitForSelector(".assistant");
  assert.equal((await notes())[0].text, "I prefer coffee");
  await p.click("#settings");
  await p.click("#settingsExport");
  assert.equal(await p.isChecked("#transferSections [value=memory]"), false);
  await p.check("#transferSections [value=memory]");
  const downloaded = p.waitForEvent("download");
  await p.click("#transferApply");
  const sections = JSON.parse(await readFile(await (await downloaded).path())).sections;
  assert.equal(sections.memory[0].text, "I prefer coffee");
  assert.equal(sections.skills.length, 1);
  assert.equal(sections.personal.mentionUrl, false);
  await group("memory");
  await p.selectOption("[name=memorySuggest]", "false");
  await p.click("#saveConfig");
  await p.waitForSelector("#options", { state: "hidden" });
  await p.click("#new");
  await send("/skill Compare");
  await send("/skill Code review");
  assert.equal(await p.locator(".context-chips button:visible").count(), 2);
  for (const word of ["changed", "beta"]) {
    await p.fill("#input", "Summarize @" + word);
    await p.waitForSelector("#mentionMenu [role=option]");
    await p.press("#input", "Enter");
  }
  await p.click("#send");
  await p.click("#allowSession");
  await p.waitForSelector(".assistant");
  const last = requests.at(-1);
  for (const phrase of [
    "Compare the facts",
    "Review the supplied code",
    "Give the main point",
    "Only visible /changed",
    "Only visible /beta",
    "I prefer coffee",
  ])
    assert.ok(last.includes(phrase), phrase);
  assert.ok(!last.includes(origin));
  assert.equal(await p.locator(".context-chips button:visible").count(), 2);
  await p.click("#new");
  assert.equal(await p.locator(".context-chips button:visible").count(), 0);
  await p.click("#settings");
  await p.setInputFiles("#settingsFile", {
    name: "restore.json",
    mimeType: "application/json",
    buffer: Buffer.from(
      JSON.stringify({
        format: "dude-mumblekin-settings",
        version: 1,
        sections: { memory: sections.memory },
      }),
    ),
  });
  await p.waitForSelector("#transfer[open]");
  assert.equal(await p.isChecked("#transferSections [value=memory]"), false);
  await p.check("#transferSections [value=memory]");
  await p.selectOption("#transferMode", "replace");
  const backup = p.waitForEvent("download");
  await p.click("#transferApply");
  await p.click("#confirmationAccept");
  assert.equal(
    JSON.parse(await readFile(await (await backup).path())).sections.memory[0].text,
    "I prefer coffee",
  );
  await p.waitForSelector("#options", { state: "hidden" });
  assert.equal((await notes())[0].enabled, false);
  console.log(
    "Passed: settings, save_memory confirmation and refusal, sticky and automatic skills, built-in reset, JSON, tab grants and hidden URLs",
  );
  console.log("Passed: persistent memory, temporary chat, skill, two tab references, approval and denial");
} finally {
  await context?.close();
  server.close();
  await rm(tmp, { recursive: true, force: true });
}
