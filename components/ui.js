// SPDX-License-Identifier: MPL-2.0
import { tr } from "../lib/ai/web-client.js";
import { originsFor } from "../lib/browser/network.js";
export const $ = (id) => document.getElementById(id);
export function el(tag, content, cls) {
  const node = document.createElement(tag);
  if (content != null) node.textContent = content;
  if (cls) node.className = cls;
  return node;
}
function glyph(name) {
  const ns = "http://www.w3.org/2000/svg";
  const svg = document.createElementNS(ns, "svg"),
    use = document.createElementNS(ns, "use");
  svg.setAttribute("aria-hidden", "true");
  use.setAttribute("href", new URL("../icons/lucide.svg#" + name, import.meta.url).href);
  svg.append(use);
  return svg;
}
export function sectionHeading(summary, name, count) {
  const title = summary.querySelector("b");
  const badge = el("span", null, "ai-section-icon");
  badge.append(glyph(name));
  const text = el("span", null, "ai-section-text");
  text.append(title, el("small", count));
  summary.replaceChildren(badge, text, glyph("chevron-down"));
}
export function icon(btn, name, label) {
  btn.replaceChildren(glyph(name));
  btn.title = label;
  btn.setAttribute("aria-label", label);
  return btn;
}
export function button(name, label, action) {
  const btn = icon(el("button"), name, label);
  btn.onclick = action;
  return btn;
}
export function translate(lang) {
  document.documentElement.lang = lang;
  const t = (value) => tr(...value.split("|"));
  document.querySelectorAll("[data-i]").forEach((n) => (n.textContent = t(n.dataset.i)));
  document.querySelectorAll("[data-icon]").forEach((n) => icon(n, n.dataset.icon, t(n.dataset.label)));
  $("howto").title = tr("User guide", "Руководство");
  $("howto").setAttribute("aria-label", $("howto").title);
  $("input").placeholder = t($("input").dataset.label);
}
const chatGrants = new Map();
function updateGrants() {
  $("revokeChat").disabled = !chatGrants.size;
  $("revokePython").disabled = ![...chatGrants.values()].includes("python");
  $("revokeJS").disabled = ![...chatGrants.values()].includes("js");
}
export function revokeChat(kind) {
  for (const [key, group] of chatGrants) if (!kind || group === kind) chatGrants.delete(key);
  updateGrants();
}

function permissionScope(cfg, tab, name, url, access) {
  if (name === "run_python")
    return { group: "python", target: tr("All Python scripts", "Все скрипты Python") };
  if (name === "run_javascript")
    return { group: "js", target: tr("All JavaScript scripts", "Все скрипты JavaScript") };
  if (name === "web_search" || name === "web_fetch") {
    const target = new URL(url).origin;
    return { group: "web", target };
  }
  if (name === "JavaScript · HTTPS GET" && access?.caller) {
    return { group: "js", target: access.caller + " → " + new URL(url).origin, revision: access.revision };
  }
  if (name === "read_current_tab" && /^https?:/.test(tab?.origin))
    return { group: "read", target: tab.origin };
  if (access?.mention) return { group: "read", target: access.origin, caller: "mention" };
  if (access) {
    const target = [...new Set([tab.origin, access.origin])].join(" → ");
    if (access.read) return { group: "read", target, preference: cfg.pageConsent, caller: access.caller };
    if (access.documentId)
      return {
        group: "edit",
        target: target + tr(" · this document only", " · только этот документ"),
        documentId: access.documentId,
        caller: access.caller,
      };
  }
  const custom = cfg.customTools?.find((t) => t.enabled && t.name === name);
  if (custom?.revision)
    return {
      group: "js",
      target: tr("This tool version with any arguments", "Эта версия инструмента с любыми аргументами"),
      revision: custom.revision,
    };
}

// Only calls initiated by this chat can use its grants. Editor tests always ask.
export function chatApprover(cfg, tab, signal, direct = false) {
  return async (name, detail, url, scope = signal, image, access) => {
    scope.throwIfAborted();
    const rule = permissionScope(cfg, tab, name, url, access);
    const key = rule && JSON.stringify([cfg.base, cfg.model, direct, name, rule]);
    if (key && chatGrants.has(key)) {
      const permitted = !url || (await chrome.permissions.contains(originsFor(url)));
      scope.throwIfAborted();
      if (permitted) return "chat";
      // A revoked browser permission also invalidates the remembered decision.
      chatGrants.delete(key);
      updateGrants();
    }
    const choice = await approve(name, detail, url, cfg.base, scope, direct, image, rule);
    scope.throwIfAborted();
    if (key && choice === "chat") {
      chatGrants.set(key, rule.group);
      updateGrants();
    }
    return choice;
  };
}

export function approve(name, detail, url, base, signal, direct = false, image, rule) {
  const script = name === "run_javascript";
  signal.throwIfAborted();
  $("allowSession").hidden = !rule;
  $("allowSite").hidden = rule?.preference !== "site";
  const preferred =
    rule?.preference === "chat" ? "allowSession" : rule?.preference === "site" ? "allowSite" : "allow";
  for (const id of ["allow", "allowSession", "allowSite"]) {
    $(id).disabled = false;
    $(id).classList.toggle("primary", id === preferred);
  }
  $("grantScope").hidden = !rule;
  $("grantScope").textContent = rule
    ? tr("For this chat only, without further prompts", "В этом чате без повторных вопросов") +
      " · " +
      name +
      " · " +
      rule.target
    : "";
  const dialog = $("permission");
  $("action").textContent = name;
  $("recipient").textContent =
    (direct ? tr("Direct command", "Прямая команда") : tr("Model", "Модель") + " · " + base) +
    (url ? "\n→ " + new URL(url).origin : "") +
    "\n" +
    detail.length +
    tr(" characters", " символов");
  $("shotPreview").hidden = !image;
  if (image) $("shotPreview").src = image;
  $("preview").textContent = detail;
  $("warning").textContent = direct
    ? tr(
        "The result stays in this panel. Chrome may remember site access.",
        "Результат останется в панели. Chrome может сохранить доступ к сайту.",
      )
    : tr(
        "The model will receive the result. Chrome may remember site access.",
        "Модель получит результат. Chrome может сохранить доступ к сайту.",
      );
  if (name.startsWith("mcp-"))
    $("warning").textContent = tr(
      "This server will receive the arguments and may change external data. The model will receive the result. Check the address and arguments.",
      "Сервер получит аргументы и может изменить внешние данные. Модель получит результат. Проверьте адрес и аргументы.",
    );
  if (name === "save_memory")
    $("warning").textContent = tr(
      "Save this note locally? Enabled notes are sent with future requests. Do not store secrets.",
      "Сохранить запись локально? Она будет передаваться со следующими запросами. Не сохраняйте секреты.",
    );
  if (name === "run_python")
    $("warning").textContent =
      tr(
        "Offline Python. Check the code. Allowing this chat also permits future Python scripts without review.",
        "Python без сети. Проверьте код. Разрешение на чат позволяет запускать следующие скрипты Python без проверки.",
      ) +
      (direct
        ? tr(" Output stays in the panel.", " Результат останется в панели.")
        : tr(" Text output goes to the model.", " Текстовый результат получит модель."));
  if (script)
    $("warning").textContent = tr(
      "Review the code. Allowing this chat runs future scripts without review until you switch chats, save settings or close this panel.",
      "Проверьте код. Разрешение для чата позволит выполнять новый код без проверки до смены чата, сохранения настроек или закрытия панели.",
    );
  return new Promise((resolve, reject) => {
    let done = false;
    const finish = (error, choice) => {
      if (done) return;
      done = true;
      signal.removeEventListener("abort", cancel);
      dialog.oncancel =
        $("allowSite").onclick =
        $("allowSession").onclick =
        $("allow").onclick =
        $("deny").onclick =
          null;
      $("preview").textContent = "";
      $("shotPreview").removeAttribute("src");
      dialog.close();
      if (error) reject(new DOMException(error, "NotAllowedError"));
      else resolve(choice);
    };
    const cancel = () => finish(tr("Permission declined", "Доступ отклонён"));
    signal.addEventListener("abort", cancel, { once: true });
    dialog.oncancel = (e) => {
      e.preventDefault();
      cancel();
    };
    $("deny").onclick = cancel;
    const accept = async (choice) => {
      for (const id of ["allow", "allowSession", "allowSite"]) $(id).disabled = true;
      try {
        const ok = !url || (await chrome.permissions.request(originsFor(url)));
        if (!scopeClosed()) ok ? finish(null, choice) : cancel();
      } catch (e) {
        if (!scopeClosed()) finish(e.message);
      }
    };
    const scopeClosed = () => done || signal.aborted;
    $("allow").onclick = () => accept("once");
    $("allowSession").onclick = rule ? () => accept("chat") : null;
    $("allowSite").onclick = rule?.preference === "site" ? () => accept("site") : null;
    dialog.showModal();
    $("deny").focus();
  });
}
