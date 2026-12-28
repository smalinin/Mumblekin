// SPDX-License-Identifier: MPL-2.0
import assert from "node:assert/strict";
import { createRequire } from "node:module";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
const { chromium } = createRequire(import.meta.url)("playwright");
const tmp = await mkdtemp(join(tmpdir(), "dm-python-"));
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
  const send = async (text) => {
    await p.fill("#input", text);
    await p.press("#input", "Control+Enter");
  };
  await send("/python 1+1");
  assert.equal(await p.isVisible("#permission"), false);
  assert.match(await p.innerText("#status"), /run_python/);
  await p.click("#settings");
  await p.click('[data-group="python"] summary');
  assert.equal(await p.inputValue("[name=pythonEnabled]"), "false");
  await p.selectOption("[name=pythonEnabled]", "true");
  await p.fill("[name=pythonTimeout]", "2");
  await p.click("#saveConfig");
  await p.waitForSelector("#options", { state: "hidden" });
  await p.reload();
  await p.waitForSelector(".welcome");
  await send("/python print('DENIED')");
  await p.click("#deny");
  await p.waitForSelector("#send:not(.running)");
  assert.equal(await p.locator(".tool").count(), 0);
  await send(
    "/python import js\nprint(js.origin,hasattr(js,'chrome'),js.fetch)\nplt.plot([1,2,4])\nprint(pd.Series(np.arange(4)).sum())",
  );
  await p.click("#allowSession");
  await p.waitForSelector("#send:not(.running)");
  const last = () => p.locator(".tool pre").last().innerText();
  console.log(await last());
  assert.match(await last(), /null False None\s+6/);
  await p.waitForFunction(() => document.querySelector(".python-plot")?.naturalWidth > 0);
  await send("/python while True: pass");
  await p.waitForSelector("#send:not(.running)");
  assert.match(await last(), /timeout/);
  await send("/python 'js' in globals()");
  await p.waitForSelector("#send:not(.running)");
  assert.match(await last(), /False/);
  await send("/python 1/0");
  await p.waitForSelector("#send:not(.running)");
  assert.match(await last(), /ZeroDivisionError/);
  await send("/python while True: pass");
  await p.waitForSelector("#send.running");
  await p.click("#send");
  await p.waitForSelector("#send:not(.running)");
  assert.equal(await p.locator('iframe[src$="python-frame.html"]').count(), 0);
  await p.click("#new");
  await send("/python 42");
  await p.click("#deny");
  await p.waitForSelector("#send:not(.running)");
  console.log("Passed local Python, isolation, PNG, timeout, errors, approval, cancellation");
  const res = await p.evaluate(async () => {
    const { runAgent, defaults } = await import("./lib/ai/agent.js");
    const cfg = {
      ...defaults,
      pythonEnabled: true,
      stream: false,
      model: "test",
      base: "https://fixture.invalid/v1",
      provider: "local",
    };
    const session = { entries: [{ role: "user", content: "Use Python to plot a chart" }] };
    const calls = [],
      approvals = [];
    let log,
      answer = "";
    const original = globalThis.fetch;
    globalThis.fetch = async (url, options) => {
      if (!String(url).startsWith(cfg.base)) return original(url, options);
      const body = JSON.parse(options.body);
      calls.push(body);
      const message =
        calls.length === 1
          ? {
              role: "assistant",
              content: null,
              tool_calls: [
                {
                  id: "sample",
                  type: "function",
                  function: {
                    name: "run_python",
                    arguments: JSON.stringify({ code: "plt.plot([1,2])\nprint(7 * 6)" }),
                  },
                },
              ],
            }
          : { role: "assistant", content: "Done" };
      return Response.json({ choices: [{ message }] });
    };
    try {
      await runAgent({
        cfg,
        session,
        signal: AbortSignal.timeout(45000),
        status: () => {},
        approve: async (name) => approvals.push(name),
        delta: (text) => (answer += text),
        log: (name, args, result) => {
          if (name === "run_python") log = result;
        },
      });
      return {
        approvals,
        answer,
        plot: log?.plot?.startsWith("data:image/png"),
        tools: calls[0].tools.map((t) => t.function.name),
        payload: calls[1].messages.at(-1),
      };
    } finally {
      globalThis.fetch = original;
    }
  });
  assert.ok(res.tools.includes("run_python"));
  assert.deepEqual(res.approvals, ["run_python"]);
  assert.ok(res.plot);
  assert.equal(JSON.parse(res.payload.content).content, "42");
  assert.ok(!res.payload.content.includes("base64"));
  assert.equal(res.answer, "Done");
  console.log("Passed Python agent call, textual output and local-only plot");
} finally {
  await context?.close();
  await rm(tmp, { recursive: true, force: true });
}
