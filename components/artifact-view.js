// SPDX-License-Identifier: MPL-2.0
export function previewFrame(source, title) {
  const view = document.createElement("iframe");
  view.title = title;
  view.setAttribute("sandbox", "allow-scripts");
  view.referrerPolicy = "no-referrer";
  view.src = new URL("../lib/tools/artifact-frame.html", import.meta.url).href;
  view.onload = () => {
    view.onload = null;
    view.contentWindow?.postMessage({ type: "dm-artifact", source }, "*");
  };
  return view;
}

// Some sidebar hosts deny the Fullscreen API. Pass the original source once,
// without putting it in the URL or persistent storage.
export async function openViewer(source, title, closeLabel) {
  const id = crypto.randomUUID();
  const channel = new BroadcastChannel(id);
  const timeout = setTimeout(() => channel.close(), 15000);
  channel.onmessage = ({ data }) => {
    if (data !== "ready") return;
    channel.postMessage({ source, title, closeLabel });
    channel.close();
    clearTimeout(timeout);
  };
  try {
    await chrome.windows.create({
      url: chrome.runtime.getURL("components/artifact-view.html#" + id),
      state: "fullscreen",
      type: "popup",
    });
  } catch (error) {
    clearTimeout(timeout);
    channel.close();
    throw error;
  }
}
