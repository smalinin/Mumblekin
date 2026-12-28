// SPDX-License-Identifier: MPL-2.0
import { ask } from "./confirmation.js";
import { $ } from "./ui.js";
import { guardFields, guardSettings } from "../lib/ai/guard.js";
import { tr, webDefaults } from "../lib/ai/web-client.js";
import { webFields, readWebSettings } from "../lib/ai/web-settings.js";
import { attachCollection } from "../lib/ai/prompt-collection.js";
import { trustedHosts } from "../lib/tools/sandbox.js";

import { personalDefaults, personalSettings, personalLimits } from "../lib/ai/personal-settings.js";
const historyDefaults = {
  saveHistory: true,
  showThinking: true,
  autoCompact: true,
  compactPercent: 80,
  summaryTokens: 8192,
  keepMessages: 10,
};
export const preferences = {
  ...historyDefaults,
  ...personalDefaults,
  ...webDefaults,
  ...guardSettings(),
  pythonEnabled: false,
  pythonTimeout: 60,
  jsNetwork: false,
  jsDomains: "",
  collection: [],
};
export function extraSettings(cfg) {
  const form = $("config"),
    fields = form.elements;
  let collection;
  for (const [key, [min, max]] of Object.entries(personalLimits)) Object.assign(fields[key], { min, max });
  const network = fields.jsNetwork;
  network.onchange = async () => {
    if (network.value !== "true") return;
    network.value = "false";
    const allow = await ask({
      title: tr("Allow HTTPS GET?", "Разрешить HTTPS GET?"),
      details: [tr(
        "JavaScript could send private data in URLs or access internal resources. Only allow code and domains you trust.",
        "Код может передать личные данные в URL или обратиться к внутренним ресурсам сети. Разрешайте только проверенный код и домены.",
      )],
      action: tr("Allow", "Разрешить"),
    });
    if (allow) {
      network.value = "true";
      network.dispatchEvent(new Event("input", { bubbles: true }));
    }
  };
  return {
    open() {
      for (const [id, section] of [
        ["guardFields", guardFields()],
        ["webFields", webFields()],
      ]) {
        $(id).innerHTML = section.html;
        for (const [name, title] of Object.entries(section.hints))
          fields[name].closest("label").title = title;
      }
      collection = attachCollection($("collection"), cfg.collection);
      for (const name of Object.keys(preferences))
        if (fields[name]) fields[name].value = String(cfg[name] ?? preferences[name]);
    },
    read() {
      const edits = collection.read();
      if (!edits) return null;
      const raw = Object.fromEntries(new FormData(form));
      const result = {
        collection: edits,
        ...personalSettings(raw, true),
        ...guardSettings(raw),
        ...readWebSettings(raw),
        pythonEnabled: raw.pythonEnabled === "true",
        pythonTimeout: Number(raw.pythonTimeout),
        jsNetwork: raw.jsNetwork === "true",
        jsDomains: trustedHosts(raw.jsDomains).join(", "),
      };
      for (const [key, value] of Object.entries(historyDefaults))
        result[key] = typeof value === "boolean" ? raw[key] === "true" : Number(raw[key]);
      return result;
    },
  };
}
