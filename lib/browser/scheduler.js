// SPDX-License-Identifier: MPL-2.0
import { taskKey, nextRun, taskFields } from "./schedule.js";
import { checkWatch, watchFields } from "./monitor.js";
import { fresh, save, removeWatch } from "./store.js";
import { defaults, scheduledAnswer } from "../ai/agent.js";
import { credentialFor } from "./credentials.js";
import { modelURL, originsFor } from "./network.js";

const api = globalThis.browser ?? chrome;
const alarm = "mumblekin.tasks";
const storage = api.storage.local;
const active = new Map();
let queue = Promise.resolve();
const serialize = (fn) => {
  const result = queue.then(fn);
  queue = result.catch(() => {});
  return result;
};
const read = async () => (await storage.get(taskKey))[taskKey] || [];

async function configure(tasks) {
  const times = tasks.filter(t => t.enabled && !t.running && t.next).map(t => t.next);
  // A watchdog lets a new background worker recover abandoned requests.
  if (tasks.some(t => t.running)) times.push(Date.now() + 60000);
  if (times.length) await api.alarms.create(alarm, { when: Math.max(Date.now() + 1000, Math.min(...times)) });
  else await api.alarms.clear(alarm);
  await api.action.setBadgeText({ text: tasks.some(t => t.unread) ? "!" : "" });
}
async function write(tasks) {
  await storage.set({ [taskKey]: tasks });
  await configure(tasks);
}
async function model(expected) {
  const cfg = { ...defaults, ...(await storage.get("config")).config };
  if (cfg.provider === "browser") throw Error("webgpu");
  if (!cfg.model) throw Error("model");
  const base = modelURL(cfg.base);
  if (base !== expected.base || cfg.model !== expected.model) throw Error("changed");
  if (!(await api.permissions.contains(originsFor(base)))) throw Error("permission");
  return { ...cfg, base };
}

async function generate(t, signal) {
  const cfg = await model(t);
  const { key } = await credentialFor(cfg.base);
  // Extension API activity also keeps the worker alive during long streams.
  const tick = setInterval(() => api.runtime.getPlatformInfo(), 20000);
  try {
    return await scheduledAnswer({ ...cfg, key }, t.prompt, signal);
  } finally {
    clearInterval(tick);
  }
}

async function execute(task, controller) {
  const run = { time: Date.now() };
  try {
    const answer = task.kind === "ai" ? await generate(task, controller.signal) : "";
    controller.signal.throwIfAborted();
    if (task.kind === "watch") await checkWatch(task, run, controller.signal);
    else if (answer) {
      const chat = { ...fresh(), title: "◷ " + task.title, model: task.model, base: task.base,
        entries: [{ role: "user", content: task.prompt }, { role: "assistant", content: answer }] };
      await save(chat);
      run.chat = chat.id;
    } else run.reminder = task.prompt;
  } catch (error) {
    run.error = controller.signal.aborted ? "cancelled" : String(error.message || error).slice(0, 240);
  }
  const alert = task.kind !== "watch" || run.state === "changed" ||
    (run.error && run.error !== "cancelled" && run.error !== task.runs[0]?.error);
  await serialize(async () => {
    const tasks = await read();
    const t = tasks.find(item => item.id === task.id);
    active.delete(task.id);
    if (!t) return;
    t.running = false;
    if (alert) t.unread = true;
    if (run.state === "changed") t.lastChange = run.time;
    t.runs = [run, ...t.runs].slice(0, 10);
    if (t.enabled && t.next <= Date.now()) t.next = nextRun(t, Date.now());
    if (run.error === "changed" || run.error === "webgpu") t.enabled = false;
    await write(tasks);
  });
  if (alert && task.notify && !controller.signal.aborted && await api.permissions.contains({ permissions: ["notifications"] })) {
    const ru = (await storage.get("config")).config?.lang === "ru";
    await api.notifications.create({
      type: "basic", iconUrl: api.runtime.getURL("icons/bormotunchik.png"), title: task.title,
      message: run.error ? (ru ? "Ошибка задачи" : "Task failed") :
        run.state === "changed" ? (ru ? "Страница изменилась" : "Page changed") :
        run.reminder?.slice(0, 240) || (ru ? "Ответ сохранён в истории" : "Answer saved in history"),
    });
  }
}

async function launch(tasks, due, manual = false) {
  for (const t of due) {
    t.running = true;
    if (!manual) {
      t.next = nextRun(t, Date.now());
      t.enabled = !!t.next;
    }
  }
  await write(tasks);
  for (const task of due) {
    const controller = new AbortController();
    active.set(task.id, controller);
    execute(task, controller).catch(console.error);
  }
}

async function wake() {
  const tasks = await read();
  const now = Date.now();
  let changed = false;
  for (const t of tasks) {
    if (t.running && !active.has(t.id)) {
      t.running = false;
      t.unread = true;
      t.runs = [{ time: now, error: "interrupted" }, ...t.runs].slice(0, 10);
      changed = true;
    }
  }
  const due = tasks.filter(t => t.enabled && !t.running && t.next && t.next <= now);
  if (due.length) await launch(tasks, due);
  else if (changed) await write(tasks);
  else await configure(tasks);
}

async function command({ action, id, fields }) {
  const tasks = await read();
  if (action === "seen") {
    if (tasks.some(t => t.unread)) {
      tasks.forEach(t => { t.unread = false; });
      await write(tasks);
    }
    return;
  }
  const t = tasks.find(item => item.id === id);
  if (!t && (id || action !== "save")) throw Error("missing");
  if (action === "stop") return active.get(id)?.abort();
  if (t?.running) throw Error("busy");
  if (action === "run") return launch(tasks, [t], true);
  if (action === "delete") {
    if (t.kind === "watch") await removeWatch(t.id);
    tasks.splice(tasks.indexOf(t), 1);
  }
  else if (action === "save") {
    const data = taskFields(fields, Date.now());
    if (data.kind === "ai") {
      const { base, model: name } = await model(fields);
      Object.assign(data, { base, model: name });
    }
    if (data.kind === "watch") {
      Object.assign(data, watchFields(fields), { prompt: "" });
      if (!(await api.permissions.contains(originsFor(data.url)))) throw Error("watchPermission");
    }
    const reset = data.kind !== t?.kind || data.url !== t?.url || data.selector !== t?.selector;
    if (reset && t?.kind === "watch") await removeWatch(t.id);
    const updated = { id: t?.id || crypto.randomUUID(), runs: reset ? [] : t.runs, ...data, enabled: true };
    if (!reset && t.lastChange) updated.lastChange = t.lastChange;
    if (t) tasks[tasks.indexOf(t)] = updated;
    else tasks.push(updated);
    if (reset && data.kind === "watch") return launch(tasks, [updated], true);
  } else if (action === "toggle") {
    if (!t.enabled) {
      t.next = nextRun(t, Date.now());
      if (!t.next) throw Error("date");
    }
    t.enabled = !t.enabled;
  } else throw Error("invalid");
  await write(tasks);
}

export function registerScheduler() {
  const check = () => serialize(wake).catch(console.error);
  api.alarms.onAlarm.addListener(({ name }) => { if (name === alarm) check(); });
  api.runtime.onStartup.addListener(check);
  api.runtime.onInstalled.addListener(check);
  api.runtime.onMessage.addListener((message, sender, respond) => {
    if (message?.type !== "schedule" || sender.url !== api.runtime.getURL("sidepanel.html")) return;
    serialize(() => command(message)).then(() => respond({ ok: true }), e => respond({ error: e.message }));
    return true;
  });
  check();
}
