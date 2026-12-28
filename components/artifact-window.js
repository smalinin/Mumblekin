// SPDX-License-Identifier: MPL-2.0
import { button, icon } from "./ui.js";
import { previewFrame } from "./artifact-view.js";

const close = document.querySelector("button");
close.onclick = () => window.close();
const id = location.hash.slice(1);
if (/^[a-f0-9-]{36}$/.test(id)) {
  const channel = new BroadcastChannel(id);
  channel.onmessage = ({ data }) => {
    channel.close();
    document.querySelector("strong").textContent = data.title;
    close.textContent = data.closeLabel;
    const copy = button("copy", data.copyLabel, async () => {
      try {
        await navigator.clipboard.writeText(data.source);
        icon(copy, "check", data.copyLabel);
      } catch {
        icon(copy, "x", data.copyLabel);
      }
      setTimeout(() => icon(copy, "copy", data.copyLabel), 1200);
    });
    close.before(copy);
    document.body.append(previewFrame(data.source, data.title));
  };
  channel.postMessage("ready");
}
