// A model that can call tools, served by Ollama (Chapter 46), through its chat API, not streamed: an
// agent acts on the whole reply, a tool call or an answer, so there's nothing to show word by word.
import { ModelError, errorFromResponse, networkError } from './errors.mjs';

// Messages are kept in one shape whatever the provider, oldest first:
//   { role: 'user', content }
//   { role: 'assistant', content, toolCalls: [{ id, name, arguments }] }   toolCalls may be empty
//   { role: 'tool', toolCallId, name, content }                          a tool's result, as text
// tools are [{ name, description, parameters }], parameters a JSON schema.
// temperature, if given, goes in options.temperature; without it, Ollama uses the model's own default
// (1 for Gemma 4), as Chapter 41's adapter leaves it.
export function createOllamaChat({ url = 'http://localhost:11434', model, price = { input: 0, output: 0 }, think = false, temperature = null, fetch: send = fetch }) {
  if (!model) throw new Error('createOllamaChat needs a model name, such as gemma4:e2b-it-q4_K_M');
  return {
    provider: 'ollama',
    name: model,
    price,
    // POSTs to /api/chat with stream: false, think, options.num_predict set to maxTokens, the system
    // message first, and each tool as { type: 'function', function: { name, description, parameters } }.
    // Messages go in Ollama's shape: an assistant message's toolCalls as tool_calls, each
    // { function: { name, arguments } }, and a tool result as { role: 'tool', tool_name: name, content }.
    // Resolves to { text, toolCalls, usage, finishReason }: text is message.content ('' if none);
    // toolCalls lists message.tool_calls as { id, name, arguments }, with id the call's own id, or
    // `call_<index>` when it has none, and arguments an object (parsed if the model sent a JSON string; a
    // string that doesn't parse is a model_error); usage is { inputTokens: prompt_eval_count,
    // cachedInputTokens: 0, outputTokens: eval_count, thinkingTokens: 0 }; finishReason is done_reason.
    // Errors are ModelErrors, as Chapter 41's adapter throws them: errorFromResponse for a response that
    // isn't 2xx (its status counts even if its body breaks off), networkError for no response (an abort
    // rejects with the signal's own reason), a retryable 'incomplete' for a reply that breaks off, and
    // model_error for a body that isn't JSON, has an "error" field or has no message.
    //
    // TODO (Step 1).
    async chat({ system, messages, tools = [], maxTokens = 512, signal }) {
      const body = {
        model,
        stream: false,
        think,
        options: { num_predict: maxTokens, ...(temperature !== null && { temperature }) },
        messages: [
          ...(system ? [{ role: 'system', content: system }] : []),
          ...messages.map((m) => {
            if (m.role === 'assistant') return { role: 'assistant', content: m.content ?? '', ...(m.toolCalls?.length && { tool_calls: m.toolCalls.map((c) => ({ function: { name: c.name, arguments: c.arguments } })) }) };
            if (m.role === 'tool') return { role: 'tool', tool_name: m.name, content: m.content };
            return { role: m.role, content: m.content };
          }),
        ],
        ...(tools.length && { tools: tools.map((t) => ({ type: 'function', function: { name: t.name, description: t.description, parameters: t.parameters } })) }),
      };
      let res;
      try {
        res = await send(`${url}/api/chat`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body), signal });
      } catch (err) {
        throw networkError(err, signal);
      }
      if (!res.ok) throw errorFromResponse(res, await res.text().catch(() => '')); // the status counts, even if the body breaks off
      let raw;
      try {
        raw = await res.text();
      } catch (err) {
        if (signal?.aborted) throw signal.reason;
        throw new ModelError('incomplete', `the reply broke off: ${err.message}`, { retryable: true });
      }
      let reply;
      try {
        reply = JSON.parse(raw);
      } catch (err) {
        throw new ModelError('model_error', `the reply is not JSON: ${err.message}`);
      }
      if (reply.error) throw new ModelError('model_error', String(reply.error));
      if (!reply.message) throw new ModelError('model_error', 'the reply has no message');
      const toolCalls = (reply.message.tool_calls ?? []).map((call, i) => {
        let args = call.function?.arguments ?? {};
        if (typeof args === 'string') {
          try {
            args = JSON.parse(args);
          } catch {
            throw new ModelError('model_error', `tool call ${call.function?.name} has arguments that aren't JSON`);
          }
        }
        return { id: call.id ?? `call_${i}`, name: call.function?.name, arguments: args };
      });
      return {
        text: reply.message.content ?? '',
        toolCalls,
        usage: { inputTokens: reply.prompt_eval_count ?? 0, cachedInputTokens: 0, outputTokens: reply.eval_count ?? 0, thinkingTokens: 0 },
        finishReason: reply.done_reason ?? 'stop',
      };
    },
  };
}
