// SPDX-License-Identifier: MPL-2.0
// Run only when updating the vendored runtime. MV3 disallows blob workers.
// Materialize the inference and pthread workers as the terminal's moduleInit.
import { readFile, writeFile, copyFile, mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { pathToFileURL } from "node:url";
const src = resolve(process.argv[2] || "../quant-terminal-browser/public/vendor/wllama");
const out = resolve("vendor/wllama");
const tmp = await mkdtemp(join(tmpdir(), "copilot-worker-"));
let js = await readFile(join(src, "index.js"), "utf8");
try {
  const path = join(tmp, "runtime.mjs");
  await writeFile(
    path,
    js +
      "\nexport {JSPI_STUB,LLAMA_CPP_WORKER_CODE,OPFS_UTILS_WORKER_CODE,RPC_TRANSPORT_WORKER_CODE,WEBGPU_BATCH_PATCH_CODE,WEBGPU_POLL_PATCH_CODE};",
  );
  const w = await import(pathToFileURL(path));
  const bytes = await readFile(join(src, "wllama.wasm"));
  const module = await WebAssembly.compile(bytes);
  const [section] = WebAssembly.Module.customSections(module, "wllama_js");
  const code = w.JSPI_STUB + new TextDecoder().decode(section);
  if (!code.includes("var Module")) throw Error("Missing Emscripten module");
  const worker = [
    'const RUN_OPTIONS={pathConfig:{"wllama.wasm":new URL("./wllama.wasm",import.meta.url).href},nbThread:Number(self.name),compat:null}',
    w.WEBGPU_POLL_PATCH_CODE,
    w.WEBGPU_BATCH_PATCH_CODE,
    "function wModuleInit(){" + code.replace("var Module", "var ___Module") + ";return Module;}",
    w.RPC_TRANSPORT_WORKER_CODE,
    w.LLAMA_CPP_WORKER_CODE,
  ].join(";\n\n");
  function replace(start, end, value) {
    const a = js.indexOf(start),
      b = js.indexOf(end, a);
    if (a < 0 || b < a) throw Error("Review runtime change: " + start);
    js = js.slice(0, a) + value + js.slice(b);
  }
  replace("var createWorker =", "var cbToAsyncIter", "");
  replace("var LLAMA_CPP_WORKER_CODE =", "var RPC_TRANSPORT_WORKER_CODE =", "");
  replace(
    "const worker = createWorker(OPFS_UTILS_WORKER_CODE);",
    "\n",
    'const worker = new Worker(new URL("./opfs.js",import.meta.url),{type:"module"});',
  );
  replace(
    "      const completeCode = [",
    "      this.worker.onmessage",
    `      // CoPilot MV3: static WebGPU workers, packaged alongside the WASM.
      if (this.resources.compat || this.resources.noWebGPU) throw Error("Unsupported wllama worker settings");
      this.worker = new Worker(new URL("./inference.js", import.meta.url),{type:"module",name:String(this.nbThread)});
`,
  );
  replace("      let mainModuleCode = moduleCode.replace", "      // CoPilot MV3:", "");
  replace(
    "          // pthread workers also need the rpc transport",
    "          this.useAsyncFile,",
    '          new URL("./pthread.js", import.meta.url).href,\n',
  );
  await writeFile(join(out, "pthread.js"), w.RPC_TRANSPORT_WORKER_CODE + ";\n" + code);
  await writeFile(join(out, "opfs.js"), w.OPFS_UTILS_WORKER_CODE);
  await writeFile(join(out, "inference.js"), worker);
  await writeFile(join(out, "index.js"), js);
  await writeFile(join(out, "wllama.wasm"), bytes);
  await copyFile(join(src, "LICENCE"), join(out, "LICENCE"));
} finally {
  await rm(tmp, { recursive: true, force: true });
}
