// SPDX-License-Identifier: MPL-2.0
import { $, el, button } from "./ui.js";
import { tr } from "../lib/ai/web-client.js";
import { originsFor } from "../lib/browser/network.js";
import { watchFields } from "../lib/browser/monitor.js";
import { setupWatch, watchCard, watchDraft, watchState } from "./monitor.js";
import { getChat } from "../lib/browser/store.js";
import { taskKey } from "../lib/browser/schedule.js";

function reason(code) {
  const messages = {
    watchPermission: ["Grant access to this site and try again.", "Разрешите доступ к сайту и повторите проверку."],
    watchURL: ["Enter a public HTTPS URL.", "Укажите публичный HTTPS-адрес."],
    watchChallenge: ["Site verification required.", "Сайт требует подтверждения."],
    watchEmpty: ["No readable text in the response.", "В ответе нет доступного текста."],
    watchLarge: ["Page too large (2 MiB or 200,000 characters).", "Слишком большая страница (2 МиБ или 200 000 символов)."],
    watchType: ["Expected a complete text or HTML response.", "Нужен полный текстовый или HTML-ответ."],
    watchSelector: ["Invalid CSS selector.", "Некорректный CSS-селектор."],
    watchMissing: ["Selector not found in the returned HTML.", "Селектор не найден в полученном HTML."],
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
  const resetWatch = setupWatch(form, reason);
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
    const watch = fields.kind.value === "watch";
    $("watchFields").hidden = !watch;
    fields.start.parentElement.querySelector("span").textContent = watch
      ? tr("Next check · local time", "Следующая проверка · местное время")
      : tr("Start · local time", "Начало · местное время");
    fields.url.disabled = fields.selector.disabled = !watch;
    fields.prompt.disabled = fields.prompt.parentElement.hidden = watch;
    const ai = fields.kind.value === "ai";
    $("taskModel").hidden = !ai;
    $("taskModel").textContent = cfg.provider === "browser" ? reason("webgpu") :
      cfg.model + " · " + cfg.base + " · " + tr(
        "Prompt only. No tabs or tools. Each response is saved as a new chat. API fees may apply.",
        "Только текст запроса, без вкладок и инструментов. Каждый ответ сохраняется в новом чате. API может быть платным.",
      );
    submit.disabled = ai && cfg.provider === "browser";
  }
  fields.repeat.onchange = options;
  fields.kind.onchange = () => {
    if (fields.kind.value === "watch" && fields.repeat.value === "once") fields.repeat.value = "interval";
    options();
  };
  function edit(task) {
    editing = task?.id;
    error.textContent = "";
    resetWatch();
    list.hidden = $("watchPage").hidden = $("taskAdd").hidden = true;
    form.hidden = false;
    fields.title.value = task?.title || "";
    fields.kind.value = task?.kind || (cfg.provider === "browser" ? "reminder" : "ai");
    fields.url.value = task?.url || "";
    fields.selector.value = task?.selector || "";
    fields.prompt.value = task?.prompt ?? (task?.kind === "watch" ? "" : draft());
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
      list.append(el("p", tr("Track a page, set a reminder or schedule an AI request.",
        "Следите за изменениями страницы, создайте напоминание или запланируйте запрос к AI.")));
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
      card.append(el("strong", t.title), el("small", [t.kind === "watch" ? tr("Page", "Страница") : t.model || tr("Reminder", "Напоминание"), repeat, status].join(" · ")));
      if (t.kind === "watch") watchCard(card, t, format);
      if (last?.error) card.append(el("small", reason(last.error), "task-failed"));
      if (last?.reminder) card.append(el("p", last.reminder));
      if (t.running) actions.append(button("stop", tr("Stop", "Остановить"), () => send("stop", t.id)));
      else {
        const run = el("button", t.kind === "watch" ? tr("Check now", "Проверить") : tr("Run now", "Запустить"));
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
            runs.append(el("small", format(run.time) + " · " + (run.error ? reason(run.error) : run.state ? watchState(run.state) : run.reminder)));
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
    resetWatch();
    list.hidden = $("watchPage").hidden = $("taskAdd").hidden = false;
    form.hidden = true;
    error.textContent = "";
    refresh();
  }
  form.onsubmit = async e => {
    e.preventDefault();
    if (submit.disabled) return;
    submit.disabled = true;
    try {
      const data = Object.fromEntries(new FormData(form));
      const watch = data.kind === "watch";
      if (watch && data.selector) {
        try { document.createDocumentFragment().querySelector(data.selector.trim() || "*"); }
        catch { throw Error("watchSelector"); }
      }
      const permissions = watch ? originsFor(watchFields(data).url) : {};
      if (fields.notify.checked) permissions.permissions = ["notifications"];
      if ((watch || fields.notify.checked) && !(await chrome.permissions.request(permissions)))
        throw Error(watch ? "watchPermission" : "denied");
      const saved = await send("save", editing, {
        ...data, start: new Date(data.start).getTime(), minutes: Number(data.minutes), base: cfg.base, model: cfg.model,
      });
      if (saved) showList();
    } catch (e) { error.textContent = reason(e.message); }
    finally { options(); }
  };
  async function watch(url) {
    try {
      const task = await watchDraft(url);
      if (dialog.open && !list.hidden) edit(task);
    } catch (e) { error.textContent = reason(e.message); }
  }
  function open(prompt, monitor) {
    dialog.showModal();
    showList();
    send("seen");
    if (monitor) watch(prompt);
    else if (prompt) edit({ prompt });
  }
  $("tasks").onclick = () => open();
  $("taskClose").onclick = () => dialog.close();
  $("watchPage").onclick = () => watch();
  $("taskAdd").onclick = () => edit();
  $("taskCancel").onclick = showList;
  dialog.onclose = () => send("seen");
  chrome.storage.onChanged.addListener((changes, area) => {
    if (area === "local" && changes[taskKey]) render(changes[taskKey].newValue || []);
  });
  refresh();
  return open;
}
