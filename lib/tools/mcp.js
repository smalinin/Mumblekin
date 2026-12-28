// SPDX-License-Identifier: MPL-2.0
import { accessToken, login, expired } from "./mcp-oauth.js";
import { client, endpoint } from "./mcp-http.js";
import { originsFor } from "../browser/network.js";
import { tr } from "../ai/web-client.js";

const sessions = new Map();
const key = (id) => "mcpToken:" + id;
export const readServers = async () => (await chrome.storage.local.get("mcpServers")).mcpServers || [];
export async function signedIn(server) {
  if (!server.secret) return false;
  const slot = key(server.secret);
  const tokens = (await chrome.storage.session.get(slot))[slot];
  return !!tokens?.access && (tokens.expires === null || tokens.expires > Date.now() || !!tokens.refresh);
}
export const isMcp = (name) => name.startsWith("mcp-");
// Extension storage can reorder keys in JSON objects.
function canonical(schema) {
  return JSON.stringify(schema, (_, v) =>
    v && typeof v === "object" && !Array.isArray(v)
      ? Object.fromEntries(
          Object.keys(v)
            .sort()
            .map((k) => [k, v[k]]),
        )
      : v,
  );
}
export function catalog(id, tools, previous = []) {
  if (!/^[a-z][a-z0-9]{0,15}$/.test(id))
    throw Error(
      tr(
        "Server ID: 1–16 lowercase Latin letters and digits, starting with a letter",
        "Имя сервера должно начинаться с буквы и содержать 1–16 строчных латинских букв и цифр",
      ),
    );
  const used = new Set(previous.map((t) => t.alias));
  return tools.map((tool) => {
    const old = previous.find((t) => t.name === tool.name);
    let alias = old?.alias;
    if (!alias) {
      const base = ("mcp-" + id + "-" + tool.name.replace(/[^A-Za-z0-9_-]/g, "_")).slice(0, 59);
      alias = base;
      for (let i = 2; used.has(alias); i++) alias = base + "_" + i;
    }
    used.add(alias);
    return {
      ...tool,
      alias,
      enabled:
        !!old?.enabled &&
        old.description === tool.description &&
        canonical(old.inputSchema) === canonical(tool.inputSchema),
    };
  });
}
export function mcpSchemas(cfg) {
  if (cfg.role !== "agent") return [];
  return (cfg.mcpServers || [])
    .filter((s) => s.enabled && (!s.oauth || s.secret))
    .flatMap((s) =>
      s.tools
        .filter((t) => t.enabled)
        .map((t) => ({
          type: "function",
          function: {
            name: t.alias,
            description: "MCP " + s.id + " · " + t.name + " · " + t.description,
            parameters: t.inputSchema,
          },
        })),
    );
}
// Only validate the envelope and required fields locally. JSON Schema dialects
// vary across servers. Never execute server-provided regular expressions.
export function checkArguments(schema, args) {
  if (!args || typeof args !== "object" || Array.isArray(args) || JSON.stringify(args).length > 65536)
    throw Error("MCP · invalid arguments");
  if (Array.isArray(schema.required))
    for (const k of schema.required) if (!Object.hasOwn(args, k)) throw Error("MCP · missing " + k);
  if (schema.additionalProperties === false && !schema.patternProperties)
    for (const k of Object.keys(args))
      if (!Object.hasOwn(schema.properties || {}, k)) throw Error("MCP · unknown argument " + k);
}
function connect(url, token) {
  return client(url, token, chrome.runtime.getManifest().version);
}
function forget(id) {
  const old = sessions.get(id);
  sessions.delete(id);
  old?.client.close().catch(() => {});
}
export function closeServers() {
  for (const id of sessions.keys()) forget(id);
}
export async function updateServer(old, next) {
  return navigator.locks.request("mcpServers", async () => {
    const rows = await readServers(),
      id = (old || next).id;
    const current = rows.find((s) => s.id === id);
    if (current?.revision !== old?.revision || current?.stamp !== old?.stamp)
      throw Error(tr("Server changed. Reopen settings.", "Сервер изменился. Откройте настройки заново."));
    const updated = rows.filter((s) => s.id !== id);
    if (next) updated.push({ ...next, stamp: crypto.randomUUID() });
    await chrome.storage.local.set({ mcpServers: updated.sort((a, b) => a.id.localeCompare(b.id)) });
    if (!next?.enabled || next?.revision !== old?.revision) forget(id);
    if (old?.secret && old.secret !== next?.secret) {
      const slot = key(old.secret);
      await navigator.locks.request(slot, () => chrome.storage.session.remove(slot));
    }
    return updated;
  });
}
async function credential(server, signal) {
  if (server?.oauth) {
    if (!server.secret) throw expired();
    return accessToken(server, key(server.secret), signal);
  }
  if (!server?.secret) return "";
  const slot = key(server.secret);
  const value = (await chrome.storage.session.get(slot))[slot];
  if (!value)
    throw Error(
      tr("Enter the bearer token again in MCP settings", "Повторно введите Bearer-токен в настройках MCP"),
    );
  return value;
}
export async function discover(old, id, address, token, signal, options = { mode: "bearer" }) {
  catalog(id, []);
  const url = endpoint(address);
  if (old && (old.url !== url || old.id !== id))
    throw Error(tr("Use a new ID for a different URL", "Для другого URL укажите новое имя"));
  const oauth = options.mode === "oauth",
    bearer = options.mode === "bearer";
  if (oauth && !options.clientId && !options.register)
    throw Error(
      tr(
        "Enter a Client ID or select automatic registration",
        "Укажите Client ID или выберите автоматическую регистрацию",
      ),
    );
  if (!oauth && !(await chrome.permissions.request(originsFor(url))))
    throw Error(tr("Access declined", "Доступ отклонён"));
  const grant = oauth ? await login(url, options, signal) : null;
  const keep = bearer && !token && !old?.oauth && old?.secret;
  const auth = grant?.tokens.access || (bearer ? token || (keep ? await credential(old, signal) : "") : "");
  const fresh = grant?.tokens || (bearer && token);

  const connection = connect(url, auth);
  const revision = crypto.randomUUID();
  try {
    const tools = catalog(
      id,
      await connection.list(AbortSignal.any([signal, AbortSignal.timeout(30000)])),
      old?.tools,
    );
    signal.throwIfAborted();
    const next = {
      id,
      url,
      revision,
      enabled: old?.oauth && !old.secret ? true : (old?.enabled ?? true),
      tools,
      secret: fresh ? revision : keep || null,
      oauth: grant?.config || null,
    };
    if (fresh) await chrome.storage.session.set({ [key(revision)]: fresh });
    const rows = await updateServer(old, next);
    if (next.enabled) sessions.set(id, { revision, client: connection, token: auth });
    else connection.close().catch(() => {});
    return rows;
  } catch (error) {
    connection.close().catch(() => {});
    if (fresh) await chrome.storage.session.remove(key(revision));
    throw error;
  }
}
export async function runMcp(cfg, name, args, approve, signal) {
  const server = cfg.mcpServers?.find((s) => s.enabled && s.tools.some((t) => t.enabled && t.alias === name));
  if (!server || cfg.role !== "agent") throw Error("MCP · unavailable");
  const tool = server.tools.find((t) => t.alias === name);
  checkArguments(tool.inputSchema, args);
  await approve(name, server.url + "\n" + tool.name + "\n\n" + JSON.stringify(args, null, 2), server.url);
  signal.throwIfAborted();
  const current = (await readServers()).find((s) => s.id === server.id);
  if (
    !current?.enabled ||
    current.revision !== server.revision ||
    !current.tools.some((t) => t.alias === name && t.enabled)
  )
    throw Error("MCP · settings changed");
  const token = await credential(server, signal);
  signal.throwIfAborted();
  let active = sessions.get(server.id);
  if (active?.revision !== server.revision || active.token !== token) {
    forget(server.id);
    active = { revision: server.revision, client: connect(server.url, token), token };
    sessions.set(server.id, active);
  }
  try {
    const timeout = AbortSignal.timeout(60000);
    return await active.client.call(tool.name, args, AbortSignal.any([signal, timeout]));
  } catch (e) {
    forget(server.id);
    if (server.oauth && e.status === 401) {
      const slot = key(server.secret);
      await navigator.locks.request(slot, async () => {
        const tokens = (await chrome.storage.session.get(slot))[slot];
        if (tokens?.access === token) await chrome.storage.session.set({ [slot]: { ...tokens, expires: 0 } });
      });
    }
    signal.throwIfAborted();
    throw Error(
      e.message +
        " · " +
        tr(
          "Execution uncertain. Do not retry automatically.",
          "Результат неизвестен. Не повторяйте автоматически.",
        ),
    );
  }
}
