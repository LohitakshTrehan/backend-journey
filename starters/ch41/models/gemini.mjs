// Gemini, through Google's generateContent API (Chapter 41), streamed as server-sent events, with plain
// fetch. The official SDK, @google/genai, wraps the same calls. The key goes in the x-goog-api-key
// header, never in the URL, where proxies and access logs would keep it.
import { readSse } from './lines.mjs';
import { ModelError, errorFromResponse, networkError } from './errors.mjs';

export const GEMINI_URL = 'https://generativelanguage.googleapis.com';

// thinkingLevel, if given, goes in generationConfig.thinkingConfig; without it, the model's default.
export function createGeminiModel({ apiKey, model, url = GEMINI_URL, price = { input: 0, output: 0 }, thinkingLevel, fetch: send = fetch }) {
  if (!apiKey) throw new Error('createGeminiModel needs an API key: set GEMINI_API_KEY');
  if (!model) throw new Error('createGeminiModel needs a model name, such as gemini-3.1-flash-lite');
  return {
    provider: 'gemini',
    name: model,
    price,
    async *stream({ system, messages, maxTokens = 512, signal }) {
      const body = {
        contents: messages.map((m) => ({ role: m.role === 'assistant' ? 'model' : 'user', parts: [{ text: m.content }] })),
        generationConfig: { maxOutputTokens: maxTokens, ...(thinkingLevel && { thinkingConfig: { thinkingLevel } }) },
      };
      if (system) body.systemInstruction = { parts: [{ text: system }] };
      let res;
      try {
        res = await send(`${url}/v1beta/models/${model}:streamGenerateContent?alt=sse`, {
          method: 'POST',
          headers: { 'content-type': 'application/json', 'x-goog-api-key': apiKey },
          body: JSON.stringify(body),
          signal,
        });
      } catch (err) {
        throw networkError(err, signal);
      }
      if (!res.ok) throw errorFromResponse(res, await res.text().catch(() => '')); // the status counts, even if the body breaks off
      let usage = null;
      let finishReason = null;
      try {
        for await (const event of readSse(res.body)) {
          const chunk = JSON.parse(event.data);
          if (chunk.error) throw new ModelError('model_error', chunk.error.message ?? 'error in stream');
          // A blocked prompt gets no candidates: sending it again would be blocked again.
          if (chunk.promptFeedback?.blockReason) throw new ModelError('bad_request', `the prompt was blocked: ${chunk.promptFeedback.blockReason}`);
          const candidate = chunk.candidates?.[0];
          for (const part of candidate?.content?.parts ?? []) {
            if (typeof part.text === 'string' && part.text !== '' && !part.thought) yield { type: 'text', text: part.text };
          }
          if (chunk.usageMetadata) usage = chunk.usageMetadata; // each chunk carries the totals so far
          if (candidate?.finishReason) finishReason = candidate.finishReason;
        }
      } catch (err) {
        if (signal?.aborted) throw signal.reason;
        if (err instanceof ModelError) throw err;
        throw new ModelError('incomplete', `the stream broke off: ${err.message}`, { retryable: true });
      }
      if (!finishReason) throw new ModelError('incomplete', 'the stream ended before the model was done', { retryable: true });
      yield {
        type: 'done',
        usage: {
          inputTokens: usage?.promptTokenCount ?? 0,
          cachedInputTokens: usage?.cachedContentTokenCount ?? 0,
          outputTokens: usage?.candidatesTokenCount ?? 0,
          thinkingTokens: usage?.thoughtsTokenCount ?? 0,
        },
        finishReason,
      };
    },
  };
}
