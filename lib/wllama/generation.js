// SPDX-License-Identifier: MPL-2.0
// Batch in the WebGPU worker so token callbacks never cause per-token UI messages.
export async function generate(runtime, request, interval, emit, signal, timeout = 600) {
  if (!interval) return runtime.createChatCompletion({ ...request, abortSignal: signal });
  const message = { role: "assistant", content: "" };
  const calls = [];
  let reason, timings, usage, startThinking, endThinking;
  let last = performance.now(), activity = last;
  let content = "", thinking = "";
  const period = [1, 3, 5].includes(interval) ? interval * 1000 : 1000;
  function flush(now) {
    // Measure before batching, including when thought and answer arrive in the same UI update.
    const thinkingMs = startThinking == null ? undefined : Math.round((endThinking ?? now) - startThinking);
    emit({ content, thinking, thinkingMs });
    content = thinking = "";
    activity = last = now;
  }
  await runtime.createChatCompletion({
    ...request, stream: true, stream_options: { include_usage: true }, abortSignal: signal,
    onData(chunk) {
      signal.throwIfAborted();
      if (chunk.error) throw Error(chunk.error.message || "WebGPU generation failed");
      timings = chunk.timings ?? timings;
      usage = chunk.usage ?? usage;
      const choice = chunk.choices?.[0];
      if (!choice) return;
      reason = choice.finish_reason ?? reason;
      const part = choice.delta ?? choice.message ?? {};
      const hidden = part.reasoning_content ?? part.reasoning;
      const now = performance.now();
      if (typeof hidden === "string" && hidden) {
        startThinking ??= now;
        thinking += hidden;
        message.reasoning_content = (message.reasoning_content || "") + hidden;
      }
      if (startThinking != null && (part.content || part.tool_calls?.length || reason)) endThinking ??= now;
      if (part.content) {
        content += part.content;
        message.content += part.content;
      }
      for (const fragment of part.tool_calls || []) {
        const i = fragment.index ?? 0;
        if (!Number.isInteger(i) || i < 0 || i > calls.length || i >= 512) throw Error("Invalid tool index");
        const call = (calls[i] ??= { id: "", type: "function", function: { name: "", arguments: "" } });
        call.id += fragment.id || "";
        call.function.name += fragment.function?.name || "";
        call.function.arguments += fragment.function?.arguments || "";
      }
      if (now - last >= period) flush(now);
      else if (now - activity >= timeout * 500) {
        emit({});
        activity = now;
      }
    },
  });
  signal.throwIfAborted();
  if (!reason) throw Error("Incomplete WebGPU stream");
  if (content || thinking) flush(performance.now());
  if (calls.length) message.tool_calls = calls;
  return { choices: [{ message, finish_reason: reason }], timings, usage };
}
