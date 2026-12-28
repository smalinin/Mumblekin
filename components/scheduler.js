// SPDX-License-Identifier: MPL-2.0
import { $, el, button } from "./ui.js";
import { tr } from "../lib/ai/web-client.js";
import { getChat } from "../lib/browser/store.js";
import { taskKey } from "../lib/browser/schedule.js";

function reason(code) {
  const messages = {
    invalid: ["Enter a name and a prompt.", "Укажите название и текст."],
    missing: ["Task no longer exists.", "Задача больше не существует."],
    date: ["Choose a future start time.", "Выберите время в будущем."],
    interval: ["Use 5 to 43200 minutes.", "Укажите от 5 до 43200 минут."],
    webgpu: ["Background tasks require an API model.", "Для фоновых запросов нужна API-модель."],
    model: ["Save an API model in Settings.", "Сохраните API-модель в настройках."],
    permission: ["Allow access to the model in Settings.", "Разрешите доступ к модели в настройках."],
    changed: ["Model or endpoint changed. Review and save the task.", "Модель или адрес изменились. Проверьте и сохраните задачу."],
    busy: ["Already running.", "Задача уже выполняется."],
    interrupted: ["Interrupted by browser", "Прервано браузером"],
    cancelled: ["Stopped", "Остановлено"],
    denied: ["Notifications denied. Disable this option or grant access.", "Уведомления запрещены. Снимите флажок или разрешите доступ."],
  };
  return Object.hasOwn(messages, code) ? tr(...messages[code]) : code;
}

function localTime(ms) {
  const date = new Date(ms);
  return new Date(ms - date.getTimezoneOffset() * 60000).toISOString().slice(0, 16);
}

export function scheduler(cfg, draft, select) {
  const dialog = $("scheduler"), list = $("taskList"), form = $("taskEditor");
  const fields = form.elements, error = $("taskError"), submit = form.querySelector(".primary");
  new MutationObserver(() => {
    if (error.textContent && dialog.open) error.scrollIntoView({ block: "nearest" });
  }).observe(error, { childList: true });
  const format = time => new Date(time).toLocaleString(cfg.lang, { dateStyle: "short", timeStyle: "short" });
  let editing;
  async function send(action, id, fields) {
    error.textContent = "";
    try {
      const result = await chrome.runtime.sendMessage({ type: "schedule", action, id, fields });
      if (!result?.ok) throw Error(result?.error || "Scheduler unavailable");
      return true;
    } catch (e) {
      error.textContent = reason(e.message);
      return false;
    }
  }
  function options() {
    const interval = fields.repeat.value === "interval";
    fields.minutes.disabled = !interval;
    fields.minutes.parentElement.hidden = !interval;
    const ai = fields.kind.value === "ai";
    $("taskModel").hidden = !ai;
    $("taskModel").textContent = cfg.provider === "browser" ? reason("webgpu") :
      cfg.model + " · " + cfg.base + " · " + tr(
        "Prompt only. No tabs or tools. Each response is saved as a new chat. API fees may apply.",
        "Только текст запроса, без вкладок и инструментов. Каждый ответ сохраняется в новом чате. API может быть платным.",
      );
    submit.disabled = ai && cfg.provider === "browser";
  }
  fields.kind.onchange = fields.repeat.onchange = options;
  function edit(task) {
    editing = task?.id;
    error.textContent = "";
    list.hidden = $("taskAdd").hidden = true;
    form.hidden = false;
    fields.title.value = task?.title || "";
    fields.kind.value = task?.kind || (cfg.provider === "browser" ? "reminder" : "ai");
    fields.prompt.value = task?.prompt ?? draft();
    fields.start.value = localTime(task?.next || Date.now() + 300000);
    fields.repeat.value = task?.repeat || "once";
    fields.minutes.value = task?.minutes || 60;
    fields.notify.checked = !!task?.notify;
    options();
    fields.title.focus();
  }
  function render(tasks) {
    $("tasks").classList.toggle("unread", tasks.some(t => t.unread));
    if (!dialog.open || list.hidden) return;
    const opened = new Set([...list.querySelectorAll("details[open]")].map(d => d.dataset.id));
    list.replaceChildren();
    if (!tasks.length) {
      list.append(el("p", tr("Schedule a reminder or send a prompt with the chat panel closed.",
        "Создайте напоминание или запланируйте запрос к AI. Панель чата можно закрыть.")));
      const add = el("button", tr("New task", "Новая задача"), "primary");
      add.onclick = () => edit();
      list.append(add);
    }
    for (const t of tasks.sort((a,b) => (a.next || Infinity) - (b.next || Infinity))) {
      const card = el("section", null, "task-card");
      const actions = el("div", null, "task-actions");
      const last = t.runs[0];
      const status = t.running ? tr("Running…", "Выполняется…") : t.enabled ? format(t.next)
        : !t.next ? tr("Finished", "Завершено") : tr("Paused", "На паузе");
      const repeat = t.repeat === "interval" ? t.minutes + tr(" min", " мин")
        : fields.repeat.querySelector('[value="' + t.repeat + '"]').textContent;
      card.append(el("strong", t.title), el("small", [t.model || tr("Reminder", "Напоминание"), repeat, status].join(" · ")));
      if (last?.error) card.append(el("small", reason(last.error), "task-failed"));
      if (last?.reminder) card.append(el("p", last.reminder));
      if (t.running) actions.append(button("stop", tr("Stop", "Остановить"), () => send("stop", t.id)));
      else {
        const run = el("button", tr("Run now", "Запустить"));
        run.onclick = () => send("run", t.id);
        actions.append(run);
        if (t.next) {
          const toggle = el("button", t.enabled ? tr("Pause", "Пауза") : tr("Resume", "Продолжить"));
          toggle.onclick = () => send("toggle", t.id);
          actions.append(toggle);
        }
        actions.append(button("pencil", tr("Edit", "Изменить"), () => edit(t)),
          button("trash-2", tr("Delete", "Удалить"), () => {
            const confirm = el("button", tr("Delete task?", "Удалить задачу?"), "task-failed");
            const cancel = el("button", tr("Cancel", "Отмена"));
            confirm.onclick = () => send("delete", t.id);
            cancel.onclick = refresh;
            actions.replaceChildren(confirm, cancel);
          }));
      }
      card.append(actions);
      if (last) {
        const runs = el("details");
        runs.dataset.id = t.id;
        runs.open = opened.has(t.id);
        runs.append(el("summary", tr("Recent runs", "Последние запуски") + " · " + format(last.time)));
        for (const run of t.runs) {
          if (!run.chat) {
            runs.append(el("small", format(run.time) + " · " + (run.error ? reason(run.error) : run.reminder)));
            continue;
          }
          const link = el("button", format(run.time) + tr(" · Open chat", " · Открыть чат"));
          link.onclick = async () => {
            const chat = await getChat(run.chat);
            if (!chat) return void (link.textContent = tr("Chat deleted", "Чат удалён"));
            dialog.close();
            select(chat);
          };
          runs.append(link);
        }
        card.append(runs);
      }
      list.append(card);
    }
  }
  async function refresh() {
    render((await chrome.storage.local.get(taskKey))[taskKey] || []);
  }
  function showList() {
    list.hidden = $("taskAdd").hidden = false;
    form.hidden = true;
    error.textContent = "";
    refresh();
  }
  form.onsubmit = async e => {
    e.preventDefault();
    if (submit.disabled) return;
    submit.disabled = true;
    try {
      if (fields.notify.checked && !(await chrome.permissions.request({ permissions: ["notifications"] })))
        throw Error("denied");
      const data = Object.fromEntries(new FormData(form));
      const saved = await send("save", editing, {
        ...data, start: new Date(data.start).getTime(), minutes: Number(data.minutes), base: cfg.base, model: cfg.model,
      });
      if (saved) showList();
    } catch (e) { error.textContent = reason(e.message); }
    finally { options(); }
  };
  function open(prompt) {
    dialog.showModal();
    showList();
    send("seen");
    if (prompt) edit({ prompt });
  }
  $("tasks").onclick = () => open();
  $("taskClose").onclick = () => dialog.close();
  $("taskAdd").onclick = () => edit();
  $("taskCancel").onclick = showList;
  dialog.onclose = () => send("seen");
  chrome.storage.onChanged.addListener((changes, area) => {
    if (area === "local" && changes[taskKey]) render(changes[taskKey].newValue || []);
  });
  refresh();
  return open;
}
