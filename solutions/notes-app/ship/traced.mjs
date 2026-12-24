// A span for every model call (Chapter 47), with OpenTelemetry's semantic conventions for generative
// AI (gen_ai.*), so Chapter 11's traces show which model answered, how long the first token took, how
// many tokens it used and what it cost, next to the request it served. The conventions are in
// development, and moved to their own repository (open-telemetry/semantic-conventions-genai): these
// are its names for a client inference call as of December 2026. Check them when you upgrade.
import { SpanKind, SpanStatusCode } from '@opentelemetry/api';
import { costMicros } from '../ai/cost.mjs';

export const PROVIDERS = { ollama: 'ollama', gemini: 'gcp.gemini', openai: 'openai', fake: 'fake' };

// The operation, by the conventions' well-known names: Gemini's API calls it generateContent, the others
// a chat.
export const operationOf = (provider) => (provider === 'gemini' ? 'generate_content' : 'chat');

// The histograms' bucket boundaries, in seconds. OpenTelemetry's defaults are made for milliseconds (5,
// 10, 25, ... 10,000), so without these nearly every model call would land in the first bucket or two.
export const SECONDS_BUCKETS = [0.01, 0.025, 0.05, 0.1, 0.25, 0.5, 1, 2.5, 5, 10, 30, 60];

// Wraps an adapter: the same { provider, name, price, stream }, whose stream records one span, named
// "<operation> <model name>", of kind CLIENT, with gen_ai.operation.name (operationOf), gen_ai.provider.name
// (PROVIDERS[provider], or the provider itself), gen_ai.request.model, gen_ai.request.stream true and
// gen_ai.request.max_tokens (maxTokens, 512 if not given), from the start. When the first text
// arrives (the adapters pass on no thinking, so the first chunk is the first text): gen_ai.response.
// time_to_first_chunk, in seconds. At the done event: gen_ai.usage.input_tokens; gen_ai.usage.
// output_tokens, the answer's tokens plus the thinking's, as the conventions ask, and gen_ai.usage.
// reasoning.output_tokens, the thinking's, when there were any; gen_ai.response.finish_reasons
// ([finishReason]); and app.cost_micros (Chapter 40's costMicros at the model's price). A call that
// succeeds leaves the status unset, as the conventions ask.
// An error: error.type (its code, or else its name), gen_ai.response.finish_reasons ['error'],
// recordException, status ERROR, and it's rethrown.
// A call the caller stopped (options.signal aborted, or the consumer stopped reading early, as when the
// browser leaves) is no error: gen_ai.response.finish_reasons ['interrupted'], app.cancelled true, the
// status unset, and an abort's error rethrown. But when the signal's reason says the model was too slow
// (its code is 'timeout', openStream's, or 'stalled', pipeEvents'), it is an error, as above, with that
// code.
// Whatever happens, the span ends once.
// With a meter, the metrics, each with gen_ai.operation.name, gen_ai.provider.name and
// gen_ai.request.model:
// - the histogram gen_ai.client.inference.duration (seconds), for every call, with error.type too
//   when it failed;
// - the histogram gen_ai.client.inference.time_to_first_chunk (seconds), when text arrived; both with
//   advice: { explicitBucketBoundaries: SECONDS_BUCKETS };
// - the counters gen_ai.client.inference.usage.input_tokens and .output_tokens (thinking included), at
//   the done event, each with gen_ai.token.modality 'text', and only a count above 0 (the conventions
//   ask for strictly positive values).
//
// TODO (Step 7).
export function tracedModel(model, { tracer, meter = null, now = () => performance.now() }) {
  const duration = meter?.createHistogram('gen_ai.client.inference.duration', { unit: 's', description: 'GenAI client inference operation duration', advice: { explicitBucketBoundaries: SECONDS_BUCKETS } });
  const firstChunk = meter?.createHistogram('gen_ai.client.inference.time_to_first_chunk', { unit: 's', description: 'Time to the first chunk of a streaming response', advice: { explicitBucketBoundaries: SECONDS_BUCKETS } });
  const inputTokens = meter?.createCounter('gen_ai.client.inference.usage.input_tokens', { unit: '{token}', description: 'Input tokens used' });
  const outputTokens = meter?.createCounter('gen_ai.client.inference.usage.output_tokens', { unit: '{token}', description: 'Output tokens used' });
  const operation = operationOf(model.provider);
  const base = { 'gen_ai.operation.name': operation, 'gen_ai.provider.name': PROVIDERS[model.provider] ?? model.provider, 'gen_ai.request.model': model.name };
  return {
    ...model,
    async *stream(options) {
      const span = tracer.startSpan(`${operation} ${model.name}`, { kind: SpanKind.CLIENT, attributes: { ...base, 'gen_ai.request.stream': true, 'gen_ai.request.max_tokens': options.maxTokens ?? 512 } });
      const started = now();
      let first = true;
      let finished = false;
      let errorType = null;
      try {
        for await (const event of model.stream(options)) {
          if (event.type === 'text' && first) {
            first = false;
            const seconds = (now() - started) / 1000;
            span.setAttribute('gen_ai.response.time_to_first_chunk', seconds);
            firstChunk?.record(seconds, base);
          }
          if (event.type === 'done') {
            const u = event.usage;
            const thinking = u.thinkingTokens ?? 0;
            const out = u.outputTokens + thinking;
            span.setAttributes({ 'gen_ai.usage.input_tokens': u.inputTokens, 'gen_ai.usage.output_tokens': out, ...(thinking > 0 && { 'gen_ai.usage.reasoning.output_tokens': thinking }), 'gen_ai.response.finish_reasons': [event.finishReason], 'app.cost_micros': costMicros(u, model.price) });
            if (u.inputTokens > 0) inputTokens?.add(u.inputTokens, { ...base, 'gen_ai.token.modality': 'text' });
            if (out > 0) outputTokens?.add(out, { ...base, 'gen_ai.token.modality': 'text' });
            finished = true;
          }
          yield event;
        }
      } catch (err) {
        const { aborted, reason } = options.signal ?? {};
        const tooSlow = aborted && ['timeout', 'stalled'].includes(reason?.code);
        if (aborted && !tooSlow) throw err; // the caller stopped it: cancelled, below, not failed
        errorType = tooSlow ? reason.code : (err?.code ?? err?.name ?? 'Error');
        span.setAttributes({ 'error.type': errorType, 'gen_ai.response.finish_reasons': ['error'] });
        span.recordException(err);
        span.setStatus({ code: SpanStatusCode.ERROR, message: err?.message });
        finished = true;
        throw err;
      } finally {
        if (!finished) span.setAttributes({ 'gen_ai.response.finish_reasons': ['interrupted'], 'app.cancelled': true });
        duration?.record((now() - started) / 1000, errorType ? { ...base, 'error.type': errorType } : base);
        span.end();
      }
    },
  };
}
