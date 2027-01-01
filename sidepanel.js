// SPDX-License-Identifier: MPL-2.0
import { idleTimer } from "./lib/wllama/runtime-settings.js";
import { clearToolHistory } from "./lib/ai/tool-history.js";
import { promptDisplay, statsTitle, streamContext } from "./lib/ai/stats.js";
import { ask } from "./components/confirmation.js";
import { attachHowTo } from "./components/howto.js";
import { scheduler } from "./components/scheduler.js";
import { mcpSettings } from "./components/mcp.js";
import { readServers } from "./lib/tools/mcp.js";
import { library } from "./components/library.js";
import { mentions } from "./components/mentions.js";
import { tabTarget, tabProviders } from "./lib/tools/search-tab.js";
import { createRouter, routingModes } from "./lib/ai/tool-router.js";
import { roles } from "./lib/ai/roles.js";
import { messageActions, truncateChat } from "./components/resend.js";
import { settingsTransfer } from "./components/settings-transfer.js";
import { isPageTool } from "./lib/browser/automation.js";
import { pastedText } from "./components/pasted-text.js";
import { picture, attachments } from "./components/images.js";
import { checkImages } from "./lib/ai/images.js";
import { prepare, isLoaded, loadedDetails, unload } from "./lib/wllama/client.js";
import { browserModels } from "./lib/wllama/minicpm-model.js";
import { $, el, button, icon, translate, chatApprover, revokeChat, sectionHeading } from "./components/ui.js";
import { settings, readSettings } from "./components/settings.js";
import { visibleGroups } from "./lib/ai/prompt-collection.js";
import { attachCommands, parseCommand, changeReasoning, refreshReasoning, directCommand } from "./components/commands.js";
import { customEditor } from "./components/custom-tools.js";
import { activeTools, tools } from "./lib/tools/index.js";
import { thinkingCard, thinkingView } from "./lib/ai/thinking.js";
import { runAgent, usage, compressibleCount } from "./lib/ai/agent.js";
import { tr, createWebClient } from "./lib/ai/web-client.js";
import { artifactMarkdown, artifacts } from "./components/artifacts.js";
import { renderMarkdown, watchMarkdownWidth } from "./lib/ai/markdown.js";
import { active, pageAddress, bindTab } from "./lib/browser/tab.js";
import { originsFor } from "./lib/browser/network.js";
import { all, allTools, fresh, remove, save } from "./lib/browser/store.js";

const cfg = await readSettings(),
  chat = $("chat"),
  input = $("input");
cfg.customTools = await allTools();
cfg.mcpServers = await readServers();
const web = createWebClient(
  () => cfg,
  (text) => status(text),
);
$("revokePython").onclick = () => revokeChat("python");
$("revokeJS").onclick = () => revokeChat("js");
$("revokeChat").onclick = () => revokeChat();
function clearGrants() {
  revokeChat();
  web.clear();
}
clearGrants();
let session = fresh(!cfg.saveHistory),
  controller;
window.addEventListener("pagehide", () => controller?.abort());
const scroll = () => (chat.scrollTop = chat.scrollHeight);
function status(text) {
  $("status").hidden = !text;
  $("status").textContent = text;
}
function report(error) {
  status(error.message || String(error));
}
window.addEventListener("unhandledrejection", (event) => report(event.reason));
async function showTab() {
  const url = pageAddress(await active());
  $("dot").classList.toggle("on", !!url);
  $("host").textContent = url
    ? new URL(url).host
    : tr(
        "Click the extension icon on the page to grant access",
        "Для доступа нажмите значок расширения на странице",
      );
}
chrome.tabs.onActivated.addListener(showTab);
chrome.tabs.onUpdated.addListener((id, changes, t) => {
  if (t.active && (changes.url || changes.status)) showTab();
});
chrome.runtime.onMessage.addListener(() => {
  showTab();
});
function copy(get) {
  return button("copy", tr("Copy", "Копировать"), async (e) => {
    const btn = e.currentTarget;
    try {
      await navigator.clipboard.writeText(get());
      icon(btn, "check", btn.title);
      setTimeout(() => icon(btn, "copy", btn.title), 1200);
    } catch (err) {
      report(err);
    }
  });
}
function message(entry, preview = entry.content) {
  if (entry.role === "summary") {
    const card = el("details");
    const body = el("div");
    renderMarkdown(body, entry.content);
    card.append(el("summary", tr("Messages summarized · ", "Сжато сообщений · ") + entry.count), body);
    const block = el("article", null, "tool");
    block.append(copy(() => entry.content), card);
    chat.append(block);
    return block;
  }
  if (entry.role === "thinking") {
    if (cfg.showThinking) chat.append(thinkingCard(tr, entry.content, entry.ms));
    return;
  }
  const block = el("article", null, entry.role);
  if (entry.role === "tool") {
    const details = el("details");
    details.append(el("summary", entry.name), el("pre", preview));
    details.open = !!entry.direct;
    block.append(
      copy(() => preview),
      details,
    );
    if (entry.plot) {
      const img = picture(entry.plot);
      img.className = "python-plot";
      img.alt = tr("Python plot", "График Python");
      block.append(img);
    }
    if (entry.direct) messageActions(block, details, entry, cfg, send, !!controller);
    if (entry.draft) {
      const actions = el("div", null, "draft-actions");
      const edit = el("button", tr("Review draft", "Открыть черновик") + " · " + entry.draft);
      edit.disabled = !!controller;
      edit.onclick = () => openTool(JSON.parse(entry.content).args);
      actions.append(edit);
      block.append(actions);
    }
    if (entry.name === "web_search" && entry.manual) {
      const engine = Object.hasOwn(tabProviders, entry.engine) ? entry.engine : "ddgTab";
      const provider = engine === "yandexTab" ? tr("Yandex", "Яндекс") : tabProviders[engine];
      const link = el("a", tr("Open search in ", "Открыть поиск · ") + provider);
      link.href = tabTarget(new URLSearchParams({ q: entry.manual }), engine);
      link.target = "_blank";
      link.rel = "noopener noreferrer";
      block.append(link);
    }
    chat.append(block);
    return;
  }
  const bar = el("div", null, "bar");
  bar.append(
    el("b", entry.role === "user" ? tr("You", "Вы") : "Dude Mumblekin"),
    copy(() => entry.content),
  );
  if (cfg.memoryEnabled && !session.temporary) {
    const remember = button("bookmark", tr("Save to memory", "Сохранить в память"), () => {
      const selection = window.getSelection();
      const excerpt =
        selection?.anchorNode && block.contains(selection.anchorNode) && block.contains(selection.focusNode)
          ? selection.toString().trim()
          : "";
      notebook.open("memory", excerpt || entry.content);
    });
    remember.className = "save-memory";
    remember.disabled = !!controller;
    bar.insertBefore(remember, bar.lastChild);
  }
  const body = el("div");
  block.append(bar);
  if (entry.images?.length) {
    const row = el("div", null, "pictures");
    row.append(...entry.images.map(picture));
    block.append(row);
  }
  const labels = [...(entry.sources || []).filter((s) => cfg.skillShow || !s.startsWith("✦ "))];
  if (cfg.memoryShow && entry.notes) labels.push(...entry.notes.map((title) => "🔖 " + title));
  if (labels.length) block.append(el("small", labels.join(" · ")));
  block.append(body);
  if (entry.role === "user") messageActions(block, body, entry, cfg, send, !!controller);
  chat.append(block);
  const update = () => {
    const complete = entry.role === "assistant" && !entry.interrupted && !body.classList.contains("ai-streaming");
    renderMarkdown(body, complete ? artifactMarkdown(entry.content) : entry.content, (part) => {
      for (const node of part.querySelectorAll("pre")) {
        const code = node.querySelector("code");
        if (code) node.prepend(copy(() => code.textContent));
      }
    });
    if (complete) artifacts(body);
    if (entry.interrupted && !block.querySelector("small"))
      block.append(el("small", tr("Interrupted", "Прервано")));
  };
  update();
  return { body, update, block };
}
let live, promptUsage;
function meter() {
  const draft = blocks.value().trimStart();
  const stats =
    live || usage(session, cfg, !blocks.count && draft.startsWith("/") ? "" : draft, notebook.context(draft));
  if (!live && photos.items.length) {
    stats.used += photos.items.length * 1024;
    stats.estimated = true;
  }
  const { used, capacity, estimated } = stats;
  const percent = (used * 100) / capacity;
  const format = (n) => n.toLocaleString(cfg.lang, { maximumFractionDigits: 1 });
  const pct = percent > 0 && percent < 0.1 ? "<" + format(0.1) : format(percent);
  $("meter").textContent =
    (estimated && used ? "≈ " : "") + format(Math.ceil(used)) + " / " + format(capacity) + " · " + pct + "%";
  $("contextUsage").title = estimated
    ? tr("Estimated tokens including draft", "Оценка в токенах с учётом черновика")
    : tr(
        "Last model request and response, in tokens",
        "Последний запрос и ответ по данным модели, в токенах",
      );
  $("contextBar").value = percent;
  $("contextBar").classList.toggle("empty", !used);
  $("contextUsage").classList.toggle(
    "high",
    percent >= cfg.compactPercent || used + cfg.max_tokens >= capacity,
  );
}
const roleSelect = $("assistantRole");
roleSelect.onchange = async () => {
  const role = roleSelect.value;
  if (controller) return;
  roleSelect.disabled = true;
  try {
    const { config = {} } = await chrome.storage.local.get("config");
    await chrome.storage.local.set({ config: { ...config, role } });
    cfg.role = role;
    delete session.routing;
    clearToolHistory(session);
    clearGrants();
    commands.close();
    if (!session.entries.length) render();
    else {
      toolCount();
      meter();
    }
  } catch (error) {
    roleSelect.value = cfg.role;
    report(error);
  } finally {
    roleSelect.disabled = !!controller;
  }
};
function toolCount(router = createRouter(cfg, session)) {
  roleSelect.title = tr(...roles[cfg.role].hint);
  const native = router.functions, loaded = router.loaded;
  const names = [...native, ...loaded].map((t) => t.function.name);
  const total =
    (cfg.pythonEnabled ? 1 : 0) +
    tools.length +
    cfg.customTools.length +
    (cfg.pageTools?.length || 0) +
    cfg.mcpServers.reduce((n, s) => n + s.tools.length, 0);
  const info = [
    tr("Available to role", "Доступно роли") + " · " + router.allowed.length,
    ...(router.dispatcher ? [
      tr("Native tools", "В массиве tools") + " · " + native.length,
      tr("Schemas in chat", "Схемы в переписке") + " · " + loaded.length,
    ] : []),
    ...(router.groups.length ? [tr("Groups", "Группы") + " · " + router.groups.join(", ")] : []),
    ...names,
  ].join("\n");
  $("enabled").title = info;
  $("enabled").textContent =
    tr("Tools", "Инструменты") + " · " + names.length + "/" + (total + (router.helper ? 1 : 0) + (router.dispatcher ? 1 : 0));
  $("routerBadge").textContent = tr(...routingModes[router.mode]);
  $("routerBadge").title = "Tool Router · " + info;
}
$("routerBadge").onclick = () => {
  $("settings").click();
  const section = document.querySelector('[data-group="router"]');
  section.open = true;
  $("routerMode").focus();
};
const statsSteps = [];
let lastPrompt;
function showStats(stats, liveStats = false) {
  if (!stats) statsSteps.length = 0;
  else if (!liveStats) statsSteps.push(stats);
  stats ??= {};
  const display = cfg.provider === "local" ? (lastPrompt = promptDisplay(lastPrompt, stats)) : stats;
  const previous = tr("* Last measured value. No new measurement yet.", "* Последнее измеренное значение. Новых данных пока нет.");
  const group = $("gpuStats");
  group.hidden = false;
  const speed = (value) =>
    Number.isFinite(value) && value > 0
      ? value.toLocaleString(cfg.lang, { minimumFractionDigits: 1, maximumFractionDigits: 1 }) + " t/s"
      : "—";
  $("ppSpeed").textContent = "pp " + (display.estimatedPP ? "≈" : "") + speed(display.pp) + (display.previousPP ? "*" : "");
  $("ppSpeed").title = tr(
    "Prompt processing speed, excluding cached tokens",
    "Скорость обработки новых входных токенов без кешированных",
  );
  if (display.estimatedPP) $("ppSpeed").title = tr(
    "Estimated prompt speed includes network and queue time. Unknown cache is not deducted.",
    "Оценка скорости обработки включает сеть и очередь. Без данных о кеше учитывается весь ввод.",
  );
  if (display.previousPP) $("ppSpeed").title += "\n" + previous;
  $("tgSpeed").textContent = "tg " + (stats.estimated ? "≈" : "") + speed(stats.tg);
  $("tgSpeed").title = stats.streamRate
    ? tr("Estimated speed between the first and last output fragments",
        "Оценка скорости между первым и последним фрагментами ответа")
    : stats.estimated
    ? tr("Output tokens divided by total request time, including latency and prompt processing",
        "Выходные токены за всё время запроса, включая ожидание и обработку промпта")
    : tr("Generation speed in tokens per second", "Скорость генерации в токенах в секунду");
  if (stats.estimatedTokens) $("tgSpeed").title += tr(
    "\nToken count estimated from streamed text, including reasoning and tool arguments",
    "\nЧисло токенов оценено по тексту потока, включая рассуждения и аргументы инструментов",
  );
  if (stats.steps > 0 && stats.genMs > 0) {
    const seconds = (stats.genMs / 1000).toLocaleString(cfg.lang, { maximumFractionDigits: 3 });
    $("tgSpeed").title += tr(
      ` · ${liveStats ? "Generating" : "Last call"}: ${stats.steps} tokens in ${seconds} s (first token counted in pp)`,
      ` · ${liveStats ? "Генерация" : "Последний вызов"}: ${stats.steps} токенов за ${seconds} с (первый токен учтён в pp)`,
    );
  }
  const details = cfg.provider === "browser" && loadedDetails(cfg);
  if (details) $("tgSpeed").title += "\n" + details;
  const cache = $("cacheRate");
  const percent = display.cache?.toLocaleString(cfg.lang, { maximumFractionDigits: 1 });
  cache.textContent = "cache " + (percent ? percent + "%" : "—") + (display.previousCache ? "*" : "");
  const description = cfg.provider === "browser"
    ? tr("Input tokens reused from KV cache", "Входные токены из KV-кеша")
    : tr("Metrics appear when the API reports them, often at the end of the response.",
      "Метрики появятся, когда API их передаст, часто в конце ответа.");
  const rows = liveStats ? [...statsSteps, stats] : statsSteps;
  cache.title = rows.length ? statsTitle(rows, cfg.lang) : description;
  if (display.previousCache) cache.title = previous + "\n" + cache.title;
}
function render() {
  translate(cfg.lang);
  refreshReasoning(cfg);
  notebook.render();
  references.render();
  roleSelect.replaceChildren(...Object.entries(roles).map(([id, role]) => new Option(tr(...role.label), id)));
  roleSelect.value = cfg.role;
  roleSelect.setAttribute("aria-label", tr("Assistant role", "Роль напарника"));
  lastPrompt = null;
  showStats();
  syncEject();
  const enter = cfg.sendKey === "enter";
  $("sendHint").textContent = enter ? "Enter" : "Ctrl + Enter";
  $("sendHint").title = (enter ? "Shift + Enter" : "Enter") + tr(" for a new line", " для новой строки");
  $("send").setAttribute("aria-keyshortcuts", enter ? "Enter" : "Control+Enter");
  blocks.render();
  commands.close();
  $("commandMenu").setAttribute("aria-label", tr("Slash commands", "Слеш-команды"));
  showTab();
  chat.replaceChildren();
  status("");
  $("private").hidden = !session.temporary;
  $("model").textContent = cfg.provider === "browser" ? browserModels[cfg.model].label : cfg.model;
  $("model").title = [$("model").textContent, cfg.base].filter(Boolean).join("\n");
  toolCount();
  $("export").disabled = !session.entries.length;
  if (!session.entries.length) {
    const welcome = el("div", null, "welcome"),
      image = el("img");
    image.src = "icons/bormotunchik" + tr("-en", "") + ".png";
    image.alt = "Dude Mumblekin";
    welcome.append(image, el("h2", tr("How can I help?", "Чем помочь?")));
    const router = createRouter(cfg, session);
    const available = new Set(
      (router.mode === "minimal" ? router.functions : router.allowed).map((t) => t.function.name),
    );
    for (const group of visibleGroups(cfg.collection)) {
      const section = el("details", null, "ai-section");
      const summary = el("summary");
      summary.append(el("b", group.title));
      section.append(summary);
      section.open = group.id === "start";
      for (const item of group.items) {
        if (
          item.original?.tool &&
          !item.original.tool.split(" ").every((name) => available.has(name)) &&
          item.text === item.original.text
        )
          continue;
        const btn = el("button", item.text.trim().split("\n")[0]);
        btn.title = item.text;
        btn.onclick = () => {
          input.value = item.text;
          resize();
          input.focus();
        };
        section.append(btn);
      }
      if (section.childElementCount > 1) {
        sectionHeading(summary, group.glyph, section.childElementCount - 1);
        welcome.append(section);
      }
    }
    chat.append(welcome);
  } else session.entries.forEach((e) => message(e));
  scroll();
  meter();
}
function resize() {
  meter();
  input.style.height = "auto";
  input.style.height = input.scrollHeight + "px";
}
input.oninput = resize;
window.addEventListener("copilot-font-change", () => {
  resize();
  for (const part of chat.querySelectorAll(".ai-md-part")) part.style.removeProperty("--md-height");
});
const blocks = pastedText(input, () => {
  commands.close();
  resize();
});
const photos = attachments(cfg, status, meter);
const commands = attachCommands(cfg, input, resize, send);
const reasoningLevel = $("reasoningLevel");
let savingLevel = false;
async function setReasoning(value) {
  if (savingLevel || controller) return;
  savingLevel = reasoningLevel.disabled = true;
  try {
    await changeReasoning(cfg, value);
  } finally {
    savingLevel = false;
    reasoningLevel.disabled = !!controller;
    refreshReasoning(cfg);
  }
}
reasoningLevel.onchange = () => setReasoning(reasoningLevel.value).catch(report);
const notebook = await library(
  cfg,
  () => session,
  (selection) => {
    session.tokenUsage = null;
    if (selection && session.entries.length && !session.temporary) save(session)?.catch(report);
    meter();
  },
);
const references = mentions(input, cfg, resize, report);
let activityTimer;
const eject = $("gpuEject");
const idle = idleTimer(() => {
  if (!controller && cfg.provider === "browser" && isLoaded(cfg)) {
    eject.onclick();
    $("gpuUnload").hidden = true;
  }
});
function syncEject() {
  eject.hidden = cfg.provider !== "browser" || !isLoaded(cfg);
  eject.disabled = !!controller;
  idle(!controller && !eject.hidden ? cfg.profile?.miniRuntime?.idle : 0);
  eject.title = tr("Unload WebGPU model from memory", "Выгрузить модель WebGPU из памяти");
  eject.setAttribute("aria-label", eject.title);
  if (cfg.provider === "browser" && eject.hidden) $("gpuStats").hidden = true;
}
eject.onclick = () => {
  if (controller || !isLoaded(cfg)) return;
  unload();
  syncEject();
  status(tr("WebGPU model unloaded. Reloads on the next request.",
    "Модель WebGPU выгружена. Загрузится при следующем запросе."));
};
$("options").addEventListener("close", syncEject);
function busy(value) {
  syncEject();
  roleSelect.disabled = value;
  reasoningLevel.disabled = value || savingLevel;
  $("routerBadge").disabled = value;
  const state = $("status");
  clearInterval(activityTimer);
  if (value) {
    const frames = "⠋⠙⠹⠸⠼⠴⠦⠧⠇⠏";
    const reduced = window.matchMedia("(prefers-reduced-motion: reduce)");
    const start = performance.now();
    let frame = 0;
    const tick = () => {
      const icon = reduced.matches ? "" : frames[frame++ % frames.length] + " ";
      const text = icon + Math.floor((performance.now() - start) / 1000) + tr(" s", " с");
      if (state.dataset.activity !== text) state.dataset.activity = text;
    };
    tick();
    activityTimer = setInterval(tick, cfg.provider === "browser" ? 500 : 100);
  } else {
    delete state.dataset.activity;
  }
  document.body.classList.toggle("webgpu-busy", value && cfg.provider === "browser");
  commands.close();
  references.close();
  for (const id of [
    "memoryButton",
    "skillButton",
    "mentionButton",
    "skillChip",
    "new",
    "settings",
    "history",
    "tasks",
    "export",
    "attach",
    "capture",
  ])
    $(id).disabled = value;

  icon($("send"), value ? "stop" : "send", value ? tr("Stop", "Остановить") : tr("Send", "Отправить"));
  $("send").classList.toggle("running", value);
  notebook.render();
  references.render();
  for (const edit of document.querySelectorAll(
    ".save-memory,#tabChips button,.draft-actions button,#attachments button,.message-actions button,.message-editor button,.message-editor textarea",
  ))
    edit.disabled = value;
}
let modelToastTimer;
function modelToast(failed) {
  const toast = $("modelToast");
  const text = failed
    ? tr("Could not load model", "Не удалось загрузить модель")
    : tr("Model loaded", "Модель загружена");
  toast.classList.toggle("error", failed);
  toast.hidden = false;
  toast.textContent = text + " · " + browserModels[cfg.model].label;
  modelToastTimer = setTimeout(() => { toast.hidden = true; }, failed ? 3000 : 2000);
}

async function loadModel(signal) {
  if (isLoaded(cfg)) return;
  clearTimeout(modelToastTimer);
  $("modelToast").hidden = true;
  const bar = $("modelProgress");
  try {
    await prepare(cfg, signal, (text, percent) => {
      if (signal.aborted) return;
      status(text);
      if (Number.isFinite(percent)) bar.value = percent;
      else bar.removeAttribute("value");
      bar.hidden = false;
    });
    signal.throwIfAborted();
  } catch (error) {
    signal.throwIfAborted();
    modelToast(true);
    if (/^abort(ed)?[.!]?$/i.test(error.message?.trim()) || error.name === "AbortError")
      throw Error(tr("WebGPU interrupted model loading. Try a smaller context or reload the page.",
        "Загрузка модели WebGPU прервалась. Попробуйте уменьшить контекст или перезагрузить страницу."));
    throw error;
  } finally {
    bar.hidden = true;
  }
  showStats();
  modelToast(false);
}

async function loadSavedModel() {
  controller = new AbortController();
  const { signal } = controller;
  busy(true);
  try {
    await loadModel(signal);
    status(tr("Model ready", "Модель готова") + " · " + browserModels[cfg.model].label);
  } catch (e) {
    status(
      signal.aborted
        ? tr("Loading stopped", "Загрузка остановлена")
        : tr("Settings saved. Model failed to load", "Настройки сохранены. Не удалось загрузить модель") +
            " · " +
            e.message,
    );
  } finally {
    controller = null;
    busy(false);
    $("export").disabled = !session.entries.length;
  }
}

function confirmSend(replay, warnings) {
  return ask({
    title: replay
      ? tr("Resend message?", "Отправить сообщение повторно?")
      : tr("Send chat history?", "Отправить историю чата?"),
    details: warnings,
    action: replay ? tr("Resend", "Повторить") : tr("Send", "Отправить"),
  });
}

async function send(replay) {
  if (controller || savingLevel || $("confirmation").open) return;
  if (photos.loading) return status(tr("Preparing images…", "Подготовка изображений…"));
  const images = replay ? replay.entry.images || [] : photos.items.slice();
  const prompt = replay
    ? replay.prompt
    : blocks.value().trim() ||
      (images.length
        ? tr("Describe the images.", "Опиши изображения.")
        : references.count
          ? tr("Summarize the referenced tabs.", "Перескажи выбранные вкладки.")
          : notebook.context().skills.length
            ? tr("Run the selected skill.", "Выполни выбранный навык.")
            : "");
  if (!prompt) return;
  const slash = replay
    ? !!replay.entry.direct
    : !blocks.startsWithPaste && input.value.trimStart().startsWith("/") && prompt.startsWith("/");
  if (!replay && slash && references.count)
    return status(
      tr(
        "Remove referenced tabs before using a command",
        "Уберите упоминания вкладок перед запуском команды",
      ),
    );
  if (images.length) {
    try {
      checkImages(cfg);
    } catch (e) {
      report(e);
      return;
    }
    if (slash)
      return status(tr("Remove images before using commands", "Уберите изображения перед запуском команды"));
  }
  const cmd = slash ? parseCommand(prompt) : null;
  const manual = cmd?.name === "compress",
    direct = !!cmd?.tool;
  if (replay && slash && !direct) {
    status(tr("Enter a direct tool command", "Введите прямую команду инструмента"));
    return;
  }
  if (cmd?.name === "tasks" || cmd?.name === "watch") {
    commands.close();
    input.value = "";
    blocks.clear();
    resize();
    openTasks(cmd.arg, cmd.name === "watch");
    return;
  }
  if (["memory", "remember", "skill"].includes(cmd?.name)) {
    if (cmd.name === "skill" ? !cfg.skillsEnabled : !cfg.memoryEnabled)
      return status(tr("Disabled in settings", "Отключено в настройках"));
    if (cmd.name === "memory" && cmd.arg)
      return status(tr("This command takes no arguments", "Команда без параметров"));
    if (cmd.name === "remember" && session.temporary)
      return status(tr("Memory is off in temporary chats", "Память отключена во временных чатах"));
    if (cmd.name === "skill" && cmd.arg && !notebook.chooseByName(cmd.arg))
      return status(
        tr("Unknown or disabled skill. Use /skill", "Навык не найден или отключён. Введите /skill"),
      );
    if (cmd.name === "remember" && cmd.arg.length > cfg.memorySize)
      return status(tr("Note size limit", "Лимит записи") + " · " + cfg.memorySize);
    commands.close();
    input.value = "";
    blocks.clear();
    resize();
    if (cmd.name === "skill" && cmd.arg) return;
    notebook.open(cmd.name === "skill" ? "skill" : "memory", cmd.name === "remember" ? cmd.arg : undefined);
    return;
  }
  if (cmd?.name === "tools") {
    if (cmd.arg.toLowerCase() !== "reset") return status("/tools reset");
    delete session.routing;
    clearToolHistory(session);
    session.tokenUsage = null;
    input.value = "";
    commands.close();
    resize();
    toolCount();
    status(tr("Tool selection reset", "Подключённые инструменты сброшены"));
    try {
      await save(session);
    } catch (error) {
      report(error);
    }
    return;
  }
  if (cmd?.name === "reasoning") {
    if (!cmd.arg) {
      input.value = "/reasoning ";
      input.focus();
      commands.suggest();
      return;
    }
    try {
      await setReasoning(cmd.arg);
      if (!replay && blocks.value().trim() === prompt) {
        input.value = "";
        blocks.clear();
      }
      commands.close();
      resize();
      status("");
    } catch (error) {
      report(error);
    }
    return;
  }
  if (slash && !manual && !direct) {
    status(tr("Unknown command. Type / for commands", "Неизвестная команда. Введите / для выбора"));
    return;
  }
  if (direct && !activeTools(cfg).some((t) => t.function.name === cmd.tool)) {
    if (cfg.enabled.includes(cmd.tool) || (cmd.name === "python" && cfg.pythonEnabled))
      return status(
        tr(
          "Switch to Developer or Agent for this command",
          "Для этой команды выберите Разработчика или Агента",
        ),
      );
    status(tr("Enable this tool in settings", "Включите инструмент в настройках") + " · " + cmd.tool);
    return;
  }
  if ((manual || cmd?.name === "tab") && cmd.arg) {
    status(tr("This command takes no arguments", "Команда без параметров"));
    return;
  }
  if (direct && cmd.name !== "tab" && !cmd.arg) {
    status(
      prompt +
        " " +
        (cmd.name === "python"
          ? "print(6 * 7)"
          : cmd.name === "js"
            ? "return 6 * 7"
            : cmd.name === "search"
              ? tr("query", "запрос")
              : "https://example.com/"),
    );
    return;
  }
  if (manual && !compressibleCount(session, cfg)) {
    commands.close();
    input.value = "";
    blocks.clear();
    resize();
    status(tr("No older messages to summarize.", "Пока нечего сжимать.") +
      tr(" Keep messages · ", " Оставить сообщений · ") + cfg.keepMessages);
    return;
  }
  const index = replay ? session.entries.indexOf(replay.entry) : -1;
  if (replay && index < 0) return;
  const warnings = [];
  if (!direct && session.base && session.base !== cfg.base)
    warnings.push(tr("Chat history will be sent to a new server · ", "История чата будет отправлена на новый сервер · ") + cfg.base);
  if (replay?.entry.sources?.length)
    warnings.push(tr(
      "This request will use current memory without the previously attached tabs and skills.",
      "Запрос будет отправлен с текущей памятью, без ранее прикреплённых вкладок и навыков.",
    ));
  if (replay && index < session.entries.length - 1)
    warnings.push(tr(
      "All messages and tool results after this request will be deleted from the chat.",
      "Все сообщения и результаты вызовов инструментов после этого запроса будут удалены из чата.",
    ));
  if (warnings.length) {
    const original = session;
    if (!(await confirmSend(replay, warnings))) return;
    if (controller || session !== original || (replay && session.entries[index] !== replay.entry)) return;
  }
  function replaceTail() {
    if (!replay) return;
    if (
      index === 0 &&
      session.title === (replay.entry.prompt || replay.entry.content).slice(0, direct ? 60 : 65)
    )
      session.title = "";
    truncateChat(session, index);
    while (chat.childElementCount > index) chat.lastElementChild.remove();
  }
  controller = new AbortController();
  const { signal } = controller;
  busy(true);
  status(tr("Connecting…", "Подключаюсь…"));
  let tab, reply, view, timer;
  const trace = cfg.showThinking ? thinkingView(tr, (card) => {
    chat.insertBefore(card, view?.block ?? null);
    scroll();
  }, (_, content, ms) => {
    const index = reply ? session.entries.indexOf(reply) : session.entries.length;
    session.entries.splice(index, 0, { role: "thinking", content, ms });
  }) : null;
  const append = (entry, preview) => {
    session.entries.push(entry);
    const node = message(entry, preview);
    scroll();
    return node;
  };
  function recordCommand(result, failed = false) {
    if (!replay && blocks.value().trim() === prompt) {
      input.value = "";
      blocks.clear();
    }
    replaceTail();
    chat.querySelector(".welcome")?.remove();
    session.title ||= prompt.slice(0, 60);
    session.model ||= cmd.name === "js" ? "JavaScript" : "/" + cmd.name;
    const plot = result?.plot;
    if (cmd.name === "python" && !failed) result = result.content;
    const content =
      ["js", "python"].includes(cmd.name) || failed
        ? result
        : prompt + "\n" + tr("Preview not saved", "Предпросмотр не сохранён");
    append({ role: "tool", name: "/" + cmd.name, direct: true, prompt, content, plot }, result);
    resize();
  }
  function finish(interrupted = false) {
    clearTimeout(timer);
    timer = null;
    if (!reply) return;
    reply.interrupted = interrupted;
    view.body.classList.remove("ai-streaming");
    view.update();
    reply = null;
    view = null;
  }
  function delta(text) {
    if (!reply) {
      reply = { role: "assistant", content: "" };
      view = append(reply);
      view.body.classList.add("ai-streaming");
    }
    reply.content += text;
    if (!timer)
      timer = setTimeout(() => {
        timer = null;
        const stick = chat.scrollHeight - chat.scrollTop - chat.clientHeight < 100;
        view.update();
        if (stick) scroll();
      }, 90);
  }
  try {
    if (direct) {
      status(cmd.tool + "…");
      if (cmd.name === "tab") tab = await bindTab();
      const result = await directCommand(cmd, {
        status,
        cfg,
        signal,
        web,
        tab,
        approve: chatApprover(cfg, tab, signal, true),
      });
      recordCommand(result);
      status("");
      return;
    }
    const permission =
      cfg.provider === "browser" || chrome.permissions.request(originsFor(cfg.base)).catch(() => false);
    tab = await bindTab();
    if (!(await permission)) throw Error(tr("Model access declined", "Нет доступа к модели"));
    signal.throwIfAborted();
    const allowProposal = !replay && !manual && !blocks.count;
    const personal = notebook.context(prompt);
    if (replay || manual) personal.skills = [];
    if (!replay && !manual) personal.pages = await references.read(signal);
    signal.throwIfAborted();
    if (cfg.provider === "browser") await loadModel(signal);
    if (!replay && blocks.value().trim() === prompt) {
      input.value = "";
      blocks.clear();
    }
    resize();
    if (!manual) {
      replaceTail();
      chat.querySelector(".welcome")?.remove();
      session.title ||= prompt.slice(0, 65);
      session.tokenUsage = null;
      session.model = cfg.model;
      session.base = cfg.base;
      const sources = [
        ...personal.skills.map((s) => "✦ " + s.title),
        ...(personal.pages || []).map((page) => "@" + page.title),
      ];
      append({
        role: "user",
        content: prompt,
        ...(sources.length ? { sources } : {}),
        ...(cfg.memoryShow && personal.memory.length ? { notes: personal.memory.map((n) => n.title) } : {}),
        ...(images.length ? { images } : {}),
      });
      if (!replay) {
        photos.clear();
        references.clear();
        notebook.clear();
      }
    }
    session.pending = true;
    await save(session);
    showStats();
    const compressed = await runAgent({
      personal,
      propose: allowProposal ? notebook.propose : undefined,
      web,
      trace,
      onStats(stats, streaming) {
        showStats(stats, streaming);
        if (streaming && promptUsage && !stats.summary) {
          live = streamContext(promptUsage, stats);
          meter();
        }
      },
      finishReply: finish,
      onSummary(content, count, beforePrompt) {
        const entry = { role: "summary", content, count };
        if (beforePrompt) {
          const user = chat.lastElementChild;
          session.entries.splice(-1, 0, entry);
          chat.insertBefore(message(entry), user);
        } else append(entry);
        promptUsage = live = null;
        meter();
      },
      onRoute: toolCount,
      manual,
      onContext(stats) {
        promptUsage = live = stats;
        meter();
      },
      discard() {
        clearTimeout(timer);
        timer = null;
        if (!reply) return;
        view.block.remove();
        session.entries.pop();
        view = null;
        reply = null;
      },
      extend: (limit, next) =>
        ask({
          title: tr("Tool call limit reached", "Достигнут лимит вызовов"),
          details: [tr("Increase for this request only?", "Увеличить только для этого запроса?"), limit + " → " + next],
          action: tr("Increase", "Увеличить"),
          cancel: tr("Stop", "Остановить"),
        }),
      cfg,
      session,
      tab,
      signal,
      delta,
      status,
      approve: chatApprover(cfg, tab, signal),
      log: (name, args, result) => {
        if (isPageTool(name)) {
          append({
            role: "tool",
            name,
            content: JSON.stringify({
              id: args.id,
              frame: args.frame,
              tabId: result.tabId ?? args.tabId,
              closed: result.closed,
              result: result.error ?? result.total ?? result.tabs?.length ?? "OK",
            }),
          });
          return;
        }
        const plot = name === "run_python" ? result.plot : undefined;
        let metadata = plot ? { ...result, plot: undefined } : result;
        if (!result.error) {
          if (name === "web_search") metadata = result.results.map(({ title, url }) => ({ title, url }));
          else if (name === "read_current_tab" || name === "web_fetch")
            metadata = {
              title: result.title,
              url: result.url,
              length: result.text.length,
              offset: result.offset,
            };
        }
        append({
          role: "tool",
          name,
          plot,
          draft: name === "draft_js_tool" ? result.draft : undefined,
          engine: name === "web_search" ? cfg.searchProvider : undefined,
          manual: name === "web_search" && result.error ? args.query : undefined,
          content: JSON.stringify({ args, result: metadata }, null, 2),
        });
      },
    });
    finish();
    status(manual ? tr("Messages compressed", "Сжато сообщений") + " · " + compressed : compressed || "");
  } catch (e) {
    trace?.discard();
    finish(true);
    if (direct && !signal.aborted && e.name !== "NotAllowedError")
      recordCommand(prompt + "\n\n" + e.message, true);
    const reason = signal.aborted ? tr("Stopped", "Остановлено") : e.message;
    status(manual ? tr("Compression failed. History preserved. ", "Сжатие не выполнено. История сохранена. ") + reason : reason);
  } finally {
    tab?.close();
    session.pending = false;
    promptUsage = live = null;
    controller = null;
    toolCount();
    meter();
    busy(false);
    $("export").disabled = !session.entries.length;
    await save(session);
  }
}
$("send").onclick = () => (controller ? controller.abort() : send());
async function select(next) {
  if (session.temporary && session.entries.length) {
    const discard = await ask({
      title: tr("Discard temporary chat?", "Закрыть временный чат?"),
      details: [tr("This conversation will not be saved.", "Переписка не сохранится.")],
      action: tr("Discard", "Закрыть без сохранения"),
      danger: true,
    });
    if (!discard) return;
  }
  clearGrants();
  clearToolHistory(session);
  session = next;
  references.clear();
  notebook.clear();
  blocks.clear();
  photos.clear();
  input.value = "";
  resize();
  $("sessions").close();
  render();
  if (session.pending) status(tr("Previous request interrupted", "Предыдущий запрос был прерван"));
  input.focus();
}
$("new").onclick = () => select(fresh(!cfg.saveHistory));
$("temporary").onclick = () => select({ ...fresh(true), explicitTemporary: true });
async function history() {
  const list = $("list");
  list.replaceChildren();
  const dialog = $("sessions");
  let pending;
  function cancelDelete() {
    if (!pending) return;
    const { box, trigger } = pending;
    pending = null;
    box.remove();
    trigger.focus({ preventScroll: true });
  }
  dialog.oncancel = (e) => {
    if (!pending) return;
    e.preventDefault();
    cancelDelete();
  };
  function askDelete(item, trigger) {
    const same = pending?.trigger === trigger;
    cancelDelete();
    if (same) return;
    const box = el("div", null, "delete-chat");
    const question = el("span", tr("Delete chat?", "Удалить чат?"));
    const cancel = el("button", tr("Cancel", "Отмена"));
    const confirmDelete = el("button", tr("Delete", "Удалить"), "confirm-delete");
    cancel.onclick = cancelDelete;
    confirmDelete.onclick = async () => {
      list.inert = true;
      try {
        await remove(item.id);
        if (item.id === session.id) {
          clearGrants();
          session = fresh(!cfg.saveHistory);
          references.clear();
          blocks.clear();
          photos.clear();
          render();
        }
        await history();
      } catch (error) {
        question.textContent = error.message;
      } finally {
        list.inert = false;
      }
    };
    box.append(question, cancel, confirmDelete);
    trigger.parentElement.after(box);
    pending = { box, trigger };
    cancel.focus({ preventScroll: true });
    box.scrollIntoView({ block: "nearest" });
  }
  const items = await all();
  if (!items.length) list.append(el("p", tr("No saved chats", "Нет сохранённых диалогов")));
  const timestamp = new Intl.DateTimeFormat(cfg.lang, { dateStyle: "short", timeStyle: "short", hour12: false });
  for (const item of items) {
    const row = el("div", null, "row"),
      open = el("button"),
      updated = new Date(item.updated),
      model = item.model ? " · " + item.model : "";
    open.title = item.title + "\n" + updated.toLocaleString(cfg.lang) + model;
    open.append(el("span", item.title), el("small", timestamp.format(updated) + model));
    open.onclick = () => select(item);
    row.append(
      open,
      button("pencil", tr("Rename", "Переименовать"), async () => {
        const title = await ask({
          title: tr("Chat title", "Название чата"),
          initial: item.title ?? "",
          action: tr("Save", "Сохранить"),
        });
        if (title) {
          item.title = title;
          if (item.id === session.id) session.title = title;
          await save(item);
          history();
        }
      }),
      button("trash-2", tr("Delete", "Удалить"), (e) => askDelete(item, e.currentTarget)),
    );
    list.append(row);
  }
}
$("history").onclick = () => {
  history();
  $("sessions").showModal();
};
$("export").onclick = () => {
  const md = [
    "# " + session.title,
    session.model,
    ...session.entries.filter((e) => e.role !== "thinking").map(
      (e) =>
        "## " +
        (e.name || e.role) +
        "\n\n" +
        (e.role === "tool"
          ? "~~~json\n" + e.content + "\n~~~" + (e.plot ? "\n\n![Plot](" + e.plot + ")" : "")
          : e.content + (e.images || []).map((url) => "\n\n![Image](" + url + ")").join("")),
    ),
  ].join("\n\n");
  const link = el("a");
  link.download = "Dude-Mumblekin-" + session.id + ".md";
  link.href = URL.createObjectURL(new Blob([md], { type: "text/markdown" }));
  link.click();
  setTimeout(() => URL.revokeObjectURL(link.href), 30000);
};
document
  .querySelectorAll("[data-close]")
  .forEach((btn) => (btn.onclick = () => btn.closest("dialog").close()));
function applySettings() {
  clearToolHistory(session);
  if (!cfg.mentionsEnabled) references.clear();
  if (!cfg.skillSticky || !cfg.skillsEnabled) delete session.skillIds;
  else session.skillIds = notebook.context().skills.map((s) => s.id);
  if (!session.temporary && session.entries.length) save(session)?.catch(report);
  session.tokenUsage = null;
  if (!cfg.routerRemember || session.routing?.role !== cfg.role || session.routing?.mode !== cfg.routerMode)
    delete session.routing;
  clearGrants();
  if (!session.entries.length && !session.explicitTemporary) session.temporary = !cfg.saveHistory;
  render();
}
const openTasks = scheduler(cfg, () => blocks.value(), select);
settings(cfg, (loadNow) => {
  applySettings();
  if (cfg.provider !== "browser") return;
  if (loadNow) return loadSavedModel();
  status(
    isLoaded(cfg)
      ? tr("Model ready", "Модель готова")
      : tr(
          "Settings saved. Model loads on first request.",
          "Настройки сохранены. Модель загрузится при первом запросе.",
        ),
  );
});
mcpSettings(cfg, () => {
  session.tokenUsage = null;
  delete session.routing;
  toolCount();
  meter();
});
const openTool = customEditor(cfg, web, () => {
  toolCount();
  meter();
});
settingsTransfer(cfg, () => {
  openTool.render();
  applySettings();
  status(tr("Settings imported", "Настройки импортированы"));
});
attachHowTo();
watchMarkdownWidth(chat);
render();
