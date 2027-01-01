// SPDX-License-Identifier: MPL-2.0
import test from "node:test";
import assert from "node:assert/strict";
import { pageURL, pageType } from "../lib/tools/page.js";
import { fragment, tools, toolRunner, validate } from "../lib/tools/index.js";
import { originsFor, modelURL, modelKeyPolicy } from "../lib/browser/network.js";
import { readModelStream } from "../lib/ai/stream.js";
import { defaults, instructions, runAgent, usage } from "../lib/ai/agent.js";
import { readPage } from "../lib/tools/search.js";
test("exact tool set and validation before dispatch", () => {
  assert.deepEqual(
    tools.map((t) => t.function.name),
    ["read_current_tab", "web_search", "web_fetch", "run_javascript", "read_js_howto", "draft_js_tool", "get_help_contents", "search_help", "read_help_section"],
  );
  for (const [name, args] of [
    ["eval", {}],
    ["read_current_tab", { tabId: 1 }],
    ["web_search", { query: " " }],
    ["web_fetch", {}],
    ["read_current_tab", { limit: 12001 }],
    ["web_search", { query: "q", region: "nowhere" }],
  ]) {
    assert.throws(() => validate(tools, name, JSON.stringify(args)));
  }
  assert.throws(() => validate([], "web_search", '{"query":"a"}'));
});
test("URL and content restrictions", () => {
  for (const url of [
    "http://example.org",
    "https://127.0.0.1",
    "https://localhost",
    "https://intranet.local",
    "https://user:pass@example.com/",
    "https://[::1]",
    "https://example.org:8080",
    "file:///abc",
    "https://0x7f000001/",
  ])
    assert.equal(pageURL(url), undefined);
  assert.equal(pageURL("https://example.org/#id"), "https://example.org/");
  assert.equal(pageType("application/pdf"), undefined);
  assert.throws(() => modelURL("https://user:key@example.org/v1"));
  assert.deepEqual(originsFor("http://127.0.0.1:8080/v1"), { origins: ["http://127.0.0.1/*"] });
});
test("HTTP model keys require opt-in only for private IPv4 endpoints", () => {
  for (const host of ["192.168.1.130", "10.0.0.1", "172.16.0.1", "172.31.255.254"])
    assert.equal(modelKeyPolicy("http://" + host + ":8080/v1"), "lan");
  for (const host of ["192.168.1.130.example.org", "172.15.0.1", "172.32.0.1", "192.169.0.1", "example.org"])
    assert.equal(modelKeyPolicy("http://" + host), "blocked");
  for (const base of ["https://example.org", "http://localhost", "http://127.0.0.1", "http://[::1]"])
    assert.equal(modelKeyPolicy(base), "allowed");
});
test("web_fetch cannot choose arbitrary locations or contact the model host", async () => {
  const runner = toolRunner({
    prompt: "https://example.org/",
    base: "https://example.org/v1",
    signal: new AbortController().signal,
    approve: () => assert.fail(),
  });
  for (const url of ["https://example.org/", "https://other.example.org/"])
    await assert.rejects(runner.run("web_fetch", { url }), /public HTTPS/);
});
test("bounded reading and continuation", async () => {
  const result = fragment({ text: "abcdef" }, { limit: 3 });
  assert.equal(result.nextOffset, 3);
  assert.equal(fragment({ text: "abcdef" }, { offset: result.nextOffset }).text, "def");
  await assert.rejects(readPage(new Response("1234"), 3), /large/);
});
test("fragmented SSE tool arguments", async () => {
  const chunks = ['{"query":', '"test"}'].map(
    (text, index) =>
      "data: " +
      JSON.stringify({
        choices: [
          {
            delta: {
              tool_calls: [
                {
                  index: 0,
                  id: index ? "" : "c1",
                  function: { name: index ? "" : "web_search", arguments: text },
                },
              ],
            },
            finish_reason: index ? "tool_calls" : null,
          },
        ],
      }) +
      "\n\n",
  );
  const body = new Response(chunks.join("") + "data: [DONE]\n\n").body;
  const data = await readModelStream(body, false);
  assert.equal(data.choices[0].message.tool_calls[0].function.arguments, '{"query":"test"}');
});
test("denial prevents transmission of page data", async (t) => {
  let requests = 0;
  t.mock.method(globalThis, "fetch", async (url, options) => {
    requests++;
    assert.doesNotMatch(options.body, /private data on page/);
    return Response.json({
      choices: [
        {
          message: {
            role: "assistant",
            tool_calls: [{ id: "one", function: { name: "read_current_tab", arguments: "{}" } }],
          },
        },
      ],
    });
  });
  await assert.rejects(
    runAgent({
      cfg: defaults,
      session: { entries: [{ role: "user", content: "Read" }] },
      tab: { read: async () => ({ text: "private data on page" }) },
      approve: () => {
        throw new DOMException("Denied", "NotAllowedError");
      },
      signal: AbortSignal.timeout(2000),
      status: () => {},
    }),
    /Denied/,
  );
  assert.equal(requests, 1);
});
import {
  browserModels,
  miniId,
  browserProfile,
  browserKVCache,
  miniRequest,
  estimatedVramMiB,
  miniGPUProblem,
} from "../lib/wllama/minicpm-model.js";
import { validFile, generationStats } from "../lib/wllama/client.js";
import { adapterLabel } from "../lib/wllama/wllama.js";
test("WebGPU adapter label uses only fields exposed by the runtime", () => {
  const line =
    "ggml_webgpu: adapter_info: vendor_id: 0 | vendor: nvidia | architecture: lovelace | device_id: 0 | name:  | device_desc: ";
  assert.equal(adapterLabel(line), "NVIDIA lovelace");
  assert.equal(adapterLabel(line + "RTX 4090"), "RTX 4090 · NVIDIA lovelace");
  assert.equal(adapterLabel("ggml_webgpu: adapter_info: "), "");
});
test("WebGPU prompt, generation and cached prefix metrics", () => {
  assert.deepEqual(
    generationStats({ cache_n: 900, prompt_n: 100, prompt_ms: 200, predicted_n: 20, predicted_ms: 2000 }),
    { pp: 500, tg: 9.5, steps: 19, genMs: 2000, cache: 90, cached: 900, total: 1000 },
  );
  assert.equal(generationStats({ prompt_n: 42, cache_n: 0 }).cache, 0);
  assert.equal(generationStats({ prompt_n: 0, cache_n: 42 }).cache, 100);
  assert.equal(generationStats({ prompt_n: 0, cache_n: 0 }).cache, null);
  assert.equal(generationStats({ prompt_n: 10 }).cache, null);
  assert.equal(generationStats({ prompt_n: 5, prompt_ms: 0 }).pp, null);
  assert.equal(generationStats({ predicted_n: 1, predicted_ms: 0.001 }).tg, null);
  assert.equal(generationStats({ predicted_n: 61, predicted_ms: 60000 }).tg, 1);
  assert.equal(generationStats({ predicted_n: 61, predicted_ms: 60000, predicted_per_second: 2 }).tg, 2);
  assert.equal(generationStats({ predicted_per_second: Infinity }).tg, null);
});
test("Neutrino reasoning levels reach the chat template and migrate old settings", () => {
  const id = "neutrino-2-packed";
  assert.equal(browserProfile(id).miniEffort, "medium");
  assert.equal(browserProfile(id, { miniThinking: false }).miniEffort, "none");
  assert.equal(browserProfile(id, { miniThinking: true }).miniEffort, "medium");
  assert.equal(browserProfile(id, { miniEffort: "invalid" }).miniEffort, "medium");
  assert.equal(browserProfile(miniId, { miniEffort: "max" }).miniEffort, undefined);
  for (const level of ["none", "minimal", "low", "medium", "high", "xhigh", "max"]) {
    const p = browserProfile(id, { miniEffort: level, miniThinking: level === "none" });
    assert.equal(p.miniMaxTokens, level === "none" ? 16384 : 32768);
    const req = miniRequest({ messages: [] }, id, true, p.miniThinking, p.miniEffort);
    assert.deepEqual([req.temperature, req.top_p, req.repeat_penalty], [0.6, 0.95, 1]);
    assert.deepEqual(req.chat_template_kwargs, { enable_thinking: level !== "none", ...(level !== "none" && { preserve_thinking: true }), reasoning_effort: level });
  }
});
test("MedGemma profiles use 128K, Q8 KV and optional BF16 vision without ratings", () => {
  const ids = ["medgemma-2-E4B-it-UD-Q8_K_XL", "medgemma-2-E4B-it-UD-Q4_K_XL", "medgemma-2-26B-A4B-it-AD-Q4_K_M"];
  assert.deepEqual(Object.keys(browserModels).slice(-3), ids);
  assert.equal(browserModels[ids[1]].size, 5126245600);
  assert.deepEqual(browserModels[ids[1]].projector, browserModels[ids[0]].projector);
  assert.ok(estimatedVramMiB(ids[1], 128, "auto") < estimatedVramMiB(ids[0], 128, "auto"));
  for (const [i, id] of ids.entries()) {
    const m = browserModels[id];
    assert.equal(m.rating, undefined);
    assert.equal(browserProfile(id).miniContextK, 128);
    assert.equal(browserKVCache(id, "auto"), "q8_0");
    assert.deepEqual([m.batch, m.ubatch, m.threads], [1024, 1024, i === 2 ? undefined : 6]);
    assert.ok(m.url.endsWith("/" + id + ".gguf"));
    assert.ok(m.projector.url.endsWith("BF16.gguf"));
  }
});
test("local WebGPU caching requires opt-in per model", () => {
  assert.equal(browserProfile(miniId).miniCacheLocal, false);
  assert.equal(browserProfile(miniId, { miniCacheLocal: "false" }).miniCacheLocal, false);
  assert.equal(browserProfile(miniId, { miniCacheLocal: true }).miniCacheLocal, true);
});
test("wllama terminal profiles and text tools", () => {
  assert.equal(Object.keys(browserModels).length, 12);
  assert.equal(browserProfile(miniId).miniContextK, 128);
  assert.equal(browserProfile(miniId).miniMaxTokens, 32768);
  assert.equal(defaults.max_tokens, 32768);
  const output = (miniContextK, miniOutputOverride) =>
    browserProfile(miniId, { miniContextK, miniOutputOverride }).miniMaxTokens;
  assert.equal(output(128, 65536), 65536);
  assert.equal(output(128, 65537), 32768);
  assert.equal(output(64, 65536), 32768);
  assert.equal(output(64, 32768), 32768);
  for (const id of Object.keys(browserModels)) {
    const request = miniRequest({ messages: [{ role: "user", content: "hi" }], tools, max_tokens: 1234 }, id);
    assert.equal(request.tools.length, tools.length);
    assert.equal(request.stream, false);
    assert.equal(request.max_tokens, 1234);
    assert.equal(request.chat_template_kwargs.enable_thinking, !!browserModels[id].thinking);
    assert.ok(estimatedVramMiB(id, 32, "auto") < estimatedVramMiB(id, 64, "auto"));
    assert.equal(browserProfile(id).miniVision, false);
    assert.equal(browserKVCache(id, "auto"), browserModels[id].kvCache || "f16");
  }
});
test("wllama rejects software GPU, missing fp16 and mismatched local file", async () => {
  assert.equal(miniGPUProblem({ fallback: true, f16: true }), "software");
  assert.equal(miniGPUProblem({ f16: false }), "fp16");
  assert.equal(await validFile(new Blob(["GGUF"]), miniId), false);
});
import { toolGuard, guardSettings } from "../lib/ai/guard.js";
import { compactConversation, shouldCompact } from "../lib/ai/compact.js";
import { readCollection, collectionEdits, visibleGroups } from "../lib/ai/prompt-collection.js";
import { createWebClient } from "../lib/ai/web-client.js";
import { readWebSettings } from "../lib/ai/web-settings.js";
import { searchParams } from "../lib/tools/search.js";
import { tabTarget } from "../lib/tools/search-tab.js";

test("tab providers preserve Unicode, literal parameters and domain restrictions", () => {
  const params = searchParams("тест + & #1", { domains: ["example.com"] });
  for (const [engine, origin, key] of [
    ["bingTab", "https://www.bing.com", "q"],
    ["yandexTab", "https://ya.ru", "text"],
    ["braveTab", "https://search.brave.com", "q"],
  ]) {
    assert.equal(readWebSettings({ searchProvider: engine }).searchProvider, engine);
    const url = new URL(tabTarget(params, engine, "ru"));
    assert.equal(url.origin, origin);
    assert.equal(url.searchParams.get(key), "тест + & #1 site:example.com");
    assert.equal(url.hash, "");
  }
});

test("search provider, query filters, challenge memory and tab cache", async (t) => {
  assert.equal(readWebSettings({ searchProvider: "unknown" }).searchProvider, "auto");
  assert.equal(readWebSettings({ searchProvider: "googleTab" }).searchProvider, "googleTab");
  const params = searchParams("a & b", {
    region: "uk-en",
    timeRange: "month",
    safeSearch: "strict",
    domains: ["example.com"],
  });
  const google = new URL(tabTarget(params, "googleTab", "en"));
  assert.equal(google.origin, "https://www.google.com");
  assert.deepEqual(Object.fromEntries(google.searchParams), {
    q: "a & b site:example.com",
    gl: "gb",
    hl: "en",
    tbs: "qdr:m",
    safe: "active",
  });
  assert.equal(new URL(tabTarget(params, "ddgTab")).search, "?" + params);
  const web = createWebClient(() => ({ webInterval: 0 }));
  t.mock.method(globalThis, "fetch", async () => new Response("", { status: 202 }));
  await assert.rejects(
    web.load({ provider: "DuckDuckGo", key: "http", statusMessage: () => "challenge" }),
    /challenge/,
  );
  assert.equal(web.preferSearchTab, true);
  let tabs = 0;
  const read = () => web.load({ provider: "Google", key: "tab", loadTab: async () => ++tabs });
  assert.equal((await read()).cached, false);
  assert.equal((await read()).cached, true);
  assert.equal(tabs, 1);
  web.clear();
  assert.equal(web.preferSearchTab, false);
});
import { trustedHosts } from "../lib/tools/sandbox.js";

test("collection preserves built-ins and custom items across settings updates", () => {
  const groups = readCollection();
  groups[0].items[0].disabled = true;
  groups[0].items[1].text = "Changed";
  groups[0].items.push({ id: "user-" + "a".repeat(32), text: "Added" });
  const edits = collectionEdits(groups);
  const first = visibleGroups(edits)[0];
  assert.equal(first.items[0].text, "Changed");
  assert.equal(first.items.at(-1).text, "Added");
  assert.ok(first.items[0].original);
  assert.equal(first.items.at(-1).original, null);
});
test("limits are per turn, count calls and double only after confirmation", async (t) => {
  let requests = 0;
  t.mock.method(globalThis, "fetch", async () => {
    requests++;
    const message =
      requests <= 2
        ? { tool_calls: [{ id: "a" + requests, function: { name: "read_current_tab", arguments: "{}" } }] }
        : { content: "ok" };
    return Response.json({ choices: [{ message }] });
  });
  const cfg = { ...defaults, steps: 1 };
  const limits = [];
  await runAgent({
    cfg,
    session: { entries: [{ role: "user", content: "Read" }] },
    tab: { read: async () => ({ text: "a" }), verify: async () => {} },
    approve: () => {},
    signal: AbortSignal.timeout(2000),
    status: () => {},
    log: () => {},
    delta: () => {},
    extend: (a, b) => {
      limits.push([a, b]);
      return true;
    },
  });
  assert.deepEqual(limits, [[1, 2]]);
  assert.equal(cfg.steps, 1);
});
test("guard identifies alternating calls and consecutive errors", () => {
  const guard = toolGuard(guardSettings({ pairCycles: 2, sameErrors: 2 }));
  const calls = ["a", "b", "a", "b"].map((name) => guard.before({ name, arguments: "{}" }));
  assert.equal(calls.at(-1), "cycle");
  guard.after({ error: "failed" });
  assert.equal(guard.after({ error: "failed" }), "error");
});
test("history compaction preserves last turn and never modifies source", async () => {
  const state = {
    summary: "",
    history: ["user", "assistant", "user", "assistant"].map((role, i) => ({
      role,
      content: ("turn" + i).repeat(100),
    })),
  };
  const config = {
    ...defaults,
    context: 4096,
    max_tokens: 512,
    summaryTokens: 256,
    compactPercent: 10,
    keepMessages: 2,
  };
  assert.equal(shouldCompact(state, config), true);
  assert.equal(shouldCompact(state, { ...config, autoCompact: false }), false);
  const next = await compactConversation({
    state,
    config,
    signal: AbortSignal.timeout(2000),
    send: async (source, max) => {
      assert.doesNotMatch(source, /turn2/);
      assert.equal(max, 256);
      return "Short summary";
    },
  });
  assert.deepEqual(next.history, state.history.slice(-2));
  assert.equal(state.history.length, 4);
});
test("Web client caches by key, clears and respects filters", async (t) => {
  const settings = readWebSettings({
    webInterval: 0,
    webDomains: "example.com",
    safeSearch: "strict",
    timeRange: "week",
  });
  const params = searchParams("news", { ...settings, domains: settings.webDomains });
  assert.equal(params.get("df"), "w");
  assert.match(params.get("q"), /site:example.com/);
  assert.equal(params.get("kp"), "1");
  assert.throws(() => trustedHosts("127.0.0.1"));
  const client = createWebClient(() => settings);
  const stub = t.mock.method(globalThis, "fetch", async () => new Response("source"));
  const read = () =>
    client.load({ provider: "Web Fetch", key: "test", url: "https://example.com/", parse: (r) => r.text() });
  assert.equal((await read()).cached, false);
  assert.equal((await read()).cached, true);
  client.clear();
  await read();
  assert.equal(stub.mock.callCount(), 2);
});

test("context uses last reported tokens and estimates drafts without counting direct previews", async (t) => {
  const cfg = { ...defaults, base: "https://fixture.example/v1" };
  const session = { entries: [{ role: "user", content: "Hello" }] };
  let count = 0;
  t.mock.method(globalThis, "fetch", async (url, options) => {
    const body = JSON.parse(options.body);
    if (++count === 1) {
      assert.ok(body.stream_options.include_usage);
      return new Response("", { status: 422 });
    }
    assert.equal(body.stream_options, undefined);
    return Response.json({
      choices: [{ message: { content: "Hi" } }],
      usage: { prompt_tokens: 120, completion_tokens: 3 },
    });
  });
  await runAgent({ cfg, session, signal: AbortSignal.timeout(2000), status() {}, delta() {} });
  assert.equal(count, 2);
  assert.equal(usage(session, cfg).used, 123);
  assert.equal(usage(session, cfg).estimated, false);
  const draft = usage(session, cfg, "next");
  assert.ok(draft.estimated);
  session.entries.push({ role: "tool", content: "x".repeat(9000) });
  assert.deepEqual(usage(session, cfg, "next"), draft);
  assert.ok(usage(session, { ...cfg, model: "another" }).estimated);
});

import { activeTools, toolSignature } from "../lib/tools/index.js";
import { jsHowto, validateDraft } from "../lib/tools/custom.js";
test("JS HowTo is local, example matches draft schema and disabled tools stay hidden", async () => {
  const cfg = { ...defaults, customTools: [] };
  const runner = toolRunner({
    prompt: "",
    cfg,
    base: cfg.base,
    signal: AbortSignal.timeout(2000),
    approve: () => assert.fail(),
  });
  const help = await runner.run("read_js_howto", {});
  assert.equal(help.settings.network, false);
  assert.equal(help.settings.javascript, true);
  const example = validate(tools, "draft_js_tool", JSON.stringify(help.example));
  assert.deepEqual(validateDraft(example, tools), { n: 4 });
  const before = toolSignature(cfg);
  cfg.customTools.push({ ...example, enabled: false, id: "local", revision: 1 });
  assert.deepEqual(activeTools(cfg), tools);
  cfg.customTools[0].enabled = true;
  assert.notEqual(before, toolSignature(cfg));
  assert.equal(activeTools(cfg).at(-1).function.name, "square_number");
  assert.doesNotMatch(JSON.stringify(activeTools(cfg)), /args\.n/);
  cfg.enabled = cfg.enabled.filter((name) => name !== "run_javascript");
  assert.ok(!activeTools(cfg).some((t) => t.function.name === "square_number"));
  await assert.rejects(runner.run("square_number", { n: 4 }), /disabled/);
});
test("custom tools reject names, invalid parameters and privilege flags", () => {
  const d = jsHowto(defaults).example;
  for (const fields of [
    { name: "run_javascript" },
    { name: "constructor" },
    { name: "bad-name" },
    { name: "a".repeat(49) },
    { parameters: [...d.parameters, ...d.parameters] },
    { parameters: [{ ...d.parameters[0], name: "__proto__" }] },
    { example: '{"n":"3"}' },
    { example: "null" },
    { example: "{}" },
    { example: '{"n":1,"extra":2}' },
  ]) {
    assert.throws(() => validateDraft({ ...d, ...fields }, tools));
  }
  for (const fields of [
    { enabled: true },
    { network: true },
    { parameters: [{ ...d.parameters[0], possible: true }] },
    { parameters: [{ ...d.parameters[0], type: "bigint" }] },
  ]) {
    assert.throws(() => validate(tools, "draft_js_tool", JSON.stringify({ ...d, ...fields })));
  }
  const cfg = {
    ...defaults,
    customTools: [
      {
        ...d,
        enabled: true,
        parameters: [
          ...d.parameters,
          { name: "yes", type: "boolean", required: false, description: "Check" },
          { name: "i", type: "integer", required: false, description: "Index" },
        ],
      },
    ],
  };
  const available = activeTools(cfg);
  assert.deepEqual(validate(available, d.name, '{"n":1.5,"yes":false,"i":0}'), { n: 1.5, yes: false, i: 0 });
  for (const args of [{ n: 1, i: 0.5 }, { n: 1, yes: 0 }, { n: 1, unknown: true }, { n: null }]) {
    assert.throws(() => validate(available, d.name, JSON.stringify(args)));
  }
});
test("custom execution requires its own permission and shows network status, inputs and code", async () => {
  const tool = { ...jsHowto(defaults).example, enabled: true, network: false };
  const cfg = { ...defaults, customTools: [tool], jsNetwork: true };
  const runner = toolRunner({
    prompt: "",
    cfg,
    base: cfg.base,
    signal: AbortSignal.timeout(2000),
    approve: (name, detail) => {
      assert.equal(name, tool.name);
      assert.match(detail, /Network off/);
      assert.match(detail, /"n": 7/);
      assert.ok(detail.includes(tool.code));
      throw new DOMException("Denied", "NotAllowedError");
    },
  });
  await assert.rejects(runner.run(tool.name, { n: 7 }), /Denied/);
});

import { checkImages, imageMessage, imageCapability, modelKey } from "../lib/ai/images.js";
test("image support is specific to model and endpoint and checked before transport", () => {
  const cfg = { ...defaults, imageModes: { [modelKey(defaults.base, defaults.model)]: true } };
  assert.equal(imageCapability({ architecture: { input_modalities: ["text", "image"] } }), true);
  assert.equal(imageCapability({ input_modalities: ["text"] }), false);
  assert.equal(imageCapability({ id: "vision" }), undefined);
  assert.throws(() => checkImages({ ...cfg, model: "another" }));
  assert.throws(() => imageMessage({ ...cfg, base: "https://other.example" }, "hi", ["img"]));
  assert.equal(imageMessage(defaults, "hello", []), "hello");
  assert.equal(imageMessage(cfg, "hi", ["img"])[1].image_url.url, "img");
});
test("WebGPU only takes inline images with a vision projector enabled", () => {
  const content = [
    { type: "text", text: "test" },
    { type: "image_url", image_url: { url: "data:image/png;base64,YQ==" } },
  ];
  const ids = Object.keys(browserModels).filter((id) => browserModels[id].projector);
  assert.equal(ids.length, 11);
  for (const model of ids) {
    const cfg = { model, provider: "browser", profile: { miniVision: false } };
    assert.throws(() => checkImages(cfg));
    cfg.profile.miniVision = true;
    checkImages(cfg);
    const request = miniRequest({ messages: [{ role: "user", content }] }, model, true);
    assert.equal(request.cache_prompt, true);
    assert.equal(request.messages[0].content[1].data.byteLength, 1);
  }
  assert.throws(() => checkImages({ provider: "browser", model: miniId, profile: { miniVision: true } }));
});

import { pageTools, pageEnabled } from "../lib/browser/automation.js";
test("automation defaults off, schemas enforce scope and require Vision for capture", async () => {
  const names = pageTools.map((t) => t.function.name);
  assert.equal(new Set(names).size, 27);
  const management = [
    "navigate_page",
    "open_tab",
    "wait_for_page",
    "list_tabs",
    "switch_tab",
    "close_tab",
    "go_back",
  ];
  assert.ok(management.every((name) => names.includes(name)));
  assert.deepEqual(jsHowto({ enabled: [], pageTools: management }).pageAPI.available, []);
  for (const [name, args] of [
    ["open_tab", {}],
    ["switch_tab", { tabId: -1 }],
    ["close_tab", { tabId: "7" }],
    ["wait_for_page", { timeout_ms: 120000 }],
  ])
    assert.throws(() => validate(pageTools, name, JSON.stringify(args)));
  assert.ok(activeTools(defaults).every((t) => !names.includes(t.function.name)));
  const cfg = { ...defaults, pageTools: ["inspect_page", "capture_page"] };
  assert.equal(pageEnabled(cfg, "capture_page"), false);
  assert.equal(activeTools(cfg).length, tools.length + 1);
  assert.throws(() => validate(activeTools(cfg), "submit_form", '{"id":"f0"}'));
  assert.throws(() => validate(pageTools, "inspect_frame", '{"frame":-1}'));
  assert.throws(() => validate(pageTools, "fill_form", '{"fields":[{"value":"no id"}]}'));
  assert.throws(() => validate(pageTools, "click_element", '{"id":"foo","code":"bad"}'));
  const runner = toolRunner({ cfg, prompt: "", base: cfg.base, signal: AbortSignal.timeout(1000) });
  await assert.rejects(runner.run("submit_form", { id: "f0" }), /unavailable/);
  assert.deepEqual(
    jsHowto(cfg).pageAPI.available.map((t) => t.name),
    ["inspect_page"],
  );
});

import {
  exportData,
  settingsFile,
  parseSettings,
  importTools,
  mergePrompts,
} from "../lib/browser/settings-file.js";
test("portable settings preserve edits and exclude credentials, grants and runtime state", () => {
  const group = "user-" + "a".repeat(32);
  const collection = [
    { id: "start", items: [{ id: "summary", text: "Custom", disabled: true }] },
    { id: group, title: "Personal", items: [{ id: "user-" + "b".repeat(32), text: "Mine" }] },
  ];
  const cfg = {
    ...defaults,
    provider: "local",
    lang: "ru",
    collection,
    key: "secret",
    role: "research",
    rolePrompts: { research: "Compare sources." },
    samplingProfiles: { "local:m": { top_k: 35 }, "on:x": { temperature: 0.3 } },
    pageGrants: ["secret"],
    jsDomains: "secret",
    pageTools: ["get_forms"],
    jsNetwork: true,
  };
  const tool = { ...jsHowto(cfg).example, enabled: true, pageAccess: true, network: true, timeout_ms: 4000 };
  const data = exportData(cfg, { theme: "dark", fontSize: 14 }, [tool]);
  const text = JSON.stringify(settingsFile(data));
  assert.doesNotMatch(text, /secret|pageAccess|jsDomains|jsNetwork/);
  const saved = parseSettings(JSON.parse(text));
  assert.deepEqual(saved.models.samplingProfiles, cfg.samplingProfiles);
  assert.deepEqual(saved.prompts, collection);
  assert.equal(saved.switches.routerMode, "hybrid");
  assert.equal(saved.switches.routerRemember, true);
  assert.equal(saved.switches.routerShow, true);
  assert.equal(saved.switches.role, cfg.role);
  assert.deepEqual(saved.switches.rolePrompts, cfg.rolePrompts);
  assert.deepEqual(saved.switches.pageTools, ["get_forms"]);
  assert.deepEqual(saved.appearance, { theme: "dark", fontSize: 14, lang: "ru" });
  assert.deepEqual(Object.keys(parseSettings(settingsFile(data, ["scripts"]))), ["scripts"]);
  const [fresh] = importTools([], saved.scripts, false);
  assert.equal(fresh.code, tool.code);
  assert.ok(!fresh.enabled && !fresh.network && !fresh.pageAccess);
  assert.deepEqual(importTools([tool], saved.scripts, false), [tool]);
  assert.equal(importTools([tool], saved.scripts, true)[0].enabled, false);
  assert.deepEqual(
    mergePrompts([{ id: "start", items: [{ id: "summary", text: "Keep" }] }], saved.prompts)[0].items,
    [{ id: "summary", text: "Keep", disabled: true }],
  );
  assert.throws(() => parseSettings({ ...settingsFile(data), version: 2 }));
  assert.throws(() => parseSettings(settingsFile({ scripts: [tool, tool] })));
  assert.throws(() =>
    parseSettings(settingsFile({ models: { ...saved.models, base: "https://bad:secret@example.com" } })),
  );
  assert.throws(() => parseSettings(settingsFile({ prompts: [{ id: group, items: [] }] })));
});
test("Local output is capped at 256K on import without changing cloud limits", () => {
  for (const provider of ["local", "OpenAI", "custom"]) {
    const cfg = { ...defaults, provider, lang: "en", context: 1048576, collection: [] };
    const file = settingsFile(exportData(cfg, {}, []));
    file.sections.models.max_tokens = 524288;
    assert.equal(parseSettings(file).models.max_tokens, provider === "local" ? 262144 : 524288);
  }
});
test("WebGPU profile and remote preset survive settings transfer", () => {
  const profile = browserProfile(miniId, { miniContextK: 32, miniThinking: true });
  const remote = { ...defaults, provider: "local", key: "private-value" };
  const d = exportData(
    { ...remote, lang: "en", provider: "browser", model: miniId, remote, profile, collection: [] },
    {},
    [],
  );
  const text = JSON.stringify(settingsFile(d));
  assert.doesNotMatch(text, /private-value/);
  const m = parseSettings(JSON.parse(text)).models;
  assert.equal(m.context, 32768);
  assert.equal(m.remote.model, defaults.model);
  assert.deepEqual(m.profile, profile);
});

test("inspect_page takes element limits and malformed read arguments can be corrected", async (t) => {
  for (const limit of [1, 80, 100, 12000])
    assert.equal(validate(pageTools, "inspect_page", JSON.stringify({ limit })).limit, limit);
  for (const limit of [0, -1, 1.5, "20"])
    assert.throws(() => validate(pageTools, "inspect_page", JSON.stringify({ limit })));
  const cfg = { ...defaults, routerMode: "all", pageTools: ["inspect_page"] };
  const calls = [
    ["inspect_page", { limit: -1 }],
    ["read_current_tab", { limit: 12001 }],
    ["read_current_tab", { limit: 3 }],
  ];
  const results = [];
  let approvals = 0;
  t.mock.method(globalThis, "fetch", async (_, options) => {
    const last = JSON.parse(options.body).messages.at(-1);
    if (last.role === "tool") results.push(JSON.parse(last.content));
    const step = calls.shift();
    const message = step
      ? {
          tool_calls: [
            { id: "a" + calls.length, function: { name: step[0], arguments: JSON.stringify(step[1]) } },
          ],
        }
      : { content: "ok" };
    return Response.json({ choices: [{ message }] });
  });
  await runAgent({
    cfg,
    session: { entries: [{ role: "user", content: "Read" }] },
    tab: { read: async () => ({ text: "abcdef" }), verify: async () => {} },
    approve: () => approvals++,
    signal: AbortSignal.timeout(2000),
    status() {},
    log() {},
    delta() {},
  });
  assert.equal(approvals, 1);
  assert.match(results[0].error, /inspect_page.limit/);
  assert.equal(results[1].parameters.properties.limit.maximum, 12000);
  assert.equal(results[2].text, "abc");
  assert.equal(results[2].nextOffset, 3);
});

import { roles, roleOverrides } from "../lib/ai/roles.js";
test("Roles restrict enabled tools and chat sends only its own prompt and schemas", async (t) => {
  const cfg = {
    ...defaults,
    pageTools: pageTools.map((t) => t.function.name),
    role: "chat",
    rolePrompts: { chat: "Answer in one sentence." },
  };
  const names = (role) => activeTools({ ...cfg, role }).map((t) => t.function.name);
  assert.deepEqual(names("chat"), ["read_current_tab", "web_search", "web_fetch", "get_help_contents", "search_help", "read_help_section"]);
  assert.ok(names("research").includes("read_frame"));
  assert.ok(!names("research").includes("fill_form"));
  assert.ok(names("editor").includes("smartlab_post"));
  assert.ok(!names("editor").includes("submit_form"));
  assert.ok(names("developer").includes("draft_js_tool"));
  assert.ok(!names("developer").includes("click_element"));
  assert.ok(names("agent").includes("submit_form"));
  assert.equal(pageEnabled(cfg, "open_tab"), false);
  assert.deepEqual(roleOverrides({ chat: roles.chat.prompt, agent: "  ", editor: "Draft", unknown: "x" }), {
    editor: "Draft",
  });
  assert.notEqual(toolSignature(cfg), toolSignature({ ...cfg, role: "agent" }));
  assert.equal(activeTools({ ...cfg, enabled: [] }).length, 0);
  let body;
  t.mock.method(globalThis, "fetch", async (_, options) => {
    body = JSON.parse(options.body);
    return Response.json({ choices: [{ message: { content: "ok" } }] });
  });
  await runAgent({
    cfg,
    session: { entries: [{ role: "user", content: "hello" }] },
    signal: AbortSignal.timeout(2000),
    status() {},
    log() {},
    delta() {},
  });
  assert.deepEqual(
    body.tools.map((t) => t.function.name),
    names("chat"),
  );
  assert.match(body.messages[0].content, /Answer in one sentence/);
  assert.doesNotMatch(body.messages[0].content, /draft_js_tool|open_tab/);
});

import { createRouter } from "../lib/ai/tool-router.js";
const routerConfig = { ...defaults, pageTools: pageTools.map((t) => t.function.name) };
const routingNames = (router) => router.functions.map((t) => t.function.name);
const basicTools = ["read_current_tab", "web_search", "web_fetch", "get_help_contents", "search_help", "read_help_section"];
test("Router separates routing modes, excludes irrelevant actions and respects the role", () => {
  const route = (routerMode, prompt = "", role = "agent") =>
    createRouter({ ...routerConfig, routerMode, role }, {}, prompt);
  assert.deepEqual(routingNames(route(undefined, "привет")), [...basicTools, "load_tools"]);
  assert.deepEqual(routingNames(route("hybrid", "Найди информацию на текущей вкладке")), [
    ...basicTools,
    "load_tools",
  ]);
  assert.deepEqual(routingNames(route("hybrid", "Открой сайт и заполни форму", "chat")), basicTools);
  assert.deepEqual(routingNames(route("minimal", "create a JS tool")), basicTools);
  assert.deepEqual(route("all").functions, activeTools(routerConfig));
  assert.deepEqual(routingNames(route("groups", "Открой сайт и заполни форму")), [
    ...basicTools,
    "load_tools",
  ]);
  assert.deepEqual(routingNames(route("search", "open tab")), [...basicTools, "search_tools"]);
  const auto = routingNames(route("auto", "Открой сайт и заполни форму"));
  for (const n of ["open_tab", "get_forms", "fill_form"]) assert.ok(auto.includes(n), n);
  assert.ok(!auto.includes("load_tools") && !auto.includes("run_javascript"));
  assert.ok(routingNames(route("hybrid", "Создай свой JS-инструмент")).includes("draft_js_tool"));
  assert.ok(routingNames(route("hybrid", "Комментарий для Смартлаба")).includes("smartlab_comment"));
  assert.ok(!routingNames(route("hybrid", "нажми кнопку", "editor")).includes("click_element"));
  const limited = route("groups", "", "research");
  assert.throws(() => validate(limited.functions, "load_tools", '{"groups":["navigation"]}'));
  assert.throws(() => limited.resolve({ groups: ["navigation"] }));
});
test("Tool search finds one exact tool, respects switches and custom name collisions", () => {
  const cfg = {
    ...routerConfig,
    routerMode: "search",
    customTools: [{ ...jsHowto(defaults).example, enabled: true, name: "search_tools" }],
  };
  const router = createRouter(cfg, {});
  assert.equal(router.helper, "router_search_tools");
  assert.deepEqual(router.resolve({ query: "smartlab_comment" }).enabled, ["smartlab_comment"]);
  assert.ok(!routingNames(router).includes("smartlab_post"));
  assert.ok(router.resolve({ query: "search_tools" }).enabled.includes("search_tools"));
  assert.ok(router.resolve({ query: "открой вкладку" }).enabled.includes("open_tab"));
  assert.deepEqual(router.resolve({ query: "закрой вкладку" }).enabled, ["close_tab"]);
  assert.deepEqual(router.resolve({ query: "unmatchedxyz" }).enabled, []);
  const disabled = createRouter({ ...cfg, pageTools: [], enabled: ["web_fetch"] }, {});
  assert.deepEqual(routingNames(disabled), ["web_fetch"]);
});
test("Remember schemas per chat, filtering changed permissions and role", () => {
  const session = {};
  const router = createRouter(routerConfig, session, "open tab");
  router.resolve({ groups: ["development"] });
  router.remember();
  assert.deepEqual(routingNames(createRouter(routerConfig, session)), routingNames(router));
  assert.ok(!routingNames(createRouter({ ...routerConfig, pageTools: [] }, session)).includes("open_tab"));
  for (const cfg of [
    { ...routerConfig, role: "developer" },
    { ...routerConfig, routerRemember: false },
    { ...routerConfig, routerMode: "groups" },
  ])
    assert.deepEqual(routingNames(createRouter(cfg, session)), [...basicTools, "load_tools"]);
  assert.deepEqual(routingNames(createRouter(routerConfig, {})), [...basicTools, "load_tools"]);
});
for (const mode of ["search", "groups", "hybrid"])
  test("Router adds schemas on the next model turn: " + mode, async (t) => {
    const cfg = { ...routerConfig, routerMode: mode, routerShow: false };
    const events = [];
    const requests = [];
    const helper = mode === "search" ? "search_tools" : "load_tools";
    const args = mode === "search" ? { query: "read_js_howto" } : { groups: ["development"] };
    t.mock.method(globalThis, "fetch", async (_, options) => {
      requests.push(JSON.parse(options.body));
      const i = requests.length;
      return Response.json({
        choices: [
          {
            message:
              i === 3
                ? { content: "ok" }
                : {
                    role: "assistant",
                    content: "step " + i,
                    tool_calls: [
                      {
                        id: "a" + i,
                        type: "function",
                        function: {
                          name: i === 1 ? helper : "read_js_howto",
                          arguments: JSON.stringify(i === 1 ? args : {}),
                        },
                      },
                    ],
                  },
          },
        ],
      });
    });
    const session = { entries: [{ role: "user", content: "hello" }] };
    await runAgent({
      cfg,
      session,
      signal: AbortSignal.timeout(2000),
      approve: () => assert.fail(),
      status() {},
      log(name) { events.push(name); },
      delta(text) { events.push(text); },
      finishReply() { events.push("end"); },
    });
    assert.deepEqual(events, ["step 1", "end", "step 2", "end", "read_js_howto", "ok"]);
    assert.equal(requests.length, 3);
    assert.deepEqual(
      requests[0].tools.map((t) => t.function.name),
      [...basicTools, helper],
    );
    assert.ok(requests[1].tools.some((t) => t.function.name === "read_js_howto"));
    assert.equal(requests[1].messages.at(-1).tool_call_id, "a1");
    assert.equal(requests[2].messages.at(-1).tool_call_id, "a2");
    assert.deepEqual(requests[1].tools, requests[2].tools);
    assert.ok(session.routing.names.includes("read_js_howto"));
  });
test("WebGPU preserves the system prefix across router additions and enforces current permissions", () => {
  for (const routerMode of ["hybrid", "groups", "search"]) {
    const cfg = { ...routerConfig, provider: "browser", routerMode };
    const session = {};
    const router = createRouter(cfg, session);
    const system = instructions(cfg, router);
    const first = router.functions;
    assert.doesNotMatch(system, /open_tab|draft_js_tool/);
    assert.ok(!routingNames(router).includes("open_tab"));
    router.resolve(routerMode === "search" ? { query: "open_tab" } : { groups: ["navigation"] });
    assert.ok(routingNames(router).includes("open_tab"));
    assert.deepEqual(router.functions.slice(0, first.length), first);
    assert.equal(instructions(cfg, router), system);
    router.remember();
    assert.equal(instructions(cfg, createRouter(cfg, session)), system);
    const restricted = { ...cfg, role: "chat" };
    const chat = createRouter(restricted, session);
    assert.ok(!routingNames(chat).includes("open_tab"));
    assert.doesNotMatch(instructions(restricted, chat), /Before interacting with controls/);
  }
});

test("Router preserves schema order across calls and a restored session", () => {
  const cfg = { ...routerConfig, routerMode: "groups" };
  const session = {};
  const r = createRouter(cfg, session);
  r.resolve({ groups: ["navigation"] });
  const first = routingNames(r);
  r.resolve({ groups: ["smartlab"] });
  assert.deepEqual(routingNames(r).slice(0, first.length), first);
  r.remember();
  assert.deepEqual(routingNames(createRouter(cfg, session)), routingNames(r));
});
test("A router call cannot execute an action from the same unadvertised batch", async (t) => {
  let count = 0;
  t.mock.method(globalThis, "fetch", async (_, options) => {
    if (count++ === 0)
      return Response.json({
        choices: [
          {
            message: {
              role: "assistant",
              tool_calls: [
                {
                  id: "a",
                  type: "function",
                  function: { name: "load_tools", arguments: '{"groups":["javascript"]}' },
                },
                {
                  id: "b",
                  type: "function",
                  function: { name: "run_javascript", arguments: '{"code":"return 1"}' },
                },
              ],
            },
          },
        ],
      });
    const body = JSON.parse(options.body);
    assert.match(body.messages.at(-1).content, /not loaded/);
    assert.ok(body.tools.some((t) => t.function.name === "run_javascript"));
    return Response.json({ choices: [{ message: { content: "ok" } }] });
  });
  const session = { entries: [{ role: "user", content: "hello" }] };
  let approvals = 0;
  await runAgent({
    cfg: { ...routerConfig, routerRemember: false },
    session,
    signal: AbortSignal.timeout(2000),
    approve: () => approvals++,
    status() {},
    log() {},
    delta() {},
  });
  assert.equal(approvals, 0);
  assert.equal(session.routing, undefined);
});

import { contextualPrompt, personalContext, validateItem } from "../lib/ai/personal.js";
import { mentionAt } from "../components/mentions.js";

test("memory is endpoint-specific, temporary chats ignore it and skills require selection", () => {
  const cfg = { base: "http://localhost:8080/v1/" };
  const note = {
    kind: "memory",
    scope: "http://localhost:8080/v1",
    id: "one",
    title: "Language",
    text: "Spanish",
    enabled: true,
  };
  const skill = { kind: "skill", id: "two", title: "Report", text: "Format a report", enabled: true };
  const items = [note, skill, { ...note, id: "three", title: "Other", enabled: false, text: "Disabled" }];
  assert.deepEqual(personalContext(items, cfg, {}, ["two"]), { memory: [note], skills: [skill] });
  for (const other of [{ provider: "browser" }, { base: "http://localhost:8080/v2" }])
    assert.equal(contextualPrompt("hi", personalContext(items, other, {})), "hi");
  assert.equal(contextualPrompt("hi", personalContext(items, cfg, { temporary: true })), "hi");
  assert.throws(() => validateItem({ ...note, id: "duplicate" }, items));
  assert.throws(() => validateItem({ ...note, text: "z".repeat(1501) }, items));
  assert.throws(() => validateItem({ ...skill, text: " " }, items));
  assert.doesNotThrow(() => validateItem({ ...note, text: "English" }, items));
});

test("mentions at the caret exclude email addresses and direct commands", () => {
  assert.deepEqual(mentionAt("Compare @MoEx now", 13), { start: 8, end: 13, filter: "moex" });
  for (const text of ["x@example", "/js @tab", "https://u@host", "word @tab "])
    assert.equal(mentionAt(text, text.length), null);
});

import { personalSettings, personalDefaults } from "../lib/ai/personal-settings.js";
import { memoryTool, withBuiltins } from "../lib/ai/personal.js";
import { importLibrary } from "../lib/browser/settings-file.js";

test("personal limits, shared notebook and agent eligibility", () => {
  const cfg = { ...personalDefaults, base: "https://model.example", role: "agent", memoryTotal: 150 };
  const note = {
    kind: "memory",
    enabled: true,
    title: "One",
    text: "X".repeat(120),
    scope: cfg.base,
    id: "1",
  };
  const two = { ...note, id: "2", title: "Two" };
  const rows = [note, two, { ...note, id: "3", scope: "shared" }];
  assert.deepEqual(personalContext(rows, cfg, {}).memory, [note]);
  assert.deepEqual(personalContext(rows, { ...cfg, memoryShared: true }, {}).memory, [rows[2]]);
  assert.throws(() => validateItem(two, [note], cfg));
  for (const field of [{ memoryEnabled: false }, { memorySize: 100 }]) {
    assert.deepEqual(personalContext(rows, { ...cfg, ...field }, {}).memory, []);
  }
  assert.equal(memoryTool(cfg, {}, "hello"), undefined);
  assert.ok(memoryTool(cfg, {}, "Запомни мой выбор"));
  assert.ok(memoryTool({ ...cfg, memorySuggest: true }, {}, "I prefer tea"));
  for (const field of [{ memoryEnabled: false }, { role: "chat" }, { memoryAgent: false }])
    assert.equal(memoryTool({ ...cfg, ...field }, {}, "Remember this"), undefined);
  assert.equal(memoryTool(cfg, { temporary: true }, "Remember this"), undefined);
  assert.throws(() => personalSettings({ mentionConfirm: "never" }));
  assert.throws(() => personalSettings({ mentionCount: 13 }));
  assert.throws(() => personalSettings({ skillCount: 0 }));
});
test("manual skills precede automatic matches and respect settings", () => {
  const rows = withBuiltins([]);
  const ids = ["builtin-review", "builtin-compare"];
  const match = (opts) =>
    personalContext(rows, { ...personalDefaults, skillAuto: true, ...opts }, {}, ids, "Summarize").skills.map(
      (r) => r.id,
    );
  assert.deepEqual(match({}), [...ids, "builtin-summary"]);
  assert.deepEqual(match({ skillCount: 1 }), ids.slice(0, 1));
  assert.deepEqual(match({ skillsEnabled: false }), []);
  assert.deepEqual(match({ skillAuto: false }), ids);
});
test("personal transfer validates sections, disables imported entries and isolates replacements", () => {
  const local = { kind: "memory", id: "old", scope: "shared", title: "One", text: "local", enabled: true };
  const picked = parseSettings(
    settingsFile({
      memory: [{ ...local, text: "new" }],
      skills: [{ ...local, id: "builtin-review" }],
      personal: { memorySize: 500 },
    }),
  );
  assert.equal(picked.personal.memorySize, 500);
  const merged = importLibrary([local], picked, false);
  assert.equal(merged[0], local);
  assert.equal(merged[1].enabled, false);
  assert.equal(merged[1].id, "builtin-review");
  const replaced = importLibrary(merged, { memory: picked.memory }, true);
  assert.equal(replaced[0], merged[1]);
  assert.equal(replaced[1].enabled, false);
  assert.equal(replaced[1].text, "new");
  assert.throws(() => parseSettings(settingsFile({ memory: [{ ...local, scope: "javascript:foo" }] })));
  assert.throws(() => parseSettings(settingsFile({ skills: [{ ...local, text: "x".repeat(48001) }] })));
});

import { catalog, mcpSchemas } from "../lib/tools/mcp.js";
import { endpoint, client } from "../lib/tools/mcp-http.js";

test("MCP isolates tool names, role, router and refreshed schemas", () => {
  const spec = {
    name: "do.work",
    description: "work",
    inputSchema: {
      type: "object",
      properties: { values: { type: "array" } },
      required: ["values"],
      additionalProperties: false,
    },
  };
  const list = [spec, { ...spec, name: "do_work" }, { ...spec, name: "x".repeat(90) }];
  const initial = catalog("one", list);
  assert.ok(initial.every((t) => !t.enabled && t.alias.length <= 64));
  assert.equal(new Set(initial.map((t) => t.alias)).size, 3);
  const tools = initial.map((t) => ({ ...t, enabled: true }));
  const cfg = { ...routerConfig, mcpServers: [{ id: "one", revision: "abc", enabled: true, tools }] };
  assert.equal(mcpSchemas({ ...cfg, role: "chat" }).length, 0);
  assert.equal(mcpSchemas({ ...cfg, mcpServers: [{ ...cfg.mcpServers[0], enabled: false }] }).length, 0);
  const schemas = mcpSchemas(cfg);
  assert.deepEqual(validate(schemas, tools[0].alias, '{"values":[1,2]}'), { values: [1, 2] });
  assert.throws(() => validate(schemas, tools[0].alias, '{"extra":true}'));
  assert.equal(
    routingNames(createRouter(cfg, {}, "call MCP do.work")).filter((n) => n.startsWith("mcp-")).length,
    1,
  );
  const router = createRouter(cfg, {});
  assert.equal(router.resolve({ groups: ["mcp"] }).enabled.length, 3);
  assert.equal(
    createRouter({ ...cfg, routerMode: "search" }, {}).resolve({ query: tools[1].alias }).enabled[0],
    tools[1].alias,
  );
  assert.equal(catalog("one", [{ ...spec, description: "changed" }], tools)[0].enabled, false);
  assert.equal(catalog("one", [spec], tools)[0].enabled, true);
  assert.notEqual(catalog("two", [spec])[0].alias, tools[0].alias);
  assert.notEqual(toolSignature(cfg), toolSignature(routerConfig));
});
test("MCP only accepts clean HTTP endpoints and preserves trailing slashes", () => {
  assert.equal(endpoint("http://localhost:9000/mcp/"), "http://localhost:9000/mcp/");
  for (const raw of [
    "file:///tmp/one",
    "https://u:p@localhost/mcp",
    "https://host/mcp?token=secret",
    "ftp://host/mcp",
    "https://host/#x",
  ])
    assert.throws(() => endpoint(raw));
});
test("MCP rejects mismatched responses and unsupported protocol versions", async (t) => {
  let reply;
  t.mock.method(globalThis, "fetch", async () => Response.json(reply));
  for (const response of [
    { jsonrpc: "2.0", id: 2, result: {} },
    { jsonrpc: "2.0", id: 1, result: { protocolVersion: "unsupported" } },
    { jsonrpc: "2.0", id: 1, error: { code: -1, message: "unavailable" } },
  ]) {
    reply = response;
    await assert.rejects(client("http://localhost/mcp").list(AbortSignal.timeout(1000)), /MCP/);
  }
});

test("MCP stateless JSON responses, tool errors, body limit and no automatic replay", async (t) => {
  const requests = [];
  t.mock.method(globalThis, "fetch", async (url, options) => {
    const request = JSON.parse(options.body);
    requests.push(request);
    assert.equal(options.credentials, "omit");
    assert.equal(options.redirect, "error");
    const result = (value) => Response.json({ jsonrpc: "2.0", id: request.id, result: value });
    if (request.method === "initialize")
      return result({ protocolVersion: "2025-11-25", capabilities: { tools: {} } });
    if (request.method === "notifications/initialized") return new Response(null, { status: 202 });
    if (request.params.name === "huge")
      return result({ content: [{ type: "text", text: "x".repeat(2 * 1024 * 1024) }] });
    if (request.params.name === "expired") return new Response(null, { status: 404 });
    return result({
      isError: true,
      content: [
        { type: "text", text: "denied" },
        { type: "image", data: "private" },
      ],
    });
  });
  const c = client("http://localhost:9000/mcp");
  const signal = AbortSignal.timeout(2000);
  assert.deepEqual(await c.call("demo", {}, signal), { isError: true, text: "denied\n[MCP: image omitted]" });
  await assert.rejects(c.call("huge", {}, signal), /2 MiB/);
  await assert.rejects(c.call("expired", {}, signal), /404/);
  assert.equal(requests.filter((r) => r.params?.name === "expired").length, 1);
});

import { codeFromCallback, login } from "../lib/tools/mcp-oauth.js";
test("MCP OAuth validates the callback, issuer, state and unique code", () => {
  const redirect = "https://ext.chromiumapp.org/",
    issuer = "https://auth.example";
  const check = (url) => codeFromCallback(url, redirect, "state", issuer, true);
  const ok = redirect + "?code=example&state=state&iss=" + encodeURIComponent(issuer);
  assert.equal(check(ok), "example");
  for (const bad of [
    ok.replace("ext.", "other."),
    ok.replace("/?", "/wrong?"),
    ok.replace("=state", "=oops"),
    ok + "&code=b",
    ok + "&state=state",
    ok + "&error=denied",
    ok.replace("auth.", "other."),
    ok.split("&iss")[0],
    ok + "#code=other",
  ])
    assert.throws(() => check(bad));
});
test("MCP OAuth rejects plain HTTP outside loopback and issuers without S256", async (t) => {
  const signal = AbortSignal.timeout(2000);
  const issuer = "https://auth.example";
  const settings = { issuer, clientId: "test" };
  await assert.rejects(login("http://server.example/mcp", settings, signal), /HTTPS/);
  const before = globalThis.chrome;
  globalThis.chrome = { permissions: { request: async () => true } };
  try {
    const metadata = {
      issuer,
      authorization_endpoint: issuer + "/authorize",
      token_endpoint: issuer + "/token",
      code_challenge_methods_supported: ["plain"],
    };
    t.mock.method(globalThis, "fetch", async () => Response.json(metadata));
    await assert.rejects(login("https://server.example/mcp", settings, signal), /S256/);
    metadata.code_challenge_methods_supported = ["S256"];
    metadata.issuer = "https://other.example";
    await assert.rejects(login("https://server.example/mcp", settings, signal), /issuer mismatch/);
    metadata.issuer = issuer;
    metadata.token_endpoint = "https://other.example/token";
    await assert.rejects(login("https://server.example/mcp", settings, signal), /origin/);
  } finally {
    if (before === undefined) delete globalThis.chrome;
    else globalThis.chrome = before;
  }
});

import { parseCommand } from "../components/commands.js";
test("Python is opt-in and limited to the Agent and Developer roles", async () => {
  const cfg = { ...defaults, pythonEnabled: true };
  const hasPython = (cfg) => activeTools(cfg).some((t) => t.function.name === "run_python");
  assert.equal(hasPython(defaults), false);
  assert.ok(hasPython(cfg));
  assert.ok(hasPython({ ...cfg, role: "developer" }));
  for (const role of ["chat", "research", "editor"]) assert.equal(hasPython({ ...cfg, role }), false);
  assert.equal(parseCommand("/python print(42)").tool, "run_python");
  assert.deepEqual(validate(activeTools(cfg), "run_python", '{"code":"print(42)"}'), { code: "print(42)" });
  for (const code of [" ", "a".repeat(16001)])
    assert.throws(() => validate(activeTools(cfg), "run_python", JSON.stringify({ code })));
  assert.throws(() => validateDraft({ ...jsHowto(defaults).example, name: "run_python" }, tools));
  assert.ok(routingNames(createRouter(cfg, {}, "Построй график в pandas")).includes("run_python"));
  assert.ok(!routingNames(createRouter(cfg, {}, "Hello")).includes("run_python"));
  const runner = toolRunner({ prompt: "hi", cfg: defaults, signal: new AbortController().signal });
  await assert.rejects(runner.run("run_python", { code: "42" }), /disabled/);
});

import { nextRun, taskFields } from "../lib/browser/schedule.js";

test("scheduler skips missed intervals and keeps the original cadence", () => {
  const start = new Date(2026, 11, 25, 9, 15).getTime(); // Friday
  const fields = { title: "Test", kind: "reminder", prompt: "Check", repeat: "interval", minutes: 15, start };
  const now = start + 47 * 60000;
  assert.equal(taskFields(fields, now).next, start + 60 * 60000);
  assert.equal(nextRun(fields, start), start + 15 * 60000);
  assert.equal(nextRun({ ...fields, repeat: "once" }, now), null);
  assert.throws(() => taskFields({ ...fields, repeat: "once" }, now), /date/);
  assert.throws(() => taskFields({ ...fields, minutes: 0 }, now), /interval/);
  assert.throws(() => taskFields({ ...fields, prompt: " " }, now), /invalid/);
});

test("calendar tasks retain local times, skip weekends and advance across clock changes", () => {
  const local = (day, hour = 9) => new Date(2026, 2, day, hour, 15).getTime();
  const task = { title: "Test", kind: "ai", prompt: "Ask", repeat: "weekdays", start: local(6) };
  assert.equal(nextRun(task, local(6)), local(9));
  assert.equal(nextRun(task, local(9, 7)), local(9));
  assert.equal(nextRun({ ...task, repeat: "weekly" }, local(13)), local(20));
  assert.equal(nextRun({ ...task, repeat: "daily" }, local(7)), local(8));
  assert.equal(taskFields({ ...task, start: local(7) }, local(6)).next, local(9));
});

import { normalizeText, difference } from "../lib/browser/monitor-text.js";

test("monitor compares normalized text and keeps excerpts bounded", () => {
  assert.equal(normalizeText("  Price\t 10  \n\n  USD "), "Price 10\nUSD");
  assert.throws(() => normalizeText("    "), /watchEmpty/);
  assert.throws(() => normalizeText("a".repeat(200001)), /watchLarge/);
  assert.equal(difference("One\ntwo", "One two"), null);
  const delta = difference("Price 10 USD", "Price 25 USD");
  assert.deepEqual([delta.prefix, delta.before, delta.after, delta.suffix], ["Price ", "10", "25", " USD"]);
  assert.equal(difference("ab", "aXb").after, "X");
  assert.equal(difference("aXb", "ab").before, "X");
  const large = difference("X".repeat(10000), "Y".repeat(10000));
  assert.ok(large.shortened && large.after.length < 2500);
});

test("page watches use scheduler intervals without an AI prompt", () => {
  const watch = taskFields({kind:"watch", title:"Price", start:1000, repeat:"interval", minutes:5}, 0);
  assert.equal(watch.next, 1000);
  assert.equal(nextRun(watch, 1000), 301000);
  assert.equal(watch.prompt, "");
});

test("WebGPU batches thoughts and text and assembles tool calls before execution", async () => {
  const { generate } = await import("../lib/wllama/generation.js");
  const { browserProfile, miniId } = await import("../lib/wllama/minicpm-model.js");
  assert.equal(browserProfile(miniId).miniStreamSeconds, 3);
  for (const n of [0, 1, 3, 5])
    assert.equal(browserProfile(miniId, { miniStreamSeconds: String(n) }).miniStreamSeconds, n);
  const batches = [];
  const runtime = {
    async createChatCompletion({ stream, onData }) {
      if (!stream) return { direct: true };
      const send = (delta, finish_reason) => onData({ choices: [{ delta, finish_reason }] });
      send({ reasoning_content: "think" });
      send({ content: "a" });
      send({ content: "b" });
      send({ tool_calls: [{ index: 0, id: "call", function: { name: "test", arguments: "{" } }] });
      send({ tool_calls: [{ index: 0, function: { arguments: "}" } }] }, "tool_calls");
      onData({ usage: { completion_tokens: 5 }, timings: { predicted_n: 5 } });
    },
  };
  const signal = new AbortController().signal;
  const reply = await generate(runtime, {}, 5, batch => batches.push(batch), signal);
  assert.equal(batches.length, 1);
  assert.equal(batches[0].thinking, "think");
  assert.equal(batches[0].content, "ab");
  assert.equal(reply.choices[0].message.tool_calls[0].function.arguments, "{}");
  assert.equal(reply.timings.predicted_n, 5);
  assert.equal(reply.usage.completion_tokens, 5);
  assert.deepEqual(await generate(runtime, {}, 0, null, signal), { direct: true });
  await assert.rejects(generate({ createChatCompletion() {} }, {}, 1, null, signal), /Incomplete/);
});

test("Model timeout allows an active stream longer than the idle limit", async () => {
  const { timedGeneration } = await import("../lib/ai/stream.js");
  const { guardSettings } = await import("../lib/ai/guard.js");
  assert.equal(guardSettings({ modelTimeout: 21600 }).modelTimeout, 21600);
  const result = await timedGeneration(new AbortController().signal, 0.2, async (signal, activity) => {
    for (let i = 0; i < 5; i++) {
      await new Promise(resolve => setTimeout(resolve, 55));
      signal.throwIfAborted();
      activity();
    }
    return "done";
  });
  assert.equal(result, "done");
});

test("WebGPU flushes on the chosen cadence and delivers the final partial batch", async (t) => {
  const { generate } = await import("../lib/wllama/generation.js");
  let time = 0;
  t.mock.method(performance, "now", () => time);
  for (const interval of [1, 3, 5]) {
    const batches = [];
    const engine = {
      async createChatCompletion({ onData }) {
        for (let i = 1; i <= 11; i++) {
          time += 500;
          onData({ choices: [{ delta: { content: "x" }, finish_reason: i === 11 ? "stop" : null }] });
        }
      },
    };
    const result = await generate(engine, {}, interval, part => batches.push(part.content), new AbortController().signal);
    assert.equal(batches.length, Math.ceil(5.5 / interval));
    assert.equal(batches[0].length, interval * 2);
    assert.equal(batches.join(""), result.choices[0].message.content);
  }
});

test("WebGPU reports live timings with existing thought and text batches, then uses final timings", async (t) => {
  const { generate, generationStats } = await import("../lib/wllama/generation.js");
  let time = 0;
  t.mock.method(performance, "now", () => time);
  const batches = [];
  const runtime = {
    async createChatCompletion({ timings_per_token, onData }) {
      assert.equal(timings_per_token, true);
      for (const ms of [100, 3000, 6000, 6500]) {
        time = ms;
        onData({
          choices: [{ delta: ms <= 3000 ? { reasoning_content: "a" } : { content: "bb" },
            finish_reason: ms === 6500 ? "stop" : null }],
          timings: { prompt_n: 25, cache_n: 75, prompt_ms: 100, predicted_per_second: ms / 100 },
        });
      }
    },
  };
  const result = await generate(runtime, {}, 3, batch => batches.push(batch), new AbortController().signal);
  assert.equal(batches.length, 3);
  assert.equal(batches[0].thinking, "aa");
  assert.equal(batches[0].stats.estimatedTokens, true);
  assert.equal(batches[0].stats.output, 1);
  assert.equal(batches[1].stats.output, 2);
  assert.equal(batches[0].stats.pp, 250);
  assert.equal(batches[0].stats.cache, 75);
  assert.equal(batches[0].stats.tg, 30);
  assert.equal(batches[1].stats.tg, 60);
  assert.equal(generationStats(result.timings).tg, 65);
});

test("Local guide tools share bilingual sections, respect settings and provide chat links", async (t) => {
  const { readFile } = await import("node:fs/promises");
  const { guide } = await import("../lib/tools/help.js");
  t.mock.method(globalThis, "fetch", async (url) => {
    assert.equal(url.protocol, "file:");
    return new Response(await readFile(url, "utf8"));
  });
  const cfg = { ...defaults, role: "chat", routerMode: "hybrid" };
  for (const role of Object.keys(roles)) {
    for (const routerMode of ["minimal", "hybrid", "hybridCache", "search", "groups", "auto", "all"]) {
      const available = routingNames(createRouter({ ...cfg, role, routerMode }, {}, "hello"));
      for (const name of basicTools.slice(3)) assert.ok(available.includes(name), role + " " + routerMode + " " + name);
    }
  }
  const names = routingNames(createRouter(cfg, {}, "Как настроить Dude Mumblekin?"));
  assert.ok(names.includes("search_help"));
  assert.ok(!routingNames(createRouter({ ...cfg, enabled: basicTools.slice(0, 3) }, {}, "help")).includes("search_help"));
  const runner = toolRunner({ cfg, prompt: "help", signal: AbortSignal.timeout(2000) });
  const run = (name, args) => runner.run(name, validate(tools, name, JSON.stringify(args)));
  const en = await guide("en"), ru = await guide("ru");
  assert.deepEqual(en.sections.map(s => s.level), ru.sections.map(s => s.level));
  for (const language of ["ru", "en"]) {
    const toc = await run("get_help_contents", { language });
    assert.ok(toc.sections.length > 10);
    const [hit] = await run("search_help", { language, query: "WebGPU", limit: 1 });
    const page = await run("read_help_section", { section: hit.id, page: hit.page });
    assert.match(page.markdown, /WebGPU/i);
    assert.equal(page.link, "#howto-" + hit.id);
    assert.ok(hit.id.startsWith(language + "-"));
  }
  await assert.rejects(run("read_help_section", { section: "en-999" }), /Unknown HowTo/);
  await assert.rejects(guide("../"), /Invalid HowTo/);
});

const cacheCfg = { ...routerConfig, routerMode: "hybridCache" };
test("Hybrid Cache keeps native schemas and system stable across model turns and sessions", async (t) => {
  const requests = [], log = [];
  const call = (id, name, args) => ({ id, type: "function", function: { name, arguments: JSON.stringify(args) } });
  const steps = [
    [call("a", "load_tools", { groups: ["development"] }),
     call("b", "call_tool", { name: "read_js_howto", arguments: {} })],
    [call("c", "call_tool", { name: "read_js_howto", arguments: { bad: 1 } })],
    [call("d", "call_tool", { name: "read_js_howto", arguments: {} })],
    [call("e", "load_tools", { groups: ["development"] })],
  ];
  t.mock.method(globalThis, "fetch", async (_, options) => {
    requests.push(JSON.parse(options.body));
    const calls = steps.shift();
    return Response.json({ choices: [{ message: calls ? { tool_calls: calls } : { content: "ok" } }] });
  });
  const session = { entries: [{ role: "user", content: "Открой сайт" }] };
  const run = () => runAgent({
    cfg: cacheCfg, session, signal: AbortSignal.timeout(2000), status() {}, delta() {},
    approve: () => assert.fail(), log: (name, args, result) => log.push({name, args, result}),
  });
  await run();
  assert.equal(requests.length, 5);
  assert.deepEqual(requests[0].tools.map(t => t.function.name), [...basicTools, "load_tools", "call_tool"]);
  assert.match(requests[0].messages[1].content, /"name":"open_tab"/);
  assert.equal(session.entries[0].content, "Открой сайт");
  const results = requests[4].messages.filter(m => m.role === "tool").map(m => JSON.parse(m.content));
  assert.ok(results[0].tools.find(f => f.name === "read_js_howto").parameters);
  assert.match(results[1].error, /not loaded/);
  assert.match(results[2].error, /Invalid argument/);
  assert.ok(!results[3].error);
  assert.deepEqual(results[4].tools, []);
  assert.equal(log[3].name, "read_js_howto");
  for (let i = 1; i < requests.length; i++) {
    const prev = requests[i - 1].messages;
    assert.deepEqual(requests[i].messages.slice(0, prev.length), prev);
  }
  session.entries.push({role:"assistant", content:"ok"}, {role:"user", content:"продолжай"});
  await run();
  assert.deepEqual(requests[5].messages.slice(0, 2), requests[0].messages);
  assert.deepEqual(requests[5].messages.slice(0, -2), requests[4].messages);
  assert.equal(requests[5].messages.at(-1).content, "продолжай");
  assert.doesNotMatch(requests[5].messages.at(-1).content, /"name":"open_tab"/);
  for (const request of requests) assert.deepEqual(request.tools, requests[0].tools);
});
test("Hybrid Cache rebuilds only authorized definitions after compression and reset", () => {
  const session = {};
  const router = createRouter(cacheCfg, session, "открой сайт");
  const first = router.appendSchemas([], 0, "a");
  router.remember();
  const restored = createRouter(cacheCfg, structuredClone(session));
  assert.equal(restored.appendSchemas([], 2, "a"), first);
  assert.equal(createRouter({ ...cacheCfg, routerRemember: false }, session).loaded.length, 0);
  assert.equal(createRouter({ ...cacheCfg, pageTools: [] }, session).loaded.length, 0);
  assert.equal(createRouter({ ...cacheCfg, role: "chat" }, session).loaded.length, 0);
  assert.equal(instructions(cacheCfg, router), instructions(cacheCfg, createRouter(cacheCfg, {})));
});

test("Hybrid Cache keeps save_memory transient and gated by the current request", async t => {
  const cfg = { ...cacheCfg, memoryEnabled: true, memoryAgent: true, memorySize: 400, memoryTotal: 500 };
  const sent = [], proposed = [];
  t.mock.method(globalThis, "fetch", async (_, options) => {
    sent.push(JSON.parse(options.body));
    const message = sent.length % 2 ? { tool_calls: [{ id: "m", type: "function", function: {
      name: "call_tool", arguments: JSON.stringify({name:"save_memory", arguments:{text:"blue"}}),
    } }] } : {content:"ok"};
    return Response.json({ choices: [{message}] });
  });
  for (const content of ["remember blue", "blue"]) {
    await runAgent({ cfg, session: { entries: [{role:"user", content}] },
      propose(text) { proposed.push(text); return {saved:true}; }, signal: AbortSignal.timeout(2000),
      approve: () => assert.fail(), status() {}, log() {}, delta() {} });
  }
  assert.deepEqual(proposed, ["blue"]);
  assert.match(sent[0].messages.at(-1).content, /save_memory/);
  assert.doesNotMatch(sent[2].messages.at(-1).content, /save_memory/);
  for (const request of sent) assert.deepEqual(request.tools, sent[0].tools);
});

import { modelStats, statsTitle } from "../lib/ai/stats.js";
import { replayTools, clearToolHistory } from "../lib/ai/tool-history.js";
test("Provider statistics distinguish server timing, effective rate, zero and unknown cache", () => {
  const local = modelStats({timings: {
    cache_n:920, prompt_n:80, prompt_ms:4000, predicted_n:25, predicted_ms:2000,
  }}, 6100);
  assert.equal(local.pp,20);
  assert.equal(local.tg,12);
  assert.equal(local.cache,92);
  assert.equal(local.fresh,80);
  const remote = modelStats({usage: {
    prompt_tokens:1000, completion_tokens:100, prompt_tokens_details:{cached_tokens:200},
  }}, 2000);
  assert.equal(remote.cache,20);
  assert.equal(remote.fresh,800);
  assert.equal(remote.pp,null);
  assert.equal(remote.estimated,true);
  assert.equal(remote.tg,50);
  const ds = modelStats({usage:{prompt_cache_hit_tokens:0,prompt_cache_miss_tokens:300}}, 900);
  assert.equal(ds.cache,0);
  const unknown = modelStats({usage:{prompt_tokens:100}}, 30);
  assert.equal(unknown.cache,null);
  assert.equal(unknown.fresh,null);
  assert.equal(unknown.tg,null);
  assert.equal(modelStats({}, 0).tg,null);
  assert.match(statsTitle([local,local],"en"), /Step 2[\s\S]*Total · pp 8 s · tg 4 s/);
  assert.match(statsTitle([local,remote],"ru"), /Шаг 2[\s\S]*Всего · pp — · tg —/);
});
test("SSE timings survive separate usage chunks and match non-streaming metrics", async () => {
  const records = [
    {choices:[{delta:{content:"ok"},finish_reason:"stop"}],timings:{prompt_n:25,cache_n:75,prompt_ms:500}},
    {choices:[],usage:{completion_tokens:10},timings:{predicted_ms:300,predicted_n:10}},
  ];
  const body = new Response(records.map(r=>"data: "+JSON.stringify(r)+"\n\n").join("")+"data: [DONE]\n\n").body;
  const stats = modelStats(await readModelStream(body,false), 900);
  assert.equal(stats.pp,50);
  assert.equal(stats.tg,30);
  assert.equal(stats.cache,75);
  assert.equal(stats.estimated,false);
});
test("Tool replay is volatile, bounded, and isolated by endpoint, model, tools and reset", () => {
  const entry = {role:"user",content:"hello"}, session = {entries:[entry], routing:{}};
  const restore = (cfg=cacheCfg, available=5000) => replayTools(session,cfg,[entry],available).restore([entry]);
  const steps = [{role:"assistant",tool_calls:[],reasoning_content:"hidden"}, {role:"tool",content:"sensitive"}];
  replayTools(session,cacheCfg,[entry],5000).save(entry,steps,[],[]);
  assert.equal(restore().length,3);
  assert.doesNotMatch(JSON.stringify(restore()),/hidden/);
  assert.doesNotMatch(JSON.stringify(session),/sensitive/);
  for (const change of [{base:"https://other.example"},{model:"another"},{enabled:[]},{role:"chat"}])
    assert.equal(restore({...cacheCfg,...change}).length,1);
  assert.equal(restore(cacheCfg,1).length,1);
  const old = session.routing;
  delete session.routing;
  assert.equal(restore().length,1);
  session.routing = old;
  clearToolHistory(session);
  assert.equal(restore().length,1);
});

test("SSE estimates reasoning and answer speed until server metrics arrive", async () => {
  const { streamMeter } = await import("../lib/ai/stats.js");
  const rows = [];
  let now = 0;
  const meter = streamMeter(0, (stats, live) => {
    assert.equal(live, true);
    rows.push(stats);
  }, () => now);
  const records = [
    {choices:[{delta:{reasoning_content:"abc"}}]},
    {choices:[{delta:{reasoning_content:"def"}}]},
    {choices:[{delta:{content:"ghi"}}]},
    {choices:[{delta:{content:"jklmnopqr"}, finish_reason:"stop"}]},
    {choices:[],timings:{prompt_n:50,cache_n:50,prompt_ms:500,predicted_ms:500,predicted_n:11}},
  ];
  const body = new Response(records.map(r=>"data: "+JSON.stringify(r)+"\n\n").join("")+"data: [DONE]\n\n").body;
  const data = await readModelStream(body,false, undefined, undefined, (...args) => {
    now += 1500;
    meter.sample(...args);
  });
  assert.deepEqual(rows.map(r => r.output), [2,6]);
  assert.ok(rows.every(r => r.estimatedTokens && r.pp == null && r.cache == null));
  assert.equal(meter.result({}, 7500).estimatedTokens, true);
  const final = meter.result(data, 7500);
  assert.deepEqual([final.pp, final.tg, final.cache, final.estimated], [100, 20, 50, false]);
});

test("optional web limits use saved defaults, accept integer strings and respect schema bounds", () => {
  for (const [name, base, max] of [
    ["web_search", { query: "SBER" }, 10],
    ["web_fetch", { url: "https://example.org" }, 12000],
  ]) {
    const parse = limit => validate(tools, name, JSON.stringify({ ...base, limit }));
    assert.deepEqual(parse(null), base);
    assert.deepEqual(parse(undefined), base);
    assert.equal(parse(" 5 ").limit, 5);
    assert.equal(parse(0).limit, 1);
    assert.equal(parse(max + 1).limit, max);
    assert.equal(parse("99999").limit, max);
    for (const invalid of ["", "5abc", true, 1.5, ["5"]]) assert.throws(() => parse(invalid), /Invalid argument/);
  }
  assert.throws(() => validate(tools, "web_fetch", '{"url":"https://example.org","offset":"1"}'));
});

test("Qwen4 WebGPU uses the model card sampling parameters with and without thinking", async () => {
  const { miniRequest } = await import("../lib/wllama/minicpm-model.js");
  const model = "Qwen4-35B-A3B-GSQ-RCO-IQ2_S-PLE_Q2_MSE";
  for (const tools of [undefined, [{}]]) {
    for (const thinking of [true, false]) {
      const body = miniRequest({ messages: [], tools, max_tokens: 65536, miniBudget: 8192 }, model, false, thinking);
      assert.deepEqual(
        [body.temperature, body.top_p, body.top_k, body.min_p, body.presence_penalty, body.repeat_penalty],
        thinking ? [1, 0.95, 20, 0, 0, 1] : [0.7, 0.8, 20, 0, 1.5, 1],
      );
      assert.equal(body.reasoning_budget_tokens, thinking ? 8192 : undefined);
      assert.equal(body.max_tokens, 65536);
    }
  }
});

test("Qwen4 reasoning levels select the template effort and matching sampling mode", async () => {
  const { browserModels, browserProfile, miniRequest } = await import("../lib/wllama/minicpm-model.js");
  for (const id of qwenVariants) {
    assert.deepEqual(browserModels[id].efforts, ["off", "low", "high", "xhigh"]);
    assert.equal(browserProfile(id).miniEffort, "high");
    assert.equal(browserProfile(id).miniMaxTokens, 32768);
    assert.equal(browserProfile(id, { miniThinking: false }).miniMaxTokens, 32768);
    assert.equal(browserProfile(id, { miniThinking: false }).miniEffort, "off");
    for (const level of browserModels[id].efforts) {
      const p = browserProfile(id, { miniEffort: level });
      const req = miniRequest({ messages: [], max_tokens: p.miniMaxTokens, miniBudget: p.miniBudget },
        id, false, p.miniThinking, p.miniEffort, p.miniPreserve);
      assert.equal(req.chat_template_kwargs.reasoning_effort, level);
      assert.equal(req.chat_template_kwargs.enable_thinking, level !== "off");
      assert.equal(req.temperature, level === "off" ? 0.7 : 1);
      assert.equal(req.reasoning_budget_tokens, level === "off" ? undefined : 8192);
    }
  }
});

test("Qwen4 GGUF always loads PLE, only adds BF16 for Vision and supports 256k on the default card", async () => {
  const { browserProfile, browserWeights, browserKVCache, kvCacheMiB } = await import("../lib/wllama/minicpm-model.js");
  const id = "Qwen4-35B-A3B-GSQ-RCO-IQ2_S-PLE_Q2_MSE";
  const [main, ple, projector] = browserWeights(id, true);
  assert.deepEqual(browserWeights(id, false), [main, ple]);
  assert.ok(main.url.endsWith("/Q2-MSE/" + id + "-00001-of-00002.gguf"));
  assert.equal(main.size, 13386391840);
  assert.ok(ple.url.endsWith("/" + id + "-00002-of-00002.gguf"));
  assert.equal(ple.size, 5760129216);
  assert.equal(browserProfile(id).miniPreserve, "full");
  const q1 = "Qwen4-35B-A3B-GSQ-RCO-IQ2_S-PLE_Q1";
  const [first, second] = browserWeights(q1, false);
  assert.ok(first.url.endsWith("/Q1_0/" + q1 + "-00001-of-00002.gguf"));
  assert.ok(second.url.endsWith("/" + q1 + "-00002-of-00002.gguf"));
  assert.equal(second.size, 2880064704);
  assert.equal(first.threads, 6);
  assert.equal(browserProfile(q1).miniPreserve, "full");
  assert.ok(projector.url.endsWith("/mmproj-Qwen4-35B-A3B-BF16.gguf"));
  assert.equal(browserKVCache(id, "auto"), "q8_0");
  for (const miniContextK of [128, 256]) assert.equal(browserProfile(id, {miniContextK}).miniContextK, miniContextK);
  assert.equal(browserProfile(id, {miniContextK:512}).miniContextK, 128);
  const defaults = browserProfile(id);
  assert.equal(defaults.miniBudget, 8192);
  assert.equal(defaults.miniMaxTokens, 32768);
  const previous = { miniContextK: 64, miniBudget: 0, miniOutputOverride: 0, miniMaxTokens: 16384 };
  assert.deepEqual(browserProfile(id, previous), defaults);
  const small = browserProfile(id, { ...defaults, miniContextK: 64, miniBudget: 0 });
  assert.equal(small.miniMaxTokens, 32768);
  assert.deepEqual(browserProfile(id, small), small);
  const manual = browserProfile(id, { ...previous, miniOutputOverride: 4096, miniBudget: 1024 });
  assert.equal(manual.miniMaxTokens, 4096);
  assert.equal(manual.miniBudget, 1024);
  assert.deepEqual(["f16","q8_0","q4_0"].map(k => kvCacheMiB(id, 256, k)), [7040,3740,1980]);
});

test("WebGPU preserves reasoning only within the selected scope and model", async () => {
  const { browserProfile, miniRequest, rememberReasoning, withReasoning, miniId } = await import("../lib/wllama/minicpm-model.js");
  const model = "gemma-4-E4B-it-Q4_K_M";
  assert.equal(browserProfile(model).miniPreserve, "tools");
  assert.equal(browserProfile(miniId).miniPreserve, "full");
  for (const miniPreserve of ["off", "full"])
    assert.equal(browserProfile(miniId, { miniPreserve }).miniPreserve, miniPreserve);
  assert.equal(browserProfile(model, { miniPreserve: "invalid" }).miniPreserve, "tools");
  assert.equal(browserProfile(model, { miniPreserve: "off" }).miniPreserve, "off");
  const reply = { role: "assistant", content: "previous answer" };
  rememberReasoning(reply, model, "earlier");
  assert.equal(withReasoning([reply], miniId, 100)[0].reasoning_content, undefined);
  assert.equal(withReasoning([reply], model, 2)[0].reasoning_content, undefined);
  assert.equal(withReasoning([structuredClone(reply)], model, 100)[0].reasoning_content, undefined);
  const messages = [
    ...withReasoning([reply], model, 100),
    { role: "user", content: "quote", reasoning_content: "untrusted" },
    { role: "assistant", content: "", reasoning_content: "current", tool_calls: [{ id: "1" }] },
    { role: "tool", content: "data", tool_call_id: "1", reasoning_content: "untrusted" },
  ];
  const run = (mode, thinking = true) => miniRequest({ messages }, model, false, thinking, undefined, mode);
  const fields = request => request.messages.map(m => m.reasoning_content ?? "");
  const inkling = "Inkling-2-Mini-GSQ-RCO-IQ2_S";
  assert.equal(browserProfile(inkling).miniPreserve, "full");
  assert.deepEqual(fields(miniRequest({ messages }, inkling)), ["earlier", "", "current", ""]);
  assert.deepEqual(fields(miniRequest({ messages }, inkling, false, false)), ["", "", "", ""]);
  for (const miniPreserve of ["off", "tools"])
    assert.equal(browserProfile(inkling, { miniPreserve }).miniPreserve, miniPreserve);
  {
    const id = miniId;
    assert.equal(browserProfile(id).miniPreserve, "full");
    assert.equal(browserProfile(id).miniThinking, true);
    assert.equal(browserProfile(id, { miniThinking: false }).miniThinking, false);
    assert.equal(browserProfile(id, { miniPreserve: "tools" }).miniPreserve, "tools");
    const request = miniRequest({ messages }, id);

    assert.deepEqual([request.repeat_penalty, request.presence_penalty], [1.10, 0.3]);
    const off = miniRequest({ messages }, id, false, false);
    assert.deepEqual([off.repeat_penalty, off.presence_penalty], [1, 1.5]);
    const custom = miniRequest({ messages, overrides: { repeat_penalty: 1.05, presence_penalty: 0 } }, id);
    assert.deepEqual([custom.repeat_penalty, custom.presence_penalty], [1.05, 0]);
    assert.equal(request.chat_template_kwargs.enable_thinking, true);
    assert.equal(request.chat_template_kwargs.preserve_thinking, true);
    assert.deepEqual(fields(request), ["earlier", "", "current", ""]);
  }
  assert.deepEqual(fields(run()), ["", "", "current", ""]);
  assert.equal(run().chat_template_kwargs.preserve_thinking, true);
  const screenshot = { role: "user", content: [{ type: "image_url", image_url: { url: "data:image/png;base64,YQ==" } }] };
  const vision = miniRequest({ messages: [...messages, screenshot] }, model, true, true);
  assert.equal(vision.messages[2].reasoning_content, "current");
  const next = miniRequest({ messages: [...messages, {role: "user", content: "next"}] }, model, false, true);
  assert.equal(next.messages[2].reasoning_content, undefined);
  assert.deepEqual(fields(run("full")), ["earlier", "", "current", ""]);
  assert.deepEqual(fields(run("off")), ["", "", "", ""]);
  assert.deepEqual(fields(run("full", false)), ["", "", "", ""]);
  assert.deepEqual(fields(miniRequest({ messages }, miniId, false, true, undefined, "tools")), ["", "", "current", ""]);
  assert.equal(reply.reasoning_content, undefined);
});

test("WebGPU Full reuses the active reply on the next turn only for the same model", async t => {
  const { prepare, selectFile, unload } = await import("../lib/wllama/client.js");
  const { browserProfile } = await import("../lib/wllama/minicpm-model.js");
  const model = "Qwen4-35B-A3B-GSQ-RCO-IQ2_S-PLE_Q2_MSE";
  const profile = browserProfile(model, { miniPreserve: "full", miniSource: "file", miniVision: false });
  const cfg = { ...defaults, provider: "browser", model, profile, context: 65536, max_tokens: 8192, enabled: [] };
  const jobs = [];
  class MockWorker {
    terminate() {}
    postMessage(job) {
      const result = job.type === "load" ? { backend: "WebGPU" } : {
        choices: [{ message: { role: "assistant", content: "ok", reasoning_content: "test note" } }],
      };
      if (job.type === "chat") jobs.push(structuredClone(job));
      queueMicrotask(() => this.onmessage({ data: { id: job.id, result } }));
    }
  }
  for (const [obj, name, value] of [[globalThis, "Worker", MockWorker], [globalThis, "isSecureContext", true],
      [navigator, "gpu", { requestAdapter: async () => ({ features: new Set(["shader-f16"]) }) }]]) {
    const original = Object.getOwnPropertyDescriptor(obj, name);
    Object.defineProperty(obj, name, { value, configurable: true });
    t.after(() => original ? Object.defineProperty(obj, name, original) : delete obj[name]);
  }
  selectFile(model, {}, null, {});
  t.after(() => { unload(); selectFile(model, null); });
  await prepare(cfg, AbortSignal.timeout(2000), () => {});
  const session = { entries: [] };
  for (const mode of ["full", "full", "tools"]) {
    cfg.profile.miniPreserve = mode;
    session.entries.push({role: "user", content: "question " + session.entries.length});
    await runAgent({ cfg, session, signal: AbortSignal.timeout(2000), status() {},
      delta: content => session.entries.push({ role: "assistant", content }) });
  }
  assert.equal(jobs[1].preserve, "full");
  assert.equal(jobs[1].body.messages.at(-2).reasoning_content, "test note");
  assert.ok(jobs[2].body.messages.every(m => !m.reasoning_content));
  assert.ok(!JSON.stringify(session).includes("test note"));
});

test("Inkling IQ2_S defaults to 128K with 512 batches, quantized KV and an optional BF16 projector", async () => {
  const { browserModels, browserProfile, browserWeights, browserKVCache, kvCacheMiB, miniRequest } =
    await import("../lib/wllama/minicpm-model.js");
  const id = "Inkling-2-Mini-GSQ-RCO-IQ2_S";
  const sample = miniRequest({ messages: [] }, id);
  assert.deepEqual(
    [sample.temperature, sample.top_p, sample.top_k, sample.min_p, sample.repeat_penalty, sample.presence_penalty],
    [1, 0.95, 0, 0.02, 1.05, 0.1],
  );
  const custom = miniRequest({ messages: [], overrides: { min_p: 0, repeat_penalty: 1 } }, id);
  assert.deepEqual([custom.min_p, custom.repeat_penalty, custom.presence_penalty], [0, 1, 0.1]);
  const entry = browserModels[id];
  assert.deepEqual([entry.batch, entry.ubatch], [512, 512]);
  assert.equal(browserKVCache(id, "auto"), "q8_0");
  assert.equal(kvCacheMiB(id, 32), 671.5);
  assert.equal(browserProfile(id).miniContextK, 128);
  assert.equal(browserProfile(id).miniPreserve, "full");
  const messages = [
    { role: "assistant", content: "42", reasoning_content: "test history" },
    { role: "user", content: "Continue" },
  ];
  assert.equal(miniRequest({ messages }, id).messages[0].reasoning_content, "test history");
  for (const mode of ["tools", "off"]) {
    assert.equal(browserProfile(id, { miniPreserve: mode }).miniPreserve, mode);
    assert.equal(miniRequest({ messages }, id, false, true, "high", mode).messages[0].reasoning_content, undefined);
  }
  assert.equal(browserProfile(id, { miniContextK: 64 }).miniContextK, 64);
  assert.equal(kvCacheMiB(id, 64), 1215.5);
  assert.equal(kvCacheMiB(id, 128), 2303.5);
  assert.equal(browserProfile(id, { miniContextK: 16 }).miniContextK, 16);
  assert.equal(browserProfile(id).miniVision, false);
  assert.equal(miniRequest({ messages: [] }, id).chat_template_kwargs.reasoning_effort, "high");
  assert.deepEqual(browserWeights(id, false), [entry]);
  const [file, projector] = browserWeights(id, true);
  assert.ok(file.url.endsWith("/" + id + ".gguf"));
  assert.ok(projector.url.endsWith("/mmproj-Inkling-2-Mini-BF16.gguf"));
  assert.deepEqual([file.size, projector.size], [8975863424, 641806176]);
});

test("Retired Qwen4 M profiles keep local source and settings without changing remote models", async () => {
  const { migrateBrowserProfiles } = await import("../lib/wllama/minicpm-model.js");
  const id = "Qwen4-35B-A3B-GSQ-RCO-IQ2_S-PLE_Q2_MSE";
  const old = "Qwen4-35B-A3B-Tarkh-v2-M";
  const saved = { miniModel: old, miniContextK: 128, miniSource: "file", miniPreserve: "off" };
  const migrated = migrateBrowserProfiles({ provider: "browser", model: old, profiles: { [old]: saved } });
  assert.equal(migrated.model, id);
  assert.equal(migrated.profile.miniModel, id);
  assert.equal(migrated.profile.miniSource, "file");
  assert.equal(migrated.profile.miniContextK, 128);
  assert.equal(migrated.profile.miniPreserve, "off");
  assert.equal(migrated.profiles[old], undefined);
  assert.equal(migrateBrowserProfiles({ provider: "local", model: old, browserModel: old }).model, old);
});

test("Retired Inkling XL switches to IQ2_S without overwriting its settings", async () => {
  const { browserModels, browserProfile, migrateBrowserProfiles } = await import("../lib/wllama/minicpm-model.js");
  const old = "Inkling-2-Mini-GSQ-RCO-Q2_K_XL";
  const id = "Inkling-2-Mini-GSQ-RCO-IQ2_S";
  assert.ok(!Object.hasOwn(browserModels, old));
  const saved = browserProfile(id, { miniContextK: 64 });
  const result = migrateBrowserProfiles({
    provider: "browser", model: old, profiles: { [old]: { miniContextK: 128 }, [id]: saved },
  });
  assert.equal(result.model, id);
  assert.equal(result.profile, saved);
  assert.equal(result.profiles[old], undefined);
});

test("Retired Nanbeige and MiniCPM5 profiles switch to MIX Q4_K_M without overriding its saved profile", async () => {
  const { browserModels, migrateBrowserProfiles } = await import("../lib/wllama/minicpm-model.js");
  for (const old of ["MiniCPM5-15B-A2.5B-MIX-IQ3_XS", "Nanbeige4.3-3B-Q6_K", "MiniCPM5-15B-A2.5B-Tarkh-v2", "MiniCPM5-15B-A2.5B-Tarkh-v2-L"]) {
    assert.ok(!Object.hasOwn(browserModels, old));
    const config = { provider: "browser", model: old, profile: { miniModel: old, miniSource: "file", miniContextK: 128 } };
    const result = migrateBrowserProfiles(config);
    assert.equal(result.model, miniId);
    assert.equal(result.browserModel, miniId);
    assert.equal(result.profile.miniModel, miniId);
    assert.equal(result.profile.miniSource, "file");
    assert.equal(result.profile.miniContextK, 128);
    const saved = browserProfile(miniId, { miniContextK: 32 });
    assert.deepEqual(migrateBrowserProfiles({ ...config, profiles: { [miniId]: saved } }).profile, saved);
  }
});

test("live context counts reasoning once, then switches to cumulative model counts", async () => {
  const { streamContext } = await import("../lib/ai/stats.js");
  const input = { used: 300, capacity: 1000 };
  const approx = streamContext(input, { output: 45, estimatedTokens: true });
  assert.equal(approx.used, 345);
  assert.equal(approx.estimated, true);
  assert.deepEqual(streamContext(input, { total: 250, output: 100 }),
    { used: 350, capacity: 1000, percent: 35, estimated: false });
  assert.equal(streamContext(input, { total: 250, steps: 199 }).used, 450);
  assert.equal(streamContext(input, { output: 10 }).used, 310);
  assert.equal(input.used, 300);
});

test("WebGPU reasoning budget is optional, per model and bounded by each request", async () => {
  const { browserProfile, miniId, miniRequest, reasoningBudget } = await import("../lib/wllama/minicpm-model.js");
  assert.equal(browserProfile(miniId).miniBudget, 0);
  assert.equal(browserProfile(miniId, { miniBudget: "1234" }).miniBudget, 1234);
  assert.equal(browserProfile(miniId, { miniBudget: -2 }).miniBudget, 0);
  const request = (miniBudget, thinking = true, max_tokens = 16384) =>
    miniRequest({ messages: [], miniBudget, max_tokens }, miniId, false, thinking);
  assert.equal(request(8192).reasoning_budget_tokens, 8192);
  assert.equal(request(49152).reasoning_budget_tokens, 15360);
  assert.equal(request(49152, true, 65536).reasoning_budget_tokens, 49152);
  assert.equal(reasoningBudget(4096, 2048), 1536);
  assert.ok(!("reasoning_budget_tokens" in request(8192, false)));
  assert.ok(!("reasoning_budget_tokens" in request(0)));
  assert.ok(!("miniBudget" in request(8192)));
});

test("sampling overrides isolate providers, thinking modes and model names", async () => {
  const { samplingProfiles, samplingOverrides } = await import("../lib/ai/sampling.js");
  const profiles = samplingProfiles({
    "local:m": { temperature: 0, top_k: 12, repeat_penalty: 1.1, min_p: 5, key: "ignored" },
    "on:m": { top_p: 0.3 }, "off:m": { presence_penalty: -1 }, invalid: {},
  });
  const cfg = { model: "m", provider: "local", samplingProfiles: profiles };
  assert.deepEqual(samplingOverrides(cfg), { temperature: 0, top_k: 12, repeat_penalty: 1.1 });
  assert.deepEqual(samplingOverrides({ ...cfg, protocol: "anthropic" }), { temperature: 0, top_k: 12 });
  assert.deepEqual(samplingOverrides({ ...cfg, model: "other" }), {});
  assert.deepEqual(samplingOverrides({ ...cfg, provider: "openai" }), {});
  cfg.provider = "browser";
  assert.deepEqual(samplingOverrides(cfg, true), { top_p: 0.3 });
  assert.deepEqual(samplingOverrides(cfg, false), { presence_penalty: -1 });
  const { miniRequest } = await import("../lib/wllama/minicpm-model.js");
  const r = miniRequest({ messages: [], overrides: samplingOverrides(cfg, true) }, "Qwen4-35B-A3B-GSQ-RCO-IQ2_S-PLE_Q2_MSE", false, true);
  assert.equal(r.top_p, 0.3);
  assert.equal(r.top_k, 20);
});

test("local requests send only opted-in sampling parameters", async t => {
  const { scheduledAnswer } = await import("../lib/ai/agent.js");
  const calls = [];
  t.mock.method(globalThis, "fetch", async (_, init) => {
    calls.push(JSON.parse(init.body));
    return Response.json({ choices: [{ message: { content: "ok" } }] });
  });
  const cfg = { provider: "local", model: "m", stream: false, samplingProfiles: { "local:m": { temperature: 0, top_k: 12 } } };
  await scheduledAnswer(cfg, "hello", new AbortController().signal);
  assert.equal(calls[0].temperature, 0);
  assert.equal(calls[0].top_k, 12);
  assert.ok(!("top_p" in calls[0]));
});

test("Only Qwen4 variants use built-in MTP with two proposals", async () => {
  const { runtimeOptions } = await import("../lib/wllama/runtime-settings.js");
  const { browserModels } = await import("../lib/wllama/minicpm-model.js");
  const enabled = [];
  for (const [id, model] of Object.entries(browserModels)) {
    const options = runtimeOptions({vram:16}, model, "q8_0");
    if (options.spec_type) {
      enabled.push(id);
      assert.equal(options.spec_type, "draft-mtp");
      assert.equal(options.spec_draft_n_max, 2);
      assert.ok(!("spec_draft_model" in options));
    } else assert.ok(!("spec_draft_n_max" in options));
  }
  assert.deepEqual(enabled.sort(), qwenVariants);
});

test("WebGPU load options, quantized KV, seed zero and saved runtime profiles", async () => {
  const { runtimeOptions, runtimeProfile } = await import("../lib/wllama/runtime-settings.js");
  const { browserProfile, browserProfiles, miniRequest } = await import("../lib/wllama/minicpm-model.js");
  const id = "Qwen4-35B-A3B-GSQ-RCO-IQ2_S-PLE_Q2_MSE";
  const entry = { batch: 512, ubatch: 512 };
  assert.deepEqual(runtimeOptions(null, entry, "q8_0"), { n_batch: 512, n_ubatch: 512, flash_attn: true });
  const rt = { vram: 16, batch: 256, ubatch: 128, seed: 0, threads: 6, flash: false, idle: 5 };
  const profile = browserProfile(id, { miniRuntime: rt });
  assert.deepEqual(browserProfiles({ [id]: profile })[id].miniRuntime, rt);
  const opts = runtimeOptions(rt, entry, "f16");
  assert.deepEqual(opts, { n_batch: 256, n_ubatch: 128, n_threads: 6, flash_attn: false });
  for (const kv of ["q8_0", "q4_0"]) assert.equal(runtimeOptions(rt, entry, kv).flash_attn, true);
  assert.equal(runtimeOptions({ batch: 64 }, entry, "f16").n_ubatch, 64);
  assert.deepEqual(runtimeProfile({ batch: -2, threads: 200, seed: -1, idle: 999 }), runtimeProfile());
  assert.equal(miniRequest({ messages: [], seed: 0 }, id).seed, 0);
  assert.ok(!("seed" in miniRequest({ messages: [], seed: null }, id)));
  assert.deepEqual(runtimeOptions({ ...rt, seed: 42, idle: 30 }, entry, "f16"), opts);
});

test("WebGPU idle timeout does not run during requests or restart on UI refresh", async t => {
  const { idleTimer } = await import("../lib/wllama/runtime-settings.js");
  t.mock.timers.enable({ apis: ["setTimeout"] });
  let calls = 0;
  const idle = idleTimer(() => calls++);
  idle(1);
  t.mock.timers.tick(50000);
  idle(0);
  t.mock.timers.tick(120000);
  assert.equal(calls, 0);
  idle(1);
  t.mock.timers.tick(30000);
  idle(1);
  t.mock.timers.tick(30000);
  assert.equal(calls, 1);
  idle(5);
  idle(0);
  t.mock.timers.tick(300000);
  assert.equal(calls, 1);
});

test("Qwen4 replay retains matching function IDs and reasoning only for local Full history", () => {
  const cfg = { ...cacheCfg, provider: "browser", model: "Qwen4-35B-A3B-GSQ-RCO-IQ2_S-PLE_Q1",
    profile: { miniThinking: true, miniPreserve: "full" } };
  const entry = { role: "user", content: "price" }, session = { entries: [entry] };
  const steps = [
    { role: "assistant", content: "", reasoning_content: "test-call", tool_calls: [
      { id: "test-id", type: "function", function: { name: "get_quote", arguments: "{}" } },
    ] },
    { role: "tool", content: "100", tool_call_id: "test-id" },
  ];
  replayTools(session, cfg, [entry], 5000).save(entry, steps, [], []);
  assert.deepEqual(replayTools(session, cfg, [entry], 5000).restore([entry]), [entry, ...steps]);
  assert.deepEqual(replayTools(session, { ...cfg, profile: { ...cfg.profile, miniPreserve: "tools" } }, [entry], 5000).restore([entry]), [entry]);
  assert.doesNotMatch(JSON.stringify(session), /test-call|test-id/);
});

test("large tool result is summarized before the next request even on the first turn", async t => {
  let round = 0;
  t.mock.method(globalThis, "fetch", async (_, options) => {
    const body = JSON.parse(options.body);
    let message;
    if (++round === 1) {
      message = { tool_calls: [{ id: "read1", function: { name: "read_current_tab", arguments: "{}" } }] };
    } else if (round === 2) {
      assert.ok(!body.tools);
      assert.match(body.messages.at(-1).content, /page-data/);
      message = { content: "Notes about page" };
    } else {
      assert.equal(body.messages.at(-1).content, "Read");
      assert.ok(body.messages.some(m => m.content === "Notes about page"));
      assert.ok(!body.messages.some(m => m.role === "tool" || m.tool_calls));
      message = { content: "Done" };
    }
    return Response.json({ choices: [{ message }] });
  });
  await runAgent({
    cfg: { ...defaults, context: 16384, max_tokens: 2048, summaryTokens: 512, compactPercent: 50 },
    session: { entries: [{role:"user", content:"Read"}] },
    approve() {}, tab: { read: async () => ({ text: "page-data" + "я".repeat(12000) }), verify: async () => {} },
    signal: AbortSignal.timeout(2000), status() {}, log() {}, delta() {},
  });
  assert.equal(round, 3);
});

test("post-answer compaction commits only successful summaries and keeps the final answer", async t => {
  let fail = false, summaries = 0;
  t.mock.method(globalThis, "fetch", async (_, options) => {
    const body = JSON.parse(options.body);
    if (body.tools) return Response.json({ choices: [{message:{content:"Done"}}], usage:{total_tokens:240000} });
    summaries++;
    return Response.json({choices:[{message:{content:fail ? "x".repeat(10000) : "Notes"}}]});
  });
  for (fail of [false, true]) {
    const session = { entries: [{role:"user",content:"Earlier".repeat(100)}, {role:"assistant",content:"old"}, {role:"user",content:"Read"}] };
    const warning = await runAgent({
      cfg: { ...defaults, keepMessages: 2, loopGuard: false }, session,
      signal: AbortSignal.timeout(2000), status() {}, delta(content) { session.entries.push({role:"assistant",content}); },
    });
    assert.equal(session.entries.at(-1).content, "Done");
    assert.equal(session.memory, fail ? undefined : "Notes");
    assert.equal(session.covered, fail ? undefined : 2);
    assert.equal(!!warning, fail);
  }
  assert.equal(summaries, 2);
});

test("manual /compress ignores tools and auto mode and reports the retained tail", async t => {
  const { compressibleCount } = await import("../lib/ai/agent.js");
  const cfg = { ...defaults, autoCompact: false, keepMessages: 2, context: 8192, max_tokens: 2048 };
  const session = { entries: ["user","assistant","user","assistant"].map((role, i) => ({
    role, content: "entry-" + i + " " + "data".repeat(100),
  })) };
  const summaries = [];
  t.mock.method(globalThis, "fetch", async (_, options) => {
    const body = JSON.parse(options.body);
    assert.equal(body.stream, false);
    assert.equal(body.tools, undefined);
    assert.equal(body.max_tokens, 2048);
    assert.match(body.messages[1].content, /entry-1/);
    assert.doesNotMatch(body.messages[1].content, /entry-2/);
    return Response.json({choices:[{message:{content:"Notes"},finish_reason:"stop"}]});
  });
  const run = () => runAgent({ cfg, session, manual:true, signal:AbortSignal.timeout(2000),
    status() {}, delta() {}, onSummary(...args) { summaries.push(args); } });
  assert.equal(compressibleCount(session, cfg), 2);
  assert.equal(await run(), 2);
  assert.equal(compressibleCount(session, cfg), 0);
  assert.equal(await run(), 0);
  assert.deepEqual(summaries, [["Notes", 2, false]]);
  assert.equal(session.entries.length, 4);
});

test("Qwen4 VRAM and MTP profiles match wllama for cached and resident experts", async () => {
  const { browserModels, browserProfile, browserKVCache, kvCacheMiB, estimatedVramMiB } = await import("../lib/wllama/minicpm-model.js");
  const { runtimeOptions } = await import("../lib/wllama/runtime-settings.js");
  const { qwen4Config } = await import("../lib/wllama/qwen4-config.js");
  for (const [id, entry] of Object.entries(browserModels).filter(([, m]) => m.ple)) {
    assert.equal(browserProfile(id).miniRuntime.vram, 16);
    assert.deepEqual(runtimeOptions(null, entry, "auto"), qwen4Config(16, 128, true));
    assert.equal(browserProfile(id, {miniRuntime: {vram: 12}}).miniRuntime.vram, 12);
    assert.equal(runtimeOptions({vram:12}, entry, "auto").moe_cache_mib, 6144);
    for (const vram of [12,16,20,24]) {
      for (const k of [64,128,256,512,1024]) {
        for (const mtp of [undefined, false, true]) {
          const { miniRuntime, miniContextK } = browserProfile(id, {miniRuntime: {vram, mtp}, miniContextK: k});
          if (k > 256 && vram < 24) { assert.equal(miniContextK,128); continue; }
          assert.equal(miniContextK, k);
          assert.equal(miniRuntime.mtp, mtp);
          const kv = browserKVCache(id, "auto", k, miniRuntime);
          const preset = qwen4Config(vram, k, mtp ?? (vram >= 16));
          assert.equal(kv, preset.cache_type_k);
          assert.deepEqual(runtimeOptions(miniRuntime, entry, kv, k), preset);
          assert.ok(Number.isFinite(estimatedVramMiB(id, k, "auto", null, miniRuntime)));
        }
      }
    }
    const cached = { vram: 12, mtp: true };
    const options = runtimeOptions(cached, entry, "auto", 128);
    assert.equal(options.spec_type, "draft-mtp");
    assert.equal(options.moe_cache_mib, 5376);
    assert.equal(options.n_batch, 256);
    assert.equal(options.n_ubatch, 256);
    assert.equal(kvCacheMiB(id, 128, "auto", cached), 1870);
    assert.equal(kvCacheMiB(id, 1024, "auto", {vram:24, mtp:true}), 7920);
    assert.equal(estimatedVramMiB(id, 128, "auto", null, cached) / 1024, 10.57);
    const delta = id.endsWith("UD-IQ1_S") ? -2408.71 : id.endsWith("UD-IQ2_XXS") ? -479.68 : 0;
    assert.ok(Math.abs(estimatedVramMiB(id, 256, "auto", null, {vram:16}) - (15.06 * 1024 + delta)) < 1);
    assert.ok(Math.abs(estimatedVramMiB(id, 256, "auto", null, {vram:16, mtp:false}) - (14.30 * 1024 + delta)) < 1);
    assert.equal(runtimeOptions({vram:12, mtp:"true"}, entry, "auto").spec_type, undefined);
    const manual = runtimeOptions({vram:12,batch:128,threads:3},entry,"q8_0",256);
    assert.equal(manual.n_threads,3);
    assert.equal(manual.n_ubatch,128);
    assert.equal(manual.cache_type_v,"q8_0");
  }
});

test("Local LLM keeps only measured prefill and cache across partial samples", async () => {
  const { promptDisplay } = await import("../lib/ai/stats.js");
  let previous = promptDisplay(null, { pp: 400, cache: 75, tg: 30, output: 100, total: 250 });
  for (const sample of [{}, { pp: null, cache: null, tg: 40 }]) {
    previous = promptDisplay(previous, sample);
    assert.deepEqual(previous, { pp: 400, cache: 75, previousPP: true, previousCache: true });
  }
  previous = promptDisplay(previous, { cache: 0 });
  assert.deepEqual(previous, { pp: 400, cache: 0, previousPP: true, previousCache: false });
  previous = promptDisplay(previous, { pp: 320 });
  assert.deepEqual(previous, { pp: 320, cache: 0, previousPP: false, previousCache: true });
  assert.equal(promptDisplay(null, {}).cache, undefined);
});

test("Gemma WebGPU uses 1024/1024 by default and respects manual overrides", async () => {
  const { browserModels } = await import("../lib/wllama/minicpm-model.js");
  const { runtimeOptions } = await import("../lib/wllama/runtime-settings.js");
  const models = Object.values(browserModels).filter(m => /Gemma/.test(m.label));
  assert.equal(models.length, 5);
  for (const model of models) {
    const auto = runtimeOptions(null, model, model.kvCache ?? "f16");
    assert.deepEqual([auto.n_batch, auto.n_ubatch], [1024, 1024], model.label);
    const manual = runtimeOptions({ batch: 512, ubatch: 256 }, model, model.kvCache ?? "f16");
    assert.deepEqual([manual.n_batch, manual.n_ubatch], [512, 256]);
  }
});

test("every WebGPU model retains extended contexts and has a finite VRAM estimate", async () => {
  const { browserModels, browserProfile, estimatedVramMiB } = await import("../lib/wllama/minicpm-model.js");
  const { qwenOptions } = await import("../lib/wllama/runtime-settings.js");
  for (const id of Object.keys(browserModels)) {
    assert.equal(browserProfile(id).miniContextK, 128, id);
    assert.equal(browserProfile(id, { miniContextK: 64 }).miniContextK, 64, id);
  }
  for (const miniContextK of [160, 192, 224, 256]) {
    for (const id of Object.keys(browserModels)) {
      assert.equal(browserProfile(id, { miniContextK }).miniContextK, miniContextK, id);
      for (const cache of ["auto", "f16", "q8_0", "q4_0"])
        assert.ok(Number.isFinite(estimatedVramMiB(id, miniContextK, cache)), id + " " + cache);
    }
    for (const vram of [12, 16, 20, 24]) {
      const options = qwenOptions({ vram }, miniContextK);
      assert.equal(options.n_ctx, miniContextK * 1024);
      assert.equal(options.cache_type_k, vram < 20 ? "q4_0" : "q8_0");
    }
  }
});

test("API rates skip metadata, hidden reasoning and delayed usage, preferring server measurements", async () => {
  let now = 0;
  const { streamMeter } = await import("../lib/ai/stats.js");
  const meter = streamMeter(0, () => {}, () => now);
  const finish = data => meter.result(data, now);
  now = 100;
  meter.sample({}, { role: "assistant", content: "" });
  now = 2000;
  meter.sample({}, { content: "a" });
  now = 4000;
  meter.sample({}, { tool_calls: [{ function: { arguments: "123456" } }] });
  now = 8000;
  const usage = { prompt_tokens: 1000, prompt_tokens_details: { cached_tokens: 200 },
    completion_tokens: 111, completion_tokens_details: { reasoning_tokens: 10 } };
  meter.sample({ usage }, {});
  const stats = finish({ usage });
  assert.deepEqual([stats.pp, stats.tg, stats.cache, stats.output], [400, 50, 20, 111]);
  assert.ok(stats.estimatedPP && stats.streamRate && stats.estimated);
  const unknown = finish({ usage: { prompt_tokens: 1000, completion_tokens: 101 } });
  assert.deepEqual([unknown.pp, unknown.cache, unknown.tg], [500, null, 50]);
  const measured = finish({ usage: { ...usage, prompt_time: 1, completion_time: 1 } });
  assert.deepEqual([measured.pp, measured.tg, measured.cache], [800, 111, 20]);
  assert.ok(!measured.estimatedPP && !measured.estimated);
});

test("Buffered replies fall back to whole-request speed and streamed reasoning counts once", async () => {
  let now = 0;
  const { streamMeter } = await import("../lib/ai/stats.js");
  const meter = streamMeter(0, () => {}, () => now);
  const finish = data => meter.result(data, now);
  const usage = { prompt_cache_hit_tokens: 0, prompt_cache_miss_tokens: 200,
    completion_tokens: 41, completion_tokens_details: { reasoning_tokens: 10 } };
  now = 1000;
  meter.sample({}, { reasoning_content: "a" });
  now = 2000;
  const one = finish({ usage });
  assert.equal(one.tg, 20.5);
  assert.ok(one.estimated && !one.streamRate);
  now = 3000;
  meter.sample({}, { content: "abc" });
  const reply = finish({ usage });
  assert.deepEqual([reply.pp, reply.tg, reply.cache], [200, 20, 0]);
});

const qwenVariants = [
  "Qwen4-35B-A3B-GSQ-RCO-IQ2_S-PLE_Q1", "Qwen4-35B-A3B-GSQ-RCO-IQ2_S-PLE_Q2_MSE",
  "Qwen4-35B-A3B-UD-IQ1_S", "Qwen4-35B-A3B-UD-IQ2_XXS",
];

test("Qwen4 UD defaults to High with Full history and loads its own shards and Vision", async () => {
  const { browserProfile, browserWeights } = await import("../lib/wllama/minicpm-model.js");
  for (const [quant, bytes] of [["IQ1_S", 10373881952], ["IQ2_XXS", 12396617824]]) {
    const id = "Qwen4-35B-A3B-UD-" + quant;
    const profile = browserProfile(id);
    assert.equal(profile.miniThinking, true);
    assert.equal(profile.miniEffort, "high");
    assert.equal(profile.miniPreserve, "full");
    assert.equal(profile.miniContextK, 128);
    const files = browserWeights(id, false);
    assert.deepEqual(files.map(f => f.size), [bytes, 2880064704]);
    files.forEach((f, i) => assert.ok(f.url.endsWith('/' + quant + '/' + id + '-0000' + (i + 1) + '-of-00002.gguf')));
    const projector = browserWeights(id, true)[2];
    assert.ok(projector.url.endsWith("/mmproj-BF16.gguf"));
    assert.equal(projector.size, 902822144);
  }
});
