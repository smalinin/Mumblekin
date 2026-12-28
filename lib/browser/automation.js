// SPDX-License-Identifier: MPL-2.0
import { roleAllows } from "../ai/roles.js";
import { navigation, navigationSpecs, isNavigation } from "./navigation.js";
import { smartlabDraft } from "./smartlab.js";
import { snapshot } from "./tab.js";
import { pageDOM, pageEditor } from "./page-dom.js";
import { checkImages } from "../ai/images.js";
import { tr } from "../ai/web-client.js";
import { originsFor } from "./network.js";

const string = { type: "string", maxLength: 16000 },
  id = { ...string, maxLength: 80 },
  frame = { type: "integer", minimum: 0, maximum: 2147483647 },
  offset = frame;
const field = { id, value: string },
  query = {
    frame,
    label: string,
    role: string,
    offset,
    limit: {
      type: "integer",
      minimum: 1,
      description: "Number of elements, capped at 80. Use nextOffset to continue.",
    },
  };
const object = (properties, required) => ({
  type: "object",
  properties,
  required,
  additionalProperties: false,
});
const specs = [
  [
    "smartlab_post",
    "Fill a draft on https://smart-lab.ru/topic/add/ in classic TinyMCE. Use Markdown. Supply title and content. Optional blog/comments are exact dropdown labels. Only supply optional fields requested by the user. Default empty mode protects drafts. Replace only on explicit request. Do not publish, accept rules or submit.",
    {
      title: string,
      content: string,
      blog: string,
      comments: string,
      tags: { type: "array", maxItems: 7, items: { type: "string", maxLength: 100 } },
      hide_from_main: { type: "boolean" },
      format: { type: "string", enum: ["markdown", "html", "text"] },
      mode: { type: "string", enum: ["empty", "replace"] },
    },
    ["title", "content"],
  ],
  [
    "smartlab_comment",
    "Prepare a new comment on the active Smart-Lab article using TinyMCE. Markdown by default. Never publishes. Leave mode empty unless the user explicitly requests append or replace. Stop after drafting. Do not use click or submit.",
    {
      content: string,
      format: { type: "string", enum: ["markdown", "html", "text"] },
      mode: { type: "string", enum: ["empty", "append", "replace"] },
    },
    ["content"],
  ],
  ["get_frames", "List frame IDs, parent IDs and origins."],
  [
    "inspect_page",
    "List visible links and controls with stable IDs. offset and limit count elements (up to 80). Use read_current_tab for page text.",
    query,
  ],
  ["inspect_frame", "Inspect controls inside the specified frame.", query, ["frame"]],
  [
    "read_frame",
    "Read text in a frame. offset and limit count characters. Continue at nextOffset.",
    { frame, offset, limit: { type: "integer", minimum: 1, maximum: 12000 } },
    ["frame"],
  ],
  ["get_forms", "List forms and fields.", query],
  ["get_element", "Inspect an element by inspected ID.", { id }, ["id"]],
  ["get_editor", "Detect editors or inspect an editor by ID.", { ...query, id }],
  ["wait_for_frame", "Wait up to 5s for a frame matching origin or ID.", { frame, origin: string }],
  ["wait_for_element", "Wait up to 5s for visible control by label.", query, ["label"]],
  ["scroll_to", "Scroll an element into view.", { id }, ["id"]],
  ["capture_page", "Request screenshot of visible tab for Vision."],
  ["fill_field", "Set a text input or textarea.", field, ["id", "value"]],
  [
    "fill_form",
    "Fill text fields in order. Stops on error. Not atomic.",
    { fields: { type: "array", maxItems: 20, items: object(field, ["id", "value"]) } },
    ["fields"],
  ],
  ["select_option", "Choose by label or value.", field, ["id", "value"]],
  ["set_checkbox", "Set checkbox or select radio.", { id, checked: { type: "boolean" } }, ["id", "checked"]],
  [
    "set_editor_content",
    "Replace editor contents. Use markdown source and target bbcode for forums.",
    {
      id,
      content: string,
      format: { type: "string", enum: ["markdown", "html", "text", "bbcode"] },
      target: { type: "string", enum: ["markdown", "html", "text", "bbcode"] },
    },
    ["id", "content"],
  ],
  ["click_element", "Click a button or link after confirmation.", { id }, ["id"]],
  ["submit_form", "Request submission after explicit confirmation.", { id }, ["id"]],
  ...navigationSpecs,
];
export const pageTools = specs.map(([name, description, props = {}, required = []]) => ({
  type: "function",
  function: { name, description, parameters: object(props, required) },
}));
export const isPageTool = (name) => pageTools.some((t) => t.function.name === name);
export function pageEnabled(cfg, name) {
  return roleAllows(cfg, name) && cfg.pageTools?.includes(name) && (name !== "capture_page" || canSee(cfg));
}
function canSee(cfg) {
  try {
    checkImages(cfg);
    return true;
  } catch {
    return false;
  }
}
export function automation({ tab, cfg, approve, signal, session }) {
  const navigate = navigation({ tab, approve, signal, session });
  const refs = new Map();
  let used = false;
  async function ask(name, detail, origin, read = false, documentId) {
    const key = JSON.stringify([cfg.base, cfg.model, tab.origin, origin, name]);
    const known = /^https?:/.test(origin) && /^https?:/.test(tab.origin);
    const site = known && read && cfg.pageConsent === "site";
    if (site && cfg.pageGrants?.includes(key)) return;
    const decision = await approve(
      name,
      origin + "\n" + detail,
      undefined,
      signal,
      undefined,
      known && (read || documentId) ? { origin, documentId, read } : undefined,
    );
    if (site && decision === "site") {
      cfg.pageGrants = [...new Set([...(cfg.pageGrants || []), key])];
      await chrome.storage.local.set({ pageGrants: cfg.pageGrants });
    }
  }
  async function frames() {
    signal.throwIfAborted();
    await tab.verify();
    const rows = await chrome.webNavigation.getAllFrames({ tabId: tab.id });
    return rows
      .filter((r) => !r.documentLifecycle || r.documentLifecycle === "active")
      .map((r) => ({ ...r, origin: new URL(r.url).origin }));
  }
  async function locate(a) {
    const ref = a.id ? refs.get(a.id) : null;
    if (a.id && !ref) throw Error("Unknown ID. Inspect first.");
    const f = (await frames()).find((r) => r.frameId === (ref?.frameId ?? a.frame ?? 0));
    if (!f || (ref && ref.documentId !== f.documentId)) throw Error("Frame changed. Inspect again.");
    return f;
  }
  async function execute(f, func, args, world = "ISOLATED") {
    signal.throwIfAborted();
    await tab.verify();
    const [row] = await chrome.scripting.executeScript({
      target: { tabId: tab.id, documentIds: [f.documentId] },
      world,
      func,
      args,
    });
    if (!row?.result || row.result.error) throw Error(row?.result?.error || "Page action unavailable");
    return row.result;
  }
  async function access(f) {
    if (!f.frameId || f.origin === tab.origin || !/^https?:/.test(f.origin)) return;
    if (!(await chrome.permissions.contains(originsFor(f.origin))))
      await approve("Frame access", f.origin, f.origin);
  }
  const dom = (f, op, a) =>
    execute(f, pageDOM, [op, { ...a, prefix: "f" + f.frameId + "-" + f.documentId.slice(0, 8) + "-" }]);
  async function run(name, a) {
    if (!pageEnabled(cfg, name)) throw Error("Page tool unavailable");
    if (isNavigation(name)) {
      const result = await navigate(name, a);
      if (name !== "list_tabs") refs.clear();
      used = true;
      return result;
    }
    used = true;
    const until = Date.now() + 5000;
    if (name === "get_frames" || name === "wait_for_frame") {
      do {
        const rows = (await frames())
          .map(({ frameId, parentFrameId, origin }) => ({ frame: frameId, parent: parentFrameId, origin }))
          .filter(
            (r) => (a.frame === undefined || a.frame === r.frame) && (!a.origin || a.origin === r.origin),
          );
        if (rows.length || name === "get_frames") {
          await ask(name, JSON.stringify(rows, null, 2), tab.origin, true);
          await tab.verify();
          return { frames: rows };
        }
        await new Promise((r) => setTimeout(r, 200));
      } while (Date.now() < until);
      throw Error("Frame timeout");
    }
    if (name === "smartlab_comment" || name === "smartlab_post") {
      if (!["https://smart-lab.ru", "https://www.smart-lab.ru"].includes(tab.origin))
        throw Error(tr("Open a Smart-Lab article.", "Откройте статью на Smart-Lab."));
      const f = await locate({});
      const post =
        name === "smartlab_post"
          ? Object.fromEntries(Object.entries(a).filter(([k]) => !["content", "format", "mode"].includes(k)))
          : null;
      if (post) {
        if (!/^\/topic\/add\/?$/.test(new URL(f.url).pathname))
          throw Error("Open https://smart-lab.ru/topic/add/");
        if (
          post.tags &&
          (!post.tags.length ||
            post.tags.length > 7 ||
            post.tags.some((t) => /[,;\r\n]/.test(t)) ||
            new Set(post.tags.map((t) => t.trim().toLowerCase())).size !== post.tags.length)
        )
          throw Error("Provide 1–7 distinct tags without separators");
      }
      const { formatPost } = await import("./format.js");
      const { html, text } = formatPost(a.content, a.format || "markdown");
      if (!text.trim()) throw Error("Empty draft");
      const mode = a.mode || "empty";
      const action =
        mode === "replace"
          ? tr("Replace existing draft", "Заменить существующий черновик")
          : mode === "append"
            ? tr("Append to draft", "Добавить в конец черновика")
            : tr("Fill only an empty editor", "Заполнить только пустой редактор");
      await ask(
        name,
        action +
          tr(" · No publication", " · Без публикации") +
          "\n" +
          new URL(f.url).pathname +
          (post ? "\n" + JSON.stringify(post, null, 2) : "") +
          "\n\n" +
          text +
          "\n\nHTML\n" +
          html,
        tab.origin,
        false,
        mode === "empty" ? f.documentId : undefined,
      );
      signal.throwIfAborted();
      tab.invalidate();
      const result = await execute(f, smartlabDraft, [html, mode, post], "MAIN");
      if (result.verified !== true) throw Error("Check draft manually");
      return {
        draft: true,
        verified: true,
        published: false,
        ...(post?.tags ? { tags: "Entered. Check tag availability on Smart-Lab." } : {}),
      };
    }
    if (name === "capture_page") {
      checkImages(cfg);
      await tab.verify();
      const url = await chrome.tabs.captureVisibleTab(tab.windowId, { format: "png" });
      await tab.verify();
      const img = new Image();
      img.src = url;
      await img.decode();
      const canvas = document.createElement("canvas"),
        ratio = Math.min(1, 1600 / Math.max(img.width, img.height));
      canvas.width = img.width * ratio;
      canvas.height = img.height * ratio;
      canvas.getContext("2d").drawImage(img, 0, 0, canvas.width, canvas.height);
      const image = canvas.toDataURL("image/jpeg", 0.9);
      await approve(name, tab.origin, undefined, signal, image);
      await tab.verify();
      return { image };
    }
    if (name === "fill_form") {
      const updated = [];
      for (const field of a.fields) {
        try {
          await edit("fill_field", field);
          updated.push(field.id);
        } catch (e) {
          if (e.name === "NotAllowedError" || signal.aborted) throw e;
          return { updated, error: e.message };
        }
      }
      return { updated };
    }
    if (
      [
        "fill_field",
        "select_option",
        "set_checkbox",
        "click_element",
        "submit_form",
        "scroll_to",
        "set_editor_content",
      ].includes(name)
    )
      return edit(name, a);
    const f = await locate(a);
    await access(f);
    let result;
    do {
      if (name === "read_frame") {
        const data = await execute(f, snapshot, []);
        const offset = a.offset ?? 0;
        const end = offset + (a.limit ?? 12000);
        result = {
          title: data.title,
          text: data.text.slice(offset, end),
          length: data.text.length,
          offset,
          nextOffset: end < data.text.length ? end : null,
        };
      } else result = await dom(f, name, a);
      if (name !== "wait_for_element" || result.total) break;
      await new Promise((r) => setTimeout(r, 200));
    } while (Date.now() < until);
    await ask(name, JSON.stringify(result, null, 2), f.origin, true);
    await tab.verify();
    for (const element of result.elements || []) refs.set(element.id, f);
    return result;
  }
  async function edit(name, a) {
    const f = await locate(a);
    const info = await dom(f, "get_element", a);
    const details = { ...a, expected: JSON.stringify(info, Object.keys(info).sort()) };
    if (name === "set_editor_content") {
      const { formatPost } = await import("./format.js");
      const fmt = a.format || "markdown",
        output = formatPost(a.content, fmt);
      const target = a.target || (info.editor === "bbcode" ? "bbcode" : fmt);
      details.value =
        target === "html"
          ? output.html
          : target === "bbcode" && fmt !== "bbcode"
            ? output.bb
            : target === "text"
              ? output.text
              : a.content;
      details.marker = crypto.randomUUID();
      details.html = output.html;
      details.text = output.text;
    }
    await ask(
      name,
      tr(
        "May change or publish data. Review the target and content.",
        "Возможно изменение или публикация данных. Проверьте цель и содержимое.",
      ) +
        "\n" +
        JSON.stringify(info) +
        "\n" +
        (details.value ?? JSON.stringify(a)),
      f.origin,
      false,
      ["fill_field", "select_option", "scroll_to"].includes(name) ? f.documentId : undefined,
    );
    signal.throwIfAborted();
    const result = await dom(f, name, details);
    tab.invalidate();
    if (result.adapter) {
      await execute(f, pageEditor, [details.marker, details.html, details.text, details.value], "MAIN");
      return { updated: true, verifyPreview: true };
    }
    return result;
  }
  return {
    run,
    verify: async () => {
      if (used) await tab.checkActive();
    },
  };
}
