// SPDX-License-Identifier: MPL-2.0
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
      frame?.remove();
      frame = null;
      display("idle");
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
    const save = button("download", tr("Download original code (outside sandbox)", "Скачать исходник (вне песочницы)"),
      () => download(source, svg));
    let frame;
    function display(mode) {
      pre.hidden = mode !== "code";
      warning.hidden = !!frame;
      if (frame) frame.hidden = mode !== "preview";
      stop.hidden = !frame;
      preview.setAttribute("aria-pressed", String(mode === "preview"));
      showCode.setAttribute("aria-pressed", String(mode === "code"));
    }
    showCode.onclick = () => display(pre.hidden ? "code" : frame ? "preview" : "idle");
    preview.onclick = () => {
      if (!frame) {
        const view = el("iframe");
        view.title = label;
        view.setAttribute("sandbox", "allow-scripts");
        view.referrerPolicy = "no-referrer";
        view.src = new URL("../lib/tools/artifact-frame.html", import.meta.url).href;
        view.onload = () => {
          view.onload = null;
          view.contentWindow?.postMessage({ type: "dm-artifact", source }, "*");
        };
        frame = view;
        card.append(view);
      }
      display("preview");
    };
    pre.replaceWith(card);
    bar.append(heading, preview, showCode, stop, save, expand);
    card.append(bar, warning, pre);
    const snippet = code.classList.contains("language-html") && !/<(?:!doctype|html|body|script|svg|canvas|style)\b/i.test(source);
    display(snippet ? "code" : "idle");
  }
}
