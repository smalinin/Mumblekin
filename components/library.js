// SPDX-License-Identifier: MPL-2.0
import { $, el, button } from "./ui.js";
import { memoryScope, personalContext, validateItem } from "../lib/ai/personal.js";
import { tr } from "../lib/ai/web-client.js";

export async function library(cfg, session, changed) {
  const dialog = $("library"),
    body = $("libraryBody"),
    error = $("libraryError");
  const read = async () => (await chrome.storage.local.get("assistantLibrary")).assistantLibrary || [];
  let rows = await read(),
    kind = "memory",
    selected;
  const context = () => personalContext(rows, cfg, session(), selected);
  const action = (label, fn, cls) => {
    const b = el("button", label, cls);
    b.type = "button";
    b.onclick = fn;
    return b;
  };
  function render() {
    const { memory, skill } = context();
    if (!skill) selected = undefined;
    $("memoryButton").classList.toggle("in-use", !!memory.length);
    $("memoryButton").title = tr("Memory", "Память") + " · " + memory.length;
    $("skillButton").classList.toggle("in-use", !!skill);
    $("skillChip").hidden = !skill;
    $("skillChip").textContent = skill ? skill.title + " ×" : "";
  }
  function choose(id) {
    selected = id;
    dialog.close();
    render();
    changed();
    $("input").focus();
  }
  $("skillChip").onclick = () => choose();
  async function commit(previous, next) {
    try {
      await navigator.locks.request("assistantLibrary", async () => {
        const current = await read();
        if (previous && !current.some((row) => row.id === previous.id && row.version === previous.version))
          throw Error(
            tr(
              "Changed in another window. Reopen this list.",
              "Запись изменена в другом окне. Откройте список заново.",
            ),
          );
        if (next) validateItem(next, current);
        const updated = current.filter((row) => row.id !== previous?.id);
        if (next) updated.push({ ...next, version: crypto.randomUUID() });
        await chrome.storage.local.set({ assistantLibrary: updated });
        rows = updated;
      });
      render();
      changed();
      list();
    } catch (e) {
      error.textContent = e.message;
    }
  }
  function edit(row, initial = "") {
    error.textContent = "";
    const skill = kind === "skill";
    const title = el("input"),
      text = el("textarea");
    title.id = "itemName";
    title.maxLength = 80;
    title.value = row?.title || initial.slice(0, 40).split("\n")[0];
    text.id = "itemText";
    text.rows = skill ? 12 : 5;
    text.maxLength = skill ? 12000 : 1500;
    text.value = row?.text || initial.slice(0, text.maxLength);
    if (initial.length > text.maxLength)
      error.textContent = tr(
        "First 1,500 characters only. Review before saving.",
        "Только первые 1 500 символов. Проверьте текст перед сохранением.",
      );
    text.placeholder = skill
      ? tr(
          "1. Compare the sources.\n2. List disagreements.\n3. Cite evidence.",
          "1. Сравни источники.\n2. Найди противоречия.\n3. Приведи доказательства.",
        )
      : tr("I prefer concise replies in English.", "Отвечай кратко на русском языке.");
    const enabled = el("input");
    enabled.type = "checkbox";
    enabled.checked = row?.enabled ?? true;
    const field = (name, control) => {
      const label = el("label", name);
      label.append(control);
      return label;
    };
    const tools = el("div", null, "buttons");
    tools.append(
      action(tr("Cancel", "Отмена"), list),
      action(
        tr("Save", "Сохранить"),
        () =>
          commit(row, {
            id: row?.id || crypto.randomUUID(),
            kind,
            scope: skill ? "" : memoryScope(cfg),
            title: title.value.trim(),
            text: text.value.trim(),
            enabled: enabled.checked,
          }),
        "primary",
      ),
    );
    body.replaceChildren(
      field(tr("Name", "Название"), title),
      field(
        (skill ? tr("Instructions and steps", "Инструкции и шаги") : tr("Note", "Запись")) +
          " · " +
          text.maxLength,
        text,
      ),
      field(tr("Enabled", "Включено"), enabled),
      tools,
    );
    (title.value ? text : title).focus();
  }
  function list() {
    error.textContent = "";
    const skill = kind === "skill";
    $("libraryHint").textContent = skill
      ? tr(
          "Select a skill for the next message. Its instructions go to the model. Permissions still apply.",
          "Выберите навык на одно сообщение. Инструкции получит модель. Права доступа сохраняются.",
        )
      : tr(
          "Enabled notes go to every regular chat at this endpoint. Stored locally without encryption. Never save secrets.",
          "Включённые записи получит модель во всех обычных чатах по этому адресу. Хранятся локально без шифрования. Не сохраняйте секреты.",
        ) +
        " · " +
        memoryScope(cfg) +
        (session().temporary ? tr(" · Off in temporary chat", " · Временный чат без памяти") : "");
    body.replaceChildren(
      action(
        skill ? tr("+ New skill", "+ Новый навык") : tr("+ Add memory", "+ Добавить запись"),
        () => edit(),
        "primary",
      ),
    );
    if (skill && !rows.some((row) => row.kind === "skill")) {
      body.append(
        action(tr("Start with an example", "Создать из примера"), () => {
          edit(
            null,
            tr(
              "1. Compare the attached sources.\n2. Separate facts from opinions.\n3. List agreements and contradictions in a table with source links.\n4. Identify missing evidence.",
              "1. Сравни приложенные источники.\n2. Отдели факты от мнений.\n3. Покажи совпадения и противоречия в таблице со ссылками.\n4. Укажи, каких данных не хватает.",
            ),
          );
          $("itemName").value = tr("Compare sources", "Сравнение источников");
        }),
      );
    }
    for (const item of rows.filter((r) => r.kind === kind && (skill || r.scope === memoryScope(cfg)))) {
      const row = el("div", null, "library-row");
      const toggle = el("input");
      toggle.type = "checkbox";
      toggle.checked = item.enabled;
      toggle.title = tr("Enabled", "Включено");
      toggle.onchange = async () => {
        toggle.disabled = true;
        await commit(item, { ...item, enabled: toggle.checked });
        if (toggle.isConnected) {
          toggle.checked = item.enabled;
          toggle.disabled = false;
        }
      };
      const name = action(item.title, () => (skill ? choose(item.id) : edit(item)));
      name.disabled = skill && !item.enabled;
      name.title = item.text;
      row.append(
        toggle,
        name,
        button("pencil", tr("Edit", "Изменить"), () => edit(item)),
        button("trash-2", tr("Delete", "Удалить"), () =>
          row.replaceChildren(
            el("span", tr("Delete ", "Удалить ") + item.title + "?"),
            action(tr("Cancel", "Отмена"), list),
            action(tr("Delete", "Удалить"), () => commit(item)),
          ),
        ),
      );
      body.append(row);
    }
  }
  function open(type, initial) {
    kind = type;
    $("libraryTitle").textContent = kind === "skill" ? tr("Skills", "Навыки") : tr("Memory", "Память");
    list();
    dialog.showModal();
    if (initial !== undefined) edit(null, initial);
  }
  $("memoryButton").onclick = () => open("memory");
  $("skillButton").onclick = () => open("skill");
  $("closeLibrary").onclick = () => dialog.close();
  chrome.storage.onChanged.addListener((changes, area) => {
    if (area !== "local" || !changes.assistantLibrary) return;
    rows = changes.assistantLibrary.newValue || [];
    render();
    changed();
  });
  function chooseByName(name) {
    const item = rows.find(
      (row) => row.enabled && row.kind === "skill" && row.title.toLowerCase() === name.trim().toLowerCase(),
    );
    if (!item) return false;
    choose(item.id);
    return true;
  }
  return {
    open,
    render,
    context,
    chooseByName,
    clear() {
      selected = undefined;
      render();
    },
  };
}
