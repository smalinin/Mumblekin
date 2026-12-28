// SPDX-License-Identifier: MPL-2.0
import { tr } from "../ai/web-client.js";

export async function active() {
  const [tab] = await chrome.tabs.query({ active: true, currentWindow: true });
  return tab;
}
export function pageAddress(tab) {
  try {
    const url = new URL(tab.url);
    if (
      ["http:", "https:"].includes(url.protocol) &&
      !["chromewebstore.google.com", "chrome.google.com"].includes(url.hostname)
    )
      return url.origin + url.pathname;
  } catch {}
  return "";
}

// Serialized by chrome.scripting. Keep this function self-contained.
export function snapshot() {
  const output = [];
  let size = 0;
  function add(value) {
    if (value && size < 500000) {
      output.push(value.slice(0, 500000 - size));
      size += value.length;
    }
  }
  function walk(el) {
    if (
      size >= 500000 ||
      el.matches(
        "script,style,noscript,template,form,input,button,select,textarea,iframe,object,embed,canvas,[hidden],[aria-hidden=true],[role=textbox],[role=searchbox],[role=combobox]",
      ) ||
      el.isContentEditable
    )
      return;
    const css = getComputedStyle(el);
    if (
      css.display === "none" ||
      css.visibility !== "visible" ||
      css.opacity === "0" ||
      css.contentVisibility === "hidden" ||
      (css.webkitTextSecurity && css.webkitTextSecurity !== "none")
    )
      return;
    const block = !css.display.startsWith("inline") || el.tagName === "BR";
    if (block) add("\n");
    for (const node of el.childNodes) {
      if (size >= 500000) break;
      if (node.nodeType === 1) walk(node);
      if (node.nodeType === 3 && node.textContent.trim()) {
        const range = document.createRange();
        range.selectNodeContents(node);
        if (range.getClientRects().length) add(node.textContent + " ");
      }
    }
    if (block) add("\n");
  }
  if (document.body) walk(document.body);
  return {
    title: document.title.slice(0, 240),
    url: location.origin + location.pathname,
    text: output
      .join("")
      .replace(/[^\S\n]+/g, " ")
      .replace(/ *\n[ \n]*/g, "\n")
      .trim(),
    capped: size >= 500000,
  };
}

export async function bindTab() {
  let changed = false,
    tab,
    documentId,
    cache;
  const invalidate = (id, change) => {
    if (!tab || (id === tab.id && (change.status === "loading" || change.url))) changed = true;
  };
  let searchId = null;
  const switchTab = (info) => {
    // Only the temporary verification tab and the original document may alternate.
    if (searchId !== null && (info.tabId === searchId || info.tabId === tab?.id)) return;
    if (!tab || info.windowId === tab.windowId) changed = true;
  };
  chrome.tabs.onActivated.addListener(switchTab);
  chrome.tabs.onUpdated.addListener(invalidate);
  function close() {
    chrome.tabs.onActivated.removeListener(switchTab);
    chrome.tabs.onUpdated.removeListener(invalidate);
    cache = null;
  }
  try {
    tab = await active();
  } catch (e) {
    close();
    throw e;
  }
  const stale = () =>
    new Error(tr("Page changed. Send a new request.", "Страница изменилась. Отправьте новый запрос."));
  async function checkActive(waiting = false) {
    const now = await active();
    if (!tab || now?.id !== tab.id || now.windowId !== tab.windowId) throw stale();
    if (waiting && tab.status === "loading" && (!tab.url || now.url === tab.url)) return;
    if (changed || (tab.url && now.url !== tab.url)) throw stale();
  }
  async function adopt(id, frame) {
    const now = await active();
    if (!now || now.id !== id || now.windowId !== tab.windowId || now.pendingUrl) throw stale();
    if (frame) {
      const current = await chrome.webNavigation.getFrame({ tabId: id, frameId: 0 });
      if (current?.documentId !== frame.documentId || current.url !== frame.url || now.url !== frame.url)
        throw stale();
    }
    tab = now;
    changed = false;
    cache = null;
    documentId = frame?.documentId;
    await checkActive();
  }
  async function verify() {
    await checkActive();
    if (!pageAddress(tab))
      throw Error(
        tr(
          "Click the extension icon on a regular web page or paste text manually.",
          "Нажмите значок расширения на обычной веб-странице или вставьте текст вручную.",
        ),
      );
    {
      const [frame] = await chrome.scripting.executeScript({ target: { tabId: tab.id }, func: () => true });
      documentId ??= frame?.documentId;
      if (changed || frame?.documentId !== documentId) throw stale();
    }
  }
  return {
    close,
    verify,
    checkActive,
    adopt,
    get id() {
      return tab?.id;
    },
    windowId: tab?.windowId,
    searchSwitch(id) {
      searchId = id;
    },
    get origin() {
      return pageAddress(tab) ? new URL(tab.url).origin : "";
    },
    invalidate() {
      cache = null;
    },
    async read() {
      await verify();
      if (!cache) {
        const [frame] = await chrome.scripting.executeScript({ target: { tabId: tab.id }, func: snapshot });
        if (!frame || frame.documentId !== documentId) throw stale();
        cache = frame?.result;
        if (!cache || cache.url !== pageAddress(tab)) throw stale();
        await verify();
      }
      return cache;
    },
  };
}
