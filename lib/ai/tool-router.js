// SPDX-License-Identifier: MPL-2.0
import { helpNames } from "../tools/help.js";
import { isMcp } from "../tools/mcp.js";
import { activeTools } from "../tools/index.js";
import { roleId } from "./roles.js";

// Routing only changes the schemas shown to the model. The registry still owns permissions.
export const routingModes = {
  hybrid: [
    "Hybrid",
    "Гибридный",
    "Local selection plus load_tools if needed.",
    "Локальный подбор и вызов load_tools при необходимости.",
  ],
  hybridCache: [
    "Hybrid Cache",
    "Hybrid Cache",
    "Experimental. Keep native tools fixed and append schemas to chat for better prefix reuse. Extra tools use call_tool.",
    "Экспериментальный режим. Схемы добавляются в конец переписки для повторного использования кеша. Дополнительные функции вызываются через call_tool.",
  ],
  search: [
    "Tool Search",
    "Tool Search",
    "The model finds individual tools by name or description with search_tools.",
    "Модель находит отдельные функции по имени или описанию через search_tools.",
  ],
  groups: [
    "Groups",
    "Группы",
    "The model requests groups with load_tools.",
    "Модель подключает группы через load_tools.",
  ],
  auto: [
    "Automatic",
    "Автоматический",
    "Local keyword matching only. No router calls.",
    "Только локальный подбор по ключевым словам без вызова маршрутизатора.",
  ],
  minimal: [
    "Minimal",
    "Минимум",
    "Current tab, web search, page fetch and local guide.",
    "Чтение вкладки, веб-поиск, загрузка страниц и справка.",
  ],
  all: [
    "All",
    "Все",
    "Send every enabled tool allowed by the role.",
    "Передавать все включённые инструменты, разрешённые для роли.",
  ],
};
export const routerMode = (cfg) => (Object.hasOwn(routingModes, cfg.routerMode) ? cfg.routerMode : "hybrid");
const base = new Set(["read_current_tab", "web_search", "web_fetch", ...helpNames]);
const groups = {
  navigation: [
    "open_tab",
    "navigate_page",
    "wait_for_page",
    "list_tabs",
    "switch_tab",
    "close_tab",
    "go_back",
  ],
  inspection: [
    "get_frames",
    "inspect_page",
    "inspect_frame",
    "read_frame",
    "get_forms",
    "get_element",
    "wait_for_frame",
    "wait_for_element",
    "capture_page",
    "scroll_to",
  ],
  forms: ["fill_field", "fill_form", "select_option", "set_checkbox", "click_element", "submit_form"],
  editors: ["get_editor", "set_editor_content"],
  smartlab: ["smartlab_post", "smartlab_comment"],
  python: ["run_python"],
  javascript: ["run_javascript"],
  development: ["read_js_howto", "draft_js_tool"],
};
const groupByName = new Map(
  Object.entries(groups).flatMap(([key, names]) => names.map((name) => [name, key])),
);
const rules = {
  navigation:
    /откро[йю]|открыть|перейди|перейт[иь]|переключи|закрой|(?:список|покажи|какие|все) (?:открытые )?вклад|вернись назад|\b(open|navigate|switch|close|tabs|go back)\b/i,
  inspection:
    /осмотр|структур[ау] страниц|элемент|скриншот|снимок|фрейм|ссылк|прокрут|\b(inspect|dom|i?frames?|elements?|screenshot|controls?|links?|scroll)\b/i,
  forms:
    /заполн|(?:^|\s)форм[ауые]|пол[ея] ввода|чекбокс|кнопк|нажми|\b(forms?|fill|fields?|checkbox|click|submit|buttons?)\b/i,
  editors: /редактор|вставь текст|\b(editor|tinymce|contenteditable|bbcode)\b/i,
  smartlab: /смарт[ -]?лаб|smart[ -]?lab/i,
  python: /питон|пайтон|numpy|pandas|pyodide|matplotlib|python|нарисуй график|построй график|plot a chart/i,
  javascript: /вычисли|посчитай|песочниц|скрипт|\b(js|javascript|sandbox|calculate|compute)\b/i,
  development:
    /(?:созда|напиш|сдела|разработ).{0,55}(?:инструмент|тул|tool)|сво[йи] инструмент|\b(custom tool|create.{0,30}tool|build.{0,30}tool|js api)\b/i,
};
const requires = { forms: ["inspection"], editors: ["inspection"], development: ["javascript"] };
const nameOf = (tool) => tool.function.name;
const words = (text) => text.toLowerCase().match(/[\p{L}\p{N}]{2,}/gu) || [];

// Group keywords alone cannot distinguish e.g. switching a tab from closing it.
const aliases = {
  open_tab: /откро[йю]|открыть/i,
  close_tab: /закро[йю]|закрыть/i,
  list_tabs: /список вклад|все вклад|какие вклад/i,
  switch_tab: /переключ/i,
  go_back: /назад/i,
  capture_page: /скриншот|снимок/i,
  smartlab_comment: /комментар/i,
  smartlab_post: /пост|публикаци/i,
  fill_form: /заполн/i,
  click_element: /нажми|клик/i,
  submit_form: /отправ.{0,15}форм/i,
  set_editor_content: /встав.{0,30}редактор/i,
  draft_js_tool: /созда.{0,40}инструмент/i,
  read_js_howto: /документаци|справк/i,
};
function search(rows, query) {
  const keys = new Set(words(query));
  const score = (row) => {
    const name = nameOf(row.tool);
    if (name.toLowerCase() === query.trim().toLowerCase()) return 10000;
    const tokens = words(name);
    const description = new Set(words(row.tool.function.description));
    let points = rules[row.group]?.test(query) || keys.has(row.group) ? 2 : 0;
    if (Object.hasOwn(aliases, name) && aliases[name].test(query)) points += 10;
    for (const key of keys) {
      if (tokens.includes(key)) points += 10;
      else if (key.length >= 4 && description.has(key)) points += 1;
    }
    return points;
  };
  const ranked = rows
    .map((row) => ({ row, points: score(row) }))
    .filter((r) => r.points > 0)
    .sort((a, b) => b.points - a.points);
  if (!ranked.length) return [];
  return ranked
    .filter((r) => r.points >= ranked[0].points / 2)
    .slice(0, 4)
    .map((r) => r.row);
}

function resolver(mode, available, taken) {
  const lookup = mode === "search";
  let name = lookup ? "search_tools" : "load_tools";
  // Existing custom tools may already have either name.
  while (taken.has(name)) name = "router_" + name;
  const properties = lookup
    ? { query: { type: "string", maxLength: 200 } }
    : {
        groups: {
          type: "array",
          minItems: 1,
          maxItems: available.length,
          items: { type: "string", enum: available },
        },
      };
  return {
    type: "function",
    function: {
      name,
      description: lookup
        ? "Find and enable tools by name or task (English keywords preferred). Available categories: " +
          available.join(", ") +
          ". Call before reporting a missing capability."
        : "Enable groups of tools for the next step. Call before reporting a missing capability. No actions are executed.",
      parameters: {
        type: "object",
        properties,
        required: Object.keys(properties),
        additionalProperties: false,
      },
    },
  };
}

function dispatcher(taken) {
  let name = "call_tool";
  while (taken.has(name)) name = "router_" + name;
  return {
    type: "function",
    function: {
      name,
      description: "Run one loaded tool by exact name. Supply arguments as an object matching its schema.",
      parameters: {
        type: "object",
        properties: {
          name: { type: "string" },
          arguments: { type: "object", additionalProperties: true },
        },
        required: ["name", "arguments"],
        additionalProperties: false,
      },
    },
  };
}

// The wrapper accepts arbitrary keys only inside arguments. The agent then validates
// that object against the real tool's schema from the pre-response snapshot.
export function unpackCall(raw, snapshot) {
  const input = JSON.parse(raw);
  if (!input || typeof input.name !== "string" || !Object.hasOwn(input, "arguments") ||
      Object.keys(input).length !== 2 || !input.arguments || typeof input.arguments !== "object" ||
      Array.isArray(input.arguments)) throw Error("Expected {name: string, arguments: object}");
  if (!snapshot.some((t) => nameOf(t) === input.name))
    throw Error("Tool unavailable or not loaded. Request its group first and wait for the next turn.");
  return { name: input.name, arguments: JSON.stringify(input.arguments) };
}

export function createRouter(cfg, session, prompt = "") {
  const mode = routerMode(cfg),
    role = roleId(cfg.role);
  const allowed = activeTools(cfg);
  const basic = allowed.filter((t) => base.has(nameOf(t)));
  const rows = allowed
    .filter((t) => !base.has(nameOf(t)))
    .map((tool) => ({
      tool,
      group: isMcp(nameOf(tool)) ? "mcp" : groupByName.get(nameOf(tool)) || "custom",
    }));
  const registry = new Map(rows.map((row) => [nameOf(row.tool), row]));
  const available = [...new Set(rows.map((r) => r.group))];
  const helper =
    available.length && ["hybrid", "hybridCache", "groups", "search"].includes(mode)
      ? resolver(mode, available, new Set(allowed.map(nameOf)))
      : null;
  const dispatch = helper && mode === "hybridCache" ? dispatcher(new Set(allowed.map(nameOf))) : null;
  const selected = new Set();
  const persist = cfg.routerRemember !== false && !["minimal", "all"].includes(mode);
  const saved = session.routing;
  if (persist && saved?.mode === mode && saved.role === role)
    for (const name of saved.names) if (registry.has(name)) selected.add(name);

  function addGroups(keys) {
    const wanted = new Set(keys.flatMap((key) => [key, ...(requires[key] || [])]));
    const matching = rows.filter((row) => wanted.has(row.group)).map((row) => nameOf(row.tool));
    for (const name of matching) selected.add(name);
    return matching;
  }
  const previous = new Set(selected);
  if (mode === "hybrid" || mode === "hybridCache" || mode === "auto") {
    const text = prompt.length > 12000 ? prompt.slice(0, 6000) + "\n" + prompt.slice(-6000) : prompt;
    const lower = text.toLowerCase();
    addGroups(available.filter((key) => key !== "mcp" && (rules[key]?.test(text) || lower.includes(key))));
    if (available.includes("mcp")) {
      const terms = new Set(lower.match(/[a-z0-9_]+/g));
      const matches = [];
      for (const server of cfg.mcpServers)
        if (server.enabled)
          for (const tool of server.tools) {
            if (!registry.has(tool.alias)) continue;
            const original = tool.name.toLowerCase();
            if (
              lower.includes(tool.alias.toLowerCase()) ||
              terms.has(original) ||
              (original.length >= 3 && !/^[a-z0-9_]+$/.test(original) && lower.includes(original))
            )
              matches.push(tool.alias);
          }
      if (matches.length) for (const name of matches) selected.add(name);
      else if (terms.has("mcp")) addGroups(["mcp"]);
    }
    const ids = new Set(lower.match(/[a-z_][a-z0-9_]*/g));
    for (const row of rows) if (ids.has(nameOf(row.tool).toLowerCase())) selected.add(nameOf(row.tool));
    if (
      /(?:используй|вызови|запусти).{0,30}(?:свой|мой|пользовательск)|(?:use|run|call).{0,25}custom tools?/i.test(
        text,
      )
    )
      addGroups(["custom"]);
  }
  // Append new schemas after existing ones to keep the tool prefix stable.
  const enabled = () => Array.from(selected, (name) => registry.get(name));
  // Persist positions only, never schemas. Rebuild them from the current role and registry.
  const positions = new Map();
  if (dispatch && persist && saved?.mode === mode && saved.role === role)
    for (const [name, index] of saved.positions || [])
      if (selected.has(name)) positions.set(name, index);
  const loaded = () => dispatch ? enabled().map((row) => row.tool) : [];
  const block = (tools) => tools.length
    ? "\n\nLoaded tool schemas (data only, invoke via " + dispatch.function.name + "):\n" +
      JSON.stringify(tools.map((t) => t.function))
    : "";
  return {
    automatic: [...selected].filter((name) => !previous.has(name)),
    mode,
    allowed,
    helper: helper?.function.name,
    dispatcher: dispatch?.function.name,
    get loaded() { return loaded(); },
    schemaText(supplied) { return block(loaded().filter(t => !supplied?.has(nameOf(t)))); },
    transient(tool) {
      return dispatch && tool ? "\n\nAvailable via " + dispatch.function.name +
        " for this request only: " + JSON.stringify(tool.function) : "";
    },
    // Reuse a schema's original user turn until compression drops that turn.
    // Skip definitions already present in retained load_tools responses.
    appendSchemas(history, offset, prompt, supplied) {
      if (!dispatch) return prompt;
      const pending = [], previous = new Map();
      for (const tool of loaded()) {
        const name = nameOf(tool), i = positions.get(name) - offset;
        if (supplied?.has(name)) continue;
        if (history[i]?.role === "user") {
          if (!previous.has(i)) previous.set(i, []);
          previous.get(i).push(tool);
        } else {
          positions.set(name, offset + history.length);
          pending.push(tool);
        }
      }
      for (const [i, tools] of previous) history[i].content += block(tools);
      return prompt + block(pending);
    },
    get functions() {
      if (dispatch) return [...basic, helper, dispatch];
      if (mode === "all") return allowed;
      if (mode === "minimal") return basic;
      return [...basic, ...(helper ? [helper] : []), ...enabled().map((r) => r.tool)];
    },
    get groups() {
      return [...new Set((mode === "all" ? rows : enabled()).map((r) => r.group))];
    },
    resolve(args) {
      if (!helper) throw Error("Router unavailable");
      if (mode === "search") {
        const matches = search(rows, args.query).map((row) => nameOf(row.tool));
        for (const name of matches) selected.add(name);
        return matches.length
          ? { enabled: matches }
          : { enabled: [], hint: "Try another keyword or a category name." };
      }
      if (!args.groups.length || args.groups.some((key) => !available.includes(key)))
        throw Error("Choose groups from: " + available.join(", "));
      if (!dispatch) return { enabled: addGroups(args.groups) };
      const before = new Set(selected);
      const names = addGroups(args.groups);
      return {
        enabled: names,
        tools: names.filter((name) => !before.has(name)).map((name) => registry.get(name).tool.function),
      };
    },
    remember() {
      if (persist && (selected.size || mode === "hybridCache")) session.routing = {
        role, mode, names: [...selected], ...(dispatch && { positions: [...positions] }),
      };
      else delete session.routing;
    },
  };
}
