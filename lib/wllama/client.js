// SPDX-License-Identifier: MPL-2.0
import { runtimeOptions } from "./runtime-settings.js";
import { samplingOverrides } from "../ai/sampling.js";
import { resolveLinks } from "./file-links.js";
import { localFiles } from "./local-cache.js";
import { tr } from "../ai/web-client.js";
import { wModule, savedGGUF, probeGPU } from "./models.js";
import { browserWeights, browserModels, browserKVCache, miniDefaults, miniGPUProblem } from "./minicpm-model.js";

export const localOrigin = "wllama://browser";
export const hfHosts = { origins: ["https://huggingface.co/*", "https://*.hf.co/*"] };
let cache, worker, pending, loaded, selected;
export async function inspectCache(model, vision = false) {
  cache ??= new (await wModule()).CacheManager();
  let complete = true,
    size = 0;
  for (const entry of browserWeights(model, vision)) {
    if (!(await savedGGUF(cache, entry))) complete = false;
    size += Math.max(0, await cache.getSize(await cache.getNameFromURL(entry.url)));
  }
  return { complete, size };
}
export async function deleteCache(model) {
  if (loaded?.model === model) unload();
  await inspectCache(model);
  for (const entry of browserWeights(model, true))
    if ((await cache.getSize(await cache.getNameFromURL(entry.url))) > 0) await cache.delete(entry.url);
}
export function gpuError(gpu) {
  const reason = miniGPUProblem(gpu);
  if (!reason) return "";
  if (reason === "fp16") return tr("WebGPU requires shader-f16.", "Нужна поддержка shader-f16 (FP16).");
  return (
    tr(
      "No hardware WebGPU adapter. Check chrome://gpu and hardware acceleration.",
      "Нет аппаратного адаптера WebGPU. Проверьте chrome://gpu и аппаратное ускорение.",
    ) +
    " (" +
    reason +
    ")"
  );
}
export async function validFile(file, id) {
  const entry = browserModels[id];
  const magic = entry.extension ? "TARKH001" : "GGUF";
  return !!file && file.size === entry.size && (await file.slice(0, magic.length).text()) === magic;
}
export function currentFile(model) {
  return selected?.model === model ? selected.file : null;
}
export function currentProjector(model) {
  return selected?.model === model ? selected.projector : null;
}
export function currentPle(model) {
  return selected?.model === model ? selected.ple : null;
}
export function selectFile(model, file, projector = null, ple = null) {
  selected = file ? { model, file, projector, ple } : null;
}
function loadKey(model, profile) {
  return JSON.stringify(runtimeOptions(profile.miniRuntime, browserModels[model], browserKVCache(model, profile.miniKVCache, profile.miniContextK, profile.miniRuntime), profile.miniContextK));
}
export function isLoaded(cfg) {
  return (
    loaded?.model === cfg.model &&
    loaded.context === cfg.context && loaded.loadKey === loadKey(cfg.model, cfg.profile) &&
    loaded.cache === browserKVCache(cfg.model, cfg.profile.miniKVCache, cfg.profile.miniContextK, cfg.profile.miniRuntime) &&
    loaded.vision === !!cfg.profile.miniVision &&
    loaded.projector === currentProjector(cfg.model) &&
    loaded.ple === currentPle(cfg.model) &&
    loaded.file === currentFile(cfg.model)
  );
}
export function unload(error = new Error("Worker closed")) {
  worker?.terminate();
  worker = null;
  loaded = null;
  pending?.finish(error);
}
function call(data, signal, progress, onDelta) {
  signal.throwIfAborted();
  if (pending || !worker) throw Error("wllama worker unavailable");
  return new Promise((resolve, reject) => {
    const id = crypto.randomUUID();
    const cancel = () => unload(signal.reason);
    const finish = (err, result) => {
      signal.removeEventListener("abort", cancel);
      pending = null;
      if (err) reject(err);
      else resolve(result);
    };
    pending = { finish };
    signal.addEventListener("abort", cancel, { once: true });
    worker.onmessage = ({ data: r }) => {
      if (r.id !== id || !pending) return;
      if (r.event === "delta") {
        try {
          onDelta(r.data);
        } catch (error) {
          worker.postMessage({ id, type: "abort" });
          finish(error);
        }
        return;
      }
      if (r.event === "progress") {
        const { loaded, total, via } = r.data;
        const percent = Math.floor((loaded / total) * 100);
        const source =
          via === "Сеть" ? "Hugging Face" : via === "Файл" ? tr("File", "Файл") : tr("Cache", "Кеш");
        const size = (n) => (n / 1e9).toFixed(2);
        progress(
          source + " · " + percent + "% · " + size(loaded) + " / " + size(total) + tr(" GB", " ГБ"),
          percent,
        );
      } else if (r.event === "stage") {
        const stages = {
          runtime: tr("Starting wllama…", "Запускаю wllama…"),
          download: tr("Connecting to Hugging Face…", "Подключаюсь к Hugging Face…"),
          projector: tr("Downloading vision module…", "Скачиваю модуль изображений…"),
          gpu: tr(
            "Loading model into GPU memory and warming up…",
            "Загружаю модель в видеопамять и прогреваю…",
          ),
        };
        progress(stages[r.data.phase] || stages.runtime);
      } else if (r.gpuFailure) finish(Error(gpuError(r.gpuFailure)));
      else if (r.error) finish(Error(r.error));
      else finish(null, r.result);
    };
    try {
      worker.postMessage({ ...data, id });
    } catch (e) {
      finish(e);
    }
  });
}
export async function prepare(cfg, signal, progress) {
  if (isLoaded(cfg)) return;
  const { model, profile } = cfg;
  if (profile.miniSource === "file" && !currentFile(model)) {
    const cached = profile.miniCacheLocal ? await localFiles(model, browserModels[model], profile.miniVision) : {};
    await resolveLinks(model, browserModels[model], profile.miniVision, cached);
    signal.throwIfAborted();
    selectFile(model, cached.file, cached.projector, cached.ple);
  }
  const file = currentFile(model),
    vision = !!profile.miniVision,
    ple = currentPle(model),
    projector = currentProjector(model);
  if (profile.miniSource === "file" && (!file || (browserModels[model].ple && !ple) || (vision && !projector)))
    throw Error(tr("Open Settings and load the model to grant file access or select the files again.", "Откройте настройки и загрузите модель, чтобы разрешить доступ или выбрать файлы заново."));
  progress(tr("Checking WebGPU…", "Проверяю WebGPU…"));
  const issue = gpuError(await probeGPU());
  if (issue) throw Error(issue);
  signal.throwIfAborted();
  progress(
    file
      ? tr("Opening local file…", "Открываю локальный файл…")
      : tr("Checking model cache…", "Проверяю кеш модели…"),
  );
  if (!file && !(await inspectCache(model, vision)).complete && !(await chrome.permissions.contains(hfHosts)))
    throw Error(
      tr("Allow Hugging Face access in Settings.", "Разрешите доступ к Hugging Face в настройках."),
    );
  signal.throwIfAborted();
  unload();
  const task = (worker = new Worker(new URL("./minicpm-worker.js", import.meta.url), { type: "module" }));
  task.onerror = task.onmessageerror = (e) => {
    if (worker === task) unload(Error(e.message || "wllama worker failed"));
  };
  const cache = browserKVCache(model, profile.miniKVCache, profile.miniContextK, profile.miniRuntime);
  try {
    const { backend, adapter } = await call(
      { type: "load", model, miniRuntime: profile.miniRuntime, context: cfg.context, kvCache: cache, vision, projector, ple, file },
      signal,
      progress,
    );
    if (!backend?.includes("WebGPU")) throw Error("WebGPU backend unavailable");
    loaded = { model, loadKey: loadKey(model, profile), context: cfg.context, cache, file, vision, projector, ple, backend, adapter };
  } catch (e) {
    unload();
    throw e;
  }
}
export function loadedDetails(cfg) {
  if (!isLoaded(cfg)) return "";
  const { model, context, cache, backend, adapter } = loaded;
  const format = cache === "f16" ? "FP16" : cache.toUpperCase();
  return [
    "GPU · " + (adapter || tr("Unknown adapter", "Адаптер не определён")) + " (" + backend + ")",
    tr("Model", "Модель") + " · " + model,
    tr("Context", "Контекст") + " · " + context / 1024 + "K",
    tr("KV cache", "KV-кеш") + " · " + format,
  ].join("\n");
}

export { generationStats } from "./generation.js";

export async function completion(cfg, body, signal, receive, activity, onStats) {
  if (!isLoaded(cfg)) throw Error(tr("Load the WebGPU model first", "Сначала загрузите модель WebGPU"));
  const { miniThinking: thinking, miniEffort: effort } = cfg.profile;
  const interval = cfg.profile.miniStreamSeconds ?? miniDefaults.miniStreamSeconds;
  return call({ type: "chat", body: { ...body, seed: cfg.profile.miniRuntime?.seed, overrides: samplingOverrides(cfg, cfg.profile.miniThinking), miniBudget: cfg.profile.miniBudget }, preserve: cfg.profile.miniPreserve, thinking, effort, interval, timeout: cfg.modelTimeout }, signal, null, (part) => {
    activity?.();
    if (part.stats) onStats?.(part.stats, true);
    if (part.thinking) receive?.(part.thinking, true, part.thinkingMs);
    if (part.content) receive?.(part.content, false, part.thinkingMs);
  });
}
