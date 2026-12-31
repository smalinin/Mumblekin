// SPDX-License-Identifier: MPL-2.0
import { ggufFiles, wModule, wAsset, savedGGUF } from "./models.js";

// Stream into browser-managed storage, never a multi-GB JS array.
async function download(file, cache, signal, progress) {
  let blob;
  if (cache) {
    await cache.download(file.url, {
      signal,
      connections: 2,
      progressCallback: ({ loaded }) => progress(loaded),
    });
    blob = await cache.open(file.url);
  } else {
    const response = await fetch(file.url, { signal });
    if (!response.ok) throw Error("Hugging Face HTTP " + response.status);
    let loaded = 0;
    const body = response.body.pipeThrough(
      new TransformStream({
        transform(bytes, out) {
          loaded += bytes.byteLength;
          progress(loaded);
          out.enqueue(bytes);
        },
      }),
    );
    blob = await new Response(body).blob();
  }
  if (blob?.size !== file.size) throw Error("Файл модели загружен не полностью. Повторите загрузку.");
  return blob;
}

// Read the adapter used by ggml, which can differ from a separate requestAdapter() probe.
export function adapterLabel(line) {
  const fields = line.split("|").map((part) => part.trim());
  const field = (name) => fields.find((part) => part.startsWith(name + ":"))?.slice(name.length + 1).trim();
  const family = [field("vendor")?.toUpperCase(), field("architecture")].filter(Boolean).join(" ");
  const device = field("device_desc") || field("name");
  return [device, family].filter(Boolean).join(" · ");
}

export async function loadWllama({ id, file, weights, context, vision, cache, cpu, runtimeOptions, kvCache }, signal, emit) {
  const started = performance.now();
  emit("stage", { phase: "runtime" });
  const { Wllama } = await wModule();
  signal.throwIfAborted();
  let adapter = "";
  let usesGPU = false,
    usesCPU = false;
  const log = (...args) => {
    const line = args.join(" ");
    // llama.cpp also counts CPU RPC workers as offloaded layers. Check where weights actually landed.
    if (/ggml_webgpu: adapter_info/i.test(line)) adapter = adapterLabel(line) || adapter;
    if (/WebGPU.*model buffer size/i.test(line)) usesGPU = true;
    if (/(CPU|RPC).*model buffer size/i.test(line)) usesCPU = true;
    if (/model buffer size|ggml_webgpu: adapter_info/i.test(line)) console.debug(line);
  };
  const runtime = new Wllama(
    { default: wAsset("wllama.wasm") },
    {
      logger: { log, debug: log, warn: log, error: log },
    },
  );
  // The upstream compatibility build on the CDN does not include this fork's kernels.
  runtime.setCompat(null);
  const store = cache && !file ? runtime.cacheManager : null;
  const files = file || weights || ggufFiles(id, vision);
  const total = files.reduce((sum, f) => sum + f.size, 0);
  const blobs = [];
  let via = file ? "Файл" : "Кеш",
    offset = 0,
    last = -Infinity;
  for (const [index, entry] of files.entries()) {
    signal.throwIfAborted();
    if (file) blobs.push(entry);
    else if (store && (await savedGGUF(store, entry))) blobs.push(await store.open(entry.url));
    else {
      via = "Сеть";
      emit("stage", { phase: index && entry !== weights?.[0]?.ple ? "projector" : "download" });
      blobs.push(
        await download(entry, store, signal, (loaded) => {
          if (performance.now() - last < 140) return;
          last = performance.now();
          emit("progress", { via, loaded: Math.min(loaded, entry.size) + offset, total });
        }),
      );
    }
    offset += entry.size;
    emit("progress", { via, loaded: offset, total });
  }
  signal.throwIfAborted();
  const { batch, ubatch, threads } = weights?.[0] ?? {};
  emit("stage", { phase: "gpu" });
  await runtime.loadModel(blobs, {
    n_ctx: context,
    ...(weights?.[0]?.ple && {
      n_batch: 512, n_ubatch: 512, n_ctx_checkpoints: 1, tarkh_ple_in_ram: true, tarkh_indexer_top_k: 2048,
    }),
    ...(batch && { n_batch: batch }),
    ...(ubatch && { n_ubatch: ubatch }),
    ...(kvCache && { cache_type_k: kvCache, cache_type_v: kvCache, flash_attn: true }),
    n_gpu_layers: cpu ? 0 : 999,
    n_threads: threads ?? (cpu ? 4 : 1),
    ...runtimeOptions,
    n_parallel: 1,
    jinja: true,
    reasoning_format: "deepseek",
    warmup: true,
  });
  signal.throwIfAborted();
  const backend = usesGPU ? (usesCPU ? "WebGPU + CPU" : "WebGPU") : usesCPU ? "CPU" : "не определено";
  const info = runtime.getLoadedContextInfo();
  if (vision && !info.has_image_input) throw Error("Не удалось подключить модуль изображений GGUF.");
  emit("ready", { via, loadMs: performance.now() - started, backend, adapter });
  return runtime;
}
