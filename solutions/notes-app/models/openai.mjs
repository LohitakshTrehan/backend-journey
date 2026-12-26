// A model behind OpenAI's chat completions API (Chapter 45), streamed as server-sent events, with plain
// fetch. Many servers speak this format besides OpenAI's own: mlx_lm.server, llama.cpp's llama-server,
// vLLM, LM Studio and Ollama's /v1 routes. So one adapter reaches a fine-tuned model on your laptop
// and a hosted one, and the rest of the app (Chapter 41's route, Chapter 44's evals) doesn't change.
// (OpenAI's own reasoning models refuse max_tokens and want max_completion_tokens instead; the servers
// above all take max_tokens.)
import { readSse } from './lines.mjs';
import { ModelError, errorFromResponse, networkError } from './errors.mjs';

// url is the server's root, such as http://localhost:8080 for mlx_lm.server; the adapter adds
// /v1/chat/completions. model is the name the server knows the model by, and goes in every request;
// label, if given, is the name the app records instead (mlx_lm.server needs the name "default_model"
// to use the adapter it was started with, which says nothing in a report). apiKey, if given, goes in
// the Authorization header as a bearer token. temperature and reasoningEffort, if given, are sent with
// every request that doesn't name its own. reasoningEffort 'none' turns thinking off where a server
// reads it: Ollama's /v1 routes let Gemma 4 think by default, and a model that thinks can spend its
// whole max_tokens before it writes a word of the answer.
export function createOpenAiModel({ url, model, label, apiKey = null, temperature: defaultTemperature = null, reasoningEffort: defaultEffort = null, price = { input: 0, output: 0 }, fetch: send = fetch }) {
  if (!url) throw new Error('createOpenAiModel needs the server\'s url, such as http://localhost:8080');
  if (!model) throw new Error('createOpenAiModel needs a model name');
  return {
    provider: 'openai',
    name: label ?? model,
    price,
    // POSTs to /v1/chat/completions with stream: true, stream_options.include_usage true, max_tokens set
    // to maxTokens, the system message first, temperature and reasoning_effort if there are any (the
    // call's, else the adapter's), and response_format if one is given (a JSON schema the server must
    // hold the reply to, where it supports one). Yields { type: 'text', text } for each
    // non-empty delta.content (never a delta's reasoning: that's thinking, not the answer), then one
    // { type: 'done', usage, finishReason } when the "data: [DONE]" event arrives. usage comes from the
    // chunk that has one (its choices are empty), the last if several do: inputTokens is prompt_tokens,
    // cachedInputTokens prompt_tokens_details.cached_tokens, thinkingTokens
    // completion_tokens_details.reasoning_tokens, and outputTokens the rest of completion_tokens; every
    // count is 0 when the server sent no usage.
    // finishReason is the last finish_reason seen, or 'stop'.
    // Errors are ModelErrors, as Chapter 41's adapters throw them: a response that isn't 2xx is
    // errorFromResponse's; a failure before any response is networkError's; a chunk with an "error"
    // field is model_error; a stream that ends, or is cut off, before [DONE] is incomplete, and
    // retryable; an abort rethrows the signal's own reason.
    //
    // TODO (Step 1).
    async *stream({ system, messages, maxTokens = 512, signal, responseFormat, temperature = defaultTemperature, reasoningEffort = defaultEffort }) {
      const body = {
        model,
        messages: [...(system ? [{ role: 'system', content: system }] : []), ...messages],
        stream: true,
        stream_options: { include_usage: true },
        max_tokens: maxTokens,
        ...(temperature !== null && temperature !== undefined && { temperature }),
        ...(reasoningEffort && { reasoning_effort: reasoningEffort }),
        ...(responseFormat && { response_format: responseFormat }),
      };
      const headers = { 'content-type': 'application/json', ...(apiKey && { authorization: `Bearer ${apiKey}` }) };
      let res;
      try {
        res = await send(`${url}/v1/chat/completions`, { method: 'POST', headers, body: JSON.stringify(body), signal });
      } catch (err) {
        throw networkError(err, signal);
      }
      if (!res.ok) throw errorFromResponse(res, await res.text().catch(() => '')); // the status counts, even if the body breaks off
      let usage = null;
      let finishReason = null;
      let done = false;
      try {
        for await (const event of readSse(res.body)) {
          if (event.data === '[DONE]') {
            done = true;
            break;
          }
          const chunk = JSON.parse(event.data);
          if (chunk.error) throw new ModelError('model_error', chunk.error.message ?? String(chunk.error));
          if (chunk.usage) usage = chunk.usage;
          const choice = chunk.choices?.[0];
          const text = choice?.delta?.content;
          if (typeof text === 'string' && text !== '') yield { type: 'text', text };
          if (choice?.finish_reason) finishReason = choice.finish_reason;
        }
      } catch (err) {
        if (signal?.aborted) throw signal.reason;
        if (err instanceof ModelError) throw err;
        throw new ModelError('incomplete', `the stream broke off: ${err.message}`, { retryable: true });
      }
      if (!done) throw new ModelError('incomplete', 'the stream ended before [DONE]', { retryable: true });
      const thinking = usage?.completion_tokens_details?.reasoning_tokens ?? 0;
      yield {
        type: 'done',
        usage: {
          inputTokens: usage?.prompt_tokens ?? 0,
          cachedInputTokens: usage?.prompt_tokens_details?.cached_tokens ?? 0,
          outputTokens: Math.max(0, (usage?.completion_tokens ?? 0) - thinking),
          thinkingTokens: thinking,
        },
        finishReason: finishReason ?? 'stop',
      };
    },
  };
}
