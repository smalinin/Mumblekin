// SPDX-License-Identifier: MPL-2.0
import { ask } from "./confirmation.js";
import { pageTools } from "../lib/browser/automation.js";
import { bindTab } from "../lib/browser/tab.js";
import { $, el, button, approve } from "./ui.js";
import { tr } from "../lib/ai/web-client.js";
import { tools, toolRunner } from "../lib/tools/index.js";
import { validateDraft, checkSyntax, paramTypes, jsHowto } from "../lib/tools/custom.js";
import { saveTool, deleteTool, allTools } from "../lib/browser/store.js";

export function customEditor(cfg, web, changed) {
  const dialog = $("toolEditor"),
    list = $("customList"),
    params = $("customParams"),
    result = $("customResult");
  let original, job;
  function parameter(p = {}) {
    const section = el("section"),
      row = el("div", null, "row"),
      name = el("input"),
      type = el("select"),
      description = el("input"),
      label = el("label"),
      required = el("input");
    name.placeholder = tr("Name", "Имя");
    name.maxLength = 48;
    name.value = p.name || "";
    type.setAttribute("aria-label", tr("Type", "Тип"));
    for (const t of paramTypes) type.add(new Option(t, t));
    type.value = p.type || "string";
    description.placeholder = tr("Description", "Описание");
    description.maxLength = 300;
    description.value = p.description || "";
    required.type = "checkbox";
    required.checked = p.required ?? true;
    label.append(required, el("span", tr("Required", "Обязательный")));
    row.append(
      name,
      type,
      button("trash-2", tr("Remove parameter", "Убрать параметр"), () => section.remove()),
    );
    section.append(row, description, label);
    section.read = () => ({
      name: name.value.trim(),
      type: type.value,
      description: description.value.trim(),
      required: required.checked,
    });
    params.append(section);
  }
  $("paramAdd").onclick = () => {
    if (params.childElementCount < 16) parameter();
  };
  $("customPage").onchange = () => {
    $("customNetwork").disabled = $("customPage").checked;
    if ($("customPage").checked) $("customNetwork").checked = false;
  };
  function open(tool = {}, editing = false) {
    original = editing ? tool : null;
    $("customName").value = tool.name || "";
    $("customDescription").value = tool.description || "";
    $("customExample").value = tool.example || "{}";
    $("customCode").value = tool.code || "";
    $("customTimeout").value = tool.timeout_ms ?? 10000;
    $("customEnabled").checked = editing && tool.enabled;
    $("customNetwork").checked = editing && tool.network;
    $("customPage").checked = editing && tool.pageAccess;
    $("customPage").onchange();
    const guide = jsHowto(cfg);
    $("apiHelp").textContent =
      tr(
        [guide.parameters, guide.runtime, guide.limits, guide.network].join("\n\n"),
        "Задайте имена латиницей в нижнем регистре, начиная с буквы. Допускаются цифры и _. До 48 знаков и 16 параметров.\n\nНапишите тело асинхронной функции. Аргументы доступны как args.n. Используйте return, await, console.log. Доступа к DOM, вкладке и Chrome API нет.\n\nДо 16 000 знаков кода, 8 192 знаков вывода и 30 секунд. Для fetch(url) нужны разрешение инструмента, сеть песочницы и web_fetch. До трёх HTTPS GET.",
      ) +
      "\n\n" +
      JSON.stringify(guide.example, null, 2) +
      "\n\n" +
      guide.pageAPI.guide;
    params.replaceChildren();
    for (const p of tool.parameters || []) parameter(p);
    result.textContent = "";
    dialog.showModal();
    dialog.scrollTop = 0;
  }
  function read() {
    const timeout_ms = $("customTimeout").valueAsNumber;
    if (!Number.isInteger(timeout_ms) || timeout_ms < 100 || timeout_ms > 30000)
      throw Error(tr("Timeout must be 100–30000 ms", "Тайм-аут от 100 до 30000 мс"));
    return {
      id: original?.id || crypto.randomUUID(),
      revision: crypto.randomUUID(),
      name: $("customName").value.trim(),
      description: $("customDescription").value.trim(),
      code: $("customCode").value,
      parameters: Array.from(params.children, (node) => node.read()),
      example: $("customExample").value.trim(),
      timeout_ms,
      enabled: $("customEnabled").checked,
      network: $("customNetwork").checked,
      pageAccess: $("customPage").checked,
    };
  }
  async function refresh() {
    cfg.customTools = await allTools();
    render();
    changed();
  }
  function render() {
    list.replaceChildren();
    $("customError").textContent = "";
    const count = cfg.customTools.filter((t) => t.enabled).length;
    document.querySelector('[data-group="custom"] summary small').textContent =
      count + " / " + cfg.customTools.length;
    for (const tool of cfg.customTools) {
      const row = el("div", null, "row"),
        label = el("label"),
        toggle = el("input");
      toggle.type = "checkbox";
      toggle.checked = tool.enabled;
      label.append(toggle, el("span", tool.name));
      label.title = tool.description;
      async function update(fn) {
        try {
          toggle.disabled = true;
          await fn();
          await refresh();
        } catch (e) {
          toggle.disabled = false;
          toggle.checked = tool.enabled;
          $("customError").textContent = e.message;
        }
      }
      toggle.onchange = () =>
        update(() => saveTool({ ...tool, enabled: toggle.checked, revision: crypto.randomUUID() }));
      const actions = [
        button("pencil", tr("Edit", "Изменить"), () => open(tool, true)),
        button("copy", tr("Duplicate", "Дублировать"), () =>
          open({ ...tool, name: tool.name.slice(0, 43) + "_copy" }),
        ),
        button("trash-2", tr("Delete", "Удалить"), async () => {
          if (await ask({
            title: tr("Delete tool?", "Удалить инструмент?"),
            details: [tool.name],
            action: tr("Delete", "Удалить"),
            danger: true,
          }))
            update(() => deleteTool(tool.id));
        }),
      ];
      for (const action of actions) action.type = "button";
      row.append(label, ...actions);
      list.append(row);
    }
  }
  $("customAdd").onclick = () => open();
  dialog.onclose = () => job?.abort();
  dialog.oninput = () => {
    result.textContent = "";
  };
  async function act(action) {
    if (job) return;
    job = new AbortController();
    const { signal } = job;
    let tab;
    const controls = dialog.querySelectorAll("input,textarea,select,button:not([data-close])");
    controls.forEach((n) => (n.disabled = true));
    result.classList.remove("error");
    result.textContent = "…";
    try {
      if (action === "check") {
        await checkSyntax($("customCode").value, signal);
        result.textContent = tr("Syntax OK", "Синтаксис в порядке");
        return;
      }
      const tool = read();
      const args = validateDraft(tool, [...tools, ...pageTools]);
      if (action === "test") {
        if (!cfg.enabled.includes("run_javascript"))
          throw Error(tr("Enable run_javascript in settings", "Включите run_javascript в настройках"));
        if (tool.pageAccess) tab = await bindTab();
        const runner = toolRunner({
          tab,
          prompt: "",
          cfg: { ...cfg, customTools: [{ ...tool, enabled: true }] },
          base: cfg.base,
          signal,
          web,
          approve: (name, detail, url, scope = signal) =>
            name === tool.name ? Promise.resolve() : approve(name, detail, url, "", scope, true),
        });
        const test = await runner.run(tool.name, args);
        result.classList.toggle("error", test.isError);
        result.textContent = test.content;
      } else {
        if (cfg.customTools.some((t) => t.id !== tool.id && t.name === tool.name))
          throw Error(tr("Name already exists", "Имя уже занято"));
        await checkSyntax(tool.code, signal);
        signal.throwIfAborted();
        await saveTool(tool);
        await refresh();
        dialog.close();
      }
    } catch (e) {
      result.classList.add("error");
      result.textContent = e.message;
    } finally {
      controls.forEach((n) => (n.disabled = false));
      tab?.close();
      $("customPage").onchange();
      job = null;
      if (dialog.open) result.scrollIntoView({ block: "nearest" });
    }
  }
  for (const action of ["Check", "Test", "Save"])
    $("custom" + action).onclick = () => act(action.toLowerCase());
  render();
  open.render = render;
  return open;
}
