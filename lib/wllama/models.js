// SPDX-License-Identifier: MPL-2.0
export async function probeGPU(env = globalThis) {
  if (!env.isSecureContext) return { issue: "insecure" };
  let adapter;
  try {
    const gpu = env.navigator?.gpu;
    if (!gpu?.requestAdapter) return { issue: "unavailable" };
    adapter = await gpu.requestAdapter({ powerPreference: "high-performance" });
  } catch {
    return { issue: "request" };
  }
  if (!adapter) return { issue: "adapter" };
  let info;
  try {
    info = adapter.info ?? (await adapter.requestAdapterInfo?.());
  } catch {
    // Some browsers expose features but withhold adapter identification.
  }
  return {
    info,
    fallback: !!(info?.isFallbackAdapter || adapter.isFallbackAdapter),
    f16: !!adapter.features?.has("shader-f16"),
    subgroups: !!adapter.features?.has("subgroups"),
    maxBuffer: adapter.limits?.maxBufferSize,
  };
}

export const wVersion = "4.1.0+0da1a4e.tarkh-tools.neutrino-kv";
export const wAsset = (file) =>
  new URL("../../vendor/wllama/" + file + "?v=" + wVersion, import.meta.url).href;
export const wModule = () => import(wAsset("index.js"));
export const gguf = {
  E2B: {
    repo: "unsloth/gemma-4-E2B-it-GGUF",
    name: "gemma-4-E2B-it",
    revision: "0314792d7f1f7e229411f620751375812bb9faf2",
    size: 3106738272,
    projector: 985654080,
  },
  E4B: {
    repo: "unsloth/gemma-4-E4B-it-GGUF",
    name: "gemma-4-E4B-it",
    revision: "bfc15c382204943c3a8fff0c750b94ae2364d7a3",
    size: 4977171584,
    projector: 990372672,
  },
};
export function ggufFiles(id, vision) {
  const { name, repo, revision, size, projector } = gguf[id];
  const base = "https://huggingface.co/" + repo + "/resolve/" + revision + "/";
  const files = [{ url: base + name + "-Q4_K_M.gguf", size }];
  if (vision && projector) files.push({ url: base + "mmproj-F16.gguf", size: projector });
  return files;
}
export async function savedGGUF(cache, file) {
  const key = await cache.getNameFromURL(file.url);
  const meta = await cache.getMetadata(key);
  return (
    meta?.originalURL === file.url &&
    meta.originalSize === file.size &&
    (await cache.getSize(key)) === file.size
  );
}
