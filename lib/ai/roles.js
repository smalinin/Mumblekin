// SPDX-License-Identifier: MPL-2.0
import { helpNames } from "../tools/help.js";
const chat = ["read_current_tab", "web_search", "web_fetch", ...helpNames];
const research = [
  ...chat,
  "get_frames",
  "inspect_page",
  "inspect_frame",
  "read_frame",
  "get_forms",
  "get_element",
  "get_editor",
  "wait_for_frame",
  "wait_for_element",
  "capture_page",
];

export const roles = {
  chat: {
    label: ["Chat", "Чат"],
    hint: ["Read the active tab, search, fetch pages and consult the guide", "Чтение вкладки, поиск, загрузка страниц и справка"],
    tools: chat,
    prompt:
      "Answer directly and concisely. Use the current tab or public web only when it helps answer the question.",
  },
  research: {
    label: ["Researcher", "Исследователь"],
    hint: [
      "Read pages and frames, inspect elements and compare sources",
      "Чтение страниц и фреймов, проверка и сравнение источников",
    ],
    tools: research,
    prompt:
      "Research the question using read-only tools. Compare primary sources, cite links near claims, check dates and explain conflicts or gaps.",
  },
  editor: {
    label: ["Editor", "Редактор"],
    hint: [
      "Prepare drafts and fill fields without submitting forms",
      "Черновики и заполнение полей без отправки форм",
    ],
    tools: [
      ...research,
      "smartlab_comment",
      "smartlab_post",
      "fill_field",
      "fill_form",
      "select_option",
      "set_checkbox",
      "set_editor_content",
    ],
    prompt:
      "Write and revise drafts for the intended audience. Preserve meaning, factual details and formatting. Only fill editors or form fields when explicitly requested. Leave publication and submission to the user.",
  },
  developer: {
    label: ["Developer", "Разработчик"],
    hint: [
      "Inspect pages, run sandboxed JavaScript or Python and build tools",
      "Анализ страниц, песочницы JS и Python и создание инструментов",
    ],
    tools: [...research, "run_python", "run_javascript", "read_js_howto", "draft_js_tool"],
    prompt:
      "Help write, review and debug code. Check assumptions with small reproducible examples. Use the sandbox for calculations and tests. Distinguish tested results from suggestions.",
  },
  agent: {
    label: ["Agent", "Агент"],
    hint: [
      "All enabled tools, including browser actions",
      "Все включённые инструменты, включая действия в браузере",
    ],
    prompt:
      "Complete multi-step tasks using the enabled tools. Check the result of each action and report what was completed and what remains.",
  },
};

export function roleId(value) {
  return typeof value === "string" && Object.hasOwn(roles, value) ? value : "agent";
}

export function rolePrompt(cfg) {
  const id = roleId(cfg.role);
  return cfg.rolePrompts?.[id]?.trim() || roles[id].prompt;
}

export function roleOverrides(values) {
  const result = {};
  for (const [id, role] of Object.entries(roles)) {
    const text = values?.[id];
    if (typeof text === "string" && text.length <= 16000 && text.trim() && text.trim() !== role.prompt)
      result[id] = text.trim();
  }
  return result;
}

export function roleAllows(cfg, name) {
  const allowed = roles[roleId(cfg.role)].tools;
  return !allowed || allowed.includes(name);
}
