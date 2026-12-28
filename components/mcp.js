// SPDX-License-Identifier: MPL-2.0
import { $, el } from "./ui.js";
import { signedIn, closeServers, discover, updateServer } from "../lib/tools/mcp.js";
import { findIssuer, redirectURL } from "../lib/tools/mcp-oauth.js";
import { tr } from "../lib/ai/web-client.js";

export function mcpSettings(cfg, changed) {
  const list = $("mcpList"),
    dialog = $("mcpEditor"),
    form = $("mcpForm"),
    id = $("mcpId"),
    address = $("mcpUrl"),
    token = $("mcpToken");
  window.addEventListener("pagehide", closeServers);
  let editing, controller;
  const auth = $("mcpAuth"),
    issuer = $("mcpIssuer"),
    clientId = $("mcpClientId"),
    register = $("mcpRegister"),
    scope = $("mcpScope");
  const redirect = $("mcpRedirect"),
    find = $("mcpFind"),
    submit = $("mcpConnect");
  redirect.onclick = () => redirect.select();
  function mode() {
    const oauth = auth.value === "oauth";
    $("mcpOAuth").hidden = !oauth;
    $("mcpBearer").hidden = auth.value !== "bearer";
    issuer.disabled = !oauth;
    issuer.required = oauth;
    clientId.disabled = !oauth || register.checked;
    clientId.required = oauth && !register.checked;
    token.required = auth.value === "bearer" && (!editing?.secret || !!editing.oauth);
    token.disabled = auth.value !== "bearer";
    submit.textContent = oauth
      ? tr("Sign in and list tools", "Войти и получить инструменты")
      : tr("Connect and list tools", "Подключить и получить инструменты");
    if (oauth) redirect.value = redirectURL();
  }
  auth.onchange = register.onchange = mode;
  function busy(value) {
    submit.disabled = find.disabled = value;
    for (const field of [id, address, auth, token, issuer, register, clientId, scope]) field.disabled = value;
    if (!value) mode();
  }
  find.onclick = async () => {
    if (controller || !address.reportValidity()) return;
    controller = new AbortController();
    busy(true);
    $("mcpError").textContent = tr("Looking up issuer…", "Ищу сервер авторизации…");
    try {
      const result = await findIssuer(address.value, controller.signal);
      controller.signal.throwIfAborted();
      issuer.value = result;
      $("mcpError").textContent = "";
    } catch (e) {
      $("mcpError").textContent = e.message;
    } finally {
      controller = null;
      busy(false);
    }
  };
  function edit(server) {
    if (controller) return;
    editing = server;
    id.value = server?.id || "";
    address.value = server?.url || "";
    id.readOnly = address.readOnly = !!server;
    token.value = "";
    auth.value = server?.oauth ? "oauth" : server?.secret ? "bearer" : "none";
    issuer.value = server?.oauth?.issuer || "";
    clientId.value = server?.oauth?.clientId || "";
    scope.value = server?.oauth?.scope || "";
    register.checked = false;
    mode();
    token.placeholder =
      server?.secret && !server.oauth
        ? tr("Blank keeps session token", "Пусто — оставить токен сеанса")
        : tr("Optional", "Необязательно");
    $("mcpError").textContent = "";
    dialog.showModal();
    (server ? auth : id).focus();
  }
  $("mcpAdd").onclick = () => edit();
  dialog.onclose = () => {
    controller?.abort();
    token.value = "";
  };
  form.onsubmit = async (e) => {
    e.preventDefault();
    if (controller) return;
    controller = new AbortController();
    if (!editing && cfg.mcpServers.some((s) => s.id === id.value)) {
      controller = null;
      $("mcpError").textContent = tr("Server ID already in use", "Это имя сервера уже занято");
      return;
    }
    busy(true);
    $("mcpError").textContent =
      auth.value === "oauth"
        ? tr("Signing in and loading tools…", "Вход и загрузка инструментов…")
        : tr("Loading tools…", "Загружаю инструменты…");
    try {
      const rows = await discover(
        editing,
        id.value.trim(),
        address.value.trim(),
        token.value.trim(),
        AbortSignal.any([controller.signal, AbortSignal.timeout(auth.value === "oauth" ? 300000 : 30000)]),
        {
          mode: auth.value,
          issuer: issuer.value.trim(),
          clientId: register.checked ? "" : clientId.value.trim(),
          register: register.checked,
          scope: scope.value.trim(),
        },
      );
      apply(rows);
      dialog.close();
    } catch (error) {
      $("mcpError").textContent = error.message;
    } finally {
      controller = null;
      busy(false);
    }
  };
  function apply(rows) {
    cfg.mcpServers = rows;
    render();
    changed();
  }
  async function update(server, next) {
    list.inert = true;
    try {
      apply(await updateServer(server, next));
    } catch (e) {
      render();
      $("mcpStatus").textContent = e.message;
    } finally {
      list.inert = false;
    }
  }
  function toggle(name, checked, change) {
    const label = el("label"),
      box = el("input");
    box.type = "checkbox";
    box.checked = checked;
    box.onchange = () => change(box.checked);
    label.append(box, el("span", name));
    return label;
  }
  function action(label, fn) {
    const b = el("button", label);
    b.type = "button";
    b.onclick = fn;
    return b;
  }
  function render() {
    list.replaceChildren();
    $("mcpStatus").textContent = "";
    const servers = cfg.mcpServers;
    const count = servers
      .filter((s) => s.enabled)
      .reduce((n, s) => n + s.tools.filter((t) => t.enabled).length, 0);
    document.querySelector('[data-group="mcp"] summary small').textContent =
      servers.length + " · " + tr("Tools", "Инструменты") + " " + count;
    for (const server of servers) {
      const card = el("div", null, "mcp-server"),
        actions = el("div", null, "buttons");
      const remove = action(tr("Remove", "Удалить"), () =>
        actions.replaceChildren(
          action(tr("Cancel", "Отмена"), render),
          action(tr("Confirm removal", "Подтвердить удаление"), () => update(server, null)),
        ),
      );
      actions.append(
        action(
          server.oauth
            ? tr("Sign in / refresh", "Вход / обновление")
            : tr("Refresh / token", "Обновить / токен"),
          () => edit(server),
        ),
        ...(server.oauth && server.secret
          ? [
              action(tr("Sign out locally", "Выйти локально"), () =>
                update(server, { ...server, secret: null, enabled: false }),
              ),
            ]
          : []),
        remove,
      );
      card.append(
        toggle(
          server.id + " · " + server.tools.filter((t) => t.enabled).length + "/" + server.tools.length,
          server.enabled,
          (enabled) => update(server, { ...server, enabled }),
        ),
        el("small", server.url + (server.oauth ? " · OAuth 2.1" : server.secret ? " · Bearer" : "")),
        actions,
      );
      if (server.oauth) {
        const note = el("small");
        card.append(note);
        signedIn(server).then((ok) => {
          if (!ok) note.textContent = tr("Sign in required", "Необходимо войти");
        });
      }
      if (!server.tools.length) card.append(el("small", tr("No tools", "Нет инструментов")));
      for (const tool of server.tools) {
        const details = el("details"),
          summary = el("summary", tool.alias);
        details.append(
          summary,
          el("small", tool.description),
          el("pre", JSON.stringify(tool.inputSchema, null, 2)),
        );
        card.append(
          toggle(tool.name, tool.enabled, (enabled) =>
            update(server, {
              ...server,
              tools: server.tools.map((t) => (t === tool ? { ...t, enabled } : t)),
            }),
          ),
          details,
        );
      }
      list.append(card);
    }
  }
  $("settings").addEventListener("click", render);
  document.querySelector('[data-group="mcp"]').addEventListener("toggle", render);
  chrome.storage.onChanged.addListener((changes, area) => {
    if (area === "local" && changes.mcpServers) apply(changes.mcpServers.newValue || []);
  });
  render();
}
