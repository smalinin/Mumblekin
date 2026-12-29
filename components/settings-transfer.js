// SPDX-License-Identifier: MPL-2.0
import { ask } from "./confirmation.js";
import { routingModes } from "../lib/ai/tool-router.js";
import { credentialFor } from "../lib/browser/credentials.js";
import { $, el } from "./ui.js";
import { tr } from "../lib/ai/web-client.js";
import { checkSyntax } from "../lib/tools/custom.js";
import { allTools, replaceTools } from "../lib/browser/store.js";
import {
  exportData,
  settingsFile,
  parseSettings,
  mergePrompts,
  importTools,
  importLibrary,
} from "../lib/browser/settings-file.js";
import { selectFile, unload } from "../lib/wllama/client.js";

const labels = {
  memory: ["Persistent memory · all models, plain text", "Постоянная память · все модели, открытый текст"],
  skills: ["Custom skills and built-in edits", "Свои навыки и изменения встроенных"],
  personal: ["Memory, tab mentions and skill settings", "Настройки памяти, вкладок и навыков"],
  prompts: ["Prompt collection", "Коллекция промптов"],
  scripts: ["Custom JS tools", "Свои JS-инструменты"],
  appearance: ["Appearance and send key", "Оформление и клавиша отправки"],
  models: ["Model, generation and WebGPU profiles", "Модель, генерация и профили WebGPU"],
  history: ["History settings, compression and loop guard", "Настройки истории, сжатие и защита от повторов"],
  web: ["Web Search and Web Fetch", "Веб-поиск и загрузка страниц"],
  switches: ["Roles, prompts and tools", "Роли, их промпты и инструменты"],
};
function download(file, kind) {
  const a = el("a");
  a.download = "Dude-Mumblekin-" + kind + "-" + file.created.replace(/[:.]/g, "-") + ".json";
  a.href = URL.createObjectURL(new Blob([JSON.stringify(file, null, 2)], { type: "application/json" }));
  a.click();
  setTimeout(() => URL.revokeObjectURL(a.href), 30000);
}
export function settingsTransfer(cfg, applied) {
  const dialog = $("transfer"),
    list = $("transferSections"),
    file = $("settingsFile"),
    action = $("transferApply"),
    error = $("transferError");
  let incoming, local, rows, controller;
  const snapshot = async () => {
    rows = await allTools();
    local = exportData(cfg, await chrome.storage.local.get(["theme", "fontSize", "assistantLibrary"]), rows);
  };
  function preview(data, importing) {
    list.replaceChildren();
    error.textContent = "";
    $("transferTitle").textContent = importing
      ? tr("Import settings", "Импорт настроек")
      : tr("Export settings", "Экспорт настроек");
    action.textContent = importing ? tr("Import", "Импортировать") : tr("Download JSON", "Скачать JSON");
    $("transferMode").hidden = !importing || !(data.prompts || data.scripts || data.memory || data.skills);
    $("transferMode").value = "merge";
    $("importNote").hidden = !importing;
    for (const [key, value] of Object.entries(data)) {
      const row = el("label"),
        box = el("input"),
        title = el("span", tr(...labels[key]));
      box.type = "checkbox";
      box.value = key;
      box.checked = key !== "memory" && (!importing || !["models", "switches", "personal"].includes(key));
      let detail = ["skills", "memory"].includes(key) ? String(value.length) : "";
      if (key === "scripts") detail = value.length + " · " + value.map((t) => t.name).join(", ");
      if (key === "prompts")
        detail =
          tr("Changed or custom groups", "Изменённые и свои группы") +
          " · " +
          value.length +
          " · " +
          value.map((g) => g.title || g.id).join(", ");
      if (key === "models") detail = value.model + " · " + value.base;
      if (key === "switches")
        detail = [
          value.routerMode && "Tool Router · " + tr(...routingModes[value.routerMode]),
          [...value.enabled, ...value.pageTools].join(", "),
        ]
          .filter(Boolean)
          .join(" · ");
      if (key === "appearance")
        detail = [
          value.lang,
          value.theme,
          value.fontSize || "Auto",
          value.sendKey && (value.sendKey === "enter" ? "Enter" : "Ctrl + Enter"),
        ]
          .filter(Boolean)
          .join(" · ");
      if (detail) title.append(el("small", detail));
      row.append(box, title);
      list.append(row);
    }
    if (!dialog.open) dialog.showModal();
  }
  async function start(source) {
    try {
      await snapshot();
      if (source && source.size > 32 * 1024 * 1024)
        throw Error(tr("File exceeds 32 MiB", "Файл больше 32 МиБ"));
      incoming = source ? parseSettings(JSON.parse(await source.text())) : null;
      preview(incoming || local, !!incoming);
    } catch (e) {
      $("error").textContent = e.message;
    }
  }
  $("settingsExport").onclick = () => start();
  $("settingsImport").onclick = () => file.click();
  file.onchange = () => {
    const f = file.files[0];
    file.value = "";
    if (f) start(f);
  };
  dialog.oncancel = (e) => {
    if (controller) e.preventDefault();
  };
  action.onclick = async () => {
    const keys = Array.from(list.querySelectorAll("input:checked"), (b) => b.value);
    if (!keys.length) {
      error.textContent = tr("Select sections", "Выберите разделы");
      return;
    }
    if (!incoming) {
      download(settingsFile(local, keys), "settings");
      dialog.close();
      return;
    }
    const replace = $("transferMode").value === "replace";
    const picked = settingsFile(incoming, keys).sections;
    const apply = await ask({
      title: tr("Apply selected sections?", "Применить выбранные разделы?"),
      details: [
        keys.map((k) => tr(...labels[k])).join(", "),
        tr("A backup will be downloaded first.", "Сначала будет скачана резервная копия."),
      ],
      action: tr("Apply", "Применить"),
    });
    if (!apply) return;
    controller = new AbortController();
    const controls = dialog.querySelectorAll("button,input,select");
    controls.forEach((n) => (n.disabled = true));
    try {
      error.textContent = "";
      await snapshot();
      const changes = {},
        storage = {};
      const old = (await chrome.storage.local.get("config")).config || {};
      let next;
      if (picked.scripts) {
        next = importTools(rows, picked.scripts, replace);
        for (const t of next)
          if (!rows.includes(t)) {
            error.textContent = tr("Checking syntax", "Проверка синтаксиса") + " · " + t.name;
            await checkSyntax(t.code, controller.signal);
          }
      }
      if (picked.prompts)
        changes.collection = replace ? picked.prompts : mergePrompts(local.prompts, picked.prompts);
      if (picked.appearance) {
        const { lang, theme, fontSize } = picked.appearance;
        changes.lang = lang;
        if (picked.appearance.sendKey) changes.sendKey = picked.appearance.sendKey;
        Object.assign(storage, { theme, fontSize });
      }
      for (const k of ["history", "web", "models", "switches", "personal"])
        if (picked[k]) Object.assign(changes, picked[k]);
      if (picked.switches) Object.assign(changes, { pageConsent: "ask", jsNetwork: false, jsDomains: "" });
      if (picked.models || picked.switches) {
        storage.pageGrants = [];
        changes.pageConsent = "ask";
      }
      if (Object.keys(changes).length) storage.config = { ...old, ...changes };
      const backupKeys = Object.keys(local).filter((key) => key !== "memory" || picked.memory);

      let toolsWritten = false;
      try {
        await navigator.locks.request("assistantLibrary", async () => {
          if (picked.memory || picked.skills) {
            const { assistantLibrary = [] } = await chrome.storage.local.get("assistantLibrary");
            const latest = exportData(cfg, { assistantLibrary }, rows);
            local.memory = latest.memory;
            local.skills = latest.skills;
            storage.assistantLibrary = importLibrary(assistantLibrary, picked, replace);
          }
          download(settingsFile(local, backupKeys), "backup");
          if (next) {
            await replaceTools(next);
            toolsWritten = true;
          }
          if (Object.keys(storage).length) await chrome.storage.local.set(storage);
        });
      } catch (e) {
        if (toolsWritten) await replaceTools(rows);
        throw e;
      }
      Object.assign(cfg, changes);
      if (next) cfg.customTools = next;
      if (storage.pageGrants) cfg.pageGrants = [];
      if (picked.models) {
        unload();
        selectFile(null, null);
        cfg.key = "";
        cfg.key = (await credentialFor(cfg.base)).key;
      }
      dialog.close();
      $("options").close();
      applied();
    } catch (e) {
      error.textContent = e.message;
    } finally {
      controller = null;
      controls.forEach((n) => (n.disabled = false));
    }
  };
}
