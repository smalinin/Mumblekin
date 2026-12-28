// SPDX-License-Identifier: MPL-2.0
import { modelURL } from "./network.js";

const slot = (base) => "apiKey:" + modelURL(base);

export async function credentialFor(base) {
  if (base === "wllama://browser") return { key: "", remembered: false };
  const id = slot(base);
  const [local, session] = await Promise.all([
    chrome.storage.local.get(id),
    chrome.storage.session.get([id, "credential"]),
  ]);
  // Older versions kept one session credential for the active endpoint.
  const legacy = session.credential;
  return {
    key: local[id] || session[id] || (legacy?.base === base ? legacy.key : ""),
    remembered: !!local[id],
  };
}

export async function saveCredential(base, key, remember) {
  const id = slot(base);
  const { credential } = await chrome.storage.session.get("credential");
  if (credential?.base === base) await chrome.storage.session.remove("credential");
  const { local, session } = chrome.storage;
  if (key && remember) {
    await local.set({ [id]: key });
    await session.remove(id);
  } else {
    await local.remove(id);
    if (key) await session.set({ [id]: key });
    else await session.remove(id);
  }
}
