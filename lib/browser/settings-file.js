// SPDX-License-Identifier: MPL-2.0
import { routerMode } from "../ai/tool-router.js";
import { roleId, roleOverrides } from "../ai/roles.js";
import { modelURL } from "./network.js";
import { browserModels, browserProfiles, browserProfile } from "../wllama/minicpm-model.js";
import { collectionEdits, readCollection } from "../ai/prompt-collection.js";
import { guardSettings } from "../ai/guard.js";
import { readWebSettings } from "../ai/web-settings.js";
import { tools } from "../tools/index.js";
import { pageTools } from "./automation.js";
import { validateDraft } from "../tools/custom.js";

export const format = "dude-mumblekin-settings";
const builtins = [...tools, ...pageTools];
const ok = (test, key) => {
  if (!test) throw Error("Invalid settings · " + key);
};
const int = (n, min, max) => Number.isInteger(n) && n >= min && n <= max;
const pick = (data, keys) => Object.fromEntries(keys.map((k) => [k, data[k]]));
function remote(r) {
  ok(["local", "custom", "OpenAI", "OpenRouter", "DeepSeek"].includes(r.provider), "provider");
  ok(typeof r.model === "string" && r.model.trim() && typeof r.base === "string", "model");
  ok(int(r.context, 2048, 4194304) && int(r.max_tokens, 128, 1048576) && r.max_tokens < r.context, "tokens");
  ok(
    ["", "none", "low", "medium", "high", "xhigh", "max"].includes(r.reasoning) &&
      typeof r.stream === "boolean",
    "generation",
  );
  return {
    ...pick(r, ["model", "context", "max_tokens", "reasoning", "stream", "provider"]),
    base: modelURL(r.base),
  };
}
function models(d) {
  const profiles = browserProfiles(d.profiles);
  const gpu = d.provider === "browser";
  const browserModel = gpu ? d.model : d.browserModel;
  ok(!browserModel || Object.hasOwn(browserModels, browserModel), "WebGPU");
  ok(int(d.steps, 1, 512), "steps");
  const result = { profiles, browserModel, steps: d.steps, imageModes: {} };
  for (const [k, v] of Object.entries(d.imageModes || {})) {
    const [url, name] = JSON.parse(k);
    ok(typeof url === "string" && typeof name === "string" && typeof v === "boolean", "Vision");
    result.imageModes[JSON.stringify([modelURL(url), name])] = v;
  }
  if (!gpu) return { ...result, ...remote(d) };
  ok(browserModel, "model");
  const profile = browserProfile(browserModel, profiles[browserModel] || d.profile);
  profiles[browserModel] = profile;
  return {
    ...result,
    provider: "browser",
    model: browserModel,
    profile,
    base: "wllama://browser",
    context: profile.miniContextK * 1024,
    max_tokens: profile.miniMaxTokens,
    stream: false,
    reasoning: "",
    remote: d.remote ? remote(d.remote) : undefined,
  };
}
function prompts(rows) {
  ok(Array.isArray(rows), "collection");
  function check(items, group) {
    const ids = new Set();
    for (const item of items) {
      ok(typeof item.id === "string" && !ids.has(item.id), "id");
      ids.add(item.id);
      const value = item[group ? "title" : "text"];
      if (value !== undefined || item.id.startsWith("user-"))
        ok(typeof value === "string" && value.trim() && value.length <= 16000, "prompt");
      if (group && item.items !== undefined) {
        ok(Array.isArray(item.items), "items");
        check(item.items, false);
      }
    }
  }
  check(rows, true);
  return collectionEdits(readCollection(rows));
}
function scripts(rows) {
  ok(Array.isArray(rows), "tools");
  const names = new Set();
  return rows.map((t) => {
    validateDraft(t, builtins);
    ok(!names.has(t.name) && int(t.timeout_ms, 100, 30000), "tool " + t.name);
    names.add(t.name);
    return pick(t, ["name", "description", "parameters", "code", "example", "timeout_ms"]);
  });
}
function switches(d) {
  if (d.routerMode !== undefined) ok(d.routerMode === routerMode(d), "routerMode");
  for (const key of ["routerRemember", "routerShow"])
    if (d[key] !== undefined) ok(typeof d[key] === "boolean", key);
  if (d.role !== undefined) ok(d.role === roleId(d.role), "role");
  const filter = (items, list) => {
    ok(Array.isArray(items), "tools");
    return list.map((t) => t.function.name).filter((name) => items.includes(name));
  };
  return {
    ...(d.routerMode !== undefined ? { routerMode: d.routerMode } : {}),
    ...(d.routerRemember !== undefined ? { routerRemember: d.routerRemember } : {}),
    ...(d.routerShow !== undefined ? { routerShow: d.routerShow } : {}),
    ...(d.role !== undefined ? { role: roleId(d.role) } : {}),
    ...(d.rolePrompts !== undefined ? { rolePrompts: roleOverrides(d.rolePrompts) } : {}),
    enabled: filter(d.enabled, tools),
    pageTools: filter(d.pageTools ?? [], pageTools),
    jsToolsVersion: 1,
  };
}
function history(d) {
  ok(
    typeof d.saveHistory === "boolean" &&
      typeof d.autoCompact === "boolean" &&
      int(d.compactPercent, 10, 100) &&
      int(d.keepMessages, 0, 100) &&
      int(d.summaryTokens, 128, 32768),
    "history",
  );
  return {
    ...pick(d, ["saveHistory", "autoCompact", "compactPercent", "keepMessages", "summaryTokens"]),
    ...guardSettings(d),
  };
}
function appearance(d) {
  ok(
    ["ru", "en"].includes(d.lang) &&
      ["system", "dark", "light"].includes(d.theme) &&
      (d.fontSize === null || int(d.fontSize, 10, 20)),
    "appearance",
  );
  const result = pick(d, ["lang", "theme", "fontSize"]);
  if (d.sendKey !== undefined) {
    ok(["enter", "ctrlEnter"].includes(d.sendKey), "sendKey");
    result.sendKey = d.sendKey;
  }
  return result;
}
const validators = { prompts, scripts, appearance, models, history, web: readWebSettings, switches };
export function exportData(cfg, ui, savedTools) {
  return {
    prompts: prompts(cfg.collection),
    scripts: scripts(savedTools),
    appearance: appearance({
      lang: cfg.lang,
      sendKey: cfg.sendKey,
      theme: ui.theme || "system",
      fontSize: ui.fontSize ?? null,
    }),
    models: models(cfg),
    history: history(cfg),
    web: readWebSettings(cfg),
    switches: switches(cfg),
  };
}
export function settingsFile(data, keys = Object.keys(data)) {
  return { format, version: 1, created: new Date().toISOString(), sections: pick(data, keys) };
}
export function parseSettings(file) {
  ok(file?.format === format && file.version === 1 && file.sections, "file version");
  const result = {};
  for (const [k, fn] of Object.entries(validators)) {
    if (!Object.hasOwn(file.sections, k)) continue;
    const value = file.sections[k];
    ok(value && typeof value === "object", k);
    result[k] = fn(value);
  }
  ok(Object.keys(result).length, "sections");
  return result;
}
// Only edits to built-ins are persisted. Merge edited fields separately from nested items.
export function mergePrompts(local, incoming) {
  const rows = new Map(local.map((g) => [g.id, g]));
  for (const entry of incoming) {
    const current = rows.get(entry.id);
    if (!current) {
      rows.set(entry.id, entry);
      continue;
    }
    const merged = { ...entry, ...current };
    if (current.items || entry.items) merged.items = mergePrompts(current.items || [], entry.items || []);
    rows.set(entry.id, merged);
  }
  return [...rows.values()];
}
export function importTools(local, incoming, replace) {
  const rows = replace ? [] : [...local];
  const names = new Set(rows.map((t) => t.name));
  for (const tool of incoming)
    if (!names.has(tool.name))
      rows.push({
        ...tool,
        id: crypto.randomUUID(),
        revision: crypto.randomUUID(),
        enabled: false,
        network: false,
        pageAccess: false,
      });
  return rows;
}
