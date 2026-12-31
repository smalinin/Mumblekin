// SPDX-License-Identifier: MPL-2.0
import { toolSignature } from "../tools/index.js";

// Full tool responses can contain private page data. Keep them out of the
// session object, IndexedDB, exports, summaries and other model endpoints.
const history = new WeakMap();
export const clearToolHistory = session => history.delete(session);
const scope = cfg => JSON.stringify([cfg.provider, cfg.base, cfg.model, cfg.profile?.miniPreserve, cfg.profile?.miniThinking, toolSignature(cfg)]);
const encoder = new TextEncoder();
// Use the same approximation as the context meter (3 UTF-8 bytes/token).
const capacity = cfg => Math.min(1024 * 1024, Math.floor(cfg.context * 3 / 4));

export function replayTools(session, cfg, entries, available) {
  const saved = history.get(session);
  const turns = [];
  if (saved && saved.routing === session.routing && saved.scope === scope(cfg)) {
    let budget = Math.min(capacity(cfg), available);
    for (const turn of saved.turns.slice().reverse()) {
      if (!entries.includes(turn.entry)) continue;
      if (turn.bytes > budget) break;
      budget -= turn.bytes;
      turns.unshift(turn);
    }
  }
  const supplied = new Set(turns.flatMap(t => t.names));
  return {
    supplied,
    tokens: Math.ceil(turns.reduce((sum, t) => sum + t.bytes, 0) / 3),
    restore(messages) {
      if (!turns.length) return messages;
      const after = new Map(turns.map(t => [t.entry, t.messages]));
      const duplicates = new Set(turns.flatMap(t => t.intermediate));
      return messages.flatMap((m, i) => duplicates.has(entries[i]) ? [] : [m, ...(after.get(entries[i]) || [])]);
    },
    save(entry, steps, names, intermediate) {
      // Only replay complete text call/result batches. Exclude screenshots,
      // transient user context and retry prompts. Full reasoning stays local.
      if (steps.length && steps.every(m => m.role === "assistant" || m.role === "tool")) {
        const messages = steps.map(m => m.role === "tool" ? m : {
          role: "assistant", content: m.content, tool_calls: m.tool_calls,
          ...(cfg.provider === "browser" && cfg.profile?.miniThinking && cfg.profile.miniPreserve === "full" &&
            m.reasoning_content && { reasoning_content: m.reasoning_content }),
        });
        const bytes = encoder.encode(JSON.stringify(messages)).length;
        turns.push({entry, messages, names, bytes, intermediate});
      }
      let bytes = turns.reduce((n,t) => n + t.bytes, 0);
      while (bytes > capacity(cfg) && turns.length) bytes -= turns.shift().bytes;
      if (turns.length) history.set(session, {routing: session.routing, scope: scope(cfg), turns});
      else history.delete(session);
    },
  };
}
