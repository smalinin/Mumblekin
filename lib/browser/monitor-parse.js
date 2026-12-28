// SPDX-License-Identifier: MPL-2.0
import { monitorText } from "./monitor-text.js";

chrome.runtime.onMessage.addListener((message, sender, respond) => {
  if (message?.type !== "monitor.parse" || sender.id !== chrome.runtime.id) return;
  try {
    respond({ text: monitorText(message.html, message.selector) });
  } catch (e) {
    respond({ error: e.message });
  }
});
