// SPDX-License-Identifier: MPL-2.0
import { $, el, button, approve } from "./ui.js";
import { withBuiltins, memoryScope, personalContext, validateItem } from "../lib/ai/personal.js";
import { tr } from "../lib/ai/web-client.js";

export async function library(cfg, session, changed) {
  const dialog = $("library"),
    body = $("libraryBody"),
    error = $("libraryError");
  const read = async () => (await chrome.storage.local.get("assistantLibrary")).assistantLibrary || [];
  let rows = await read(),
    kind = "memory",
    selected = [],
    owner;
  const context = (prompt = "") => personalContext(withBuiltins(rows), cfg, session(), selected, prompt);
  function persist() {
    if (cfg.skillSticky) session().skillIds = selected.slice();
    else delete session().skillIds;
  }
  const action = (label, fn, cls) => {
    const b = el("button", label, cls);
    b.type = "button";
    b.onclick = fn;
    return b;
  };
  function render() {
    if (owner !== session()) {
      owner = session();
      selected = cfg.skillSticky && Array.isArray(owner.skillIds) ? owner.skillIds : [];
    }
    const { memory, skills } = context();
    selected = skills.map((r) => r.id);
    $("memoryButton").hidden = !cfg.memoryEnabled;
    $("skillButton").hidden = !cfg.skillsEnabled;
    $("memoryButton").classList.toggle("in-use", !!memory.length);
    $("memoryButton").title = tr("Memory", "Память") + " · " + memory.length;
    $("skillButton").classList.toggle("in-use", !!skills.length);
    document.querySelectorAll(".extra-skill").forEach((n) => n.remove());
    const first = $("skillChip");
    first.hidden = !skills.length;
    for (const [i, item] of skills.entries()) {
      const chip = i ? el("button", null, "extra-skill") : first;
      chip.textContent = item.title + " ×";
      chip.disabled = $("send").classList.contains("running");
      chip.onclick = () => choose(item.id);
      if (i) $("tabChips").before(chip);
    }
  }
  function choose(id) {
    if (selected.includes(id)) selected = selected.filter((key) => key !== id);
    else if (selected.length < cfg.skillCount) selected.push(id);
    else {
      error.textContent = tr("Active skill limit", "Лимит активных навыков") + " · " + cfg.skillCount;
      return false;
    }
    persist();
    dialog.close();
    render();
    changed(true);
    $("input").focus();
    return true;
  }
  async function write(previous, next, signal) {
    await navigator.locks.request("assistantLibrary", async () => {
      const current = await read();
      if (
        previous &&
        !withBuiltins(current).some((row) => row.id === previous.id && row.version === previous.version)
      )
        throw Error(
          tr(
            "Changed in another window. Reopen this list.",
            "Запись изменена в другом окне. Откройте список заново.",
          ),
        );
      if (next) {
        const disabling =
          previous && !next.enabled && next.text === previous.text && next.title === previous.title;
        if (!disabling) validateItem(next, withBuiltins(current), cfg);
      }
      signal?.throwIfAborted();
      const updated = current.filter((row) => row.id !== previous?.id);
      if (next) updated.push({ ...next, version: crypto.randomUUID() });
      await chrome.storage.local.set({ assistantLibrary: updated });
      rows = updated;
    });
    render();
    changed();
  }
  async function commit(previous, next) {
    try {
      await write(previous, next);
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
    text.maxLength = skill ? cfg.skillSize : cfg.memorySize;
    text.value = row?.text || initial.slice(0, text.maxLength);
    if (initial.length > text.maxLength)
      error.textContent = tr(
        "Long text shortened. Review before saving.",
        "Текст сокращён. Проверьте текст перед сохранением.",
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
    const inSettings = $("options").open;
    $("libraryHint").textContent = skill
      ? inSettings
        ? tr(
            "Edit or reset a built-in skill, or create your own.",
            "Измените или сбросьте встроенный навык либо создайте свой.",
          )
        : tr(
            "Select skills by name. Click again to remove. Skill instructions go to the model. Permissions still apply.",
            "Выберите навыки по названию. Повторное нажатие снимает выбор. Инструкции получит модель. Права доступа сохраняются.",
          )
      : tr(
          "Enabled notes go to every regular chat in this scope. Stored locally without encryption. Never save secrets.",
          "Включённые записи получит модель во всех обычных чатах в этой области. Хранятся локально без шифрования. Не сохраняйте секреты.",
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
    for (const item of withBuiltins(rows).filter(
      (r) => r.kind === kind && (skill || r.scope === memoryScope(cfg)),
    )) {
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
      const managing = $("options").open;
      const name = action((selected.includes(item.id) ? "✓ " : "") + item.title, () =>
        skill && !managing ? choose(item.id) : edit(item),
      );
      name.disabled = skill && !managing && (!item.enabled || item.text.length > cfg.skillSize);
      if (
        !skill &&
        item.enabled &&
        cfg.memoryEnabled &&
        !session().temporary &&
        !context().memory.some((r) => r.id === item.id)
      )
        name.textContent += " · " + tr("Outside limit", "Вне лимита");
      else if (item.text.length > (skill ? cfg.skillSize : cfg.memorySize))
        name.textContent += " · " + tr("Too long", "Слишком длинная запись");
      name.title = item.text;
      row.append(
        toggle,
        name,
        button("pencil", tr("Edit", "Изменить"), () => edit(item)),
        item.id.startsWith("builtin-")
          ? action(tr("Reset", "Сброс"), () => commit(item))
          : button("trash-2", tr("Delete", "Удалить"), () =>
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
    const item = withBuiltins(rows).find(
      (row) => row.enabled && row.kind === "skill" && row.title.toLowerCase() === name.trim().toLowerCase(),
    );
    if (!item || !cfg.skillsEnabled || item.text.length > cfg.skillSize) return false;
    return selected.includes(item.id) || choose(item.id);
  }
  $("manageMemory").onclick = () => open("memory");
  $("manageSkills").onclick = () => open("skill");
  return {
    async propose(text, signal) {
      const scope = memoryScope(cfg);
      const item = {
        kind: "memory",
        id: crypto.randomUUID(),
        title: text.split("\n")[0].slice(0, 60),
        text,
        scope,
        enabled: true,
      };
      validateItem(item, rows, cfg);
      try {
        await approve(
          "save_memory",
          (scope === "shared" ? tr("All models", "Все модели") : scope) + "\n\n" + text,
          undefined,
          cfg.base,
          signal,
        );
      } catch (e) {
        if (e.name === "NotAllowedError" && !signal.aborted) return { saved: false, declined: true };
        throw e;
      }
      await write(null, item, signal);
      return { saved: true };
    },
    open,
    render,
    context,
    chooseByName,
    clear() {
      if (!cfg.skillSticky) selected = [];
      render();
    },
  };
}
