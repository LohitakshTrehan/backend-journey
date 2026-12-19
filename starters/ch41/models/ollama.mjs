// A model served by Ollama (Chapter 41), through its chat API, streamed.
import { readLines } from './lines.mjs';
import { ModelError, errorFromResponse, networkError } from './errors.mjs';

// Every model adapter has the same shape: { provider, name, price, stream }. price is in micro-dollars
// per million tokens, as in Chapter 40's costMicros. stream({ system, messages, maxTokens, signal })
// is an async generator of events: { type: 'text', text } for each piece of the answer, then one
// { type: 'done', usage: { inputTokens, cachedInputTokens, outputTokens, thinkingTokens },
// finishReason }. messages is [{ role: 'user' | 'assistant', content }], oldest first.
export function createOllamaModel({ url = 'http://localhost:11434', model, price = { input: 0, output: 0 }, think = false, fetch: send = fetch }) {
  if (!model) throw new Error('createOllamaModel needs a model name, such as gemma4:e2b-it-q4_K_M');
  return {
    provider: 'ollama',
    name: model,
    price,
    // POSTs to /api/chat with stream: true, the system message first, and options.num_predict set to
    // maxTokens, and yields the events above. Errors are ModelErrors: a response that isn't 2xx is
    // errorFromResponse's; a failure before any response is networkError's (so an abort rejects with
    // the signal's own reason); a line with an "error" field is model_error; a stream that ends, or is
    // cut off, before a line with "done": true is incomplete, and retryable. Blank lines are skipped,
    // and a line with empty content yields nothing.
    //
    // TODO (Step 2).
    async *stream({ system, messages, maxTokens = 512, signal }) {
      throw new Error('stream: not written yet (Step 2)');
    },
  };
}
