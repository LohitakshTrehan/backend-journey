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
      throw new Error('chat: not written yet (Step 1)');
    },
  };
}
