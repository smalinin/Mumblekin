// SPDX-License-Identifier: MPL-2.0
import { button, el } from "./ui.js";
import { tr } from "../lib/ai/web-client.js";
import { isSubmitKey } from "./commands.js";

// Older direct previews stored the command and a localized placeholder.
// Old /js outputs have no reliable boundary between source and result.
function original(entry) {
  if (entry.role === "user") return entry.content;
  if (!entry.direct) return;
  if (entry.prompt) return entry.prompt;
  if (entry.name !== "/js" && entry.content.startsWith(entry.name)) {
    const end = entry.content.lastIndexOf("\n");
    if (end > 0) return entry.content.slice(0, end);
  }
}

export function messageActions(block, body, entry, cfg, send, busy) {
  const text = original(entry);
  if (!text) return;
  const actions = el("div", null, "message-actions");
  const repeat = button("repeat", tr("Resend", "Отправить повторно"), () => send({ entry, prompt: text }));
  const edit = button("pencil", tr("Edit and resend", "Изменить и отправить заново"), () => {
    const box = el("div", null, "message-editor");
    const area = el("textarea");
    area.setAttribute("aria-label", edit.title);
    area.value = text;
    const controls = el("div", null, "buttons");
    const cancel = el("button", tr("Cancel", "Отмена"));
    const submit = el("button", tr("Resend", "Отправить"), "primary");
    const close = () => {
      box.remove();
      body.hidden = false;
      actions.hidden = false;
      edit.focus();
    };
    cancel.onclick = close;
    submit.onclick = () => {
      const prompt = area.value.trim();
      if (prompt) send({ entry, prompt });
      else area.focus();
    };
    area.onkeydown = (e) => {
      if (e.isComposing) return;
      if (e.key === "Escape") close();
      else if (isSubmitKey(e, cfg)) {
        e.preventDefault();
        if (!e.repeat) submit.click();
      }
    };
    area.oninput = () => {
      area.style.height = "auto";
      area.style.height = area.scrollHeight + 4 + "px";
    };
    controls.append(cancel, submit);
    box.append(area, controls);
    actions.hidden = true;
    body.hidden = true;
    block.append(box);
    area.oninput();
    area.focus();
    area.setSelectionRange(area.value.length, area.value.length);
    controls.scrollIntoView({ block: "nearest" });
  });
  edit.disabled = repeat.disabled = busy;
  actions.append(edit, repeat);
  if (entry.direct) block.prepend(actions);
  else block.querySelector(".bar").insertBefore(actions, block.querySelector(".bar button"));
}

export function truncateChat(session, index) {
  session.entries.length = index;
  session.tokenUsage = null;
  delete session.routing;
  // The summary covers only completed user/assistant messages, excluding tools.
  const kept = session.entries.filter(
    (e) => (e.role === "user" || e.role === "assistant") && !e.interrupted,
  ).length;
  if (session.covered > kept || !session.covered) {
    session.covered = 0;
    session.memory = "";
  }
}
