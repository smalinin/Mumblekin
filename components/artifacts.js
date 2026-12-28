// SPDX-License-Identifier: MPL-2.0
import { openViewer, previewFrame } from "./artifact-view.js";
import { tr } from "../lib/ai/web-client.js";
import { el, button, icon } from "./ui.js";

function download(source, svg) {
  const link = el("a");
  link.download = svg ? "chart.svg" : "artifact.html";
  link.href = URL.createObjectURL(new Blob([source], { type: svg ? "image/svg+xml" : "text/html;charset=utf-8" }));
  link.click();
  setTimeout(() => URL.revokeObjectURL(link.href), 30000);
}

export function artifacts(body) {
  for (const code of body.querySelectorAll("pre > code:is(.language-html,.language-artifact,.language-svg)")) {
    const pre = code.parentElement;
    if (pre.closest(".artifact")) continue;
    const source = code.textContent;
    const svg = code.classList.contains("language-svg");
    if (svg ? !/<svg[\s>]/i.test(source) : !source.trim()) continue;
    const card = el("section", null, "artifact");
    const bar = el("div", null, "artifact-bar");
    const label = svg ? tr("SVG chart", "График SVG") : tr("HTML app", "HTML-приложение");
    const title = source.match(/<title>([^<>]{1,120})<\/title>/i)?.[1]?.trim() || label;
    const heading = el("strong", title);
    heading.title = title;
    const warning = el("small", tr(
      "Preview runs generated code. Review it first. Do not enter sensitive data.",
      "Просмотр запускает созданный код. Сначала проверьте его. Не вводите личные данные.",
    ));
    const preview = el("button", tr("Preview", "Просмотр"));
    const showCode = el("button", tr("Code", "Код"));
    const stop = button("stop", tr("Stop", "Остановить"), () => {
      if (document.fullscreenElement === card) document.exitFullscreen();
      frame?.remove();
      frame = null;
      display("idle");
    });
    const restart = button("repeat", tr("Restart at current size", "Перезапустить в текущем размере"), () => {
      if (!frame) return;
      const next = previewFrame(source, label);
      frame.replaceWith(next);
      frame = next;
    });
    const expand = button("maximize", "", () => {
      if (card.matches(":popover-open")) card.hidePopover();
      else {
        card.popover = "auto";
        card.showPopover();
      }
    });
    function size(full) {
      icon(expand, full ? "minimize" : "maximize", full ? tr("Collapse", "Свернуть") : tr("Expand", "Развернуть"));
    }
    card.ontoggle = () => {
      const full = card.matches(":popover-open");
      if (!full) card.removeAttribute("popover");
      size(full);
    };
    size(false);
    let restorePanel = false;
    const fullLabel = tr("Full screen", "На весь экран");
    const fullscreen = button("expand", fullLabel, async () => {
      if (document.fullscreenElement === card) return document.exitFullscreen();
      restorePanel = card.matches(":popover-open");
      // A sidebar can report fullscreenEnabled even though it cannot cover
      // the browser window. Only request native fullscreen in an actual tab.
      const tab = await chrome.tabs.getCurrent().catch(() => undefined);
      if (tab && document.fullscreenEnabled) {
        if (restorePanel) card.hidePopover();
        try {
          await card.requestFullscreen();
          return;
        } catch {
          if (restorePanel && card.isConnected) expand.click();
        }
      }
      try {
        await openViewer(source, title, tr("Close", "Закрыть"), tr("Copy code", "Копировать код"));
      } catch {
        if (!card.matches(":popover-open")) expand.click();
        warning.textContent = tr("Full screen unavailable in this browser.", "Полноэкранный режим недоступен.");
        warning.hidden = false;
      }
    });
    card.onfullscreenchange = () => {
      const active = document.fullscreenElement === card;
      icon(fullscreen, active ? "shrink" : "expand", active ? tr("Exit full screen", "Выйти из полноэкранного режима") : fullLabel);
      expand.hidden = active;
      if (!active && restorePanel && card.isConnected) expand.click();
    };
    const save = button("download", tr("Download original code (outside sandbox)", "Скачать исходник (вне песочницы)"),
      () => download(source, svg));
    let frame;
    function display(mode) {
      pre.hidden = mode !== "code";
      warning.hidden = !!frame;
      if (frame) frame.hidden = mode !== "preview";
      stop.hidden = !frame;
      restart.hidden = mode !== "preview";
      fullscreen.hidden = mode !== "preview" && document.fullscreenElement !== card;
      preview.setAttribute("aria-pressed", String(mode === "preview"));
      showCode.setAttribute("aria-pressed", String(mode === "code"));
    }
    showCode.onclick = () => display(pre.hidden ? "code" : frame ? "preview" : "idle");
    preview.onclick = () => {
      if (!frame) {
        frame = previewFrame(source, label);
        card.append(frame);
      }
      display("preview");
    };
    pre.replaceWith(card);
    // Move the existing Markdown copy action out of the collapsible code pane.
    const copy = pre.querySelector(":scope > button");
    bar.append(heading, preview, showCode, stop, save, fullscreen, restart);
    if (copy) {
      icon(copy, "copy", tr("Copy code", "Копировать код"));
      bar.append(copy);
    }
    bar.append(expand);
    card.append(bar, warning, pre);
    const snippet = code.classList.contains("language-html") && !/<(?:!doctype|html|body|script|svg|canvas|style)\b/i.test(source);
    display(snippet ? "code" : "idle");
  }
}
