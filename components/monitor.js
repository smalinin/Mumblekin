// SPDX-License-Identifier: MPL-2.0
import { $, el } from "./ui.js";
import { active } from "../lib/browser/tab.js";
import { getWatch } from "../lib/browser/store.js";
import { watchFields, watchText } from "../lib/browser/monitor.js";
import { originsFor } from "../lib/browser/network.js";
import { tr } from "../lib/ai/web-client.js";

export function watchState(state) {
  if (state === "baseline") return tr("Baseline saved", "Исходный текст сохранён");
  if (state === "changed") return tr("Page changed", "Страница изменилась");
  return tr("No changes", "Без изменений");
}

export function watchCard(card, task, format) {
  const link = el("a", task.url);
  link.href = task.url;
  link.target = "_blank";
  link.rel = "noopener noreferrer";
  card.append(link);
  if (task.selector) card.append(el("small", task.selector));
  const last = task.runs[0];
  if (last?.state) card.append(el("small", watchState(last.state) + " · " + format(last.time), "watch-" + last.state));
  if (task.lastChange && last?.state !== "changed")
    card.append(el("small", tr("Last change · ", "Последнее изменение · ") + format(task.lastChange)));
  const history = el("details", null, "watch-history");
  const title = el("summary", tr("Changes and current text", "Изменения и текущий текст"));
  history.append(title);
  history.ontoggle = async () => {
    if (!history.open) return;
    const saved = await getWatch(task.id);
    history.replaceChildren(title);
    if (!saved) return history.append(el("small", tr("Waiting for first check", "Ожидается первая проверка")));
    for (const [index, diff] of saved.changes.entries()) {
      const row = el("details");
      row.open = index === 0;
      row.append(el("summary", format(diff.time)));
      for (const key of ["before", "after"]) {
        const part = el("div", null, "watch-text");
        const old = key === "before";
        part.append(el("b", old ? tr("Before", "Было") : tr("After", "Стало")),
          diff.prefix, el(old ? "del" : "ins", diff[key]), diff.suffix);
        row.append(part);
      }
      if (diff.shortened) row.append(el("small", tr("Long change truncated", "Длинное изменение сокращено")));
      history.append(row);
    }
    const current = el("details");
    current.open = !saved.changes.length;
    current.append(el("summary", tr("Current text", "Текущий текст")), el("div", saved.text, "watch-text"));
    history.append(current);
  };
  card.append(history);
}

export async function watchDraft(url) {
  let tab;
  if (!url) {
    tab = await active();
    url = tab?.url || "";
  }
  let title = "";
  try {
    const target = watchFields({ url });
    url = target.url;
    title = (tab?.title || new URL(url).hostname).slice(0, 100);
  } catch {
    if (tab) url = "";
  }
  return { kind: "watch", title, url, repeat: "interval", minutes: 60, next: Date.now() + 3600000 };
}

export function setupWatch(form, reason) {
  const f = form.elements, preview = $("watchPreview"), output = $("watchOutput");
  let controller;
  function reset() {
    controller?.abort();
    output.hidden = true;
    output.textContent = "";
  }
  f.url.oninput = f.selector.oninput = reset;
  $("scheduler").addEventListener("close", reset);
  preview.onclick = async () => {
    reset();
    const current = controller = new AbortController();
    preview.disabled = true;
    output.hidden = false;
    output.textContent = tr("Loading…", "Загрузка…");
    try {
      const target = watchFields({ url: f.url.value, selector: f.selector.value });
      if (!(await chrome.permissions.request(originsFor(target.url)))) throw Error("watchPermission");
      const text = await watchText(target, current.signal);
      if (!current.signal.aborted) output.textContent = text;
    } catch (e) {
      if (!current.signal.aborted) output.textContent = reason(e.message);
    } finally { preview.disabled = false; }
  };
  return reset;
}
