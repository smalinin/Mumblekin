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

import { createHash } from "node:crypto";
let challenge,
  registered,
  refreshes = 0;
const calls = [],
  models = [];
const server = createServer(async (req, res) => {
  let raw = "";
  for await (const part of req) raw += part;
  const body =
    req.url === "/token" ? Object.fromEntries(new URLSearchParams(raw)) : raw ? JSON.parse(raw) : {};
  const json = (value) => {
    res.writeHead(200, { "Content-Type": "application/json" });
    res.end(JSON.stringify(value));
  };
  const origin = "http://127.0.0.1:" + server.address().port;
  if (req.url === "/.well-known/oauth-protected-resource/mcp")
    return json({ resource: origin + "/mcp", authorization_servers: [origin] });
  if (req.url === "/.well-known/oauth-authorization-server")
    return json({
      issuer: origin,
      authorization_endpoint: origin + "/authorize",
      token_endpoint: origin + "/token",
      registration_endpoint: origin + "/register",
      code_challenge_methods_supported: ["S256"],
      authorization_response_iss_parameter_supported: true,
    });
  if (req.url === "/register") {
    assert.equal(body.token_endpoint_auth_method, "none");
    registered = body.redirect_uris[0];
    return json({ client_id: "browser-client" });
  }
  if (req.url.startsWith("/authorize?")) {
    const q = new URL(req.url, origin).searchParams;
    assert.equal(q.get("client_id"), "browser-client");
    assert.equal(q.get("resource"), origin + "/mcp");
    assert.equal(q.get("code_challenge_method"), "S256");
    assert.equal(q.get("redirect_uri"), registered);
    challenge = q.get("code_challenge");
    const redirect = new URL(registered);
    redirect.search = new URLSearchParams({ code: "one-time", state: q.get("state"), iss: origin });
    res.writeHead(302, { Location: redirect.href });
    res.end();
    return;
  }
  if (req.url === "/token") {
    assert.equal(body.client_id, "browser-client");
    assert.equal(body.resource, origin + "/mcp");
    assert.equal(body.client_secret, undefined);
    if (body.grant_type === "refresh_token") {
      assert.equal(body.refresh_token, "fixture-refresh");
      refreshes++;
      return json({
        token_type: "Bearer",
        access_token: "fixture-fresh",
        refresh_token: "fixture-rotated",
        expires_in: 3600,
      });
    }
    assert.equal(body.code, "one-time");
    assert.equal(body.redirect_uri, registered);
    assert.equal(createHash("sha256").update(body.code_verifier).digest("base64url"), challenge);
    return json({
      token_type: "Bearer",
      access_token: "fixture-initial",
      refresh_token: "fixture-refresh",
      expires_in: 0,
    });
  }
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
  await p.selectOption("#mcpAuth", "bearer");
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
  await p.click("#mcpAdd");
  await p.fill("#mcpId", "demo");
  await p.fill("#mcpUrl", origin + "/mcp");
  await p.selectOption("#mcpAuth", "oauth");
  await p.click("#mcpFind");
  await p.waitForFunction((url) => document.getElementById("mcpIssuer").value === url, origin);
  await p.check("#mcpRegister");
  await p.click("#mcpConnect");
  try {
    await calc.waitFor({ timeout: 10000 });
  } catch (e) {
    console.error(await p.innerText("#mcpError"));
    throw e;
  }
  assert.equal(calls.at(-1).headers.authorization, "Bearer fixture-initial");
  await calc.check();
  await p.waitForFunction(() =>
    document.querySelector('[data-group="mcp"] summary small').textContent.includes("Tools 1"),
  );
  await p.keyboard.press("Escape");
  await p.reload();
  await p.waitForSelector(".welcome");
  await send("Call calc");
  await p.click("#allow");
  await p.waitForSelector(".assistant");
  assert.equal(refreshes, 1);
  assert.equal(calls.at(-1).headers.authorization, "Bearer fixture-fresh");
  assert.equal(calls.at(-1).body.method, "tools/call");
  assert.ok(!JSON.stringify(models).includes("fixture-"));
  assert.ok(
    !JSON.stringify(await worker.evaluate(() => chrome.storage.local.get(null))).includes("fixture-"),
  );
  await open();
  await p.getByText("Sign out locally").click();
  await p.getByText("Sign out locally").waitFor({ state: "detached" });
  await p.waitForFunction(
    async () => !Object.keys(await chrome.storage.session.get(null)).some((k) => k.startsWith("mcpToken:")),
  );
  assert.equal(await calc.isChecked(), true);
  assert.equal(await p.locator(".mcp-server input").first().isChecked(), false);
  console.log("Passed OAuth Identity API, discovery, registration, S256, rotation and local sign-out");
} finally {
  await context?.close();
  server.close();
  await rm(tmp, { recursive: true, force: true });
}
