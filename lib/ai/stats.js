// SPDX-License-Identifier: MPL-2.0
import { generationStats } from "../wllama/generation.js";

const count = n => Number.isSafeInteger(n) && n >= 0 ? n : null;
const ms = n => Number.isFinite(n) && n >= 0 ? n : null;

// Prefer engine timings. API usage alone does not distinguish prefill from decoding.
export function modelStats(data, elapsedMs) {
  const t = data.timings || {}, u = data.usage || {};
  const stats = generationStats(t);
  const output = count(u.completion_tokens) ?? count(t.predicted_n);
  const cached = stats.cached ?? count(u.prompt_tokens_details?.cached_tokens) ??
    count(u.prompt_cache_hit_tokens) ?? count(t.cache_n);
  const miss = count(u.prompt_cache_miss_tokens);
  const total = (stats.cached == null ? null : stats.total) ?? count(u.prompt_tokens) ??
    (cached != null && miss != null ? cached + miss : null);
  const known = cached != null && total != null && cached <= total;
  const fresh = known ? total - cached : miss ?? count(t.prompt_n);
  const promptMs = ms(t.prompt_ms) ?? ms(u.prompt_time * 1000);
  const genMs = ms(t.predicted_ms) ?? ms(u.completion_time * 1000);
  const pp = stats.pp ?? (promptMs && fresh ? fresh * 1000 / promptMs : null);
  const rate = stats.tg ?? (genMs && output && t.predicted_n == null ? output * 1000 / genMs : null);
  const estimated = rate == null && output > 0 && elapsedMs > 0;
  return {
    ...stats, total, cached: known ? cached : null, fresh, output, promptMs, genMs, elapsedMs,
    cache: known && total ? 100 * cached / total : null,
    pp, tg: estimated ? output * 1000 / elapsedMs : rate, estimated,
  };
}

export function statsTitle(rows, lang) {
  const ru = lang === "ru";
  const fmt = (n, digits = 0) => Number.isFinite(n)
    ? n.toLocaleString(lang, { maximumFractionDigits: digits }) : "—";
  const time = n => n == null ? "—" : fmt(n / 1000, 3) + (ru ? " с" : " s");
  const sum = key => rows.every(r => r[key] != null) ? rows.reduce((a,r) => a + r[key], 0) : null;
  const title = rows.map((r, i) => {
    const fresh = r.fresh ?? (r.cached == null ? null : r.total - r.cached);
    const cache = r.cache == null ? "—" : fmt(r.cache, 1) + "%";
    const step = (ru ? "Шаг " : "Step ") + (i + 1) + (r.summary ? (ru ? " (сжатие)" : " (summary)") : "");
    return step + " · " + fmt(r.cached) + " / " + fmt(r.total) + " · " + cache +
      (ru ? " · новых " : " · new ") + fmt(fresh) +
      (ru ? " · выход " : " · output ") + (r.estimatedTokens ? "≈" : "") + fmt(r.output) +
      "\npp " + time(r.promptMs) + " · tg " + time(r.genMs) +
      (ru ? " · запрос " : " · request ") + time(r.elapsedMs);
  });
  return [
    ru ? "Из кеша / входных токенов" : "Cached / input tokens",
    ...title,
    (ru ? "Всего" : "Total") + " · pp " + time(sum("promptMs")) + " · tg " + time(sum("genMs")),
    (ru ? "Время запросов к модели " : "Model request time ") + time(sum("elapsedMs")),
    ...(rows.some(r => r.estimated) ? [ru ? "≈ скорость с учётом ожидания ответа" : "≈ rate including response latency"] : []),
  ].join("\n");
}

// Some servers stream only text until the final usage frame. Never persist
// approximate counts in the conversation or use them for context accounting.
export function streamMeter(started, onStats, clock = () => performance.now()) {
  let last = started, bytes = 0;
  const encoder = new TextEncoder();
  const add = text => {
    if (typeof text === "string" && text) bytes += encoder.encode(text).length;
  };
  function result(data, elapsed) {
    const stats = modelStats(data, elapsed);
    if (stats.output > 0 || !bytes || elapsed <= 0) return stats;
    const output = Math.ceil(bytes / 3);
    return { ...stats, output, tg: stats.tg ?? output * 1000 / elapsed, estimated: stats.tg == null || stats.estimated, estimatedTokens: true };
  }
  function sample(data, delta) {
    add(delta.content);
    const reasoning = delta.reasoning_content ?? delta.reasoning;
    if (reasoning) add(reasoning);
    else if (Array.isArray(delta.reasoning_details))
      for (const part of delta.reasoning_details) add(part?.text);
    for (const call of delta.tool_calls || []) add(call.function?.arguments);
    const now = clock();
    if (now - last < 3000) return;
    last = now;
    onStats(result(data, now - started), true);
  }
  return { sample, result };
}

// Snapshots are cumulative within one request. Never add the previous sample
// or count reasoning separately from the model's completion token count.
export function streamContext(prompt, stats) {
  const output = stats.output ?? (stats.steps == null ? 0 : stats.steps + 1);
  const used = (stats.total || prompt.used) + output;
  return {
    used, capacity: prompt.capacity, percent: 100 * used / prompt.capacity,
    estimated: !stats.total || !!stats.estimatedTokens,
  };
}

// Keep the last measured prompt values for display only. Never reuse token counts
// or timings for context accounting or per-request totals.
export function promptDisplay(last, sample) {
  const pp = sample.pp > 0 ? sample.pp : null;
  const cache = sample.cache;
  return {
    pp: pp ?? last?.pp,
    cache: cache ?? last?.cache,
    previousPP: pp == null && last?.pp != null,
    previousCache: cache == null && last?.cache != null,
  };
}
