// SPDX-License-Identifier: MPL-2.0
import { gguf, ggufFiles } from "./models.js";

export const miniId = "MiniCPM5-15B-A2.5B-MIX-Q4_K_M";
const iq3 = "MiniCPM5-15B-A2.5B-MIX-IQ3_XS";
const nanbeige = "Nanbeige4.3-3B-Q6_K";
const neutrino = "neutrino-2-packed";
const qwen = "Qwen4-35B-A3B-Tarkh-v2-M";
const qwenRepo = "https://huggingface.co/RTorney/Qwen4-35B-A3B-Tarkh-Mobile-v2/resolve/276a586d65045ffa7c8c62147c8b1e1a5e69d194/";
const tarkh = "MiniCPM5-15B-A2.5B-Tarkh-v2";
const tarkhRepo =
  "https://huggingface.co/RTorney/MiniCPM5-15B-A2.5B-Tarkh-Mobile-v2/resolve/" +
  "1dfb1378a539a4fe04ba398031af69d99e8419a2/";
const neutrinoRepo =
  "https://huggingface.co/shurenberg23/Neutrino-2-GGUF/resolve/" +
  "e46a18d06103b83a066ded3bcf13d3b03342f135/";
const e2b = gguf.E2B.name + "-Q4_K_M";
const [e2bWeights, e2bProjector] = ggufFiles("E2B", true);
const gemma = gguf.E4B.name + "-Q4_K_M";
const [gemmaWeights, projector] = ggufFiles("E4B", true);
const xylolabs =
  "https://huggingface.co/Xylolabs/MiniCPM5-15B-A2.5B-GGUF/resolve/" +
  "294cfabe40b8a56929fe24290086a651ed8e6ff4/";

export const browserModels = {
  [miniId]: {
    thinking: true,
    label: "MiniCPM5 Q4_K_M",
    url: xylolabs + miniId + ".gguf",
    size: 9617339712,
    rating: 5,
    kvCache: "q8_0",
    category: ["Tool use", "Работа с инструментами"],
    description: [
      "Fast responses with correct quotes in all five attempts.",
      "Быстро получила тестовую котировку. Все пять ответов верные.",
    ],
  },
  [iq3]: {
    thinking: true,
    label: "MiniCPM5 IQ3_XS",
    url: xylolabs + iq3 + ".gguf",
    size: 6560175424,
    rating: 4.5,
    kvCache: "q8_0",
    category: ["Smaller download", "Экономия места"],
    description: [
      "About 3 GB smaller than MiniCPM5 Q4. Nearly as fast on the test quote request.",
      "На 3 ГБ меньше MiniCPM5 Q4. Почти такая же скорость на тестовом запросе котировки.",
    ],
  },
  [tarkh]: {
    thinking: true,
    url: tarkhRepo + tarkh + ".tarkh",
    label: "MiniCPM5-15B (Tarkh-v2)",
    extension: ".tarkh",
    size: 4342055296,
    rating: 4.4,
    kvCache: "q8_0",
    category: ["Compact MiniCPM5", "Компактная MiniCPM5"],
    description: [
      "Smallest MiniCPM5 file. Five correct test quotes. Check numerical calculations.",
      "Самый компактный вариант MiniCPM5. Пять верных котировок. Численные расчёты стоит перепроверять.",
    ],
  },
  [tarkh + "-L"]: {
    thinking: true,
    url: tarkhRepo + tarkh + "-L.tarkh",
    label: "MiniCPM5-15B (Tarkh-v2-L)",
    extension: ".tarkh",
    size: 6068018048,
    rating: 4.3,
    kvCache: "q8_0",
    category: ["Tool use", "Работа с инструментами"],
    description: [
      "Fast tool calls. Thinking can exhaust the output limit before the answer.",
      "Быстрые вызовы инструментов. Рассуждения могут занять весь лимит вывода.",
    ],
  },
  [gemma]: {
    label: "Gemma 4 E4B",
    thinking: true,
    ...gemmaWeights,
    projector,
    rating: 4.2,
    category: ["Multimodal", "Мультимодальная"],
    description: [
      "Supports chart screenshots with Images enabled. Explained moving averages clearly in Russian.",
      "Анализирует снимки графиков при включённых изображениях. Понятно объяснила скользящие средние на русском.",
    ],
  },
  [neutrino]: {
    url: neutrinoRepo + neutrino + ".gguf",
    label: "Neutrino 2",
    thinking: true,
    effort: "medium",
    efforts: ["none", "minimal", "low", "medium", "high", "xhigh", "max"],
    size: 5230669216,
    rating: 4,
    category: ["Multimodal", "Мультимодальная"],
    description: [
      "Five correct test quotes with medium reasoning. Enable Images to use Q8 or BF16.",
      "Пять верных котировок с уровнем medium. Для изображений выберите Q8 или BF16.",
    ],
    projector: { url: neutrinoRepo + "mmproj-Q8_0.gguf", size: 345911072 },
    alternateProjector: { url: neutrinoRepo + "mmproj-BF16.gguf", size: 641805760 },
    // Bound the WASM compute buffer for the hybrid model at 64k and 128k.
    ubatch: 128,
    kvCache: "q8_0",
    defaultVision: false,
  },
  [e2b]: {
    label: "Gemma 4 E2B",
    thinking: true,
    ...e2bWeights,
    projector: e2bProjector,
    rating: 3.8,
    category: ["Compact multimodal", "Компактная мультимодальная"],
    description: [
      "Smaller than E4B. Enable images to analyse screenshots with the E2B vision projector.",
      "Компактнее E4B. Для анализа снимков экрана включите изображения и используйте модуль Vision для E2B.",
    ],
  },
  [qwen]: {
    label: "Qwen4-35B-A3B (Tarkh-v2-M)", extension: ".tarkh", size: 8544550912, rating: 3.7,
    url: qwenRepo + qwen + ".tarkh",
    ple: { extension: ".tarkh", url: qwenRepo + "qwen4_ple.tarkh", size: 5440180992 },
    projector: {
      url: "https://huggingface.co/unsloth/Qwen4-35B-A3B-GGUF/resolve/e1bd2361e113c6445bcacb4f1f9c8b99e46a2dda/mmproj-BF16.gguf",
      size: 902822144,
    },
    kvCache: "q8_0", maxContextK: 256, thinking: true,
    category: ["Tools and Vision", "Инструменты и Vision"],
    description: ["Vision read the test chart. Keep Thinking on for tools. Repeated calls and calculation errors are possible. PLE uses 5.1 GiB RAM.",
      "Прочитала тестовый график. Для инструментов оставьте Thinking включённым. Возможны повторные вызовы и ошибки расчёта. PLE занимает 5,1 ГиБ ОЗУ."],
  },
  [nanbeige]: {
    label: "Nanbeige4.3 Q6_K",
    thinking: true,
    rating: 3.5,
    kvCache: "q4_0",
    category: ["Compact", "Компактная"],
    description: [
      "Retrieved the test quote five times out of five. Russian phrasing can be awkward.",
      "Получила котировку во всех пяти тестах. Иногда ошибается в русских формулировках.",
    ],
    url:
      "https://huggingface.co/Nanbeige/Nanbeige4.3-3B-GGUF/resolve/" +
      "fe50591c889c2beeb957f0bc39a9bec23783846f/" +
      nanbeige +
      ".gguf",
    size: 3722832480,
  },
};
export const miniWeights = browserModels[miniId];
export const miniDefaults = {
  miniModel: miniId,
  miniSource: "hf",
  miniContextK: 64,
  miniKVCache: "auto",
  miniMaxTokens: 8192,
  miniOutputOverride: null,
  miniVision: false,
  miniProjector: "Q8_0",
  miniThinking: null, miniPreserve: null, miniStreamSeconds: 3,
};

// Bytes per 32 values, including the scale for each quantized block.
const kvBlockBytes = { f16: 64, q8_0: 34, q4_0: 18 };
const cacheChoice = (value) =>
  typeof value === "string" && Object.hasOwn(kvBlockBytes, value) ? value : "auto";

export function browserKVCache(id, choice) {
  const format = cacheChoice(choice);
  return format === "auto" ? (browserModels[id].kvCache ?? "f16") : format;
}

export function kvCacheMiB(id, contextK, choice) {
  // Both K and V. Only full-attention layers scale with context.
  // The fixed terms include the sliding window and the padded microbatch.
  let fp16;
  if (id === qwen) fp16 = 25 * contextK; // Ten attention layers and indexer keys
  else if (id === neutrino) fp16 = 32 * contextK + 200;
  else if (id === e2b) fp16 = 6 * contextK + 12;
  else if (id === gemma) fp16 = 16 * contextK + 40;
  else if (id === nanbeige) fp16 = 176 * contextK;
  else fp16 = 28 * contextK; // MiniCPM5 and Tarkh
  return (fp16 * kvBlockBytes[browserKVCache(id, choice)]) / kvBlockBytes.f16;
}

// Chrome WebGPU on RTX 4090 after warmup, excluding the KV cache and projector.
// Gemma keeps part of its weights on the CPU. Tarkh expands weights on the GPU.
const baseVramMiB = {
  [miniId]: 9560,
  [iq3]: 6672,
  [qwen]: 9200,
  [tarkh]: 4720,
  [tarkh + "-L"]: 6350,
  [gemma]: 3300,
  [e2b]: 1710,
  [nanbeige]: 3910,
};

// Neutrino's working buffers grow with context. FP16 uses different allocations
// at long contexts. The 16k value is interpolated between 8k and 32k.
const neutrinoFP16BaseMiB = { 8: 5800, 16: 6115, 32: 6744, 64: 8119, 128: 11036 };

export function estimatedVramMiB(id, contextK, choice, imageProjector) {
  const format = browserKVCache(id, choice);
  let base = baseVramMiB[id];
  // Approximate WebGPU scratch growth from 32k to 256k. PLE stays in system RAM.
  if (id === qwen) base += 2.5 * contextK;
  if (id === neutrino) {
    base = format === "f16" ? neutrinoFP16BaseMiB[contextK] : 5475 + 18.75 * contextK;
    if (imageProjector) base += 115; // Vision compute buffer, in addition to projector weights.
  }
  const visionMiB = imageProjector ? imageProjector.size / 2 ** 20 : 0;
  return base + kvCacheMiB(id, contextK, format) + visionMiB;
}

export function browserWeights(id, vision, variant) {
  const entry = browserModels[id];
  const files = entry.ple ? [entry, entry.ple] : [entry];
  if (!vision || !entry.projector) return files;
  return [...files, variant === "BF16" && entry.alternateProjector ? entry.alternateProjector : entry.projector];
}

// The output budget includes reasoning. Keep room for input on smaller windows.
export const maxBrowserOutput = 65536;
export function browserOutputLimit(contextK, thinking, override = 0) {
  if (Number.isInteger(override) && override >= 64 && override <= maxBrowserOutput && override < contextK * 1024)
    return override;
  if (contextK === 8) return 2048;
  return thinking && contextK >= 32 ? 16384 : miniDefaults.miniMaxTokens;
}

// Keep optional history out of saved messages, exports, summaries and other providers.
const reasoningByReply = new WeakMap();
export function rememberReasoning(entry, model, text) {
  if (entry?.role === "assistant" && typeof text === "string" && text)
    reasoningByReply.set(entry, { model, text });
}

export function withReasoning(history, model, budget, entries = history) {
  const result = history.slice();
  const encoder = new TextEncoder();
  for (let i = result.length - 1; i >= 0; i--) {
    const saved = reasoningByReply.get(entries[i]);
    if (!saved || saved.model !== model || result[i].role !== "assistant") continue;
    budget -= encoder.encode(saved.text).length;
    if (budget < 0) break;
    result[i] = { ...result[i], reasoning_content: saved.text };
  }
  return result;
}

function thinkingHistory(model, mode) {
  if (["off", "tools", "full"].includes(mode)) return mode;
  return [miniId, iq3, tarkh, tarkh + "-L", nanbeige].includes(model) ? "full" : "tools";
}

export function browserProfile(id, data) {
  const miniModel = Object.hasOwn(browserModels, id) ? id : miniId;
  const entry = browserModels[miniModel];
  const maxK = entry.maxContextK ?? 128;
  const thinking = data?.miniThinking;
  const interval = data?.miniStreamSeconds;
  const miniStreamSeconds = ["0", "1", "3", "5"].includes(String(interval)) ? Number(interval) : miniDefaults.miniStreamSeconds;
  const miniContextK = [8, 16, 32, 64, 128, maxK].includes(+data?.miniContextK)
    ? +data.miniContextK
    : miniDefaults.miniContextK;
  const enabled = thinking == null ? !!entry.thinking : String(thinking) === "true";
  const miniEffort = entry.efforts?.includes(data?.miniEffort)
    ? data.miniEffort
    : enabled ? entry.effort : "none";
  const miniThinking = entry.efforts ? miniEffort !== "none" : enabled;
  // Older profiles only stored the effective limit. Migrate the former defaults to auto.
  const legacy = +data?.miniMaxTokens;
  const previousDefault = miniContextK === 8 ? 2048 : miniDefaults.miniMaxTokens;
  const preferred = +(data?.miniOutputOverride ?? (legacy === previousDefault ? 0 : legacy));
  const miniOutputOverride =
    Number.isInteger(preferred) && preferred >= 64 && preferred <= maxBrowserOutput ? preferred : 0;
  return {
    miniModel,
    miniContextK,
    miniKVCache: cacheChoice(data?.miniKVCache),
    miniStreamSeconds,
    miniPreserve: thinkingHistory(miniModel, data?.miniPreserve),
    miniThinking,
    ...(entry.efforts && { miniEffort }),
    miniOutputOverride,
    miniVision:
      !!entry.projector &&
      String(data?.miniVision ?? entry.defaultVision ?? miniDefaults.miniVision) === "true",
    miniProjector:
      entry.alternateProjector && data?.miniProjector === "BF16" ? "BF16" : miniDefaults.miniProjector,
    miniSource: data?.miniSource === "file" ? "file" : miniDefaults.miniSource,
    miniMaxTokens: browserOutputLimit(miniContextK, miniThinking, miniOutputOverride),
  };
}

export function browserProfiles(saved) {
  return Object.fromEntries(
    Object.keys(browserModels)
      .filter((id) => saved?.[id])
      .map((id) => [id, browserProfile(id, saved[id])]),
  );
}

export function miniGPUProblem(gpu) {
  if (gpu.issue) return gpu.issue;
  if (gpu.fallback) return "software";
  if (!gpu.f16) return "fp16";
  return null;
}

// The terminal supplies inline chart images. wllama expects binary image parts.
function contentPart(part) {
  if (part.type === "text") return part;
  const url = part.image_url?.url;
  if (part.type !== "image_url" || typeof url !== "string" || !/^data:image\/(png|jpeg);base64,/.test(url))
    throw Error("Expected an inline PNG or JPEG chart");
  const bytes = atob(url.slice(url.indexOf(",") + 1));
  return { type: "image", data: Uint8Array.from(bytes, (c) => c.charCodeAt(0)).buffer };
}

export function miniRequest(
  { messages, tools, max_tokens },
  model = miniId,
  vision = false,
  thinking = !!browserModels[model].thinking,
  effort = browserModels[model].effort,
  preserve,
) {
  const history = thinking ? thinkingHistory(model, preserve) : "off";
  // A captured chart/page is delivered as an extra user message in the same tool loop.
  const lastUser = messages.findLastIndex((m, i) => m.role === "user" &&
    !(messages[i - 1]?.role === "tool" && Array.isArray(m.content) &&
      m.content.some(part => part.type === "image_url")));
  const images = vision && !!browserModels[model].projector;
  return {
    messages: messages.map(({ role, content, tool_calls, tool_call_id, reasoning_content }, index) => ({
      role,
      content: Array.isArray(content)
        ? content.filter((part) => images || part.type === "text").map(contentPart)
        : (content ?? ""),
      ...(role === "assistant" && typeof reasoning_content === "string" && reasoning_content &&
        (history === "full" || (history === "tools" && index > lastUser && tool_calls?.length)) &&
        { reasoning_content }),
      ...(tool_calls && { tool_calls }),
      ...(tool_call_id && { tool_call_id }),
    })),
    ...(tools?.length && { tools }),
    max_tokens,
    stream: false,
    // Within a tool loop the next prompt repeats the tool schemas and the chart snapshot.
    cache_prompt: true,
    chat_template_kwargs: {
      enable_thinking: thinking,
      ...(history !== "off" && { preserve_thinking: true }),
      ...(browserModels[model].efforts && { reasoning_effort: thinking ? effort : "none" }),
      ...(model === nanbeige && { tool_call_format: "xml" }),
    },
    ...sampling(model, thinking, !!tools?.length),
  };
}

function sampling(model, thinking, tools) {
  if (model === neutrino || model === qwen) return {};
  if (model === nanbeige) return { temperature: tools ? 1 : 0.6, top_p: 0.95 };
  if (model === gemma || model === e2b) return { temperature: 1, top_p: 0.95, top_k: 64 };
  return thinking
    ? { temperature: 1, top_p: 0.95, min_p: 0, ...(model === iq3 && { repeat_penalty: 1.05 }) }
    : { temperature: 0.7, top_p: 0.8, top_k: 20, min_p: 0, presence_penalty: 1.5, repeat_penalty: 1 };
}
