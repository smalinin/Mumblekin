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

const calls = [],
  models = [];
const server = createServer(async (req, res) => {
  let raw = "";
  for await (const part of req) raw += part;
  const body = raw ? JSON.parse(raw) : {};
  const json = (value) => {
    res.writeHead(200, { "Content-Type": "application/json" });
    res.end(JSON.stringify(value));
  };
  if (req.url === "/v1/chat/completions") {
    models.push(body);
    const message =
      body.messages.at(-1).role === "tool"
        ? { role: "assistant", content: "Result 42" }
        : {
            role: "assistant",
            content: null,
            tool_calls: [
              {
                id: "id1",
                type: "function",
                function: { name: "mcp-demo-calc", arguments: '{"values":[21,21]}' },
              },
            ],
          };
    return json({ choices: [{ message }] });
  }
  calls.push({ body, headers: req.headers, method: req.method });
  const result = (value) => json({ jsonrpc: "2.0", id: body.id, result: value });
  if (req.method === "DELETE") {
    res.writeHead(204);
    res.end();
    return;
  }
  if (body.method === "initialize") {
    res.setHeader("Mcp-Session-Id", "session-A");
    return result({
      protocolVersion: "2025-06-18",
      capabilities: { tools: {} },
      serverInfo: { name: "fixture", version: "1" },
    });
  }
  if (body.method === "notifications/initialized") {
    res.writeHead(202);
    res.end();
    return;
  }
  if (body.method === "tools/list") {
    if (!body.params?.cursor)
      return result({
        tools: [
          {
            name: "calc",
            description: "Add numbers",
            inputSchema: {
              type: "object",
              properties: { values: { type: "array", items: { type: "number" } } },
              required: ["values"],
            },
          },
        ],
        nextCursor: "next",
      });
    return result({ tools: [{ name: "other", inputSchema: { type: "object" } }] });
  }
  if (body.method === "tools/call") {
    res.writeHead(200, { "Content-Type": "text/event-stream; charset=utf-8" });
    res.write(': heartbeat\r\n\r\ndata: {"jsonrpc":"2.0","method":"notifications/progress"}\n\n');
    const payload = JSON.stringify({
      jsonrpc: "2.0",
      id: body.id,
      result: { content: [{ type: "text", text: "Сумма 42" }], structuredContent: { sum: 42 } },
    });
    res.write("event: message\r\ndata: " + payload.slice(0, 14));
    setTimeout(() => res.end(payload.slice(14) + "\r\n\r\n"), 25);
    return;
  }
  res.writeHead(400);
  res.end();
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
  const open = async () => {
    await p.click("#settings");
    if (!(await p.locator('[data-group="mcp"]').evaluate((n) => n.open)))
      await p.click('[data-group="mcp"] summary');
  };
  await open();
  await p.click("#mcpAdd");
  await p.fill("#mcpId", "demo");
  await p.fill("#mcpUrl", origin + "/mcp");
  await p.fill("#mcpToken", "fixture-mcp-secret");
  await p.click("#mcpConnect");
  const calc = p.locator("#mcpList label").filter({ hasText: "calc" }).locator("input");
  await calc.waitFor();
  assert.equal(await calc.isChecked(), false);
  assert.deepEqual(
    calls.map((c) => c.body.method),
    ["initialize", "notifications/initialized", "tools/list", "tools/list"],
  );
  await calc.check();
  await p.waitForFunction(() =>
    document.querySelector('[data-group="mcp"] summary small').textContent.includes("Tools 1"),
  );
  assert.equal(
    await worker.evaluate(async () =>
      JSON.stringify(await chrome.storage.local.get(null)).includes("fixture-mcp-secret"),
    ),
    false,
  );
  await p.locator("#mcpList button").first().click();
  await p.click("#mcpConnect");
  await p.waitForSelector("#mcpEditor", { state: "hidden" });
  assert.equal(await calc.isChecked(), true);
  const prior = calls.filter((c) => c.body.method === "tools/call").length;
  await p.keyboard.press("Escape");
  await send("Use MCP calc");
  await p.waitForSelector("#permission[open]");
  assert.equal(await p.innerText("#action"), "mcp-demo-calc");
  assert.match(await p.innerText("#preview"), /21/);
  assert.equal(await p.isVisible("#allowSession"), false);
  await p.click("#deny");
  await p.waitForSelector("#send:not(.running)");
  assert.equal(calls.filter((c) => c.body.method === "tools/call").length, prior);
  await p.reload();
  await p.waitForSelector(".welcome");
  await send("Call calc");
  await p.click("#allow");
  await p.waitForSelector(".assistant");
  assert.equal(calls.filter((c) => c.body.method === "tools/call").length, 1);
  assert.deepEqual(calls.at(-1).body.params, { name: "calc", arguments: { values: [21, 21] } });
  for (const c of calls) {
    assert.equal(c.headers.authorization, "Bearer fixture-mcp-secret");
    if (c.body.method !== "initialize") {
      assert.equal(c.headers["mcp-session-id"], "session-A");
      assert.equal(c.headers["mcp-protocol-version"], "2025-06-18");
    }
  }
  assert.equal(models.at(-1).messages.at(-1).role, "tool");
  assert.equal(JSON.parse(models.at(-1).messages.at(-1).content).structuredContent.sum, 42);
  assert.match(models.at(-1).messages.at(-1).content, /Сумма/);
  assert.ok(!JSON.stringify(models).includes("fixture-mcp-secret"));
  assert.ok(!JSON.stringify(models).includes("mcp-demo-other"));
  await open();
  await p.getByText("Remove", { exact: true }).filter({ visible: true }).first().click();
  await p.getByText("Confirm removal", { exact: true }).click();
  await p.waitForSelector(".mcp-server", { state: "detached" });
  await p.waitForTimeout(100);
  assert.equal(calls.at(-1).method, "DELETE");
  console.log(
    "Passed MCP HTTP / SSE, negotiation, pagination, bearer isolation, denial, reload, call, result and removal",
  );
} finally {
  await context?.close();
  server.close();
  await rm(tmp, { recursive: true, force: true });
}
