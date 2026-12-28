// SPDX-License-Identifier: MPL-2.0
export const taskKey = "scheduledTasks";
export const frequencies = ["once", "interval", "daily", "weekdays", "weekly"];

// Calendar schedules use local wall time across DST. Skip missed occurrences
// instead of queuing multiple model calls when the browser wakes up.
export function nextRun(task, now) {
  const { start, repeat, minutes } = task;
  if (start > now) return start;
  if (repeat === "once") return null;
  if (repeat === "interval") {
    const step = minutes * 60000;
    return start + (Math.floor((now - start) / step) + 1) * step;
  }
  const first = new Date(start), d = new Date(now);
  d.setHours(first.getHours(), first.getMinutes(), 0, 0);
  while (d.getTime() <= now ||
    (repeat === "weekdays" && [0, 6].includes(d.getDay())) ||
    (repeat === "weekly" && d.getDay() !== first.getDay())) {
    d.setDate(d.getDate() + 1);
    d.setHours(first.getHours(), first.getMinutes(), 0, 0);
  }
  return d.getTime();
}

export function taskFields(input, now) {
  const { kind, repeat, start, minutes } = input;
  const title = String(input.title || "").trim();
  const prompt = String(input.prompt || "").trim();
  if (!title || title.length > 100 || (!prompt && kind !== "watch") || prompt.length > 16000 ||
      !["ai", "reminder", "watch"].includes(kind) || !frequencies.includes(repeat))
    throw Error("invalid");
  if (!Number.isSafeInteger(start) || !Number.isFinite(new Date(start).getTime()) ||
      (repeat === "once" && start <= now)) throw Error("date");
  if (repeat === "interval" && (!Number.isInteger(minutes) || minutes < 5 || minutes > 43200))
    throw Error("interval");
  const task = { title, prompt, kind, repeat, start, minutes: repeat === "interval" ? minutes : null,
    notify: !!input.notify };
  if (repeat === "weekdays" && [0, 6].includes(new Date(start).getDay())) {
    const date = new Date(start);
    date.setDate(date.getDate() + (date.getDay() === 6 ? 2 : 1));
    task.start = date.getTime();
  }
  task.next = nextRun(task, now);
  return task;
}
