// SPDX-License-Identifier: MPL-2.0
import { $, el, button } from "./ui.js";
import { tr } from "../lib/ai/web-client.js";

export function pastedText(input, changed) {
  const box = $("pastedText");
  let items = [],
    previous = input.value,
    before;
  function render() {
    box.replaceChildren();
    for (const [index, item] of items.entries()) {
      const card = el("div", null, "paste-card");
      const toggle = el("button"),
        title = el("b", tr("Pasted text", "Вставка") + " " + (index + 1));
      const size = item.text.length.toLocaleString(document.documentElement.lang);
      toggle.append(
        title,
        el("small", size + tr(" chars", " зн.") + " · " + item.lines + tr(" lines", " стр.")),
        el("span", item.text.trimStart().slice(0, 120)),
      );
      toggle.setAttribute("aria-expanded", "false");
      toggle.title = tr("Show or hide text", "Показать или скрыть текст");
      const preview = el("pre");
      preview.hidden = true;
      toggle.onclick = () => {
        preview.hidden = !preview.hidden;
        preview.textContent = preview.hidden ? "" : item.text;
        toggle.setAttribute("aria-expanded", String(!preview.hidden));
        if (!preview.hidden) card.scrollIntoView({ block: "nearest" });
      };
      const remove = button("x", tr("Remove pasted text", "Удалить вставку"), () => {
        items = items.filter((other) => other !== item);
        render();
        changed();
        input.focus();
      });
      card.append(toggle, remove, preview);
      box.append(card);
    }
  }
  // Keep offsets in the editable text, without exposing placeholder tokens to the model.
  function sync() {
    const value = input.value;
    if (previous !== value && items.length) {
      let start = 0,
        end = previous.length,
        tail = value.length;
      const limit = before ?? Math.min(end, tail);
      while (start < limit && start < tail && previous[start] === value[start]) start++;
      while (end > start && tail > start && previous[end - 1] === value[tail - 1]) {
        end--;
        tail--;
      }
      for (const item of items) {
        if (item.at > start) item.at = item.at >= end ? item.at + tail - end : start;
      }
    }
    previous = value;
    before = undefined;
  }
  input.addEventListener("beforeinput", () => (before = input.selectionStart));
  input.addEventListener("paste", (e) => {
    if (!e.clipboardData || e.clipboardData.files.length) return;
    const text = e.clipboardData.getData("text/plain").replace(/\r\n?/g, "\n");
    const lines = text.split("\n").length;
    if (text.length < 1000 && lines < 15) return;
    e.preventDefault();
    const at = input.selectionStart;
    before = at;
    input.setRangeText("", at, input.selectionEnd, "end");
    sync();
    items.push({ at, text, lines, atEnd: at === input.value.length });
    items.sort((a, b) => a.at - b.at);
    render();
    changed();
    box.scrollTop = box.scrollHeight;
  });
  function value() {
    sync();
    let offset = 0,
      result = "";
    for (const item of items) {
      result += previous.slice(offset, item.at);
      if (offset === item.at && result && !result.endsWith("\n")) result += "\n";
      result += item.text;
      if (item.atEnd && item.at < previous.length && !result.endsWith("\n")) result += "\n";
      offset = item.at;
    }
    return result + previous.slice(offset);
  }
  return {
    value,
    render,
    get count() {
      return items.length;
    },
    get startsWithPaste() {
      return items[0]?.at === 0;
    },
    clear() {
      items = [];
      previous = input.value;
      render();
    },
  };
}
