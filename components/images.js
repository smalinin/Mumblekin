// SPDX-License-Identifier: MPL-2.0
import { $, el, button } from "./ui.js";
import { checkImages } from "../lib/ai/images.js";
import { tr } from "../lib/ai/web-client.js";
import { active, pageAddress } from "../lib/browser/tab.js";

export function picture(url) {
  const img = el("img");
  img.src = url;
  img.alt = tr("Image", "Изображение");
  return img;
}
function encode(source, x = 0, y = 0, w = source.width, h = source.height) {
  const canvas = el("canvas"),
    ratio = Math.min(1, 1600 / Math.max(w, h));
  canvas.width = Math.max(1, Math.round(w * ratio));
  canvas.height = Math.max(1, Math.round(h * ratio));
  const ctx = canvas.getContext("2d");
  ctx.fillStyle = "white";
  ctx.fillRect(0, 0, canvas.width, canvas.height);
  ctx.drawImage(source, x, y, w, h, 0, 0, canvas.width, canvas.height);
  const png = canvas.toDataURL();
  return png.length < 1400000 ? png : canvas.toDataURL("image/jpeg", 0.88);
}
export function attachments(cfg, status, changed) {
  const items = [],
    files = $("pictures"),
    box = $("attachments"),
    dialog = $("cropDialog"),
    canvas = $("crop");
  let loading = false,
    epoch = 0;
  function render() {
    box.replaceChildren();
    items.forEach((url, i) => {
      const wrap = el("div");
      const remove = button("x", tr("Remove image", "Убрать изображение"), () => {
        items.splice(i, 1);
        render();
      });
      remove.disabled = $("attach").disabled;
      wrap.append(picture(url), remove);
      box.append(wrap);
    });
    changed();
  }
  function check(n = 1) {
    checkImages(cfg);
    if (items.length + n > 4) throw Error(tr("Up to 4 images per message", "До 4 изображений в сообщении"));
  }
  async function process(task, n = 1) {
    if (loading || $("attach").disabled) return;
    loading = true;
    const id = epoch;
    try {
      check(n);
      const urls = await task();
      if (id !== epoch || !urls.length) return;
      check(urls.length);
      items.push(...urls);
      render();
      status("");
      $("input").focus();
    } catch (e) {
      if (id === epoch) status(e.message);
    } finally {
      loading = false;
    }
  }
  function add(batch) {
    if (!batch.length) return;
    process(async () => {
      const urls = [];
      for (const file of batch) {
        if (!["image/png", "image/jpeg", "image/webp"].includes(file.type) || file.size > 12 * 1024 * 1024)
          throw Error(tr("Use PNG, JPEG or WebP up to 12 MiB", "Нужны PNG, JPEG или WebP до 12 МиБ"));
        const bitmap = await createImageBitmap(file);
        try {
          urls.push(encode(bitmap));
        } finally {
          bitmap.close();
        }
      }
      return urls;
    }, batch.length);
  }
  $("attach").onclick = () => {
    try {
      check();
      files.click();
    } catch (e) {
      status(e.message);
    }
  };
  files.onchange = () => {
    add([...files.files]);
    files.value = "";
  };
  $("input").onpaste = (e) => {
    if (e.clipboardData.files.length) {
      e.preventDefault();
      add([...e.clipboardData.files]);
    }
  };
  for (const type of ["dragover", "drop"])
    document.addEventListener(type, (e) => {
      if (!e.dataTransfer.types.includes("Files")) return;
      e.preventDefault();
      if (type === "drop" && !document.querySelector("dialog[open]")) add([...e.dataTransfer.files]);
    });
  $("capture").onclick = () =>
    process(async () => {
      const tab = await active();
      if (!pageAddress(tab))
        throw Error(
          tr(
            "Click the extension icon on a web page first",
            "Сначала нажмите значок расширения на веб-странице",
          ),
        );
      const url = await chrome.tabs.captureVisibleTab(tab.windowId, { format: "png" }).catch((e) => {
        if (e.message.includes("activeTab"))
          throw Error(
            tr(
              "Click the extension icon on the tab to allow capture",
              "Для снимка нажмите значок расширения на этой вкладке",
            ),
          );
        throw e;
      });
      const next = await active();
      if (next.id !== tab.id || next.url !== tab.url) throw Error(tr("Tab changed", "Вкладка изменилась"));
      const img = picture(url);
      await img.decode();
      canvas.width = img.naturalWidth;
      canvas.height = img.naturalHeight;
      const ctx = canvas.getContext("2d");
      let start, rect;
      function draw() {
        ctx.drawImage(img, 0, 0);
        if (!rect) return;
        ctx.fillStyle = "#0009";
        ctx.fillRect(0, 0, canvas.width, canvas.height);
        ctx.drawImage(img, ...rect, ...rect);
      }
      function point(e) {
        const b = canvas.getBoundingClientRect();
        return [
          Math.max(0, Math.min(canvas.width, ((e.clientX - b.left) * canvas.width) / b.width)),
          Math.max(0, Math.min(canvas.height, ((e.clientY - b.top) * canvas.height) / b.height)),
        ];
      }
      canvas.onpointerdown = (e) => {
        canvas.setPointerCapture(e.pointerId);
        start = point(e);
      };
      canvas.onpointermove = (e) => {
        if (!start) return;
        const [x, y] = point(e),
          [a, b] = start;
        rect = [Math.min(x, a), Math.min(y, b), Math.abs(x - a), Math.abs(y - b)];
        draw();
      };
      canvas.onpointerup = canvas.onpointercancel = () => {
        start = null;
      };
      $("fullShot").onclick = () => {
        rect = null;
        draw();
      };
      draw();
      dialog.returnValue = "";
      $("keepShot").onclick = () => dialog.close("keep");
      await new Promise((resolve) => {
        dialog.onclose = resolve;
        dialog.showModal();
      });
      canvas.width = 1;
      canvas.onpointerdown =
        canvas.onpointermove =
        canvas.onpointerup =
        canvas.onpointercancel =
        $("fullShot").onclick =
          null;
      if (dialog.returnValue !== "keep") return [];
      if (rect && (rect[2] < 1 || rect[3] < 1)) throw Error(tr("Empty selection", "Пустая область"));
      return [encode(img, ...(rect || []))];
    });
  return {
    items,
    get loading() {
      return loading;
    },
    clear() {
      epoch++;
      items.length = 0;
      render();
    },
  };
}
