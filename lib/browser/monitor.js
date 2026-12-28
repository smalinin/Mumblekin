// SPDX-License-Identifier: MPL-2.0
import { originsFor, request } from "./network.js";
import { pageLimit, pageType, pageURL } from "../tools/page.js";
import { readPage } from "../tools/search.js";
import { monitorText, normalizeText, difference } from "./monitor-text.js";
import { getWatch, saveWatch } from "./store.js";

export function watchFields(fields) {
  const url = pageURL(fields.url?.trim());
  const selector = fields.selector?.trim() || "";
  if (!url) throw Error("watchURL");
  if (selector.length > 512) throw Error("watchSelector");
  return { url, selector };
}

let parsing = Promise.resolve();
async function parse(html, selector) {
  if (globalThis.document) return monitorText(html, selector);
  // Chromium has one offscreen document per profile. Serialize its lifetime.
  const result = parsing.then(async () => {
    const url = chrome.runtime.getURL("lib/browser/monitor-parse.html");
    if (!(await chrome.runtime.getContexts({ documentUrls: [url] })).length) {
      await chrome.offscreen.createDocument({
        url, reasons: ["DOM_PARSER"], justification: "Extract text from monitored pages without opening a tab",
      });
    }
    try {
      const reply = await chrome.runtime.sendMessage({ type: "monitor.parse", html, selector });
      if (!reply?.text) throw Error(reply?.error || "watchEmpty");
      return reply.text;
    } finally {
      await chrome.offscreen.closeDocument();
    }
  });
  parsing = result.catch(() => {});
  return result;
}

export async function watchText(fields, signal) {
  const { url, selector } = watchFields(fields);
  if (!(await chrome.permissions.contains(originsFor(url)))) throw Error("watchPermission");
  const ctrl = new AbortController();
  const abort = () => ctrl.abort();
  signal?.throwIfAborted();
  signal?.addEventListener("abort", abort, { once: true });
  const timer = setTimeout(abort, 20000);
  try {
    const response = await request(url, { signal: ctrl.signal });
    const kind = pageType(response.headers.get("content-type") || "");
    if (!kind || response.status === 206) throw Error("watchType");
    const content = await readPage(response, pageLimit, "watchLarge");
    if (kind === "html") return await parse(content, selector);
    if (selector) throw Error("watchMissing");
    return normalizeText(content);
  } finally {
    clearTimeout(timer);
    signal?.removeEventListener("abort", abort);
  }
}

export async function checkWatch(task, run, signal) {
  const text = await watchText(task, signal);
  const prev = await getWatch(task.id);
  signal.throwIfAborted();
  const same = prev && prev.url === task.url && prev.selector === task.selector;
  const diff = same && difference(prev.text, text);
  if (same && !diff) {
    run.state = "unchanged";
    return;
  }
  const changes = diff ? [{ ...diff, time: run.time }, ...prev.changes].slice(0, 10) : [];
  await saveWatch({ id: task.id, url: task.url, selector: task.selector, text, changes });
  run.state = same ? "changed" : "baseline";
}
