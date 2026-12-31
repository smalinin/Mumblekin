// SPDX-License-Identifier: MPL-2.0
import { runtimeEditor } from "../lib/wllama/runtime-settings.js";
import { enableFileLinks, forgetLinks, resolveLinks, showLinks, rememberLinks } from "../lib/wllama/file-links.js";
import { cacheLocalFiles, isCachedCopy, localFiles, removeLocalFiles } from "../lib/wllama/local-cache.js";
import { ask } from "./confirmation.js";
import { $ } from "./ui.js";
import { tr } from "../lib/ai/web-client.js";
import {
  budgetPresets, reasoningBudget, browserModels,
  browserProfile,
  maxBrowserOutput, browserKVCache,
  kvCacheMiB,
  estimatedVramMiB,
  miniId,
} from "../lib/wllama/minicpm-model.js";
import {
  inspectCache,
  deleteCache,
  currentFile,
  currentProjector,
  currentPle,
  selectFile,
  validFile,
  hfHosts,
  localOrigin,
  unload,
  isLoaded,
  gpuError,
} from "../lib/wllama/client.js";
import { probeGPU } from "../lib/wllama/models.js";

export function webgpu(cfg, fields) {
  const runtime = runtimeEditor($("gpuRuntime"), tr, refresh, $("gpuContext"));
  const picker = $("gpuModel"),
    source = $("gpuSource"),
    file = $("gpuFile"),
    keep = $("gpuCacheLocal"),
    vision = $("gpuVision"),
    proj = $("projectorFile"),
    ple = $("pleFile"),
    context = $("gpuContext"),
    kv = $("gpuKV"),
    budget = $("gpuBudget"), custom = $("gpuBudgetCustom"),
    thinking = $("gpuThink"),
    effort = $("gpuEffort"),
    output = $("gpuOutput");
  const format = (bytes) =>
    (bytes / 1e9).toLocaleString(document.documentElement.lang, { maximumFractionDigits: 2 }) +
    tr(" GB", " ГБ");
  const pretty = (value) => (value === "f16" ? "FP16" : value.toUpperCase());
  let model,
    profiles,
    lookup = 0;
  const fromFile = () => source.value === "file";
  enableFileLinks(file, ple, proj);
  $("gpuForget").onclick = async () => {
    try {
      await forgetLinks(model);
      refreshCache();
    } catch (e) { $("error").textContent = e.message; }
  };
  const available = input => !keep.checked && isCachedCopy(input) ? null : input;
  const chosen = () => file.files[0] || available(currentFile(model));
  function profile() {
    return browserProfile(model, {
      miniRuntime: runtime.read(),
      miniContextK: +context.value,
      miniOutputOverride: +output.value,
      miniKVCache: kv.value,
      miniStreamSeconds: $("gpuStream").value,
      miniBudget: budget.value === "custom" ? custom.value : budget.value,
      miniThinking: thinking.checked,
      miniPreserve: $("gpuPreserve").value,
      miniEffort: effort.value,
      miniSource: source.value,
      miniCacheLocal: keep.checked,
      miniVision: vision.checked,
    });
  }
  async function refreshCache() {
    const version = ++lookup;
    $("gpuLinks").hidden = $("gpuForget").hidden = true;
    $("gpuDelete").hidden = true;
    $("gpuCache").textContent = "";
    try {
      if (fromFile()) {
        await showLinks(model, $("gpuLinks"), $("gpuForget"), tr, () => version === lookup);
        if (version !== lookup) return;
        const entry = browserModels[model];
        const files = await localFiles(model, entry, true);
        if (version !== lookup) return;
        $("gpuDelete").hidden = !Object.keys(files).length;
        if (!$("gpuDelete").hidden) {
          const complete = files.file && (!entry.ple || files.ple) && (!profile().miniVision || files.projector);
          $("gpuCache").textContent = !keep.checked ? tr("Cached copy disabled", "Копия в кеше отключена")
            : complete ? tr("Cached · no need to reselect files", "В кеше · выбирать файлы заново не нужно")
            : tr("Select missing files", "Выберите недостающие файлы");
        }
        return;
      }
      const state = await inspectCache(model, profile().miniVision);
      if (version !== lookup) return;
      $("gpuCache").textContent = state.complete
        ? tr("Cached", "В кеше")
        : state.size
          ? tr("Partial download", "Загружена часть файла") + " · " + format(state.size)
          : tr(
              "Not cached. Loading downloads the files to browser storage.",
              "Модели нет в кеше. При загрузке файлы скачаются в хранилище браузера.",
            );
      $("gpuDelete").hidden = !state.size;
    } catch (e) {
      if (version === lookup) $("gpuCache").textContent = e.message;
    }
  }
  function refresh() {
    const entry = browserModels[model];
    runtime.contexts(entry);
    const p = profile();
    const formatKV = choice => browserKVCache(model, choice, +context.value, p.miniRuntime);
    $("gpuRating").textContent = entry.rating == null
      ? tr(...entry.category)
      : "★ " + entry.rating.toFixed(1) + " / 5 · " + tr("Terminal rating", "Оценка в терминале");
    $("gpuDownload").href = entry.url + "?download=true";
    $("gpuDownload").textContent =
      tr("Download from Hugging Face", "Скачать с Hugging Face") + " · " + format(entry.size);
    $("gpuDownload").title = entry.url.split("/").pop();
    $("gpuLocalOptions").hidden = !fromFile();
    $("gpuFileLabel").hidden = !fromFile();
    $("gpuSelected").textContent = (!isCachedCopy(chosen()) && chosen()?.name) || entry.url.split("/").pop();
    file.accept = entry.extension || ".gguf";
    kv.options[0].textContent = "Auto (" + pretty(formatKV("auto")) + ")";
    $("gpuPle").hidden = !entry.ple;
    ple.hidden = !fromFile();
    if (entry.ple) {
      $("pleLink").href = entry.ple.url + "?download=true";
      $("pleLink").textContent = tr("Required", "Обязательно") + " · GGUF 2/2 (PLE) · " + format(entry.ple.size);
    }
    $("gpuImages").hidden = !entry.projector;
    $("projectorBox").hidden = !p.miniVision;
    proj.hidden = !fromFile();
    if (entry.projector) {
      $("projectorLink").href = entry.projector.url + "?download=true";
      $("projectorLink").textContent =
        entry.projector.url.split("/").pop() + " · " + format(entry.projector.size);
    }
    const gib =
      estimatedVramMiB(model, +context.value, kv.value, p.miniVision ? entry.projector : null, p.miniRuntime) / 1024;
    $("gpuSize").textContent = "VRAM ≈ " + gib.toFixed(2) + " GiB" +
      (entry.ple && gib > p.miniRuntime.vram ? tr(" · exceeds profile", " · превышает профиль") : "");
    $("gpuKVSize").textContent = "KV ≈ " + Math.round(kvCacheMiB(model, +context.value, kv.value, p.miniRuntime)) + " MiB";
    runtime.refresh(entry, formatKV(kv.value), fields.provider.value === "browser");
    $("gpuMemorySummary").textContent = context.value + "K · " + pretty(formatKV(kv.value));
    budget.closest("label").hidden = !p.miniThinking;
    custom.closest("label").hidden = custom.disabled = !p.miniThinking || budget.value !== "custom";
    const limit = reasoningBudget(p.miniBudget, p.miniMaxTokens);
    const off = tr("Off", "Выкл.");
    const level = p.miniEffort || tr("On", "Вкл.");
    const tokens = limit && limit % 1024 === 0 ? limit / 1024 + "K" : limit || "Auto";
    $("gpuReasoningSummary").textContent = p.miniThinking ? level + " · " + tokens : off;
    $("gpuAdvancedSummary").textContent = p.miniStreamSeconds ? p.miniStreamSeconds + tr(" s", " с") : off;
    $("gpuBudgetInfo").hidden = !p.miniThinking;
    $("gpuBudgetInfo").textContent = limit
      ? tr("Thinking up to ", "Рассуждения до ") + limit + tr(" of ", " из ") + p.miniMaxTokens
      : tr("Auto · shared output limit", "Auto · общий лимит вывода");
    output.placeholder = "Auto · " + p.miniMaxTokens;
    output.max = Math.min(maxBrowserOutput, 1024 * Number(context.value) - 1);
    $("gpuUnload").hidden = cfg.provider !== "browser" || !isLoaded(cfg);
  }
  function show(id) {
    const p = browserProfile(id, profiles[id]);
    model = p.miniModel;
    picker.value = model;
    file.value = "";
    proj.value = ple.value = "";
    vision.checked = p.miniVision;
    source.value = p.miniSource;
    keep.checked = p.miniCacheLocal;
    kv.value = p.miniKVCache;
    runtime.apply(p.miniRuntime);
    runtime.contexts(browserModels[model], p.miniContextK);
    const levels = browserModels[model].efforts;
    thinking.closest("label").hidden = !!levels;
    effort.closest("label").hidden = !levels;
    effort.replaceChildren(...(levels || []).map((level) => new Option(level, level)));
    effort.value = p.miniEffort || "";
    $("gpuStream").value = p.miniStreamSeconds;
    budget.replaceChildren(new Option("Auto", "0"), ...budgetPresets.map(n => new Option(n / 1024 + "K", n)),
      new Option(tr("Custom", "Своё значение"), "custom"));
    budget.value = !p.miniBudget || budgetPresets.includes(p.miniBudget) ? String(p.miniBudget) : "custom";
    custom.value = budget.value === "custom" ? p.miniBudget : "";
    thinking.checked = p.miniThinking;
    $("gpuPreserve").value = p.miniPreserve;
    output.value = p.miniOutputOverride || "";
    refresh();
    refreshCache();
  }
  budget.onchange = custom.oninput = output.oninput = refresh;
  picker.onchange = () => {
    profiles[model] = profile();
    show(picker.value);
  };
  for (const control of [kv, context, thinking, effort, file, output, $("gpuStream")]) control.onchange = refresh;
  keep.onchange = vision.onchange = source.onchange = () => {
    refresh();
    refreshCache();
  };
  $("gpuDelete").onclick = async () => {
    const id = model, local = fromFile();
    const remove = await ask({
      title: tr("Delete cached model?", "Удалить модель из кеша?"),
      details: [browserModels[id].label],
      action: tr("Delete", "Удалить"),
      danger: true,
    });
    if (!remove) return;
    try {
      if (local) {
        if (currentFile(id)) {
          unload();
          selectFile(null, null);
        }
        await removeLocalFiles(id);
      } else await deleteCache(id);
      refresh();
      refreshCache();
    } catch (e) {
      $("error").textContent = e.message;
    }
  };
  $("gpuUnload").onclick = () => {
    unload();
    refresh();
  };
  $("gpuCheck").onclick = async () => {
    const gpu = await probeGPU();
    $("gpuHardware").textContent = gpuError(gpu) || "WebGPU ✓ · FP16 ✓";
  };
  function toggle() {
    const on = fields.provider.value === "browser";
    $("saveConfig").textContent = on ? tr("Save and load", "Сохранить и загрузить") : tr("Save", "Сохранить");
    $("saveOnly").hidden = !on;
    $("saveOnly").disabled = !on;
    $("server").hidden = on;
    $("gpu").hidden = $("gpuAdvanced").hidden = !on;
    for (const node of $("server").querySelectorAll("input,button")) node.disabled = on;
    for (const group of [$("gpu"), $("gpuAdvanced")])
      for (const node of group.querySelectorAll("input,select,button")) node.disabled = !on;
    for (const name of ["context", "max_tokens", "reasoning", "stream"]) {
      fields[name].closest("label").hidden = on;
      fields[name].disabled = on;
    }
    if (on) {
      if (!model) show(cfg.browserModel || miniId);
      else refresh();
    }
  }
  return {
    open() {
      profiles = { ...cfg.profiles };
      model = null;
      picker.replaceChildren(
        ...Object.entries(browserModels)
          .sort(([, a], [, b]) => (b.rating ?? -1) - (a.rating ?? -1))
          .map(([id, m]) => {
            const prefix = m.rating == null ? "" : `★ ${m.rating.toFixed(1)} `;
            return new Option(`${prefix}${m.label} - ${format(m.size + (m.ple?.size ?? 0))}`, id);
          }),
      );
      $("gpuHardware").textContent = "";
      toggle();
    },
    toggle,
    async read() {
      if (!fromFile()) return readProfile();
      const form = $("config");
      form.inert = true;
      const controller = new AbortController();
      const cancel = () => controller.abort();
      $("options").addEventListener("close", cancel);
      try {
        return await readProfile(controller.signal);
      } finally {
        $("options").removeEventListener("close", cancel);
        form.inert = false;
      }
    },
  };

  async function readProfile(signal) {
    const p = profile();
    const cached = fromFile() && p.miniCacheLocal ? await localFiles(model, browserModels[model], p.miniVision) : {};
    const files = {
      file: fromFile() ? chosen() || cached.file : null,
      ple: fromFile() && browserModels[model].ple ? ple.files[0] || available(currentPle(model)) || cached.ple : null,
      projector: fromFile() && p.miniVision ? proj.files[0] || available(currentProjector(model)) || cached.projector : null,
    };
    if (fromFile()) await resolveLinks(model, browserModels[model], p.miniVision, files, true);
    signal?.throwIfAborted();
    const { file: input, ple: table, projector } = files;
    if (
      fromFile() &&
      p.miniVision &&
      (!projector ||
        projector.size !== browserModels[model].projector.size ||
        (await projector.slice(0, 4).text()) !== "GGUF")
    ) {
      proj.focus();
      throw Error(tr("Select the matching mmproj file", "Выберите подходящий файл mmproj"));
    }
    if (fromFile()) {
      if (browserModels[model].ple && (!table || table.size !== browserModels[model].ple.size ||
          (await table.slice(0, 4).text()) !== "GGUF"))
        throw Error(tr("Select ", "Выберите ") + browserModels[model].ple.url.split("/").pop());
      if (!(await validFile(input, model)))
        throw Error(
          tr("Select the matching model file", "Выберите подходящий файл модели") +
            " · " +
            browserModels[model].url.split("/").pop(),
        );
      await rememberLinks(model, files);
      if (p.miniCacheLocal) {
        $("gpuAdvanced").open = true;
        ++lookup;
        try {
          await cacheLocalFiles(model, { file: input, ple: table, projector }, percent => {
            $("gpuCache").textContent = tr("Saving to cache", "Сохранение в кеш") + " · " + percent + "%";
          }, signal);
        } catch (e) {
          if (signal.aborted) throw e;
          throw Error(tr("Could not save local copy. Check free space or disable caching.",
            "Не удалось сохранить копию. Проверьте свободное место или отключите кеширование.") + " " + e.message);
        } finally {
          refreshCache();
        }
      }
    } else if (
      !(await inspectCache(model, profile().miniVision)).complete &&
      !(await chrome.permissions.request(hfHosts))
    ) {
      throw Error(tr("Hugging Face access denied", "Доступ к Hugging Face запрещён"));
    }
    signal?.throwIfAborted();
    profiles[model] = p;
    const data = {
      provider: "browser",
      lang: fields.lang.value,
      model,
      profile: p,
      browserModel: model,
      profiles,
      base: localOrigin,
      context: 1024 * p.miniContextK,
      max_tokens: p.miniMaxTokens,
      reasoning: "",
      stream: false,
      steps: Number(fields.steps.value),
      enabled: new FormData($("config")).getAll("enabled"),
    };
    selectFile(model, input, projector, table);
    if (!isLoaded(data)) unload();
    return data;
  }
}
