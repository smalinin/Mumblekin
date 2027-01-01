// SPDX-License-Identifier: MPL-2.0
import { capLocalOutput, serverOutputMax } from "../lib/ai/compact.js";
import { samplingEditor } from "../lib/ai/sampling.js";
import { sampling, browserModels } from "../lib/wllama/minicpm-model.js";
import { migrateBrowserProfiles } from "../lib/wllama/minicpm-model.js";
import { ask } from "./confirmation.js";
import { helpNames } from "../lib/tools/help.js";
import { routerMode, routingModes } from "../lib/ai/tool-router.js";
import { roles, roleId, roleOverrides } from "../lib/ai/roles.js";
import { credentialFor, saveCredential } from "../lib/browser/credentials.js";
import { pageTools } from "../lib/browser/automation.js";
import { imageCapability, modelKey } from "../lib/ai/images.js";
import { preferences, extraSettings } from "./preferences.js";
import { webgpu } from "./webgpu.js";
import { unload, selectFile } from "../lib/wllama/client.js";
import { $, el, revokeChat, sectionHeading } from "./ui.js";
import { defaults, listModels } from "../lib/ai/agent.js";
import { modelURL, originsFor, modelKeyPolicy } from "../lib/browser/network.js";
import { tr } from "../lib/ai/web-client.js";
import { tools } from "../lib/tools/index.js";
const form = $("config"),
  fields = form.elements;
const presets = {
  local: [defaults.base, defaults.model],
  OpenAI: ["https://api.openai.com/v1", ""],
  DeepSeek: ["https://api.deepseek.com/v1", ""],
  OpenRouter: ["https://openrouter.ai/api/v1", ""],
  custom: ["", ""],
};
function initAppearance(theme, fontSize) {
  const size = $("fontSize");
  for (let px = 10; px <= 20; px++) size.add(new Option(px + " px", String(px)));
  function applySize(value) {
    const custom = Number.isInteger(value) && value >= 10 && value <= 20;
    size.value = custom ? String(value) : "auto";
    const body = document.body;
    if (custom) {
      body.style.setProperty("--font-size", value + "px");
    } else {
      body.style.removeProperty("--font-size");
    }
    body.classList.toggle("large-type", custom && value >= 17);
    window.dispatchEvent(new Event("copilot-font-change"));
  }
  applySize(fontSize);
  size.onchange = async () => {
    const value = size.value === "auto" ? null : Number(size.value);
    applySize(value);
    await chrome.storage.local.set({ fontSize: value });
  };
  const picker = $("theme");
  const system = matchMedia("(prefers-color-scheme: light)");
  function apply(value) {
    picker.value = ["light", "dark"].includes(value) ? value : "system";
    document.documentElement.dataset.theme =
      picker.value === "system" ? (system.matches ? "light" : "dark") : picker.value;
  }
  apply(theme);
  system.addEventListener("change", () => apply(picker.value));
  picker.onchange = async () => {
    apply(picker.value);
    await chrome.storage.local.set({ theme: picker.value });
  };
  chrome.storage.onChanged.addListener((changes, area) => {
    if (area === "local" && changes.fontSize) applySize(changes.fontSize.newValue);
    if (area === "local" && changes.theme) apply(changes.theme.newValue);
  });
}
export async function readSettings() {
  const { config, theme, fontSize } = await chrome.storage.local.get(["config", "theme", "fontSize"]);
  initAppearance(theme, fontSize);
  const settings = {
    ...defaults,
    ...preferences,
    provider: "local",
    sendKey: "ctrlEnter",
    lang: navigator.language.startsWith("ru") ? "ru" : "en",
    ...migrateBrowserProfiles(config),
  };
  capLocalOutput(settings);
  capLocalOutput(settings.remote);
  if (config && !Object.hasOwn(config, "jsNetwork") && !settings.enabled.includes("run_javascript"))
    settings.enabled = [...settings.enabled, "run_javascript"];
  if (config && !config.helpToolsVersion && settings.enabled.length)
    settings.enabled = [...new Set([...settings.enabled, ...helpNames])];
  if (config && !config.jsToolsVersion && settings.enabled.includes("run_javascript")) {
    settings.enabled = [...new Set([...settings.enabled, "read_js_howto", "draft_js_tool"])];
  }
  return {
    ...settings,
    routerMode: routerMode(settings),
    role: roleId(settings.role),
    rolePrompts: roleOverrides(settings.rolePrompts),
    pageGrants: (await chrome.storage.local.get("pageGrants")).pageGrants || [],
    key: (await credentialFor(settings.base)).key,
  };
}
export function settings(cfg, onSave) {
  let modes;
  const vision = $("serverVision"),
    key = () => modelKey(fields.base.value, fields.model.value);
  function showVision() {
    const state = modes?.[key()];
    vision.checked = state === true;
    vision.disabled = fields.provider.value === "browser" || state === false;
    $("visionInfo").textContent =
      state === false
        ? tr("Text only according to server", "По данным сервера доступны только текстовые запросы")
        : state === true
          ? tr("Images enabled for this model", "Изображения включены для этой модели")
          : tr(
              "If the server omits capabilities, confirm only for a vision model.",
              "Если сервер не сообщает возможности, включайте только для моделей с Vision.",
            );
  }
  vision.onchange = () => {
    if (vision.checked) modes[key()] = true;
    else delete modes[key()];
    showVision();
  };
  fields.model.oninput = showVision;
  const previews = {};
  for (const section of form.querySelectorAll(".ai-section")) {
    const summary = section.querySelector("summary");
    sectionHeading(summary, section.dataset.glyph);
    previews[section.dataset.group] = summary.querySelector("small");
  }
  const pageBoxes = pageTools.map(({ function: spec }) => {
    const label = el("label"),
      box = el("input");
    box.value = spec.name;
    box.type = "checkbox";
    label.title = spec.description;
    label.append(box, el("span", spec.name));
    $("automationTools").append(label);
    return box;
  });
  $("revokePage").onclick = async () => {
    revokeChat("read");
    cfg.pageGrants = [];
    await chrome.storage.local.remove("pageGrants");
    $("revokePage").disabled = true;
  };
  function updatePreviews() {
    previews.automation.textContent = pageBoxes.filter((b) => b.checked).length + " / " + pageBoxes.length;
    const selected = (field) => field.selectedOptions[0]?.textContent || "";
    previews.memory.textContent = selected(fields.memoryEnabled) + " · " + fields.memoryTotal.value;
    previews.skills.textContent = selected(fields.skillsEnabled) + " · " + fields.skillCount.value;
    const browser = fields.provider.value === "browser";
    const model = browser ? selected($("gpuModel")).split(" - ")[0] : fields.model.value;
    previews.model.textContent = [selected(fields.provider), model].filter(Boolean).join(" · ");
    previews.output.textContent = fields.steps.value + tr(" tool calls", " вызовов");
    previews.tools.textContent =
      tr("Enabled", "Включено") +
      " · " +
      form.querySelectorAll("[name=enabled]:checked").length +
      " / " +
      tools.length;
    previews.compact.textContent =
      tr("Auto compact", "Автосжатие") +
      " · " +
      (fields.autoCompact.value === "true"
        ? fields.compactPercent.value + "%"
        : selected(fields.autoCompact));
    previews.guard.textContent =
      selected(fields.loopGuard) + " · " + fields.modelTimeout.value + tr(" s", " с");
    previews.web.textContent = selected(fields.searchProvider) + " · " + fields.webLimit.value;
    previews.python.textContent =
      selected(fields.pythonEnabled) + " · " + fields.pythonTimeout.value + tr(" s", " с");
    previews.sandbox.textContent = tr("Network", "Сеть") + " · " + selected(fields.jsNetwork);
  }
  form.addEventListener("input", updatePreviews);
  form.addEventListener("change", updatePreviews);
  const extra = extraSettings(cfg);
  const options = $("options");
  const gpu = webgpu(cfg, fields);
  form.addEventListener("invalid", event => {
    for (const group of form.querySelectorAll("details"))
      if (group.contains(event.target)) group.open = true;
  }, true);
  const sampler = samplingEditor($("sampling"), tr, () => ({
    provider: fields.provider.value,
    model: fields.provider.value === "browser" ? $("gpuModel").value : fields.model.value,
    thinking: browserModels[$("gpuModel").value]?.efforts ? !["off", "none"].includes($("gpuEffort").value) : $("gpuThink").checked,
  }), sampling);
  $("origin").textContent = "Origin · " + location.origin;
  for (const {
    function: { name },
  } of tools) {
    const label = el("label"),
      input = el("input");
    input.type = "checkbox";
    input.name = "enabled";
    input.value = name;
    label.append(input, el("span", name));
    $("toolSettings").append(label);
  }
  const remember = $("rememberKey"),
    forget = $("forgetKey");
  const save = form.querySelector(".primary");
  const lan = $("allowLanKey");
  let lanBase = "";
  lan.onchange = () => {
    lanBase = lan.checked ? modelURL(fields.base.value) : "";
  };
  let lookup = 0;
  remember.onchange = () => ($("keyWarning").hidden = !remember.checked);
  function clear() {
    lookup++;
    lanBase = "";
    lan.checked = false;
    $("lanWarning").hidden = true;
    remember.checked = false;
    remember.onchange();
    forget.hidden = true;
    fields.key.readOnly = save.disabled = false;
    fields.key.value = "";
    $("models").replaceChildren();
    $("feedback").textContent = "";
  }
  async function restoreKey() {
    clear();
    if (fields.provider.value === "browser") return;
    let base;
    try {
      base = modelURL(fields.base.value);
    } catch {
      return; // The user may still be typing the address.
    }
    $("lanWarning").hidden = modelKeyPolicy(base) !== "lan";
    const current = lookup;
    fields.key.readOnly = save.disabled = true;
    try {
      const { key, remembered } = await credentialFor(base);
      if (current !== lookup) return;
      fields.key.value = key;
      // A previously approved key is stored under this exact API root.
      if (key && !$("lanWarning").hidden) {
        lan.checked = true;
        lanBase = base;
      }
      remember.checked = remembered;
      remember.onchange();
      forget.hidden = !remembered;
    } catch (e) {
      if (current === lookup) $("error").textContent = e.message;
    } finally {
      if (current === lookup) fields.key.readOnly = save.disabled = false;
    }
  }
  forget.onclick = async () => {
    const base = modelURL(fields.base.value);
    const remove = await ask({
      title: tr("Delete saved API key?", "Удалить сохранённый API-ключ?"),
      details: [base],
      action: tr("Delete", "Удалить"),
      danger: true,
    });
    if (!remove) return;
    const current = lookup;
    try {
      await saveCredential(base, "", false);
      if (cfg.base === base) cfg.key = "";
      if (current === lookup) clear();
    } catch (e) {
      $("error").textContent = e.message;
    }
  };
  function updateOutputMax() {
    fields.max_tokens.max = serverOutputMax(fields.provider.value);
  }
  const serverOutput = provider => provider === "local" ? defaults.max_tokens : 65536;
  let lastServer = cfg.provider === "browser" ? cfg.remote?.provider || "local" : cfg.provider;
  fields.provider.onchange = () => {
    gpu.toggle();
    if (fields.provider.value === "browser") return clear();
    [fields.base.value, fields.model.value] = presets[fields.provider.value];
    if (cfg.provider === "browser") {
      const prev = cfg.remote || defaults;
      if (prev.provider === fields.provider.value) {
        fields.base.value = prev.base;
        fields.model.value = prev.model;
      }
      for (const field of ["context", "max_tokens", "reasoning"]) fields[field].value = prev[field];
      fields.stream.checked = prev.stream;
    }
    const previous = cfg.provider === "browser" ? cfg.remote?.provider || "local" : lastServer;
    if (+fields.max_tokens.value === serverOutput(previous))
      fields.max_tokens.value = serverOutput(fields.provider.value);
    lastServer = fields.provider.value;
    updateOutputMax();
    restoreKey();
    showVision();
  };
  fields.base.oninput = () => {
    if (fields.provider.value !== "local") fields.provider.value = "custom";
    updateOutputMax();
    restoreKey();
    showVision();
  };
  const router = $("routerMode");
  router.onchange = () => {
    const [en, ru, help, hint] = routingModes[router.value];
    previews.router.textContent = tr(en, ru);
    $("routerHelp").textContent = tr(help, hint);
    $("routerRemember").disabled = ["minimal", "all"].includes(router.value);
    $("routerShow").disabled = $("routerRemember").disabled;
  };
  const picker = $("editRole"),
    prompt = $("rolePrompt");
  let prompts;
  function showRole() {
    const role = roles[picker.value];
    $("roleHint").textContent = tr(...role.hint);
    prompt.value = prompts[picker.value] ?? role.prompt;
    previews.roles.textContent = tr(...role.label);
  }
  picker.onchange = showRole;
  prompt.oninput = () => {
    prompts[picker.value] = prompt.value;
  };
  $("resetRole").onclick = () => {
    delete prompts[picker.value];
    showRole();
  };
  options.onclose = clear;
  $("settings").onclick = () => {
    router.replaceChildren(
      ...Object.entries(routingModes).map(([id, labels]) => new Option(tr(...labels), id)),
    );
    router.value = routerMode(cfg);
    $("routerRemember").checked = cfg.routerRemember !== false;
    $("routerShow").checked = cfg.routerShow !== false;
    router.onchange();
    prompts = { ...cfg.rolePrompts };
    picker.replaceChildren(...Object.entries(roles).map(([id, role]) => new Option(tr(...role.label), id)));
    picker.value = roleId(cfg.role);
    showRole();
    for (const [name, value] of Object.entries(cfg)) {
      if (!fields[name] || name === "enabled" || name === "key") continue;
      if (name === "stream") fields.stream.checked = value;
      else fields[name].value = value;
    }
    for (const input of fields.enabled) input.checked = cfg.enabled.includes(input.value);
    $("error").textContent = "";
    $("revokePage").disabled = false;
    $("pageConsent").value = cfg.pageConsent || "ask";
    for (const box of pageBoxes) box.checked = !!cfg.pageTools?.includes(box.value);
    extra.open();
    gpu.open();
    updateOutputMax();
    sampler.open(cfg.samplingProfiles);
    restoreKey();
    modes = { ...cfg.imageModes };
    showVision();
    updatePreviews();
    options.showModal();
  };
  function read() {
    const data = Object.fromEntries(new FormData(form));
    data.base = modelURL(data.base);
    data.key = data.key.trim();
    data.model = data.model.trim();
    const policy = modelKeyPolicy(data.base);
    if (data.key && policy === "lan" && (!lan.checked || lanBase !== data.base))
      throw Error(tr("Allow sending the API key over HTTP on this LAN or use HTTPS",
        "Разрешите передачу API-ключа по HTTP в локальной сети или используйте HTTPS"));
    if (data.key && policy === "blocked")
      throw Error(
        tr("Use HTTPS for remote API keys", "Для отправки ключа удалённому серверу используйте HTTPS"),
      );
    for (const key of ["steps", "context", "max_tokens"]) data[key] = Number(data[key]);
    data.enabled = new FormData(form).getAll("enabled");
    data.stream = fields.stream.checked;
    return data;
  }
  $("load").onclick = async () => {
    $("load").disabled = true;
    $("feedback").textContent = "…";
    try {
      const data = read();
      if (!(await chrome.permissions.request(originsFor(data.base))))
        throw Error(tr("Access denied", "Доступ запрещён"));
      let rows;
      const models = await listModels(data, (r) => (rows = r));
      if (data.base !== modelURL(fields.base.value)) return;
      $("models").replaceChildren(...models.map((id) => new Option(id, id)));
      if (!models.includes(fields.model.value)) fields.model.value = models[0] || "";
      for (const row of rows)
        if (row.id && imageCapability(row) !== undefined)
          modes[modelKey(data.base, row.id)] = imageCapability(row);
      showVision();
      sampler.refresh();
      updatePreviews();
      $("feedback").textContent = tr("Models", "Моделей") + " · " + models.length;
    } catch (e) {
      $("feedback").textContent = e.message;
    } finally {
      $("load").disabled = false;
    }
  };
  form.onsubmit = async (e) => {
    e.preventDefault();
    if (save.disabled) return;
    const browser = fields.provider.value === "browser";
    const loadNow = browser && e.submitter !== $("saveOnly");
    const caption = save.textContent;
    $("error").textContent = "";
    try {
      const prefs = extra.read();
      if (!prefs) return;
      save.disabled = $("saveOnly").disabled = true;
      if (browser) save.textContent = tr("Checking model…", "Проверяю модель…");
      const { key = "", ...config } = browser ? await gpu.read() : read();
      if (browser) {
        const { base, model, context, max_tokens, stream, reasoning, provider } = cfg;
        config.remote =
          provider === "browser"
            ? cfg.remote
            : { base, model, context, max_tokens, stream, reasoning, provider };
      } else {
        config.browserModel = cfg.browserModel;
        config.profiles = cfg.profiles;
      }
      if (!config.model || config.max_tokens >= config.context)
        throw Error(tr("Check model and limits", "Проверьте модель и лимиты"));
      if (!browser) await saveCredential(config.base, key, remember.checked);
      Object.assign(config, prefs, {
        samplingProfiles: sampler.read(),
        routerMode: router.value,
        routerRemember: $("routerRemember").checked,
        routerShow: $("routerShow").checked,
        role: cfg.role,
        rolePrompts: roleOverrides(prompts),
        jsToolsVersion: 1,
        helpToolsVersion: 1,
        sendKey: fields.sendKey.value,
        imageModes: modes,
        pageConsent: $("pageConsent").value,
        pageTools: pageBoxes.filter((b) => b.checked).map((b) => b.value),
      });
      await chrome.storage.local.set({ config });
      if (!browser) {
        unload();
        selectFile(null, null);
      }
      Object.assign(cfg, config, { key });
      options.close();
      onSave(loadNow);
    } catch (e) {
      $("error").textContent = e.message;
    } finally {
      save.textContent = caption;
      save.disabled = false;
      $("saveOnly").disabled = !browser;
    }
  };
}
