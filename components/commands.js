// SPDX-License-Identifier: MPL-2.0
import { $, el } from "./ui.js";
import { tr } from "../lib/ai/web-client.js";
import { browserModels, browserProfile } from "../lib/wllama/minicpm-model.js";
import { activeTools, toolRunner, validate } from "../lib/tools/index.js";

const direct = {
  tab: "read_current_tab",
  search: "web_search",
  fetch: "web_fetch",
  tables: "web_fetch",
  python: "run_python",
  js: "run_javascript",
};
export function parseCommand(prompt) {
  const match = prompt.trim().match(/^\/([a-z]+)(?:\s+([\s\S]*))?$/i);
  if (!match) return null;
  const name = match[1].toLowerCase();
  return { name, arg: match[2] || "", tool: Object.hasOwn(direct, name) ? direct[name] : null };
}
function options(cfg) {
  return cfg.provider === "browser"
    ? browserModels[cfg.model].efforts || ["on", "off"]
    : Array.from($("config").elements.reasoning.options, (o) => o.value || "default");
}
function currentLevel(cfg) {
  return cfg.provider === "browser"
    ? cfg.profile.miniEffort ?? (cfg.profile.miniThinking ? "on" : "off")
    : cfg.reasoning || "default";
}

export function refreshReasoning(cfg) {
  const select = $("reasoningLevel");
  select.title = tr("Reasoning level", "Уровень рассуждений");
  select.replaceChildren(...options(cfg).map(value => {
    const label = value === "xhigh" ? "XHigh" : value[0].toUpperCase() + value.slice(1);
    return new Option(label, value);
  }));
  select.value = currentLevel(cfg);
}

function choices(cfg) {
  const available = activeTools(cfg).map((t) => t.function.name);
  return [
    ["compress", tr("Summarize earlier messages", "Сжать старые сообщения")],
    ["reasoning", cfg.provider === "browser" ? "Thinking" : tr("Reasoning level", "Уровень рассуждений")],
    ["tools reset", tr("Reset loaded tools", "Сбросить подключённые инструменты")],
    ["tab", tr("Read active tab", "Прочитать вкладку")],
    ["search", tr("Search the web", "Поиск в интернете")],
    ["fetch", tr("Read an HTTPS page", "Прочитать HTTPS-страницу")],
    ["tables", tr("Extract HTML tables", "Извлечь таблицы")],
    ["python", tr("Run offline Python", "Запустить Python без сети")],
    ["js", tr("Run JavaScript", "Запустить JavaScript")],
    ["watch", tr("Monitor a page", "Следить за страницей")],
    ["tasks", tr("Task scheduler", "Планировщик задач")],
    ["memory", tr("Manage persistent memory", "Управление памятью")],
    ["remember", tr("Save a note", "Сохранить запись")],
    ["skill", tr("Choose a skill", "Выбрать навык")],
  ].filter(([name]) => !direct[name] || available.includes(direct[name]));
}

export async function changeReasoning(cfg, arg) {
  let value = arg.toLowerCase();
  const levels = cfg.provider === "browser" && browserModels[cfg.model].efforts;
  if (levels && value === "on") value = browserModels[cfg.model].effort;
  if (levels && value === "off") value = browserModels[cfg.model].effortOff ?? "none";
  if (!options(cfg).includes(value)) throw Error("/reasoning " + options(cfg).join(" | "));
  const { config = {} } = await chrome.storage.local.get("config");
  let patch;
  if (cfg.provider === "browser") {
    const setting = levels ? { miniEffort: value } : { miniThinking: value === "on" };
    const profile = browserProfile(cfg.model, { ...cfg.profile, ...setting });
    patch = {
      profile,
      profiles: { ...cfg.profiles, [cfg.model]: profile },
      max_tokens: profile.miniMaxTokens,
    };
  } else patch = { reasoning: value === "default" ? "" : value };
  await chrome.storage.local.set({ config: { ...config, ...patch } });
  Object.assign(cfg, patch);
  return (cfg.provider === "browser" ? "Thinking" : "Reasoning") + " · " + value;
}

export function isSubmitKey(e, cfg) {
  return (
    e.key === "Enter" &&
    !e.shiftKey &&
    !e.altKey &&
    !e.metaKey &&
    (cfg.sendKey === "enter" ? !e.ctrlKey : e.ctrlKey)
  );
}

export function attachCommands(cfg, input, resize, send) {
  const menu = $("commandMenu");
  let index = 0;
  function close() {
    menu.hidden = true;
    input.removeAttribute("aria-activedescendant");
  }
  function select(i) {
    const items = menu.children;
    index = (i + items.length) % items.length;
    for (const item of items) item.setAttribute("aria-selected", String(item === items[index]));
    input.setAttribute("aria-activedescendant", items[index].id);
    items[index].scrollIntoView({ block: "nearest" });
  }
  function choose(item, fillOnly = false) {
    close();
    input.focus();
    const cmd = item.dataset.value;
    const more = ["/remember", "/python", "/js", "/search", "/fetch", "/tables", "/reasoning"].includes(cmd);
    input.value = cmd + (more ? " " : "");
    resize();
    if (cmd === "/reasoning") suggest();
    else if (!more && !fillOnly) send();
  }
  function suggest() {
    close();
    const text = input.value.trimStart().toLowerCase();
    if ($("send").classList.contains("running") || !text.startsWith("/")) return;
    const levels = /^\/reasoning\s+\S*$/.test(text);
    const current = currentLevel(cfg);
    const entries = levels
      ? options(cfg).map((v) => ["reasoning " + v, v === current ? tr("✓ Current", "✓ Выбрано") : ""])
      : choices(cfg);
    menu.replaceChildren();
    let active = 0;
    for (const [name, label] of entries) {
      if (!("/" + name).startsWith(text)) continue;
      const row = el("div");
      row.setAttribute("role", "option");
      row.id = "slash-" + menu.childElementCount;
      row.dataset.value = "/" + name;
      row.append(el("b", levels ? name.slice(10) : "/" + name), el("span", label));
      row.onclick = () => choose(row);
      if (levels && label) active = menu.childElementCount;
      menu.append(row);
    }
    if (!menu.childElementCount) return;
    menu.hidden = false;

    select(active);
  }
  menu.onmousedown = (e) => e.preventDefault();
  input.addEventListener("blur", close);
  input.addEventListener("input", suggest);
  input.onkeydown = (e) => {
    if (e.isComposing) return;
    const submit = isSubmitKey(e, cfg);
    if (submit && e.repeat) {
      e.preventDefault();
      return;
    }
    if (!menu.hidden && (["Tab", "ArrowDown", "ArrowUp", "Escape"].includes(e.key) || submit)) {
      e.preventDefault();
      if (e.key === "Escape") {
        // Suggestions match the entire trimmed input. Cancel only that command.
        const start = input.value.length - input.value.trimStart().length;
        input.setRangeText("", start, input.value.length, "end");
        input.dispatchEvent(new Event("input", { bubbles: true }));
      } else if (e.key === "Tab" || submit) choose(menu.children[index], !submit);
      else select(index + (e.key === "ArrowDown" ? 1 : -1));
    } else if (submit) {
      e.preventDefault();
      send();
    }
  };
  return { close, suggest };
}

export async function directCommand(cmd, { cfg, signal, web, approve, tab, status }) {
  const { name, tool, arg } = cmd;
  const params =
    name === "tab"
      ? {}
      : ["js", "python"].includes(name)
        ? { code: arg }
        : name === "search"
          ? { query: arg }
          : { url: arg };
  const args = validate(activeTools(cfg), tool, JSON.stringify(params));
  const runner = toolRunner({ prompt: arg, tab, base: cfg.base, signal, cfg, web, approve, status });
  const result = await runner.run(tool, args, { tables: name === "tables" });
  if (name === "python") return { ...result, content: arg + "\n\n" + result.content };
  if (name === "js") return arg + "\n\n" + result.content;
  if (name === "search")
    return (
      result.results.map((r, i) => i + 1 + ". " + r.title + "\n" + r.url + "\n" + r.snippet).join("\n\n") ||
      tr("Nothing found", "Ничего не найдено")
    );
  if (name === "tables")
    return (
      result.tables
        .map((t) =>
          [t.caption, t.columns.join("\t"), ...t.rows.map((r) => r.join("\t")), t.truncated ? "…" : ""]
            .filter(Boolean)
            .join("\n"),
        )
        .join("\n\n") || tr("No tables", "Таблиц нет")
    );
  return [
    result.title,
    result.url,
    result.text,
    result.truncated ? tr("Excerpt only", "Показан фрагмент") : "",
  ]
    .filter(Boolean)
    .join("\n\n");
}
