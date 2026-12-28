// SPDX-License-Identifier: MPL-2.0
import { tr } from "../ai/web-client.js";

export const pythonSupported = !globalThis.browser?.sidebarAction;
export const pythonTool = {
  type: "function",
  function: {
    name: "run_python",
    description:
      "Run Python offline in a fresh Pyodide sandbox after approval. NumPy as np, pandas as pd, matplotlib.pyplot as plt. Use print or a final expression. The last plot appears in chat. No network, pip, page access or persistence. Only include data explicitly needed for the request.",
    parameters: {
      type: "object",
      properties: { code: { type: "string", minLength: 1, maxLength: 16000 } },
      required: ["code"],
      additionalProperties: false,
    },
  },
};
const packages = ["numpy", "pandas", "matplotlib"];
async function assets(signal) {
  const files = {};
  async function load(name) {
    if (!/^[a-zA-Z0-9._+-]+$/.test(name)) throw Error("Invalid Python asset");
    const res = await fetch(chrome.runtime.getURL("vendor/pyodide/" + name), { signal });
    if (!res.ok) throw Error("Missing Pyodide file · " + name);
    files[name] = await res.arrayBuffer();
  }
  const lock = "pyodide-lock.json";
  await load(lock);
  const index = JSON.parse(new TextDecoder().decode(files[lock])).packages;
  const names = new Set(["pyodide.mjs", "pyodide.asm.mjs", "pyodide.asm.wasm", "python_stdlib.zip"]);
  function visit(name) {
    const pkg = index[name];
    if (names.has(pkg.file_name)) return;
    names.add(pkg.file_name);
    pkg.depends.forEach(visit);
  }
  packages.forEach(visit);
  await Promise.all([...names].map(load));
  return { files, packages };
}
export async function runPython(code, cfg, signal, status = () => {}) {
  if (!pythonSupported || !cfg.pythonEnabled) throw Error(tr("Python disabled", "Python отключён"));
  if (typeof code !== "string" || !code.trim() || code.length > 16000) throw Error("Python · invalid code");
  const timeout = Math.min(120, Math.max(1, Number(cfg.pythonTimeout) || 60));
  status(tr("Starting Python…", "Запускаю Python…"));
  const bundle = await assets(signal);
  return executePython({ code }, bundle, timeout, signal, () =>
    status(tr("Running Python…", "Выполняю Python…")),
  );
}
async function executePython(input, assets, timeout, signal, ready) {
  signal.throwIfAborted();
  const frame = document.createElement("iframe");
  frame.setAttribute("sandbox", "allow-scripts");
  frame.hidden = true;
  frame.referrerPolicy = "no-referrer";
  frame.src = new URL("./python-frame.html", import.meta.url).href;
  const { port1, port2 } = new MessageChannel();
  let timer, cancel;
  try {
    return await new Promise((resolve, reject) => {
      cancel = () => reject(signal.reason);
      signal.addEventListener("abort", cancel, { once: true });
      const fail = () =>
        reject(new Error(tr("Python sandbox failed to start", "Не удалось запустить песочницу Python")));
      timer = setTimeout(fail, 90000);
      frame.onerror = fail;
      frame.onload = () => {
        frame.onload = null;
        frame.contentWindow.postMessage("dm-python", "*", [port2]);
      };
      let started = false;
      port1.onmessage = ({ data }) => {
        if (data === "ready" && !started) {
          started = true;
          clearTimeout(timer);
          timer = setTimeout(() => reject(new Error("Python timeout · " + timeout + " s")), timeout * 1000);
          ready();
          port1.postMessage(input);
        } else if (typeof data?.content === "string" && typeof data.isError === "boolean") {
          const result = { content: data.content.slice(0, 16384), isError: data.isError };
          if (
            typeof data.plot === "string" &&
            data.plot.length <= 1400000 &&
            /^iVBORw0KGgo[A-Za-z0-9+/]+=*$/.test(data.plot)
          )
            result.plot = "data:image/png;base64," + data.plot;
          resolve(result);
        } else fail();
      };
      port1.postMessage(assets, Object.values(assets.files));
      document.body.append(frame);
    });
  } finally {
    clearTimeout(timer);
    signal.removeEventListener("abort", cancel);
    port1.close();
    frame.remove();
  }
}
