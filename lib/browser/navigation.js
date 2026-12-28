// SPDX-License-Identifier: MPL-2.0
import { tr, pause } from "../ai/web-client.js";
import { pageAddress } from "./tab.js";
import { originsFor } from "./network.js";

const target = { tabId: { type: "integer", minimum: 1, maximum: 2147483647 } };
const url = { url: { type: "string", minLength: 1, maxLength: 4096 } };
export const navigationSpecs = [
  [
    "open_tab",
    "Open an HTTPS URL in a new active tab and wait for loading. Continue with read_current_tab. Returns tabId.",
    url,
    ["url"],
  ],
  [
    "navigate_page",
    "Navigate the active tab to an HTTPS URL and wait. Continue with read_current_tab. Old element IDs expire.",
    url,
    ["url"],
  ],
  [
    "wait_for_page",
    "Wait for the current page to finish loading. Refresh the text snapshot. Use wait_for_element for dynamic controls.",
    { timeout_ms: { type: "integer", minimum: 500, maximum: 60000 } },
  ],
  [
    "list_tabs",
    "List web tabs in the current window with numeric tabId, origin and available title. Use before switch_tab.",
  ],
  [
    "switch_tab",
    "Activate a tab from list_tabs or open_tab in the current window. Wait for loading.",
    target,
    ["tabId"],
  ],
  [
    "close_tab",
    "Close only a tab created by open_tab in this chat, after explicit user approval.",
    target,
    ["tabId"],
  ],
  ["go_back", "Go back one history entry in the active tab, wait for loading and continue.", {}],
];
export const isNavigation = (name) => navigationSpecs.some(([method]) => method === name);
const ownedTabs = new WeakMap();
const frameOf = (tabId) => chrome.webNavigation.getFrame({ tabId, frameId: 0 });
const changed = () =>
  Error(
    tr("Tab or destination changed. Check the page.", "Вкладка или адрес изменились. Проверьте страницу."),
  );
const unavailable = () => Error(tr("This web tab is unavailable.", "Эта веб-вкладка недоступна."));

export function navigation({ tab, approve, signal, session }) {
  const listed = new Set();
  // Ownership is in memory only. A restored chat cannot close pre-existing tabs.
  const owner = session || tab;
  const owned = ownedTabs.get(owner) || new Map();
  if (owner) ownedTabs.set(owner, owned);

  async function get(id) {
    const row = await chrome.tabs.get(id);
    if (row.windowId !== tab.windowId) throw unavailable();
    return row;
  }

  async function wait(id, timeout = 30000, previous) {
    const end = Date.now() + timeout;
    do {
      signal.throwIfAborted();
      const row = await get(id);
      if (!row.active) throw changed();
      if (row.status === "complete" && !row.pendingUrl) {
        const f = await frameOf(id);
        if (f && (!previous || f.documentId !== previous.documentId || f.url !== previous.url)) {
          if (f.errorOccurred || !pageAddress(f)) throw unavailable();
          return f;
        }
      }
      await pause(150, signal);
    } while (Date.now() < end);
    throw Error(tr("Timed out waiting for the page.", "Истекло время ожидания страницы."));
  }

  async function bind(id, frame, expected) {
    const origin = new URL(frame.url).origin;
    if (expected !== origin || !(await chrome.permissions.contains(originsFor(origin)))) {
      await approve("Page access", pageAddress(frame), origin);
    }
    signal.throwIfAborted();
    await tab.adopt(id, frame);
    return { tabId: id, origin, ready: true };
  }

  async function list() {
    const rows = await chrome.tabs.query({ windowId: tab.windowId });
    const tabs = (
      await Promise.all(
        rows.map(async (row) => {
          const address = row.url ? row : await frameOf(row.id).catch(() => null);
          if (!address || !pageAddress(address)) return null;
          return {
            tabId: row.id,
            active: row.active,
            origin: new URL(address.url).origin,
            title: row.title?.slice(0, 160),
            canClose: owned.has(row.id),
          };
        }),
      )
    ).filter(Boolean);
    await approve("list_tabs", JSON.stringify(tabs, null, 2));
    await tab.checkActive();
    listed.clear();
    for (const t of tabs) listed.add(t.tabId);
    return { tabs };
  }

  return async (name, a) => {
    signal.throwIfAborted();
    if (name === "wait_for_page") {
      const frame = await wait(tab.id, a.timeout_ms);
      await tab.checkActive(true);
      await approve(name, pageAddress(frame), new URL(frame.url).origin);
      return bind(tab.id, frame, new URL(frame.url).origin);
    }
    await tab.checkActive();
    if (name === "list_tabs") return list();
    if (name === "open_tab" || name === "navigate_page") {
      const u = new URL(a.url);
      if (u.protocol !== "https:" || u.username || u.password || !pageAddress({ url: u.href }))
        throw Error("HTTPS required");
      await approve(name, u.href, u.origin);
      await tab.checkActive();
      signal.throwIfAborted();
      if (name === "open_tab") {
        const created = await chrome.tabs.create({ windowId: tab.windowId, active: true, url: u.href });
        owned.set(created.id, tab.id);
        return bind(created.id, await wait(created.id), u.origin);
      }
      const before = await frameOf(tab.id);
      signal.throwIfAborted();
      if (before?.url === u.href) return bind(tab.id, await wait(tab.id), u.origin);
      await chrome.tabs.update(tab.id, { url: u.href });
      return bind(tab.id, await wait(tab.id, 30000, before), u.origin);
    }
    if (name === "go_back") {
      const before = await frameOf(tab.id);
      if (!before || !pageAddress(before)) throw unavailable();
      await approve(name, tr("Back from ", "Назад со страницы ") + pageAddress(before));
      await tab.checkActive();
      signal.throwIfAborted();
      await chrome.tabs.goBack(tab.id);
      return bind(tab.id, await wait(tab.id, 30000, before), new URL(before.url).origin);
    }
    const id = a.tabId;
    if (name === "close_tab" && !owned.has(id))
      throw Error(
        tr(
          "Only tabs opened in this chat can be closed.",
          "Можно закрыть только вкладки, открытые в этом чате.",
        ),
      );
    if (!owned.has(id) && !listed.has(id)) throw Error("Call list_tabs first");
    const row = await get(id);
    const frame = await frameOf(id);
    if (!frame || !pageAddress(frame) || row.pendingUrl) throw unavailable();
    const origin = new URL(frame.url).origin;
    const switching = name === "switch_tab";
    await approve(
      name,
      "#" + id + " · " + pageAddress(frame) + (row.title ? "\n" + row.title : ""),
      switching ? origin : undefined,
    );
    await tab.checkActive();
    const current = await get(id);
    const latest = await frameOf(id);
    if (current.pendingUrl || latest?.documentId !== frame.documentId || latest?.url !== frame.url)
      throw changed();
    signal.throwIfAborted();
    if (switching) {
      await chrome.tabs.update(id, { active: true });
      const loaded = await wait(id);
      if (loaded.documentId !== frame.documentId) throw changed();
      return bind(id, loaded, origin);
    }
    if (name !== "close_tab") throw unavailable();
    const parentId = owned.get(id);
    if (current.active) {
      const parent = await get(parentId).catch(() => null);
      if (!parent || parent.pendingUrl)
        throw Error(
          tr(
            "Switch to another tab before closing this one.",
            "Перед закрытием переключитесь на другую вкладку.",
          ),
        );
      signal.throwIfAborted();
      await chrome.tabs.update(parent.id, { active: true });
    }
    await chrome.tabs.remove(id);
    owned.delete(id);
    listed.delete(id);
    for (const [child, parent] of owned) if (parent === id) owned.set(child, parentId);
    if (current.active) await tab.adopt(parentId);
    return { closed: id, tabId: tab.id };
  };
}
