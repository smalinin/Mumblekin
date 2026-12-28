// SPDX-License-Identifier: MPL-2.0
// Streamable HTTP. No background stream or unsolicited server capabilities.
import { tr } from "../ai/web-client.js";

const versions = ["2025-11-25", "2025-06-18", "2025-03-26"];
const limit = 2 * 1024 * 1024;
export function endpoint(raw) {
  const url = new URL(raw.trim());
  if (
    url.username ||
    url.password ||
    url.search ||
    url.hash ||
    url.hostname.includes("*") ||
    !["https:", "http:"].includes(url.protocol)
  )
    throw Error(
      tr(
        "Use an HTTP(S) URL without credentials, query or fragment",
        "Укажите HTTP(S) URL без пароля, параметров и якоря",
      ),
    );
  return url.href;
}

async function reply(response, id) {
  const type = response.headers.get("content-type")?.split(";")[0].trim().toLowerCase();
  const stream = type === "text/event-stream";
  if (!response.body || (!stream && type !== "application/json")) {
    await response.body?.cancel();
    throw Error("MCP · expected JSON or SSE");
  }
  const reader = response.body.getReader(),
    decoder = new TextDecoder();
  let bytes = 0,
    buffer = "";
  function event(block) {
    const data = block
      .split(/\r?\n/)
      .filter((line) => line.startsWith("data:"))
      .map((line) => line.slice(5).trimStart())
      .join("\n");
    if (!data) return;
    const msg = JSON.parse(data);
    if (msg.id === id && !msg.method) return msg;
  }
  try {
    for (;;) {
      const { done, value } = await reader.read();
      bytes += value?.length || 0;
      if (bytes > limit) throw Error("MCP · 2 MiB limit");
      buffer += decoder.decode(value, { stream: !done });
      if (stream) {
        const blocks = buffer.split(/\r?\n\r?\n/);
        buffer = blocks.pop();
        for (const block of blocks) {
          const msg = event(block);
          if (msg) return msg;
        }
      }
      if (done) return stream ? event(buffer) : JSON.parse(buffer);
    }
  } finally {
    await reader.cancel().catch(() => {});
  }
}

export function client(address, token = "", version = "dev") {
  const url = endpoint(address);
  const auth = token ? { Authorization: "Bearer " + token } : {};
  let seq = 0,
    session,
    protocol;
  const headers = () => ({
    ...auth,
    Accept: "application/json, text/event-stream",
    "Content-Type": "application/json",
    ...(protocol ? { "MCP-Protocol-Version": protocol } : {}),
    ...(session ? { "Mcp-Session-Id": session } : {}),
  });
  async function rpc(method, params, signal, notify = false) {
    const id = notify ? undefined : ++seq;
    const res = await fetch(url, {
      method: "POST",
      headers: headers(),
      body: JSON.stringify({ jsonrpc: "2.0", id, method, params }),
      credentials: "omit",
      redirect: "error",
      referrerPolicy: "no-referrer",
      signal,
      cache: "no-store",
    });
    if (!res.ok || notify) {
      await res.body?.cancel();
      if (!res.ok) throw Object.assign(Error("MCP · HTTP " + res.status), { status: res.status });
      return;
    }
    const message = await reply(res, id);
    if (message?.jsonrpc !== "2.0" || message.id !== id) throw Error("MCP · invalid JSON-RPC response");
    if (message.error) {
      const detail = String(message.error.message);
      throw Error(
        "MCP · " +
          Number(message.error.code) +
          " · " +
          (token ? detail.replaceAll(token, "[redacted]") : detail).slice(0, 400),
      );
    }
    if (!message.result || typeof message.result !== "object") throw Error("MCP · missing result");
    if (method === "initialize") {
      session = res.headers.get("Mcp-Session-Id");
      protocol = message.result.protocolVersion;
      if (!versions.includes(protocol)) throw Error("MCP · unsupported protocol " + protocol);
      if (!message.result.capabilities?.tools)
        throw Error(tr("Server does not provide tools", "Сервер не предоставляет инструменты"));
    }
    return message.result;
  }
  async function start(signal) {
    await rpc(
      "initialize",
      { protocolVersion: versions[0], capabilities: {}, clientInfo: { name: "dude-mumblekin", version } },
      signal,
    );
    await rpc("notifications/initialized", undefined, signal, true);
  }
  return {
    async list(signal) {
      await start(signal);
      const tools = [],
        seen = new Set(),
        cursors = new Set();
      let total = 0;
      let cursor;
      do {
        const result = await rpc("tools/list", cursor ? { cursor } : {}, signal);
        if (!Array.isArray(result.tools)) throw Error("MCP · invalid tools/list");
        for (const { name, description, inputSchema } of result.tools) {
          if (
            typeof name !== "string" ||
            !name.trim() ||
            name.length > 256 ||
            seen.has(name) ||
            inputSchema?.type !== "object"
          )
            throw Error("MCP · invalid tool definition");
          seen.add(name);
          const tool = { name, description: String(description || "").slice(0, 2000), inputSchema };
          const size = JSON.stringify(tool).length;
          total += size;
          if (size > 65536 || total > limit || tools.length >= 500)
            throw Error("MCP · tool catalog too large");
          tools.push(tool);
        }
        cursor = result.nextCursor;
        if (cursor && (typeof cursor !== "string" || cursors.has(cursor) || cursors.size >= 50))
          throw Error("MCP · invalid cursor");
        cursors.add(cursor);
      } while (cursor);
      return tools;
    },
    async call(name, args, signal) {
      if (!protocol) await start(signal);
      const result = await rpc("tools/call", { name, arguments: args }, signal);
      const text = (Array.isArray(result.content) ? result.content : [])
        .map((block) => (block?.type === "text" ? block.text : "[MCP: " + block?.type + " omitted]"))
        .join("\n");
      const output = { text };
      if (result.structuredContent !== undefined) output.structuredContent = result.structuredContent;
      const raw = JSON.stringify(output);
      return {
        isError: !!result.isError,
        ...(raw.length > 32000 ? { text: raw.slice(0, 32000), truncated: true } : output),
      };
    },
    async close() {
      if (!session) return;
      const res = await fetch(url, {
        method: "DELETE",
        headers: headers(),
        credentials: "omit",
        redirect: "error",
        signal: AbortSignal.timeout(3000),
      });
      await res.body?.cancel();
    },
  };
}
