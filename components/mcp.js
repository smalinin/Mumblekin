// SPDX-License-Identifier: MPL-2.0
import { $, el } from "./ui.js";
import { closeServers, discover, updateServer } from "../lib/tools/mcp.js";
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
  function edit(server) {
    if (controller) return;
    editing = server;
    id.value = server?.id || "";
    address.value = server?.url || "";
    id.readOnly = address.readOnly = !!server;
    token.value = "";
    token.placeholder = server?.secret
      ? tr("Blank keeps session token", "Пусто — оставить токен сеанса")
      : tr("Optional", "Необязательно");
    $("mcpError").textContent = "";
    dialog.showModal();
    (server ? token : id).focus();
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
    $("mcpConnect").disabled = true;
    $("mcpError").textContent = tr("Loading tools…", "Загружаю инструменты…");
    try {
      const rows = await discover(
        editing,
        id.value.trim(),
        address.value.trim(),
        token.value.trim(),
        AbortSignal.any([controller.signal, AbortSignal.timeout(30000)]),
      );
      apply(rows);
      dialog.close();
    } catch (error) {
      $("mcpError").textContent = error.message;
    } finally {
      controller = null;
      $("mcpConnect").disabled = false;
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
        action(tr("Refresh / token", "Обновить / токен"), () => edit(server)),
        remove,
      );
      card.append(
        toggle(
          server.id + " · " + server.tools.filter((t) => t.enabled).length + "/" + server.tools.length,
          server.enabled,
          (enabled) => update(server, { ...server, enabled }),
        ),
        el("small", server.url + (server.secret ? " · Bearer" : "")),
        actions,
      );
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
