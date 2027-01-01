// SPDX-License-Identifier: MPL-2.0
import { createRequire } from "node:module";
import { mkdtemp, cp, rm, readFile, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { createServer } from "node:http";
import assert from "node:assert/strict";
const { chromium } = createRequire(import.meta.url)("playwright");
const tmp = await mkdtemp(join(tmpdir(), "copilot-check-"));
const root = join(tmp, "ext");
await cp(process.cwd(), root, { recursive: true, filter: (f) => !/(node_modules|\.git)$/.test(f) });
const manifest = JSON.parse(await readFile(join(root, "manifest.json")));
const received = [];
const server = createServer(async (req, res) => {
  const fixtures = {
    "/yandex": '<li class="serp-item"><div class="Organic"><a class="OrganicTitle-Link" href="https://example.com/y"><h2>Yandex</h2></a><span class="OrganicTextContentSpan">Snippet</span></div></li>',
    "/bing": '<ol id="b_results"><li class="b_algo"><h2><a href="/ck/a?u=a1aHR0cHM6Ly9leGFtcGxlLmNvbS9i">Bing</a></h2><div class="b_caption"><p>Snippet</p></div></li></ol>',
    "/brave": '<div class="snippet"><a class="heading" href="https://example.com/v"><div class="title">Brave</div></a><div class="snippet-description">Snippet</div></div>',
  };
  const path = req.url.split("?")[0];
  if (Object.hasOwn(fixtures, path)) {
    res.writeHead(200, { "Content-Type": "text/html" });
    return res.end(fixtures[path]);
  }
  if (req.url.startsWith("/ddg?") || req.url.startsWith("/search?")) {
    res.writeHead(200, { "Content-Type": "text/html" });
    return res.end(
      req.url.startsWith("/ddg?")
        ? '<form id="challenge-form"></form>'
        : '<div id="search"><div class="g"><a href="https://example.com/g"><h3>Google hit</h3></a><span class="VwiC3b">Snippet</span></div></div>',
    );
  }
  if (req.url === "/news" || req.url === "/article") {
    res.writeHead(200, { "Content-Type": "text/html" });
    return res.end("<main>Local " + req.url.slice(1) + "</main>");
  }
  if (req.url === "/fixture.gguf") {
    res.writeHead(200, {
      "Content-Type": "application/octet-stream",
      "Content-Length": "4",
      ETag: '"fixture"',
    });
    return res.end("GGUF");
  }
  if (req.url === "/v1/models") return res.end(JSON.stringify({ data: [{ id: "test-model" }] }));
  if (req.url !== "/v1/chat/completions") {
    res.setHeader("content-type", "text/html");
    return res.end(
      '<title>Fixture</title><p>Visible article</p><form>SecretForm<input value="secret"></form><p hidden>SecretHidden</p><div contenteditable>SecretEdit</div>',
    );
  }
  let raw = "";
  for await (const chunk of req) raw += chunk;
  const body = JSON.parse(raw);
  received.push(body);
  const calls = [
    ["read_current_tab", {}],
    ["web_search", { query: "fixture" }],
    ["web_fetch", { url: "https://example.com/" }],
    ["run_javascript", { code: "return 9*9" }],
  ];
  const n = received.length - 1;
  calls[6] = ["read_js_howto", {}];
  calls[7] = [
    "draft_js_tool",
    {
      name: "square_number",
      description: "Square a number",
      parameters: [{ name: "n", type: "number", required: true, description: "Number" }],
      code: "return args.n ** 2;",
      example: '{"n":4}',
    },
  ];
  calls[9] = ["square_number", { n: 9 }];
  if (calls[n]) {
    const [name, args] = calls[n];
    return res.end(
      JSON.stringify({
        choices: [
          {
            message: {
              role: "assistant",
              content: null,
              tool_calls: [
                { id: "call" + n, type: "function", function: { name, arguments: JSON.stringify(args) } },
              ],
            },
            finish_reason: "tool_calls",
          },
        ],
      }),
    );
  }
  res.setHeader("content-type", "text/event-stream");
  res.end(
    "data: " +
      JSON.stringify({ choices: [{ delta: { reasoning_content: "test thought <img>" } }] }) +
      "\n\ndata: " +
      JSON.stringify({ choices: [{ delta: { content: "**Done**" }, finish_reason: "stop" }] }) +
      '\n\ndata: {"choices":[],"usage":{"prompt_tokens":1200,"prompt_tokens_details":{"cached_tokens":600},"completion_tokens":34,"total_tokens":1234}}' +
      "\n\ndata: [DONE]\n\n",
  );
});
await new Promise((r) => server.listen(0, "127.0.0.1", r));
const origin = "http://127.0.0.1:" + server.address().port;
// chrome.tabs.create may navigate before Playwright attaches. Keep search tabs on loopback.
const scanPath = join(root, "lib/tools/search-tab.js");
await writeFile(
  scanPath,
  (await readFile(scanPath, "utf8"))
    .replace("https://duckduckgo.com/?", origin + "/ddg?")
    .replace("https://www.google.com/search?", origin + "/search?")
    .replace("https://ya.ru/search/?", origin + "/yandex?")
    .replace("https://www.bing.com/search?", origin + "/bing?")
    .replace("https://search.brave.com/search?", origin + "/brave?"),
);
// Pre-grant only fixture origins in an isolated copy. Browser permission prompts require manual review.
manifest.host_permissions = [
  "https://smart-lab.ru/*",
  "http://127.0.0.1/*",
  "https://html.duckduckgo.com/*",
  "https://example.com/*",
];
await writeFile(join(root, "manifest.json"), JSON.stringify(manifest));
let context;
try {
  context = await chromium.launchPersistentContext(join(tmp, "profile"), {
    channel: "chromium",
    headless: true,
    chromiumSandbox: true,
    locale: "ru-RU",
    args: [
      "--disable-gpu",
      "--disable-webgpu",
      "--disable-features=WebGPU",
      "--disable-extensions-except=" + root,
      "--load-extension=" + root,
    ],
    viewport: { width: 400, height: 760 },
  });
  const worker =
    context.serviceWorkers()[0] || (await context.waitForEvent("serviceworker", { timeout: 10000 }));
  assert.equal(new URL(worker.url()).hostname, "omcegpabjabllfjhfjeokaopagafmajm");
  const site = context.pages()[0];
  await site.goto(origin);
  await site.evaluate(
    () =>
      new Promise((resolve) => {
        const frame = document.createElement("iframe");
        frame.onload = () => resolve();
        frame.src = "/frame";
        document.body.append(frame);
      }),
  );
  const frames = await worker.evaluate(async () => {
    const [tab] = await chrome.tabs.query({ active: true, currentWindow: true });
    return chrome.webNavigation.getAllFrames({ tabId: tab.id });
  });
  assert.ok(frames.some((f) => f.frameId === 0 && f.parentFrameId === -1));
  assert.ok(frames.some((f) => f.parentFrameId === 0 && f.url === origin + "/frame"));
  await site.evaluate(() => document.querySelector("iframe").remove());

  const panel = await context.newPage();
  panel.setDefaultTimeout(4500);
  const errors = [];
  panel.on("pageerror", (e) => {
    errors.push(e.message);
    console.error(e.message);
  });
  panel.on("console", (e) => {
    if (e.type() === "error") console.error(e.text().slice(0, 200));
  });
  await context.route("https://html.duckduckgo.com/**", (r) =>
    r.fulfill({
      contentType: "text/html",
      body: '<div class="result"><a class="result__a" href="https://example.com/">Source</a></div>',
    }),
  );
  await context.route("https://example.com/**", (r) =>
    r.fulfill({
      contentType: "text/html",
      body: r.request().url().endsWith("/tables")
        ? "<table><tr><th>Label</th></tr><tr><td>Sample</td></tr></table>"
        : "<main>Source body<script>bad()</script></main>",
    }),
  );
  await panel.goto(worker.url().replace("background.js", "sidepanel.html"));
  await panel.waitForSelector(".welcome");
  assert.equal(await panel.inputValue("#assistantRole"), "agent");
  await panel.selectOption("#assistantRole", "chat");
  await panel.waitForFunction(() => document.querySelector("#enabled").innerText.endsWith("6/9"));
  await panel.fill("#input", "/");
  assert.doesNotMatch(await panel.innerText("#commandMenu"), /\/js/);
  await panel.fill("#input", "/js return 1");
  await panel.press("#input", "Control+Enter");
  await panel.waitForFunction(() => document.querySelector("#status").textContent.includes("Разработчика"));
  await panel.fill("#input", "");
  await panel.reload();
  await panel.waitForSelector(".welcome");
  assert.equal(await panel.inputValue("#assistantRole"), "chat");
  await panel.click("#settings");
  await panel.click('[data-group="roles"] summary');
  assert.equal(await panel.inputValue("#editRole"), "chat");
  const originalRole = await panel.inputValue("#rolePrompt");
  await panel.fill("#rolePrompt", "Answer briefly");
  await panel.selectOption("#editRole", "editor");
  await panel.selectOption("#editRole", "chat");
  assert.equal(await panel.inputValue("#rolePrompt"), "Answer briefly");
  await panel.click("#resetRole");
  assert.equal(await panel.inputValue("#rolePrompt"), originalRole);
  await panel.press("#resetRole", "Escape");
  await panel.selectOption("#assistantRole", "agent");
  await panel.waitForFunction(() => document.querySelector("#enabled").title.includes("load_tools"));
  assert.ok(await panel.isVisible("#gpuStats"));
  assert.equal(await panel.innerText("#cacheRate"), "cache —");
  assert.equal(await panel.innerText("#routerBadge"), "Гибридный");
  await panel.click("#routerBadge");
  assert.equal(await panel.inputValue("#routerMode"), "hybrid");
  assert.equal(await panel.locator("#routerMode option").count(), 7);
  await panel.selectOption("#routerMode", "hybridCache");
  await panel.click("#config .primary");
  await panel.waitForFunction(() => document.querySelector("#enabled").title.includes("call_tool"));
  await panel.reload();
  await panel.waitForSelector(".welcome");
  assert.equal(await panel.innerText("#routerBadge"), "Hybrid Cache");
  await panel.click("#routerBadge");
  assert.equal(await panel.inputValue("#routerMode"), "hybridCache");
  await panel.selectOption("#routerMode", "search");
  await panel.click("#config .primary");
  await panel.waitForFunction(() => document.querySelector("#enabled").title.includes("search_tools"));
  await panel.reload();
  await panel.waitForSelector(".welcome");
  assert.equal(await panel.innerText("#routerBadge"), "Tool Search");
  await panel.fill("#input", "/tools reset");
  await panel.press("#input", "Control+Enter");
  await panel.waitForFunction(() => document.querySelector("#status").textContent.includes("сброшены"));
  assert.equal(received.length, 0);
  await panel.click("#routerBadge");
  await panel.selectOption("#routerMode", "all");
  await panel.click("#config .primary");
  await panel.waitForFunction(() => document.querySelector("#enabled").innerText.endsWith("9/9"));
  console.log("Passed: router settings, persistence, reset");
  console.log("Passed: assistant roles, commands, prompt reset and persistence");
  // Map approved example.com navigations to the loopback server in this test panel.
  await site.bringToFront();
  const navResult = await panel.evaluate(async (origin) => {
    const { bindTab } = await import("./lib/browser/tab.js");
    const { toolRunner } = await import("./lib/tools/index.js");
    const { runAgent, defaults } = await import("./lib/ai/agent.js");
    const { pageTools } = await import("./lib/browser/automation.js");
    const cfg = {
      ...defaults,
      model: "demo",
      base: origin + "/v1",
      stream: false,
      pageTools: pageTools.map((t) => t.function.name),
    };
    const session = { entries: [{ role: "user", content: "Open the news and read the article" }] };
    const tab = await bindTab();
    const first = tab.id;
    const calls = [];
    const approve = async (name) => calls.push(name);
    const signal = AbortSignal.timeout(16000);
    const runner = toolRunner({ prompt: "", base: cfg.base, signal, cfg, session, tab, approve });
    const run = (name, args = {}) => runner.run(name, args);
    const address = "https://example.com";
    const original = { create: chrome.tabs.create, update: chrome.tabs.update, fetch: window.fetch };
    const map = (opts) => (opts.url ? { ...opts, url: opts.url.replace(address, origin) } : opts);
    chrome.tabs.create = (opts) => original.create(map(opts));
    chrome.tabs.update = (id, opts) => original.update(id, map(opts));
    const steps = [
      ["open_tab", { url: address + "/news" }],
      ["read_current_tab", {}],
      ["navigate_page", { url: address + "/article" }],
      ["read_current_tab", {}],
    ];
    const reads = [];
    let answer = "";
    window.fetch = async (url, options) => {
      const messages = JSON.parse(options.body).messages;
      const previous = messages.at(-1);
      if (previous.role === "tool") {
        const result = JSON.parse(previous.content);
        if (result.error) throw Error(result.error);
        if (result.text) reads.push(result.text);
      }
      const step = steps.shift();
      const message = step
        ? {
            role: "assistant",
            tool_calls: [
              {
                id: "nav" + steps.length,
                type: "function",
                function: { name: step[0], arguments: JSON.stringify(step[1]) },
              },
            ],
          }
        : { role: "assistant", content: "Summary ready" };
      return Response.json({ choices: [{ message, finish_reason: step ? "tool_calls" : "stop" }] });
    };
    try {
      await runAgent({
        cfg,
        session,
        tab,
        approve,
        signal,
        status() {},
        log() {},
        delta: (text) => (answer += text),
      });
      const second = tab.id;
      const back = await run("go_back");
      const waited = await run("wait_for_page", { timeout_ms: 2000 });
      const onReturn = (await run("read_current_tab")).text;
      const list = await run("list_tabs");
      const owned = list.tabs.find((row) => row.tabId === second)?.canClose;
      const denied = await run("close_tab", { tabId: first }).then(
        () => false,
        () => true,
      );
      await run("switch_tab", { tabId: first });
      const originalText = (await run("read_current_tab")).text;
      await run("switch_tab", { tabId: second });
      const closed = await run("close_tab", { tabId: second });
      await runner.verify();
      const unsafe = await run("open_tab", { url: "javascript:void(0)" }).then(
        () => false,
        () => true,
      );
      return {
        reads,
        answer,
        back: back.ready,
        waited: waited.ready,
        onReturn,
        owned,
        denied,
        originalText,
        restored: closed.tabId === first && tab.id === first,
        unsafe,
      };
    } finally {
      tab.close();
      chrome.tabs.create = original.create;
      chrome.tabs.update = original.update;
      window.fetch = original.fetch;
    }
  }, origin);
  assert.deepEqual(navResult.reads, ["Local news", "Local article"]);
  assert.equal(navResult.answer, "Summary ready");
  assert.equal(navResult.onReturn, "Local news");
  assert.match(navResult.originalText, /Visible article/);
  for (const key of ["back", "waited", "owned", "denied", "restored", "unsafe"])
    assert.equal(navResult[key], true, key);
  console.log("Passed: navigation and reading in one agent request, history, tab management and ownership");
  await site.bringToFront();
  await site.evaluate(async () => {
    const root = document.createElement("section");
    root.id = "automation-fixture";
    document.body.append(root);
    root.innerHTML =
      '<form id="post"><input aria-label="Subject"><input type=password value="hidden"><select><option>One</option><option>Two</option></select><input type=checkbox><textarea class="bbcode"></textarea><button type=button>Preview</button></form><div contenteditable="true">Text</div><div id="shadow"></div>';
    root.querySelector("form").onsubmit = (e) => {
      e.preventDefault();
      root.dataset.sent = "yes";
    };
    root.querySelector("button").onclick = () => (root.dataset.clicked = "yes");
    root.querySelector("#shadow").attachShadow({ mode: "open" }).innerHTML = '<input aria-label="Shadow">';
    const f = document.createElement("iframe");
    f.src = "/frame";
    await new Promise((resolve) => {
      f.onload = () => resolve();
      root.append(f);
    });
  });
  const automationResult = await panel.evaluate(async () => {
    const { bindTab } = await import("./lib/browser/tab.js");
    const { pageTools } = await import("./lib/browser/automation.js");
    const { toolRunner } = await import("./lib/tools/index.js");
    const tab = await bindTab();
    const calls = [];
    const cfg = {
      pageTools: pageTools.map((t) => t.function.name),
      enabled: ["run_javascript"],
      customTools: [
        {
          name: "page_test",
          enabled: true,
          pageAccess: true,
          parameters: [],
          code: 'const e=await api.page.find({label:"Shadow"}); return await api.page.fill(e.id,"done");',
        },
      ],
    };
    const runner = toolRunner({
      prompt: "",
      cfg,
      tab,
      base: "https://example.com",
      signal: AbortSignal.timeout(25000),
      approve: async (name) => calls.push(name),
    });
    const run = (name, args = {}) => runner.run(name, args);
    try {
      const list = (await run("inspect_page")).elements;
      const one = await run("inspect_page", { limit: 1 });
      const rest = await run("inspect_page", { offset: one.nextOffset, limit: 12000 });
      {
        if (
          one.elements.length !== 1 ||
          one.nextOffset !== 1 ||
          rest.elements[0]?.id !== list[1].id ||
          rest.nextOffset !== null
        )
          throw Error("Bad element pagination");
      }
      const text = await run("read_frame", { frame: 0, limit: 3 });
      if (text.text.length !== 3 || text.nextOffset !== 3) throw Error("Bad frame text pagination");
      if (list.some((x) => x.type === "password")) throw Error("Password exposed");
      const pick = (type) => list.find((x) => x.type === type)?.id;
      const frame = (await run("get_frames")).frames.find((x) => x.parent === 0).frame;
      const nested = await run("inspect_frame", { frame });
      await run("fill_form", { fields: [{ id: list.find((x) => x.label === "Subject").id, value: "Test" }] });
      await run("select_option", { id: pick("select"), value: "Two" });
      await run("set_checkbox", { id: pick("checkbox"), checked: true });
      await run("set_editor_content", { id: pick("textarea"), content: "**Bold**", target: "bbcode" });
      await run("set_editor_content", {
        id: list.filter((x) => x.editor === "html").at(-1).id,
        content: "**Bold**",
      });
      await run("click_element", { id: pick("button") });
      await run("submit_form", { id: list.find((x) => x.label === "post").id });
      const custom = await run("page_test");
      const guarded = toolRunner({
        prompt: "",
        cfg,
        tab,
        base: "https://example.com",
        signal: AbortSignal.timeout(6000),
        approve: async (name) => {
          if (name === "submit_form") throw new DOMException("Denied", "NotAllowedError");
          if (name === "fill_field")
            await chrome.scripting.executeScript({
              target: { tabId: tab.id },
              func: () => {
                const field = document.querySelector("#post input");
                field.replaceWith(field.cloneNode(true));
              },
            });
        },
      });
      const targets = (await guarded.run("get_forms", {})).elements;
      const denied = await guarded
        .run("submit_form", { id: targets.find((x) => x.label === "post").id })
        .then(
          () => false,
          (e) => e.name === "NotAllowedError",
        );
      const stale = await guarded
        .run("fill_field", { id: targets.find((x) => x.label === "Subject").id, value: "wrong" })
        .then(
          () => false,
          (e) => e.message.includes("unavailable"),
        );
      return { custom, calls, nested: nested.total, denied, stale };
    } finally {
      tab.close();
    }
  });
  assert.match(automationResult.custom.content, /updated/);
  assert.ok(automationResult.nested > 0);
  assert.ok(automationResult.denied && automationResult.stale);
  assert.ok(automationResult.calls.includes("submit_form"));
  assert.deepEqual(
    await site.evaluate(() => {
      const r = document.querySelector("#automation-fixture");
      return [
        r.querySelector("input").value,
        r.querySelector("select").value,
        r.querySelector("[type=checkbox]").checked,
        r.querySelector("textarea").value.trim(),
        r.querySelector("[contenteditable] strong,b")?.innerText,
        r.dataset.clicked,
        r.dataset.sent,
        r.querySelector("#shadow").shadowRoot.querySelector("input").value,
      ];
    }),
    ["Test", "Two", true, "[b]Bold[/b]", "Bold", "yes", "yes", "done"],
  );
  await site.evaluate(() => document.querySelector("#automation-fixture").remove());
  await panel.bringToFront();
  await panel.click("#settings");
  await panel.click('[data-group="automation"] summary');
  assert.equal(await panel.locator("#automationTools input").count(), 27);
  assert.equal(await panel.locator("#automationTools input:checked").count(), 0);
  await panel.check("#automationTools [value=inspect_page]");
  await panel.click("#config .primary");
  await panel.waitForSelector("#options", { state: "hidden" });
  assert.equal(await panel.innerText("#enabled"), "Инструменты · 10/10");
  await panel.click("#settings");
  await panel.uncheck("#automationTools [value=inspect_page]");
  await panel.click("#config .primary");
  console.log("Passed: frames, forms, editors, submit, shadow DOM, api.page");
  // Intercept the entire origin. Never contact or publish to the real site.
  await context.route("https://smart-lab.ru/**", (r) =>
    r.fulfill({
      contentType: "text/html",
      body: '<textarea id="form_comment_text" hidden></textarea><iframe></iframe><button>Comment</button>',
    }),
  );
  const article = await context.newPage();
  await article.goto("https://smart-lab.ru/blog/fixture.php");
  await article.evaluate(() => {
    const body = document.querySelector("iframe").contentDocument.body;
    body.contentEditable = "true";
    window.clicks = 0;
    document.querySelector("button").onclick = () => window.clicks++;
    window.tinyMCE = {
      get: (id) =>
        id === "form_comment_text"
          ? {
              getBody: () => body,
              getContent: () => body.innerHTML,
              setContent: (html) => (body.innerHTML = html),
              save: () => (document.querySelector("textarea").value = body.innerHTML),
            }
          : null,
    };
  });
  const result = await panel.evaluate(async () => {
    const { bindTab } = await import("./lib/browser/tab.js");
    const { automation } = await import("./lib/browser/automation.js");
    const tab = await bindTab();
    let approvals = 0;
    const runner = automation({
      tab,
      cfg: { pageTools: ["smartlab_comment"] },
      signal: AbortSignal.timeout(8000),
      approve: async () => {
        approvals++;
      },
    });
    const run = (content, mode) => runner.run("smartlab_comment", { content, mode });
    try {
      const first = await run("**Привет**");
      const blocked = await run("Overwrite").then(
        () => false,
        (e) => e.message.includes("preserved"),
      );
      const appended = await run("Дополнение", "append");
      return { first, blocked, appended, approvals };
    } finally {
      tab.close();
    }
  });
  assert.ok(result.first.verified && result.blocked && result.appended.verified && result.approvals === 3);
  assert.match(await article.inputValue("textarea"), /<strong>Привет<\/strong>[\s\S]*Дополнение/);
  assert.equal(await article.evaluate(() => clicks), 0);
  await article.goto("https://smart-lab.ru/topic/add/");
  await article.evaluate(() => {
    document.body.innerHTML =
      '<form><select id="blog_id"><option>Other</option><option>Общая лента</option></select><input id="topic_title"><textarea id="topic_text" hidden></textarea><iframe id="topic_text_ifr"></iframe><input id="topic_tags"><select id="topic_forbid_comment"><option>None</option><option>Все</option></select><input type="checkbox" name="topic_hide_from_index"><input type="checkbox" id="rules"><input type="submit" name="submit_topic_publish"></form>';
    const body = document.querySelector("iframe").contentDocument.body;
    window.sent = false;
    document.querySelector("form").onsubmit = (e) => {
      e.preventDefault();
      window.sent = true;
    };
    window.tinyMCE = {
      get: (id) =>
        id === "topic_text"
          ? {
              getBody: () => body,
              getContent: () => body.innerHTML,
              setContent: (html) => (body.innerHTML = html),
              save: () => (document.querySelector("textarea").value = body.innerHTML),
            }
          : null,
    };
  });
  const post = await panel.evaluate(async () => {
    const { bindTab } = await import("./lib/browser/tab.js");
    const { automation } = await import("./lib/browser/automation.js");
    const tab = await bindTab();
    try {
      const runner = automation({
        tab,
        cfg: { pageTools: ["smartlab_post"] },
        signal: AbortSignal.timeout(8000),
        approve: async () => {},
      });
      const args = {
        title: "Тест",
        content: "**Текст**",
        blog: "Общая лента",
        comments: "Все",
        tags: ["А", "Б"],
        hide_from_main: true,
      };
      const run = (override) => runner.run("smartlab_post", { ...args, ...override });
      const bad = await run({ blog: "Missing" }).then(
        () => false,
        (e) => e.message.includes("option"),
      );
      const ok = await run({});
      const protectedDraft = await run({ title: "Replace" }).then(
        () => false,
        (e) => e.message.includes("preserved"),
      );
      return { bad, ok, protectedDraft };
    } finally {
      tab.close();
    }
  });
  assert.ok(post.bad && post.ok.verified && !post.ok.published && post.protectedDraft);
  assert.deepEqual(
    await article.evaluate(() => [
      topic_title.value,
      topic_tags.value,
      blog_id.value,
      topic_forbid_comment.value,
      document.querySelector("[name=topic_hide_from_index]").checked,
      rules.checked,
      window.sent,
    ]),
    ["Тест", "А, Б", "Общая лента", "Все", true, false, false],
  );
  assert.match(await article.inputValue("textarea"), /<strong>Текст<\/strong>/);
  console.log("Passed: Smart-Lab post fields, invalid option, draft protection, no rules or submit");
  await article.close();
  console.log("Passed: Smart-Lab TinyMCE draft, preservation and append");
  await panel.bringToFront();
  assert.equal(await panel.innerText("#sendHint"), "Ctrl + Enter");
  await panel.fill("#input", "Test");
  await panel.press("#input", "Enter");
  assert.equal(await panel.inputValue("#input"), "Test\n");
  await panel.click("#settings");
  await panel.selectOption("[name=sendKey]", "enter");
  await panel.click("#config .primary");
  await panel.waitForSelector("#options", { state: "hidden" });
  await panel.reload();
  await panel.waitForFunction(() => document.querySelector("#sendHint").textContent === "Enter");
  await panel.fill("#input", "Test");
  await panel.press("#input", "Shift+Enter");
  assert.equal(await panel.inputValue("#input"), "Test\n");
  await panel.fill("#input", "/sea");
  await panel.press("#input", "Enter");
  assert.equal(await panel.inputValue("#input"), "/search ");
  await panel.fill("#input", "/search fixture");
  await panel.press("#input", "Enter");
  await panel.click("#deny");
  await panel.waitForSelector("#send:not(.running)");
  await panel.fill("#input", "");
  await panel.click("#settings");
  await panel.selectOption("[name=sendKey]", "ctrlEnter");
  await panel.click("#config .primary");
  await panel.waitForSelector("#options", { state: "hidden" });
  assert.equal(await panel.innerText("#sendHint"), "Ctrl + Enter");
  console.log("Passed: configurable send shortcut, reload, multiline and slash commands");
  const keyField = panel.locator("[name=key]");
  const checkKey = async (value, remembered) => {
    await panel.waitForFunction(() => !document.querySelector("[name=key]").readOnly);
    assert.equal(await keyField.inputValue(), value);
    assert.equal(await panel.isChecked("#rememberKey"), remembered);
  };
  await panel.click("#settings");
  await checkKey("", false);
  await keyField.fill("fixture-persistent-secret");
  await panel.check("#rememberKey");
  assert.ok(await panel.isVisible("#keyWarning"));
  await panel.click("#config .primary");
  await panel.waitForSelector("#options", { state: "hidden" });
  await panel.evaluate(() => chrome.storage.session.clear());
  await panel.reload();
  await panel.click("#settings");
  await checkKey("fixture-persistent-secret", true);
  const apiAddress = await panel.inputValue("[name=base]");
  await panel.selectOption("[name=provider]", "DeepSeek");
  await checkKey("", false);
  await panel.fill("[name=base]", apiAddress + "/other");
  await checkKey("", false);
  await panel.fill("[name=base]", apiAddress + "/");
  await checkKey("fixture-persistent-secret", true);
  await panel.keyboard.press("Escape");
  console.log("Passed: remembered key, session reset, address isolation");
  const originalSettings = await panel.evaluate(async () => {
    const { config } = await chrome.storage.local.get("config");
    const { saveTool } = await import("./lib/browser/store.js");
    const { jsHowto } = await import("./lib/tools/custom.js");
    await saveTool({
      ...jsHowto({ enabled: [] }).example,
      id: "transfer",
      timeout_ms: 10000,
      network: true,
      pageAccess: true,
      enabled: true,
    });
    await chrome.storage.local.set({
      config: {
        ...config,
        collection: [
          {
            id: "user-" + "a".repeat(32),
            title: "Backup group",
            items: [{ id: "user-" + "b".repeat(32), text: "Backup text" }],
          },
        ],
      },
    });
    return config;
  });
  await panel.reload();
  await panel.click("#settings");
  await panel.click("#settingsExport");
  const download = panel.waitForEvent("download");
  await panel.click("#transferApply");
  const data = await readFile(await (await download).path());
  assert.ok(!data.includes("fixture-persistent-secret"));
  const file = JSON.parse(data);
  assert.equal(file.sections.appearance.sendKey, "ctrlEnter");
  assert.equal(file.sections.prompts[0].title, "Backup group");
  assert.equal(file.sections.scripts[0].name, "square_number");
  assert.equal(file.sections.scripts[0].network, undefined);
  await panel.evaluate(async (config) => {
    await chrome.storage.local.set({ config });
    await (await import("./lib/browser/store.js")).replaceTools([]);
  }, originalSettings);
  await panel.reload();
  await panel.click("#settings");
  await panel.setInputFiles("#settingsFile", {
    name: "backup.json",
    mimeType: "application/json",
    buffer: data,
  });
  await panel.waitForSelector("#transfer[open]");
  assert.equal(await panel.isChecked("#transferSections [value=models]"), false);
  await panel.selectOption("#transferMode", "replace");
  const backup = panel.waitForEvent("download");
  await panel.click("#transferApply");
  await panel.click("#confirmationAccept");
  const before = JSON.parse(await readFile(await (await backup).path()));
  assert.deepEqual(before.sections.scripts, []);
  await panel.waitForSelector("#options", { state: "hidden" });
  await panel.reload();
  await panel.getByText("Backup group", { exact: true }).click();
  assert.ok(await panel.getByText("Backup text", { exact: true }).isVisible());
  const [restored] = await panel.evaluate(async () => (await import("./lib/browser/store.js")).allTools());
  assert.equal(restored.name, "square_number");
  assert.deepEqual([restored.enabled, restored.network, restored.pageAccess], [false, false, false]);
  await panel.evaluate(async (config) => {
    await chrome.storage.local.set({ config });
    await (await import("./lib/browser/store.js")).replaceTools([]);
  }, originalSettings);
  await panel.reload();
  await panel.waitForSelector(".welcome");
  console.log("Passed: settings export, preview, backup, import and reload");
  await panel.click("#settings");
  await checkKey("fixture-persistent-secret", true);
  await panel.click("#forgetKey");
  await panel.click("#confirmationAccept");
  await panel.waitForSelector("#forgetKey", { state: "hidden" });
  await checkKey("", false);
  await keyField.fill("fixture-session-secret");
  await panel.click("#config .primary");
  await panel.waitForSelector("#options", { state: "hidden" });
  assert.ok(
    !JSON.stringify(await panel.evaluate(() => chrome.storage.local.get(null))).includes(
      "fixture-session-secret",
    ),
  );
  await panel.reload();
  await panel.click("#settings");
  await checkKey("fixture-session-secret", false);
  await panel.evaluate(() => chrome.storage.session.clear());
  await panel.reload();
  await panel.click("#settings");
  await checkKey("", false);
  await panel.keyboard.press("Escape");
  console.log("Passed: key deletion, session-only default, no credential export");
  await context.route("https://html.duckduckgo.com/**", (r) =>
    new URL(r.request().url()).searchParams.get("q") === "verify"
      ? r.fulfill({ status: 202, body: "check" })
      : r.fallback(),
  );
  await site.bringToFront();
  const searchCheck = (mode, query) =>
    panel.evaluate(
      async ({ mode, query }) => {
        const { toolRunner } = await import("./lib/tools/index.js");
        const { bindTab } = await import("./lib/browser/tab.js");
        const tab = await bindTab();
        const approvals = [];
        const controller = new AbortController();
        window.stopTest = () => controller.abort();
        setTimeout(window.stopTest, 9000);
        try {
          await tab.verify();
          const runner = toolRunner({
            tab,
            prompt: query,
            signal: controller.signal,
            base: "https://model.example",
            cfg: { webInterval: 0, searchProvider: mode },
            approve: async (_, detail, url) => approvals.push(new URL(url).hostname),
          });
          const result = await runner.run("web_search", { query });
          await tab.verify();
          return { approvals, ...result };
        } catch (e) {
          return { error: e.name, message: e.message, approvals };
        } finally {
          tab.close();
        }
      },
      { mode, query },
    );
  const onlyHttp = await searchCheck("ddg", "verify");
  assert.deepEqual(onlyHttp.approvals, ["html.duckduckgo.com"]);
  assert.ok(onlyHttp.error);
  const waitChallenge = () =>
    panel.evaluate(async () => {
      for (let i = 0; i < 60; i++) {
        const [active] = await chrome.tabs.query({ active: true, currentWindow: true });
        if (active?.url && new URL(active.url).pathname === "/ddg") return;
        await new Promise((resolve) => setTimeout(resolve, 100));
      }
      throw Error("Verification tab not active");
    });
  const pendingSearch = searchCheck("auto", "verify");
  await waitChallenge();
  await panel.evaluate(async () => {
    const [active] = await chrome.tabs.query({ active: true, currentWindow: true });
    await chrome.scripting.executeScript({
      target: { tabId: active.id },
      func: () => {
        document.body.innerHTML =
          '<article><a data-testid="result-title-a" href="https://example.com/ddg">Verified</a><p data-result="snippet">Example</p></article>';
      },
    });
  });
  const verified = await pendingSearch;
  assert.deepEqual(verified.approvals, ["html.duckduckgo.com", "127.0.0.1"]);
  assert.equal(verified.results?.[0].title, "Verified", JSON.stringify(verified));
  const google = await searchCheck("googleTab", "fixture");
  assert.deepEqual(google.approvals, ["127.0.0.1"]);
  assert.equal(google.results?.[0].snippet, "Snippet", JSON.stringify(google));
  for (const [engine, title, path] of [["yandexTab", "Yandex", "y"], ["bingTab", "Bing", "b"], ["braveTab", "Brave", "v"]]) {
    const found = await searchCheck(engine, "тест + &");
    assert.deepEqual(found.approvals, ["127.0.0.1"]);
    assert.deepEqual(found.results, [{ title, url: "https://example.com/" + path, snippet: "Snippet" }], JSON.stringify(found));
  }
  const stopping = searchCheck("ddgTab", "cancel");
  await waitChallenge();
  await panel.evaluate(() => window.stopTest());
  assert.equal((await stopping).error, "AbortError");
  await panel.bringToFront();
  console.log("Passed: verification fallback, original tab binding, Google, Yandex, Bing, Brave and search cancellation");
  for (const width of [320, 400, 550]) {
    await panel.setViewportSize({ width, height: 760 });
    const layout = await panel.evaluate(() => {
      const input = document.querySelector("#input"),
        composer = document.querySelector("#composer");
      const r = input.getBoundingClientRect();
      return {
        left:
          r.left - composer.getBoundingClientRect().left + parseFloat(getComputedStyle(input).paddingLeft),
        below: ["attach", "capture", "send"].every(
          (id) => document.getElementById(id).getBoundingClientRect().top >= r.bottom,
        ),
        overflow: composer.scrollWidth > composer.clientWidth,
      };
    });
    assert.deepEqual(layout, { left: 11, below: true, overflow: false });
  }
  const font = () => panel.evaluate(() => getComputedStyle(document.body).font);
  const originalFont = await font();
  const brand = "Dude Mumblekin";
  assert.equal(manifest.name, brand);
  assert.equal(manifest.action.default_title, brand);
  assert.equal(await panel.title(), brand);
  assert.equal(await panel.innerText(".identity strong"), brand);
  const checkHeader = () => panel.$eval("body > header", (el) => el.scrollWidth <= el.clientWidth);
  assert.ok(await checkHeader());
  await panel.evaluate(async () => {
    const pre = document.createElement("pre");
    pre.id = "font-test";
    pre.innerHTML = "<code>const текст = 123;</code>";
    document.body.append(pre);
    await document.fonts.ready;
  });
  const devtools = await context.newCDPSession(panel);
  await devtools.send("DOM.enable");
  await devtools.send("CSS.enable");
  const { root: doc } = await devtools.send("DOM.getDocument");
  const { nodeId } = await devtools.send("DOM.querySelector", {
    nodeId: doc.nodeId,
    selector: "#font-test code",
  });
  const { fonts } = await devtools.send("CSS.getPlatformFontsForNode", { nodeId });
  assert.ok(
    fonts.length && fonts.every((f) => f.isCustomFont && f.familyName.startsWith("Inter")),
    JSON.stringify(fonts),
  );
  await devtools.detach();
  for (const selector of ["body", "#chat", "#input", "#font-test", "#font-test code"]) {
    assert.equal(await panel.locator(selector).evaluate((n) => getComputedStyle(n).fontSize), "13px");
  }
  await panel.evaluate(() => document.querySelector("#font-test").remove());
  await panel.click("#settings");
  await panel.selectOption("#theme", "dark");
  assert.equal(await panel.getAttribute("html", "data-theme"), "dark");
  await panel.reload();
  await panel.waitForSelector(".welcome");
  assert.equal(await panel.getAttribute("html", "data-theme"), "dark");
  await panel.click("#settings");
  await panel.selectOption("#theme", "light");
  assert.equal(await panel.getAttribute("html", "data-theme"), "light");
  assert.equal(await font(), originalFont);
  await panel.selectOption("#fontSize", "20");
  await panel.reload();
  await panel.waitForSelector(".welcome");
  await panel.click("#settings");
  assert.equal(await panel.inputValue("#fontSize"), "20");
  await panel.setViewportSize({ width: 320, height: 760 });
  assert.ok(await checkHeader());
  await panel.setViewportSize({ width: 400, height: 760 });
  for (const selector of ["#chat", "#input", ".ai-section-text b", "[name=model]"]) {
    assert.equal(
      await panel
        .locator(selector)
        .first()
        .evaluate((n) => getComputedStyle(n).fontSize),
      "20px",
    );
  }
  await panel.setViewportSize({ width: 328, height: 790 });
  assert.ok(
    await panel.evaluate(() => {
      const scroll = document.querySelector(".settings-scroll");
      return (
        scroll.scrollWidth <= scroll.clientWidth &&
        scroll.getBoundingClientRect().bottom <=
          document.querySelector("#config>.primary").getBoundingClientRect().top
      );
    }),
  );
  await panel.selectOption("#fontSize", "auto");
  assert.equal(await font(), originalFont);
  await panel.setViewportSize({ width: 400, height: 760 });
  await panel.selectOption("#theme", "system");
  await panel.emulateMedia({ colorScheme: "dark" });
  await panel.waitForFunction(() => document.documentElement.dataset.theme === "dark");
  await panel.keyboard.press("Escape");
  assert.equal(await panel.locator(".welcome .ai-section-icon svg").count(), 5);
  const sandbox = await panel.evaluate(async () => {
    const { runJavascript } = await import("./lib/tools/sandbox.js");
    const run = (code, timeout_ms = 1500) => runJavascript({ code, timeout_ms }, AbortSignal.timeout(6000));
    return [
      await run("console.log(typeof document,typeof globalThis.chrome?.runtime); return 6*7"),
      await run('return await fetch("https://example.com/")'),
      await run("while(true){}", 150),
    ];
  });
  console.log("Sandbox", sandbox);
  assert.match(sandbox[0].content, /undefined undefined[\s\S]*42/);
  assert.match(sandbox[1].content, /network disabled/);
  assert.match(sandbox[2].content, /timed out/);
  const network = await panel.evaluate(async () => {
    const { toolRunner } = await import("./lib/tools/index.js");
    const seen = [];
    const runner = toolRunner({
      prompt: "Compute",
      base: "http://127.0.0.1:8080",
      signal: AbortSignal.timeout(6000),
      cfg: { jsNetwork: true, jsDomains: "", enabled: ["web_fetch"], webInterval: 0 },
      approve: async (name) => seen.push(name),
    });
    const result = await runner.run("run_javascript", {
      code: 'return (await fetch("https://example.com/")).text()',
    });
    return [seen, result.content];
  });
  assert.deepEqual(network, [["run_javascript", "JavaScript · HTTPS GET"], "=> Source body"]);
  const click = (id) => panel.locator("#" + id).click();
  await click("settings");
  assert.equal(await panel.locator("#config .ai-section > summary .ai-section-icon svg").count(), 16);
  await panel.click('[data-group="collection"] > summary');
  await click("aiCollectionAddGroup");
  await panel.fill("#aiCollectionTitle", "Test Group");
  await click("aiCollectionAddItem");
  await panel.fill("#aiCollectionText", "Custom example\nSecond line");
  await panel.evaluate(() => {
    document.querySelector("[name=compactPercent]").value = 70;
    document.querySelector("[name=sameCalls]").value = 5;
    document.querySelector("[name=webLimit]").value = 2;
    document.querySelector("[name=webInterval]").value = 0;
  });
  await panel.fill("[name=base]", origin + "/v1");
  await click("load");
  await panel.waitForFunction(() => document.querySelector("[name=model]").value === "test-model");
  await panel.click("#config .primary");
  await panel.focus("#input");
  await panel.keyboard.type("/");
  assert.ok(await panel.isVisible("#commandMenu"));
  assert.equal(await panel.locator("#commandMenu [role=option]").count(), 13);
  await panel.press("#input", "ArrowDown");
  await panel.press("#input", "Tab");
  assert.equal(await panel.inputValue("#input"), "/reasoning ");
  await panel.press("#input", "Escape");
  assert.equal(await panel.isVisible("#commandMenu"), false);
  for (const prefix of ["/", "/re"]) {
    await panel.keyboard.type("/");
    assert.equal(await panel.inputValue("#input"), "/");
    assert.ok(await panel.isVisible("#commandMenu"));
    await panel.keyboard.type(prefix.slice(1));
    await panel.press("#input", "ArrowDown");
    await panel.press("#input", "Escape");
    assert.equal(await panel.isVisible("#commandMenu"), false);
    assert.equal(await panel.inputValue("#input"), "");
  }
  await panel.keyboard.type("/");
  assert.ok(await panel.isVisible("#commandMenu"));
  await panel.fill("#input", "/search query");
  await panel.press("#input", "Escape");
  assert.equal(await panel.inputValue("#input"), "/search query");
  await panel.selectOption("#reasoningLevel", "low");
  await panel.waitForFunction(() => !document.querySelector("#reasoningLevel").disabled);
  assert.equal(await panel.inputValue("#input"), "/search query");
  assert.equal(await panel.evaluate(async () => (await chrome.storage.local.get("config")).config.reasoning), "low");
  await panel.fill("#input", "/reasoning high");
  await panel.press("#input", "Control+Enter");
  await panel.waitForFunction(() => document.querySelector("#reasoningLevel").value === "high");
  const pasteText = (text) =>
    panel.evaluate((text) => {
      const data = new DataTransfer();
      data.setData("text/plain", text);
      document
        .querySelector("#input")
        .dispatchEvent(new ClipboardEvent("paste", { clipboardData: data, cancelable: true }));
    }, text);
  const excerpt = "large text ".repeat(110);
  await panel.fill("#input", "Review []");
  await panel.press("#input", "ArrowLeft");
  await pasteText(excerpt);
  await pasteText("line\n".repeat(16));
  assert.equal(await panel.locator(".paste-card").count(), 2);
  assert.equal(await panel.inputValue("#input"), "Review []");
  await panel.locator(".paste-card").first().locator("button").first().click();
  assert.equal(await panel.locator(".paste-card pre").first().textContent(), excerpt);
  await panel.locator(".paste-card").last().locator("button").last().click();
  assert.equal(await panel.locator(".paste-card").count(), 1);
  await panel.focus("#input");
  assert.match(await panel.innerText("#meter"), /≈/);
  assert.ok((await panel.$eval("#contextBar", (e) => e.value)) > 0);
  await site.bringToFront();
  await panel.locator("#input").press("Control+Enter");
  for (const name of ["read_current_tab", "web_search", "web_fetch", "run_javascript"]) {
    await panel.waitForFunction(
      (n) =>
        document.querySelector("#permission").open && document.querySelector("#action").textContent === n,
      name,
    );
    assert.ok(await panel.isVisible("#allowSession"));
    if (name === "read_current_tab") {
      const preview = await panel.innerText("#preview");
      assert.match(preview, /Visible article/);
      assert.doesNotMatch(preview, /Secret/);
    }
    await click("allow");
  }
  await panel.waitForSelector(".assistant strong");
  assert.equal(await panel.innerText(".assistant .bar b"), brand);
  const thoughtCard = panel.locator("#chat .ai-thinking").first();
  assert.equal(await thoughtCard.evaluate((node) => node.open), false);
  await thoughtCard.locator("summary").click();
  assert.equal(await thoughtCard.locator("div").textContent(), "test thought <img>");
  assert.equal(await thoughtCard.locator("img").count(), 0);
  assert.equal(received.length, 5);
  assert.equal(await panel.innerText("#cacheRate"), "cache 50%");
  assert.match(await panel.innerText("#tgSpeed"), /≈/);
  assert.match(await panel.getAttribute("#cacheRate", "title"), /(?:Step|Шаг) 5/);
  assert.equal(received[0].messages.at(-1).content, "Review [" + excerpt + "]");
  assert.equal(await panel.locator(".paste-card").count(), 0);
  assert.equal(received[0].tools.length, 9);
  assert.equal(received[0].reasoning_effort, "high");
  assert.ok(received[0].stream_options.include_usage);
  const checkMeter = async () =>
    assert.match((await panel.innerText("#meter")).replace(/[^0-9/≈]/g, ""), /^1234\/262144/);
  await checkMeter();
  for (const [command, expected] of [
    ["/search fixture", "Source"],
    ["/fetch https://example.com/", "Source body"],
    ["/tables https://example.com/tables", "Label"],
    ["/tab", "Visible article"],
  ]) {
    await panel.fill("#input", command);
    await site.bringToFront();
    await panel.press("#input", "Control+Enter");
    await panel.waitForSelector("#permission[open]");
    await click("allow");
    await panel.waitForSelector("#send:not(.running)");
    assert.ok((await panel.locator("#chat article:last-child pre").innerText()).includes(expected));
  }
  assert.equal(received.length, 5);
  assert.match(received[3].messages.at(-1).content, /Source body/);
  assert.match(received[4].messages.at(-1).content, /=> 81/);
  assert.doesNotMatch(JSON.stringify(received), /Secret|bad\(\)/);
  await panel.reload();
  await panel.getByText("Test Group", { exact: true }).click();
  await panel.getByText("Custom example", { exact: true }).click();
  assert.equal(await panel.inputValue("#input"), "Custom example\nSecond line");
  await click("history");
  await panel.click("#list .row button:first-child");
  assert.equal(await panel.innerText(".assistant strong"), "Done");
  await checkMeter();
  assert.doesNotMatch(await panel.innerText("#chat"), /Visible article|Source body/);
  await click("settings");
  for (const [name, value] of [
    ["compactPercent", "70"],
    ["sameCalls", "5"],
    ["webLimit", "2"],
    ["jsNetwork", "false"],
  ])
    assert.equal(await panel.inputValue("[name=" + name + "]"), value);
  await panel.uncheck("[value=web_search]");
  await panel.selectOption("[name=lang]", "en");
  await panel.click("#config .primary");
  await panel.waitForSelector("#options", { state: "hidden" });
  assert.equal(await panel.innerText("#enabled"), "Tools · 8/9");
  await panel.fill("#input", "/");
  assert.equal(await panel.locator('[data-value="/search"]').count(), 0);
  await panel.fill("#input", "Continue");
  await click("send");
  await panel.waitForFunction(() => document.querySelectorAll(".assistant strong").length === 2);
  assert.ok(!JSON.stringify(received[5].messages).includes("test thought"));
  assert.equal(received[5].tools.length, 8);
  assert.equal(received[5].messages.at(-2).content, "**Done**");
  await click("new");
  await panel.getByText("Create a reusable JavaScript tool.", { exact: true }).click();
  assert.match(await panel.inputValue("#input"), /read_js_howto/);
  await panel.press("#input", "End");
  await panel.keyboard.insertText("Square a number");
  await click("send");
  await panel.waitForSelector(".draft-actions button:enabled", { timeout: 12000 });
  assert.equal(received.length, 9);
  assert.match(received[7].messages.at(-1).content, /square_number/);
  assert.match(received[8].messages.at(-1).content, /Syntax checked/);
  assert.equal(await panel.locator("#customList .row").count(), 0);
  await panel.reload();
  await click("history");
  await panel.click("#list .row button:first-child");
  await panel.click(".draft-actions button");
  assert.equal(await panel.inputValue("#customName"), "square_number");
  assert.equal(await panel.isChecked("#customEnabled"), false);
  assert.equal(await panel.isChecked("#customNetwork"), false);
  await panel.fill("#customCode", "return (");
  await click("customCheck");
  await panel.waitForSelector("#customResult.error");
  await panel.fill("#customCode", "return args.n ** 2;");
  await click("customTest");
  await panel.waitForFunction(() => document.querySelector("#customResult").innerText.includes("=> 16"));
  await panel.check("#customEnabled");
  await click("customSave");
  await panel.waitForSelector("#toolEditor", { state: "hidden" });
  await panel.reload();
  await panel.waitForSelector(".welcome");
  assert.equal(await panel.innerText("#enabled"), "Tools · 9/10");
  await panel.fill("#input", "Square 9");
  await click("send");
  await panel.waitForSelector("#permission[open]");
  assert.equal(await panel.innerText("#action"), "square_number");
  assert.match(await panel.innerText("#preview"), /args.n/);
  assert.ok(await panel.isVisible("#allowSession"));
  await click("allow");
  await panel.waitForSelector(".assistant strong");
  assert.equal(received[9].tools.at(-1).function.name, "square_number");
  assert.doesNotMatch(JSON.stringify(received[9]), /return args.n/);
  assert.match(received[10].messages.at(-1).content, /=> 81/);
  await click("settings");
  await panel.click('[data-group="custom"] > summary');
  await panel.uncheck("#customList input");
  await panel.waitForFunction(() => document.querySelector("#enabled").innerText.endsWith("8/10"));
  await panel.click("#customList button:first-of-type");
  assert.equal(await panel.inputValue("#customName"), "square_number");
  await panel.keyboard.press("Escape");
  await panel.click("#customList button:last-child");
  await panel.click("#confirmationAccept");
  await panel.waitForFunction(() => document.querySelector("#enabled").innerText.endsWith("8/9"));
  await panel.keyboard.press("Escape");
  console.log("Passed: HowTo, tool draft, restore, syntax, test, save, schema, execution, disable, delete");
  await click("new");
  const pasteImage = () =>
    panel.evaluate(async () => {
      const blob = await new Promise((r) => document.createElement("canvas").toBlob(r));
      const data = new DataTransfer();
      data.items.add(new File([blob], "shot.png", { type: "image/png" }));
      document
        .querySelector("#input")
        .dispatchEvent(new ClipboardEvent("paste", { clipboardData: data, cancelable: true }));
    });
  await pasteImage();
  assert.match(await panel.innerText("#status"), /Vision/);
  const setVision = async (on) => {
    await click("settings");
    await panel.setChecked("#serverVision", on);
    await panel.click("#config .primary");
    await panel.waitForSelector("#options", { state: "hidden" });
  };
  await setVision(true);
  await pasteImage();
  await panel.waitForSelector("#attachments img");
  await site.bringToFront();
  // Opening the panel as a tab does not grant activeTab. Stub only the screenshot source.
  await panel.evaluate(
    (url) => {
      chrome.tabs.captureVisibleTab = async () => url;
      document.querySelector("#capture").click();
    },
    "data:image/png;base64," + (await site.screenshot()).toString("base64"),
  );
  await panel.waitForSelector("#cropDialog[open]");
  await click("keepShot");
  await panel.waitForSelector("#attachments div:nth-child(2)");
  await setVision(false);
  await click("send");
  assert.match(await panel.innerText("#status"), /Vision/);
  assert.equal(received.length, 11);
  await setVision(true);
  await click("send");
  await panel.waitForSelector(".assistant strong");
  const parts = received[11].messages.at(-1).content;
  assert.equal(parts.length, 3);
  assert.match(parts[1].image_url.url, /^data:image\/png;base64,/);
  await panel.reload();
  await click("history");
  await panel.click("#list .row button:first-child");
  assert.equal(await panel.locator(".user img").count(), 2);
  console.log("Passed: image paste, capture, Vision checks, request and restore");
  await click("new");
  await site.bringToFront();
  await panel.evaluate(async () => {
    window.pin = await (await import("./lib/browser/tab.js")).bindTab();
    await pin.read();
  });
  await site.reload();
  assert.equal(
    await panel.evaluate(async () => {
      try {
        await pin.verify();
        return false;
      } catch {
        return true;
      } finally {
        pin.close();
      }
    }),
    true,
  );
  await click("settings");
  await panel.selectOption("[name=provider]", "browser");
  assert.ok(await panel.isVisible("#tgSpeed"));
  assert.ok(await panel.isHidden("#gpuEject"));
  const modelLabels = await panel.locator("#gpuModel option").allTextContents();
  assert.equal(modelLabels.length, 12);
  assert.ok(modelLabels.every(label => !/Nanbeige|IQ3_XS/.test(label)));
  assert.match(modelLabels.at(-3), /^MedGemma 2 E4B UD-Q8_K_XL - /);
  assert.match(modelLabels.at(-2), /^MedGemma 2 E4B UD-Q4_K_XL - /);
  assert.match(modelLabels.at(-1), /^MedGemma 2 26B-A4B AD-Q4_K_M - /);
  for (const label of modelLabels.slice(0, -3)) {
    assert.match(label, /^★ [0-5]\.\d .+ - [\d.,]+ (GB|ГБ)$/);
  }
  assert.equal(await panel.locator('#gpuModel option[value="MiniCPM5-15B-A2.5B-Tarkh-v2-L"]').count(), 0);
  assert.equal(await panel.locator('#gpuModel option[value="MiniCPM5-15B-A2.5B-Tarkh-v2"]').count(), 0);
  assert.equal(await panel.isVisible("#server"), false);
  assert.match(await panel.innerText("#gpuSize"), /VRAM/);
  assert.equal(await panel.inputValue("#gpuContext"), "128");
  await panel.selectOption("#gpuModel", "neutrino-2-packed");
  assert.ok(await panel.isVisible("#gpuVision"));
  assert.equal(await panel.locator("#gpuAdvanced #gpuImages").count(), 0);
  await panel.check("#gpuVision");
  assert.ok(await panel.isVisible("#projectorLink"));
  await panel.uncheck("#gpuVision");
  assert.ok(await panel.isHidden("#projectorBox"));
  assert.equal(await panel.inputValue("#gpuEffort"), "medium");
  assert.equal(await panel.locator("#gpuEffort option").count(), 7);
  assert.ok(await panel.isHidden("#gpuThink"));
  for (const name of ["Memory", "Reasoning", "Advanced"]) {
    const group = panel.locator("#gpu" + name);
    assert.ok(!(await group.evaluate(node => node.open)));
    await group.locator("summary").click();
  }
  await panel.selectOption("#gpuEffort", "high");
  assert.match(await panel.innerText("#gpuReasoningSummary"), /high/);
  await panel.selectOption("#gpuModel", "MiniCPM5-15B-A2.5B-MIX-Q4_K_M");
  assert.ok(await panel.isHidden("#gpuEffort"));
  assert.ok(await panel.isVisible("#gpuThink"));
  await panel.waitForFunction(() => document.querySelector("#gpuCache").textContent.length > 0);
  assert.match(await panel.innerText("#gpuCache"), /Not cached/);
  assert.match(await panel.innerText("#gpuKV option:first-child"), /Q8_0/);
  assert.ok(await panel.isHidden("#gpuCacheLocal"));
  await panel.selectOption("#gpuSource", "file");
  assert.equal(await panel.isChecked("#gpuCacheLocal"), false);
  await panel.check("#gpuCacheLocal");
  await panel.setInputFiles("#gpuFile", {
    name: "short.gguf",
    mimeType: "application/octet-stream",
    buffer: Buffer.from("GGUF"),
  });
  await panel.click("#config .primary");
  await panel.waitForFunction(() => document.querySelector("#error").textContent.includes("matching"));
  // Only the test panel sees a tiny GGUF fixture and a fake adapter + inference worker.
  await panel.evaluate(async () => {
    const { browserModels } = await import("./lib/wllama/minicpm-model.js");
    browserModels["MiniCPM5-15B-A2.5B-MIX-Q4_K_M"].size = 4;
    Object.defineProperty(navigator, "gpu", {
      configurable: true,
      value: { requestAdapter: async () => ({ features: new Set(["shader-f16"]), limits: {} }) },
    });
    window.originalWorker = window.Worker;
    window.jobs = [];
    window.Worker = class {
      terminate() {}
      postMessage(job) {
        window.jobs.push(job);
        if (job.type === "load") {
          window.loadEvent = (event, data) => this.onmessage({ data: { id: job.id, event, data } });
          window.finishLoad = () =>
            this.onmessage({
              data: { id: job.id, result: { backend: "WebGPU + CPU", adapter: "NVIDIA lovelace" } },
            });
          window.loadEvent("progress", { loaded: 1e9, total: 4e9, via: "Сеть" });
          return;
        }
        const content =
          window.jobs.length === 2
            ? {
                tool_calls: [
                  { id: "one", type: "function", function: { name: "read_current_tab", arguments: "{}" } },
                ],
              }
            : { content: "**Browser answer**" };
        const result = {
          timings:
            window.jobs.length === 2
              ? { predicted_per_second: 8.57, prompt_per_second: 245.02, prompt_n: 25, cache_n: 0 }
              : { predicted_n: 25, predicted_ms: 2000, prompt_ms: 4000, prompt_n: 80, cache_n: 920 },
          choices: [{ message: { role: "assistant", ...content }, finish_reason: "stop" }],
        };
        queueMicrotask(() => this.onmessage({ data: { id: job.id, result } }));
      }
    };
  });
  await panel.selectOption("#gpuContext", "32");
  await panel.selectOption("#gpuKV", "q8_0");
  assert.equal(await panel.innerText("#saveConfig"), "Save and load");
  await panel.click("#saveOnly");
  await panel.waitForSelector("#options", { state: "hidden" });
  assert.equal(await panel.evaluate(() => jobs.length), 0);
  assert.equal(await panel.evaluate(async () => {
    const { localFiles } = await import("./lib/wllama/local-cache.js");
    const { browserModels } = await import("./lib/wllama/minicpm-model.js");
    const id = "MiniCPM5-15B-A2.5B-MIX-Q4_K_M";
    return (await localFiles(id, browserModels[id], false)).file.text();
  }), "GGUF");
  assert.match(await panel.innerText("#status"), /first request/);
  await click("settings");
  await panel.click("#config .primary");
  await panel.waitForSelector("#modelProgress[value='25']");
  assert.match(await panel.innerText("#status"), /25%.*1.00.*4.00/);
  await panel.evaluate(() => loadEvent("stage", { phase: "gpu" }));
  assert.equal(await panel.getAttribute("#modelProgress", "value"), null);
  assert.ok(await panel.isHidden("#modelProgress"));
  assert.match(await panel.getAttribute("#status", "data-activity"), /^[⠋⠙⠹⠸⠼⠴⠦⠧⠇⠏] \d+ s$/);
  assert.equal(
    await panel.locator("#status").evaluate((el) => getComputedStyle(el, "::before").animationName),
    "none",
  );
  assert.match(await panel.innerText("#status"), /GPU memory/);
  await panel.evaluate(() => finishLoad());
  await panel.waitForFunction(() => document.getElementById("modelProgress").hidden);
  assert.match(await panel.innerText("#status"), /Model ready/);
  assert.match(await panel.innerText("#modelToast:not(.error)"), /Model loaded.*MiniCPM5/);
  assert.ok(await panel.isVisible("#modelToast"));
  assert.equal(await panel.getAttribute("#status", "data-activity"), null);
  await click("settings");
  await panel.selectOption("#gpuContext", "16");
  await panel.click("#saveConfig");
  await panel.waitForSelector("#modelProgress[value='25']");
  await click("send");
  await panel.waitForFunction(() => document.getElementById("modelProgress").hidden);
  assert.match(await panel.innerText("#status"), /Loading stopped/);
  assert.ok(await panel.isHidden("#modelToast"));
  await panel.evaluate(() => {
    navigator.gpu.requestAdapter = async () => null;
  });
  await click("settings");
  await panel.click("#saveConfig");
  await panel.waitForFunction(() =>
    document.querySelector("#status").textContent.includes("No hardware WebGPU adapter"),
  );
  assert.match(await panel.innerText("#modelToast.error"), /Could not load model.*MiniCPM5/);
  assert.ok(await panel.isVisible("#modelToast"));
  assert.equal(await panel.isVisible("#modelProgress"), false);
  assert.equal(await panel.isEnabled("#settings"), true);
  await panel.evaluate(() => {
    navigator.gpu.requestAdapter = async () => ({ features: new Set(["shader-f16"]), limits: {} });
    window.jobs.length = 0;
  });
  await click("settings");
  await panel.selectOption("#gpuContext", "32");
  await panel.click("#saveConfig");
  await panel.waitForSelector("#modelProgress[value='25']");
  await panel.evaluate(() => finishLoad());
  await panel.waitForFunction(() => document.getElementById("modelProgress").hidden);
  console.log("Passed: save only, download, warmup, ready, cancellation, failure and retry");
  assert.equal(await panel.innerText("#tgSpeed"), "tg —");
  await panel.fill("#input", "Read the tab");
  await site.bringToFront();
  await panel.locator("#input").press("Control+Enter");
  await panel.waitForSelector("#permission[open]");
  assert.ok(await panel.isDisabled("#gpuEject"));
  assert.equal(await panel.innerText("#ppSpeed"), "pp 245.0 t/s");
  assert.equal(await panel.innerText("#cacheRate"), "cache 0%");
  assert.equal(await panel.innerText("#tgSpeed"), "tg 8.6 t/s");
  await click("allow");
  await panel.waitForSelector(".assistant strong");
  assert.equal(await panel.innerText("#tgSpeed"), "tg 12.0 t/s");
  const details = await panel.getAttribute("#tgSpeed", "title");
  assert.match(details, /24 tokens in 2 s/);
  assert.match(details, /NVIDIA lovelace .*WebGPU \+ CPU/);
  assert.match(details, /MiniCPM5-15B-A2.5B-MIX-Q4_K_M/);
  assert.match(details, /Context · 32K/);
  assert.match(details, /KV cache · Q8_0/);
  assert.equal(await panel.innerText("#ppSpeed"), "pp 20.0 t/s");
  assert.equal(await panel.innerText("#cacheRate"), "cache 92%");
  assert.match(await panel.getAttribute("#cacheRate", "title"), /Step 1[\s\S]*Step 2/);
  assert.match(await panel.getAttribute("#cacheRate", "title"), /920 \/ 1,000/);
  assert.equal(await panel.innerText(".assistant strong"), "Browser answer");
  assert.equal(received.length, 12);
  assert.deepEqual(
    await panel.evaluate(() => [
      jobs.length,
      jobs[0].context,
      jobs[0].kvCache,
      jobs[1].body.tools.length,
      jobs[2].body.messages.at(-1).role,
    ]),
    [3, 32768, "q8_0", 8, "tool"],
  );
  await click("gpuEject");
  assert.ok(await panel.isHidden("#gpuEject"));
  assert.ok(await panel.isHidden("#gpuStats"));
  assert.equal(await panel.innerText(".assistant strong"), "Browser answer");
  await panel.evaluate(async () => {
    const { localFiles } = await import("./lib/wllama/local-cache.js");
    const { browserModels } = await import("./lib/wllama/minicpm-model.js");
    const id = "MiniCPM5-15B-A2.5B-MIX-Q4_K_M";
    if (!(await localFiles(id, browserModels[id], false)).file) throw Error("Eject deleted the local copy");
  });
  await panel.reload();
  await click("settings");
  assert.equal(await panel.inputValue("[name=provider]"), "browser");
  assert.equal(await panel.inputValue("#gpuContext"), "32");
  assert.equal(await panel.inputValue("#gpuKV"), "q8_0");
  await panel.keyboard.press("Escape");
  await panel.fill("#input", "Local file missing");
  await click("send");
  await panel.waitForFunction(() => document.querySelector("#status").textContent.includes("select the files again"));
  await panel.fill("#input", "/js return 8*8");
  await click("send");
  await panel.waitForSelector("#permission[open]");
  await click("allowSession");
  await panel.waitForFunction(
    () =>
      document.querySelector("#chat")?.innerText.includes("=> 64") &&
      !document.querySelector("#send.running"),
  );
  await panel.fill("#input", "/js return 9*9");
  await click("send");
  await panel.waitForFunction(() => document.querySelector("#chat")?.innerText.includes("=> 81"));
  assert.equal(received.length, 12);
  // Exercise actual packaged WASM and the CSP, without requesting an adapter or model.
  await panel.evaluate(async () => {
    const { wAsset } = await import("./lib/wllama/models.js");
    const mod = await WebAssembly.compileStreaming(fetch(wAsset("wllama.wasm")));
    const worker = new Worker("./vendor/wllama/inference.js", { type: "module" });
    try {
      await new Promise((resolve, reject) => {
        const timer = setTimeout(() => reject(Error("module.init timed out")), 10000);
        worker.onerror = (e) => reject(Error(e.message));
        worker.onmessage = ({ data }) => {
          if (data.callbackId === 7) {
            clearTimeout(timer);
            resolve();
          }
          if (data.verb === "abort") reject(Error(JSON.stringify(data).slice(0, 200)));
        };
        worker.postMessage({ verb: "module.init", args: [null, true, mod], callbackId: 7 });
      });
    } finally {
      worker.terminate();
    }
  });
  console.log("Passed: wllama profiles, file validation, static MV3 worker and WASM init (GPU disabled)");
  const cached = await panel.evaluate(async (url) => {
    const { wModule, savedGGUF } = await import("./lib/wllama/models.js");
    const cache = new (await wModule()).CacheManager();
    const entry = { url, size: 4 };
    await cache.download(url, { connections: 1, signal: AbortSignal.timeout(8000) });
    const result = [await savedGGUF(cache, entry), await (await cache.open(url)).text()];
    await cache.delete(url);
    return [...result, await savedGGUF(cache, entry)];
  }, origin + "/fixture.gguf");
  assert.deepEqual(cached, [true, "GGUF", false]);
  console.log("Passed: wllama OPFS fixture download, reopen and removal");
  // Resending rewrites a saved conversation, including any summary of the removed turns.
  const retries = [];
  await panel.route(origin + "/v1/chat/completions", async (route) => {
    retries.push(route.request().postDataJSON().messages);
    if (retries.length === 1) return route.fulfill({ status: 401, body: "Unauthorized" });
    return route.fulfill({
      json: { choices: [{ message: { role: "assistant", content: "Replied" }, finish_reason: "stop" }] },
    });
  });
  await panel.evaluate(async (base) => {
    const { save } = await import("./lib/browser/store.js");
    const { modelKey } = await import("./lib/ai/images.js");
    await chrome.storage.local.set({
      config: {
        base,
        model: "demo",
        stream: false,
        lang: "en",
        imageModes: { [modelKey(base, "demo")]: true },
      },
    });
    await save({
      id: "test-replay",
      base,
      model: "demo",
      title: "Replay test",
      memory: "Removed summary",
      covered: 4,
      entries: [
        { role: "user", content: "First" },
        { role: "assistant", content: "Prior" },
        { role: "user", content: "Original", images: [document.createElement("canvas").toDataURL()] },
        { role: "tool", name: "web_fetch", content: "Discarded result" },
        { role: "assistant", content: "Discarded answer" },
        { role: "user", content: "Later" },
      ],
    });
  }, origin + "/v1");
  await panel.reload();
  await panel.click("#history");
  await panel.locator("#list .row button").filter({ hasText: "Replay test" }).first().click();
  await panel.fill("#input", "Unsent");
  const target = panel.locator(".user").nth(1);
  await target.locator(".message-actions button").first().click();
  await target.locator("textarea").press("Escape");
  assert.equal(await panel.locator("#chat article").count(), 6);
  await target.locator(".message-actions button").first().click();
  await target.locator("textarea").fill("Revised");
  await target.locator(".message-editor .primary").click();
  await panel.click('#confirmationCancel');
  assert.equal(await target.locator("textarea").inputValue(), "Revised");
  assert.equal(retries.length, 0);
  assert.equal(await panel.locator("#chat article").count(), 6);
  await target.locator("textarea").press("Control+Enter");
  await panel.click("#confirmationAccept");
  await panel.waitForFunction(() => document.querySelector("#status").textContent.includes("401"));
  assert.equal(await panel.locator("#chat article").count(), 3);
  assert.equal(await panel.inputValue("#input"), "Unsent");
  assert.equal(retries[0].at(-1).content[0].text, "Revised");
  assert.equal(retries[0].at(-1).content[1].type, "image_url");
  assert.deepEqual(
    retries[0].slice(1, -1).map((m) => m.content),
    ["First", "Prior"],
  );
  await target.locator(".message-actions button").last().click();
  await panel.waitForFunction(() => document.querySelector("#chat").innerText.includes("Replied"));
  assert.deepEqual(retries[1], retries[0]);
  assert.equal(await panel.locator(".user").count(), 2);
  assert.equal(await panel.inputValue("#input"), "Unsent");
  await target.locator(".message-actions button").last().click();
  await panel.waitForSelector("#confirmation[open]");
  await panel.keyboard.press("Escape");
  await panel.waitForSelector("#confirmation", { state: "hidden" });
  assert.equal(retries.length, 2);
  assert.match(await panel.innerText("#chat"), /Replied/);
  await panel.fill("#input", "/js return 1");
  await panel.click("#send");
  await panel.click("#allow");
  await panel.waitForFunction(() => document.querySelector("#chat").innerText.includes("=> 1"));
  await panel.locator(".tool .message-actions button").first().click();
  await panel.fill(".message-editor textarea", "/js return 42");
  await panel.click(".message-editor .primary");
  await panel.click("#allow");
  await panel.waitForFunction(() => document.querySelector("#chat").innerText.includes("=> 42"));
  assert.equal(await panel.locator(".tool").count(), 1);
  const savedReplay = await panel.evaluate(async () =>
    (await (await import("./lib/browser/store.js")).all()).find((row) => row.id === "test-replay"),
  );
  assert.equal(savedReplay.entries.at(-1).prompt, "/js return 42");
  assert.doesNotMatch(JSON.stringify(savedReplay), /Original|Discarded|Later|Removed summary/);
  console.log(
    "Passed: edit in place, cancel, discard future turns and memory, retry after error, images, draft, JS and persistence",
  );
  // Verify session permissions independently of Chrome's host permissions.
  await panel.evaluate(async () => {
    const { chatApprover, revokeChat } = await import("./components/ui.js");
    revokeChat();
    const cfg = {
      base: "https://model.example",
      model: "demo",
      pageConsent: "site",
      customTools: [{ name: "square_number", enabled: true, revision: "1" }],
    };
    window.checkGrant = (name, url, access, direct = false, revision = "1") => {
      cfg.customTools[0].revision = revision;
      return chatApprover(cfg, { origin: "https://example.com" }, AbortSignal.timeout(4500), direct)(
        name,
        "fixture",
        url,
        undefined,
        undefined,
        access,
      );
    };
  });
  const grantCheck = (...params) => panel.evaluate((params) => window.checkGrant(...params), params);
  const grantClick = async (choice, ...params) => {
    const response = grantCheck(...params);
    await panel.waitForSelector("#permission[open]");
    assert.equal(await panel.isVisible("#allowSession"), choice !== "single");
    await panel.click(choice === "chat" ? "#allowSession" : choice === "site" ? "#allowSite" : "#allow");
    assert.equal(await response, choice === "single" ? "once" : choice);
  };
  await grantClick("once", "web_fetch", "https://example.com/a");
  await grantClick("chat", "web_fetch", "https://example.com/a");
  assert.equal(await grantCheck("web_fetch", "https://example.com/b"), "chat");
  await grantClick("once", "web_fetch", "https://example.com/b", null, true);
  await grantClick("once", "web_fetch", "https://smart-lab.ru/page");
  await grantClick("chat", "web_search", "https://html.duckduckgo.com/html/?q=first");
  assert.equal(await grantCheck("web_search", "https://html.duckduckgo.com/html/?q=next"), "chat");
  await grantClick("chat", "JavaScript · HTTPS GET", "https://example.com/a", { caller: "run_javascript" });
  assert.equal(
    await grantCheck("JavaScript · HTTPS GET", "https://example.com/b", { caller: "run_javascript" }),
    "chat",
  );
  await grantClick("once", "JavaScript · HTTPS GET", "https://example.com/a", {
    caller: "custom",
    revision: "a",
  });
  await grantClick("chat", "square_number");
  assert.equal(await grantCheck("square_number"), "chat");
  await grantClick("once", "square_number", null, null, false, "2");
  await grantClick("chat", "read_current_tab");
  assert.equal(await grantCheck("read_current_tab"), "chat");
  const frameGrant = { origin: "https://example.com", read: true };
  await grantClick("once", "inspect_page", null, frameGrant);
  await grantClick("site", "inspect_page", null, frameGrant);
  const editGrant = { origin: "https://example.com", documentId: "doc1" };
  await grantClick("chat", "fill_field", null, editGrant);
  assert.equal(await grantCheck("fill_field", null, editGrant), "chat");
  await grantClick("once", "fill_field", null, { ...editGrant, documentId: "doc2" });
  for (const name of ["click_element", "submit_form", "navigate_page", "capture_page", "smartlab_post"])
    await grantClick("single", name);
  await panel.click("#settings");
  await panel.click("#revokeChat");
  assert.ok(await panel.isDisabled("#revokeChat"));
  await panel.keyboard.press("Escape");
  await grantClick("chat", "read_current_tab");
  await panel.click("#new");
  await grantClick("once", "read_current_tab");
  console.log(
    "Passed: allow once, chat permissions by host, caller, version and document, reset and sensitive actions",
  );
  await panel.evaluate(async () => {
    const { save } = await import("./lib/browser/store.js");
    for (const title of ["Delete A", "Delete B"]) {
      await save({ id: title, title, model: "fixture", entries: [{ role: "user", content: title }] });
    }
  });
  const chatRow = (title) => panel.locator("#list .row").filter({ hasText: title });
  const trash = (title) => chatRow(title).locator("button").last().click();
  await panel.click("#history");
  await chatRow("Delete A").locator("button").first().click();
  await panel.click("#history");
  await trash("Delete A");
  await panel.keyboard.press("Escape");
  assert.ok(await panel.isVisible("#sessions"));
  assert.equal(await panel.locator(".delete-chat").count(), 0);
  await trash("Delete A");
  await panel.click(".delete-chat button:first-of-type");
  await trash("Delete A");
  await trash("Delete B");
  assert.equal(await panel.locator(".delete-chat").count(), 1);
  await panel.click(".confirm-delete");
  await chatRow("Delete B").waitFor({ state: "detached" });
  assert.match(await panel.innerText("#chat"), /Delete A/);
  await trash("Delete A");
  await panel.click(".confirm-delete");
  await panel.waitForSelector(".welcome");
  const persisted = await panel.evaluate(async () =>
    (await (await import("./lib/browser/store.js")).all()).map((chat) => chat.id),
  );
  assert.ok(!persisted.includes("Delete A") && !persisted.includes("Delete B"));
  console.log("Passed: inline chat deletion, cancellation, active and inactive chats");
  assert.deepEqual(errors, []);
  console.log(
    "Passed: extension load, settings, tab filtering, built-in tools, JSON + SSE, restore, language, tool toggle.",
  );
} catch (e) {
  for (const p of context?.pages() || [])
    if (p.url().startsWith("chrome-extension:")) console.log((await p.innerText("body")).slice(-450));
  throw e;
} finally {
  await context?.close();
  server.close();
  await rm(tmp, { recursive: true, force: true });
}
