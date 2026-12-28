// SPDX-License-Identifier: MPL-2.0
const db = new Promise((resolve, reject) => {
  const open = indexedDB.open("copilot", 3);
  open.onupgradeneeded = (event) => {
    if (event.oldVersion < 1) open.result.createObjectStore("chats", { keyPath: "id" });
    if (event.oldVersion < 3) open.result.createObjectStore("watches", { keyPath: "id" });
    if (event.oldVersion >= 2) return;
    const custom = open.result.createObjectStore("tools", { keyPath: "id" });
    custom.createIndex("name", "name", { unique: true });
  };
  open.onerror = () => reject(open.error);
  open.onsuccess = () => resolve(open.result);
});
async function op(store, method, ...args) {
  const base = await db;
  return new Promise((resolve, reject) => {
    const tx = base.transaction(store, ["getAll", "get"].includes(method) ? "readonly" : "readwrite");
    const req = tx.objectStore(store)[method](...args);
    tx.oncomplete = () => resolve(req.result);
    tx.onabort = () => reject(tx.error);
  });
}
export const all = async () => (await op("chats", "getAll")).sort((a, b) => b.updated - a.updated);
export const getChat = (id) => op("chats", "get", id);
export const remove = (id) => op("chats", "delete", id);
export function save(chat) {
  chat.updated = Date.now();
  if (!chat.temporary && chat.entries.length) return op("chats", "put", chat);
}
export const fresh = (temporary = false) => ({ id: crypto.randomUUID(), title: "", temporary, entries: [] });

export const allTools = () => op("tools", "getAll");
export const saveTool = (tool) => op("tools", "put", tool);
export const deleteTool = (id) => op("tools", "delete", id);

// Clear and insert within one transaction so a failed insert restores the old set.
export async function replaceTools(rows) {
  const base = await db;
  return new Promise((resolve, reject) => {
    const tx = base.transaction("tools", "readwrite");
    tx.oncomplete = () => resolve();
    tx.onabort = () => reject(tx.error);
    const store = tx.objectStore("tools");
    store.clear();
    for (const row of rows) store.add(row);
  });
}

export const getWatch = (id) => op("watches", "get", id);
export const saveWatch = (watch) => op("watches", "put", watch);
export const removeWatch = (id) => op("watches", "delete", id);
